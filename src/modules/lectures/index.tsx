/**
 * Video lecture attendance (institution's internal attendance; not HRD-Net or EMON reporting)
 *
 * Staff register lectures per course and training day with a recognition window. Trainees watch
 * them in the portal; the player sends a heartbeat every 15 s and the server credits only real
 * playing time (no skipping ahead, playback-rate cap, hidden-tab rule, one active playback per trainee
 * across all lectures).
 * When every lecture of a training day reaches the required percentage inside the window, the
 * day is recorded as 출석 (or 지각 in the late window) with source 'video'. Every heartbeat is
 * kept as evidence and can be exported.
 */
import { Hono } from 'hono';
import type { FC } from 'hono/jsx';
import { clientIp, randomToken } from '../../lib/auth';
import { audit, getCourse, go, need, resolveCourse, terms, tid, traineesOf } from '../../lib/ctx';
import { csvResponse } from '../../lib/http';
import { me } from '../../lib/portal';
import { dateLabel, isDate, str, toCsv, todayKST } from '../../lib/util';
import type { AppEnv, Ctx } from '../../types';
import { Card, Confirm, CourseSelect, Empty, Field, Meter, Public, Select, Shell, Stat } from '../../views/ui';
import { defineModule } from '../types';
import {
  capRanges,
  checkBeat,
  countSeconds,
  DAILY_CAP,
  decodeBitmap,
  earnedStatus,
  encodeBitmap,
  formatDuration,
  furthest,
  markRange,
  parseDuration,
  percent,
  youtubeId,
} from './progress';

interface Lecture {
  id: number;
  tenant_id: number;
  course_id: number;
  title: string;
  source_type: 'file' | 'youtube';
  source: string;
  duration_sec: number;
  train_date: string;
  open_at: string;
  close_at: string;
  late_until: string | null;
  required_pct: number;
  max_rate: number;
  count_hidden: number;
  description: string | null;
  sort: number;
  active: number;
}

interface Progress {
  id: number;
  lecture_id: number;
  trainee_id: number;
  bitmap: string;
  watched_sec: number;
  pct: number;
  last_pos: number;
  session_token: string | null;
  last_beat_at: number | null;
  started_at: string | null;
  completed_at: string | null;
  completed_status: string | null;
  ip: string | null;
}

const TABLES = [
  `CREATE TABLE IF NOT EXISTS lectures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    course_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    source_type TEXT NOT NULL DEFAULT 'file',
    source TEXT NOT NULL,
    duration_sec INTEGER NOT NULL,
    train_date TEXT NOT NULL,
    open_at TEXT NOT NULL,
    close_at TEXT NOT NULL,
    late_until TEXT,
    required_pct INTEGER NOT NULL DEFAULT 90,
    max_rate REAL NOT NULL DEFAULT 1,
    count_hidden INTEGER NOT NULL DEFAULT 0,
    description TEXT,
    sort INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  'CREATE INDEX IF NOT EXISTS idx_lectures_course ON lectures (course_id, train_date)',
  `CREATE TABLE IF NOT EXISTS lecture_progress (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lecture_id INTEGER NOT NULL,
    trainee_id INTEGER NOT NULL,
    bitmap TEXT NOT NULL DEFAULT '',
    watched_sec INTEGER NOT NULL DEFAULT 0,
    pct INTEGER NOT NULL DEFAULT 0,
    last_pos INTEGER NOT NULL DEFAULT 0,
    session_token TEXT,
    last_beat_at INTEGER,
    started_at TEXT,
    completed_at TEXT,
    completed_status TEXT,
    ip TEXT,
    UNIQUE (lecture_id, trainee_id)
  )`,
  `CREATE TABLE IF NOT EXISTS lecture_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lecture_id INTEGER NOT NULL,
    trainee_id INTEGER NOT NULL,
    at INTEGER NOT NULL,
    from_sec INTEGER NOT NULL,
    to_sec INTEGER NOT NULL,
    credited INTEGER NOT NULL,
    rate REAL,
    hidden INTEGER NOT NULL DEFAULT 0,
    note TEXT,
    ip TEXT,
    ua TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS idx_lecture_logs ON lecture_logs (lecture_id, trainee_id, at)',
  'CREATE INDEX IF NOT EXISTS idx_lecture_logs_day ON lecture_logs (trainee_id, at)',
];

const now = () => Math.floor(Date.now() / 1000);
const kst = (epoch: number) => new Date(epoch * 1000 + 9 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');

async function lectureOf(c: Ctx, id: string | number): Promise<Lecture | null> {
  return c.env.DB.prepare('SELECT * FROM lectures WHERE id = ? AND tenant_id = ?').bind(Number(id), tid(c)).first<Lecture>();
}

/** Credits the training day once every active lecture of that day is complete for the trainee */
async function creditDay(c: Ctx, lec: Lecture, traineeId: number, status: '출석' | '지각') {
  const db = c.env.DB;
  const left = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM lectures l
        LEFT JOIN lecture_progress p ON p.lecture_id = l.id AND p.trainee_id = ?
        WHERE l.course_id = ? AND l.train_date = ? AND l.active = 1 AND p.completed_at IS NULL`,
    )
    .bind(traineeId, lec.course_id, lec.train_date)
    .first<{ n: number }>();
  if ((left?.n ?? 1) > 0) return false;
  const late = await db
    .prepare("SELECT COUNT(*) AS n FROM lecture_progress p JOIN lectures l ON l.id = p.lecture_id WHERE l.course_id = ? AND l.train_date = ? AND l.active = 1 AND p.trainee_id = ? AND p.completed_status = '지각'")
    .bind(lec.course_id, lec.train_date, traineeId)
    .first<{ n: number }>();
  const final = (late?.n ?? 0) > 0 ? '지각' : status;
  await db
    .prepare(
      `INSERT INTO attendance (course_id, trainee_id, date, status, note, source, updated_at) VALUES (?, ?, ?, ?, ?, 'video', datetime('now'))
       ON CONFLICT(trainee_id, date) DO UPDATE SET status = excluded.status, note = excluded.note, updated_at = excluded.updated_at
       WHERE attendance.source = 'video'`,
    )
    .bind(lec.course_id, traineeId, lec.train_date, final, '영상 강의 이수')
    .run();
  return true;
}

/* ---------- Trainee portal ---------- */

const portal = new Hono<AppEnv>();

portal.get('/lectures', async (c) => {
  const t = await me(c);
  if (!t) return c.redirect('/me');
  const { results } = await c.env.DB.prepare(
    `SELECT l.*, p.pct, p.completed_at, p.completed_status FROM lectures l
      LEFT JOIN lecture_progress p ON p.lecture_id = l.id AND p.trainee_id = ?
      WHERE l.course_id = ? AND l.tenant_id = ? AND l.active = 1 ORDER BY l.train_date DESC, l.sort, l.id`,
  )
    .bind(t.id, t.course_id, tid(c))
    .all<Lecture & { pct: number | null; completed_at: string | null; completed_status: string | null }>();
  const today = todayKST();
  return c.html(
    <Public c={c} title="영상 강의" wide>
      <div class="card">
        <h2>영상 강의</h2>
        <p class="hint">출석 인정 기간 안에 기준 진도율 이상 시청 시 해당 훈련일 출석 인정. 건너뛴 구간과 배속 재생 구간은 진도에서 제외</p>
        {results.length === 0 ? (
          <Empty>등록된 영상 강의 없음</Empty>
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>훈련일</th>
                  <th>강의</th>
                  <th>재생 시간</th>
                  <th>출석 인정 기간</th>
                  <th>진도율</th>
                  <th>상태</th>
                </tr>
              </thead>
              <tbody>
                {results.map((l) => {
                  const st = l.completed_at ? (l.completed_status === '지각' ? '지각 인정' : '이수') : today > (l.late_until ?? l.close_at) ? '기간 종료' : today < l.open_at ? '공개 전' : l.pct ? '수강 중' : '미시청';
                  return (
                    <tr>
                      <td class="nowrap">{dateLabel(l.train_date)}</td>
                      <td>{today < l.open_at ? l.title : <a href={`/me/lectures/${l.id}`}>{l.title}</a>}</td>
                      <td class="nowrap">{formatDuration(l.duration_sec)}</td>
                      <td class="nowrap">
                        {dateLabel(l.open_at)} ~ {dateLabel(l.close_at)}
                        {l.late_until ? <span class="muted small"> (지각 {dateLabel(l.late_until)}까지)</span> : null}
                      </td>
                      <td>
                        <Meter value={l.pct ?? 0} warn={l.required_pct} />
                      </td>
                      <td>
                        <span class={`tag ${st === '이수' ? 'g' : st === '지각 인정' ? 'y' : st === '기간 종료' ? 'r' : 'n'}`}>{st}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Public>,
  );
});

portal.get('/lectures/:id{[0-9]+}', async (c) => {
  const t = await me(c);
  const lec = await lectureOf(c, (c.req.param('id') ?? ''));
  if (!t || !lec || lec.course_id !== t.course_id || !lec.active || todayKST() < lec.open_at) return c.notFound();
  const yt = lec.source_type === 'youtube' ? youtubeId(lec.source) : '';
  return c.html(
    <Public c={c} title={lec.title} wide>
      <div class="card lecture">
        <p class="muted small">
          <a href="/me/lectures">영상 강의</a> / {dateLabel(lec.train_date)} 훈련일
        </p>
        <h2>{lec.title}</h2>
        <div
          class="lecture-player"
          id="lecture"
          data-id={String(lec.id)}
          data-type={lec.source_type}
          data-src={lec.source_type === 'file' ? lec.source : yt}
          data-duration={String(lec.duration_sec)}
          data-required={String(lec.required_pct)}
          data-rate={String(lec.max_rate)}
          data-hidden={lec.count_hidden ? '1' : '0'}
        >
          {lec.source_type === 'file' ? (
            <video id="lecture-video" controls controlslist="nodownload noplaybackrate" disablepictureinpicture preload="metadata" playsinline src={lec.source}></video>
          ) : (
            <div id="lecture-yt"></div>
          )}
        </div>
        <div class="lecture-status">
          <div class="lecture-bar">
            <span id="lecture-fill" style="width:0%"></span>
            <i style={`left:${lec.required_pct}%`} title={`기준 ${lec.required_pct}%`}></i>
          </div>
          <p>
            진도율 <b id="lecture-pct">0%</b> / 기준 {lec.required_pct}% <span id="lecture-msg" class="muted"></span>
          </p>
        </div>
        <ul class="dash small muted">
          <li>
            출석 인정 기간: {dateLabel(lec.open_at)} ~ {dateLabel(lec.close_at)}
            {lec.late_until ? `, 지각 인정 ${dateLabel(lec.late_until)}까지` : ''}
          </li>
          <li>앞으로 건너뛰기 불가. 이미 시청한 구간은 다시 보기 가능</li>
          <li>{lec.max_rate > 1 ? `${lec.max_rate}배속까지 진도 인정` : '배속 재생 구간은 진도 미인정'}</li>
          <li>{lec.count_hidden ? '다른 창 사용 중에도 진도 인정' : '다른 창이나 탭으로 이동하면 재생 일시정지'}</li>
          <li>다른 기기나 창에서 같은 강의를 재생하면 이전 재생의 진도 기록 중지</li>
          <li>영상 강의 진도 인정은 1일 최대 8시간</li>
        </ul>
        {lec.description ? <div class="pre">{lec.description}</div> : null}
      </div>
      {yt ? <script src="https://www.youtube.com/iframe_api" async></script> : null}
      <script src="/assets/lecture.js?v=2" defer></script>
    </Public>,
  );
});

/** Starts a viewing session: issues a token (older sessions stop earning credit) and returns progress */
portal.post('/lectures/:id{[0-9]+}/start', async (c) => {
  const t = await me(c);
  const lec = await lectureOf(c, (c.req.param('id') ?? ''));
  if (!t || !lec || lec.course_id !== t.course_id || !lec.active) return c.json({ error: 'notfound' }, 404);
  const token = randomToken(16);
  const db = c.env.DB;
  await db.batch([
    // One playback per trainee across all lectures: starting one ends the others, so two lectures
    // playing side by side cannot both earn credit for the same minutes
    db.prepare('UPDATE lecture_progress SET session_token = NULL WHERE trainee_id = ? AND lecture_id != ? AND session_token IS NOT NULL').bind(t.id, lec.id),
    db
      .prepare(
        `INSERT INTO lecture_progress (lecture_id, trainee_id, session_token, last_beat_at, started_at, ip) VALUES (?, ?, ?, ?, datetime('now'), ?)
       ON CONFLICT(lecture_id, trainee_id) DO UPDATE SET session_token = excluded.session_token, last_beat_at = excluded.last_beat_at, ip = excluded.ip`,
      )
      .bind(lec.id, t.id, token, now(), clientIp(c)),
  ]);
  const p = (await db.prepare('SELECT * FROM lecture_progress WHERE lecture_id = ? AND trainee_id = ?').bind(lec.id, t.id).first<Progress>())!;
  const bits = decodeBitmap(p.bitmap, lec.duration_sec);
  await db
    .prepare('INSERT INTO lecture_logs (lecture_id, trainee_id, at, from_sec, to_sec, credited, note, ip, ua) VALUES (?, ?, ?, 0, 0, 0, ?, ?, ?)')
    .bind(lec.id, t.id, now(), 'start', clientIp(c), (c.req.header('user-agent') ?? '').slice(0, 200))
    .run();
  return c.json({ s: token, pct: p.pct, max: furthest(bits, lec.duration_sec), pos: p.last_pos, done: !!p.completed_at });
});

portal.post('/lectures/:id{[0-9]+}/beat', async (c) => {
  const t = await me(c);
  const lec = await lectureOf(c, (c.req.param('id') ?? ''));
  if (!t || !lec || lec.course_id !== t.course_id || !lec.active) return c.json({ error: 'notfound' }, 404);
  let body: { s?: string; ranges?: [number, number][]; rate?: number; hidden?: boolean };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'invalid' }, 400);
  }
  const db = c.env.DB;
  const p = await db.prepare('SELECT * FROM lecture_progress WHERE lecture_id = ? AND trainee_id = ?').bind(lec.id, t.id).first<Progress>();
  if (!p || !body.s || p.session_token !== body.s) return c.json({ error: 'session' }, 409);
  const at = now();
  const elapsed = at - (p.last_beat_at ?? at);
  // Too soon after the previous beat: the player keeps the ranges and sends them again
  if (elapsed < 2) return c.json({ deferred: true, pct: p.pct, done: !!p.completed_at });

  const today = todayKST();
  const inWindow = !!earnedStatus(today, lec.open_at, lec.close_at, lec.late_until);
  const r = checkBeat(
    { duration: lec.duration_sec, maxRate: lec.max_rate, countHidden: !!lec.count_hidden },
    { ranges: Array.isArray(body.ranges) ? body.ranges : [], rate: Number(body.rate) || 1, hidden: !!body.hidden },
    elapsed,
  );
  // Daily cap on credited viewing across all lectures
  if (r.seconds > 0) {
    const dayStart = Math.floor(Date.parse(today + 'T00:00:00+09:00') / 1000);
    const used = (await db.prepare('SELECT COALESCE(SUM(credited), 0) AS s FROM lecture_logs WHERE trainee_id = ? AND at >= ?').bind(t.id, dayStart).first<{ s: number }>())?.s ?? 0;
    if (used + r.seconds > DAILY_CAP) {
      r.credit = capRanges(r.credit, DAILY_CAP - used);
      r.seconds = r.credit.reduce((n, [a, b]) => n + b - a, 0);
      r.reason = 'daily';
    }
  }
  const credited = inWindow && t.status === '수강중' && r.seconds > 0;
  const bits = decodeBitmap(p.bitmap, lec.duration_sec);
  if (credited) for (const [a, b] of r.credit) markRange(bits, a, b);
  const claimed = Array.isArray(body.ranges) ? body.ranges.slice(0, 50) : [];
  const lastTo = claimed.length ? Math.floor(Number(claimed[claimed.length - 1][1]) || 0) : p.last_pos;
  const watched = countSeconds(bits, lec.duration_sec);
  const pct = percent(watched, lec.duration_sec);
  let completedStatus = p.completed_status;
  let completedAt = p.completed_at;
  if (!completedAt && inWindow && pct >= lec.required_pct) {
    completedStatus = earnedStatus(today, lec.open_at, lec.close_at, lec.late_until);
    completedAt = new Date().toISOString();
  }
  await db.batch([
    db
      .prepare('UPDATE lecture_progress SET bitmap = ?, watched_sec = ?, pct = ?, last_pos = ?, last_beat_at = ?, completed_at = ?, completed_status = ?, ip = ? WHERE id = ?')
      .bind(encodeBitmap(bits), watched, pct, Math.max(0, Math.min(lastTo, lec.duration_sec)), at, completedAt, completedStatus, clientIp(c), p.id),
    db
      .prepare('INSERT INTO lecture_logs (lecture_id, trainee_id, at, from_sec, to_sec, credited, rate, hidden, note, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(lec.id, t.id, at, claimed.length ? Math.floor(Number(claimed[0][0]) || 0) : 0, lastTo, credited ? r.seconds : 0, Number(body.rate) || 1, body.hidden ? 1 : 0, inWindow ? r.reason || null : 'window', clientIp(c)),
  ]);
  let dayCredited = false;
  if (completedAt && !p.completed_at && completedStatus) {
    dayCredited = await creditDay(c, lec, t.id, completedStatus as '출석' | '지각');
    await audit(c, 'lecture.complete', lec.title, `${t.name} ${pct}%`);
  }
  return c.json({ pct, done: !!completedAt, status: completedStatus, day: dayCredited, reason: inWindow ? r.reason : 'window', max: furthest(bits, lec.duration_sec) });
});

/* ---------- Admin ---------- */

const admin = new Hono<AppEnv>();

const LectureForm: FC<{ action: string; courseId: number; x?: Partial<Lecture> }> = ({ action, courseId, x = {} }) => (
  <form method="post" action={action} class="form-grid compact">
    <input type="hidden" name="course_id" value={String(courseId)} />
    <Field label="강의명" wide>
      <input name="title" required maxlength={120} value={x.title ?? ''} />
    </Field>
    <Field label="영상 형식">
      <Select name="source_type" options={[['file', '영상 파일 주소 (MP4, WebM)'], ['youtube', 'YouTube (일부 공개 권장)']]} value={x.source_type ?? 'file'} />
    </Field>
    <Field label="영상 주소" wide hint="MP4 주소(R2, Cloudflare Stream, 기관 웹서버 등) 권장. YouTube는 이용약관상 재생 제어(건너뛰기, 배속 차단) 불가, 실제 재생 구간만 진도 인정">
      <input name="source" required maxlength={500} value={x.source ?? ''} placeholder="https://" data-duration-source />
    </Field>
    <Field label="재생 시간" hint="분:초 형식. 영상 파일은 자동 확인 가능">
      <input name="duration" required maxlength={9} value={x.duration_sec ? formatDuration(x.duration_sec) : ''} placeholder="45:00" data-duration-target />
    </Field>
    <Field label="훈련일" hint="출석으로 인정할 날">
      <input type="date" name="train_date" required value={x.train_date ?? todayKST()} />
    </Field>
    <Field label="인정 시작일">
      <input type="date" name="open_at" required value={x.open_at ?? todayKST()} />
    </Field>
    <Field label="인정 종료일">
      <input type="date" name="close_at" required value={x.close_at ?? todayKST()} />
    </Field>
    <Field label="지각 인정 종료일" hint="비우면 지각 인정 없음">
      <input type="date" name="late_until" value={x.late_until ?? ''} />
    </Field>
    <Field label="기준 진도율 (%)">
      <input type="number" name="required_pct" min={50} max={100} required value={String(x.required_pct ?? 90)} />
    </Field>
    <Field label="최대 인정 배속">
      <Select name="max_rate" options={[['1', '1배속 (배속 미인정)'], ['1.25', '1.25배속까지'], ['1.5', '1.5배속까지'], ['2', '2배속까지']]} value={String(x.max_rate ?? 1)} />
    </Field>
    <label class="check field">
      <input type="checkbox" name="count_hidden" value="1" checked={!!x.count_hidden} /> 다른 창 사용 중 진도 인정
    </label>
    <Field label="강의 설명" wide>
      <textarea name="description" rows={2} maxlength={2000}>
        {x.description ?? ''}
      </textarea>
    </Field>
    <div class="form-actions wide">
      <button class="btn">저장</button>
      <button type="button" class="btn ghost" data-duration-detect>
        재생 시간 자동 확인
      </button>
    </div>
  </form>
);

async function readLecture(c: Ctx) {
  const f = await c.req.parseBody();
  const course = await getCourse(c, str(f.course_id, 10));
  const type = f.source_type === 'youtube' ? 'youtube' : 'file';
  const source = str(f.source, 500);
  const duration = parseDuration(str(f.duration, 9));
  const dates = ['train_date', 'open_at', 'close_at'].map((k) => str(f[k], 10));
  const late = str(f.late_until, 10);
  const okSource = type === 'youtube' ? !!youtubeId(source) : /^https:\/\/[^\s"'<>]+$/i.test(source) || /^\/assets\/[\w./-]+$/.test(source);
  if (!course || !str(f.title, 120) || !okSource || duration < 30 || duration > 6 * 3600 || !dates.every(isDate) || dates[1] > dates[2] || (late && (!isDate(late) || late < dates[2])))
    return null;
  return {
    course,
    title: str(f.title, 120),
    source_type: type,
    source: type === 'youtube' ? youtubeId(source) : source,
    duration_sec: duration,
    train_date: dates[0],
    open_at: dates[1],
    close_at: dates[2],
    late_until: late || null,
    required_pct: Math.min(Math.max(Math.round(Number(f.required_pct) || 90), 50), 100),
    max_rate: [1, 1.25, 1.5, 2].includes(Number(f.max_rate)) ? Number(f.max_rate) : 1,
    count_hidden: f.count_hidden === '1' ? 1 : 0,
    description: str(f.description, 2000) || null,
  };
}

admin.get('/lectures', need('attendance.write', 'lectures'), async (c) => {
  const { courses, course } = await resolveCourse(c);
  if (!course)
    return c.html(
      <Shell c={c} title="영상 강의 출결">
        <Empty />
      </Shell>,
    );
  const [{ results }, trainees] = await Promise.all([
    c.env.DB.prepare(
      `SELECT l.*, (SELECT COUNT(*) FROM lecture_progress p JOIN trainees t ON t.id = p.trainee_id WHERE p.lecture_id = l.id AND p.completed_at IS NOT NULL AND t.status = '수강중') AS done,
              (SELECT COUNT(*) FROM lecture_progress p WHERE p.lecture_id = l.id AND p.pct > 0) AS started
         FROM lectures l WHERE l.course_id = ? AND l.tenant_id = ? ORDER BY l.train_date DESC, l.sort, l.id`,
    )
      .bind(course.id, tid(c))
      .all<Lecture & { done: number; started: number }>(),
    traineesOf(c, course.id),
  ]);
  const active = trainees.filter((t) => t.status === '수강중').length;
  const today = todayKST();
  const ended = [...new Set(results.filter((l) => l.active && today > (l.late_until ?? l.close_at)).map((l) => l.train_date))];
  const doneAll = results.reduce((n, l) => n + l.done, 0);
  return c.html(
    <Shell c={c} title="영상 강의 출결" sub="기관 내부 출결 인정 (HRD-Net 원격훈련 진도 보고와 별개)">
      <CourseSelect courses={courses} course={course} action="/admin/lectures" />
      <div class="stats">
        <Stat label="등록 강의" value={`${results.length}건`} />
        <Stat label={`수강 중 ${terms(c).trainee}`} value={`${active}명`} />
        <Stat label="평균 이수율" value={results.length && active ? `${Math.round((doneAll * 100) / (results.length * active))}%` : '-'} />
        <Stat label="인정 기간 종료" value={`${ended.length}일`} note="미이수자 결석 처리 대상 일자" />
      </div>
      <Card title="강의 목록">
        {results.length === 0 ? (
          <Empty>등록된 영상 강의 없음</Empty>
        ) : (
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>훈련일</th>
                  <th>강의</th>
                  <th>재생 시간</th>
                  <th>인정 기간</th>
                  <th>기준</th>
                  <th>이수</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {results.map((l) => (
                  <tr class={l.active ? '' : 'muted-row'}>
                    <td class="nowrap">{dateLabel(l.train_date)}</td>
                    <td>
                      <a href={`/admin/lectures/${l.id}`}>{l.title}</a>
                      <div class="muted small">{l.source_type === 'youtube' ? 'YouTube' : '영상 파일'}</div>
                    </td>
                    <td class="nowrap">{formatDuration(l.duration_sec)}</td>
                    <td class="nowrap">
                      {dateLabel(l.open_at)} ~ {dateLabel(l.close_at)}
                      {l.late_until ? <div class="muted small">지각 {dateLabel(l.late_until)}까지</div> : null}
                    </td>
                    <td class="nowrap">
                      {l.required_pct}%{l.max_rate > 1 ? `, ${l.max_rate}배속` : ''}
                    </td>
                    <td class="nowrap">
                      {l.done} / {active}명
                    </td>
                    <td class="nowrap">
                      <a href={`/admin/lectures/${l.id}`}>현황</a> <a href={`/admin/lectures/${l.id}/edit`}>수정</a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {ended.length ? (
          <div class="form-actions">
            <Confirm
              action="/admin/lectures/absent"
              label={`인정 기간 종료 ${ended.length}일 미이수자 결석 처리`}
              message="인정 기간(지각 인정 포함)이 끝난 훈련일에 영상 강의를 모두 이수하지 않았고 출결 기록이 없는 수강생을 결석으로 기록함."
              fields={{ course_id: course.id }}
            />
          </div>
        ) : null}
      </Card>
      <Card title="강의 등록">
        <LectureForm action="/admin/lectures" courseId={course.id} />
        <p class="hint">
          기준 진도율 이상 시청 시 이수. 같은 훈련일의 강의를 모두 이수하면 그날 출석(지각 기간에는 지각)으로 기록. 직접 입력한 출결 기록은 변경하지 않음. 원격훈련 과정의 HRD-Net, EMON 진도 보고를 대신하지 않음.
        </p>
      </Card>
      <script src="/assets/lecture-admin.js?v=1" defer></script>
    </Shell>,
  );
});

admin.post('/lectures', need('attendance.write', 'lectures'), async (c) => {
  const x = await readLecture(c);
  if (!x) return go(c, '/admin/lectures', 'e:invalid');
  await c.env.DB.prepare(
    `INSERT INTO lectures (tenant_id, course_id, title, source_type, source, duration_sec, train_date, open_at, close_at, late_until, required_pct, max_rate, count_hidden, description)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(tid(c), x.course.id, x.title, x.source_type, x.source, x.duration_sec, x.train_date, x.open_at, x.close_at, x.late_until, x.required_pct, x.max_rate, x.count_hidden, x.description)
    .run();
  await audit(c, 'lecture.create', x.title);
  return go(c, `/admin/lectures?course=${x.course.id}`, 'created');
});

admin.get('/lectures/:id{[0-9]+}/edit', need('attendance.write', 'lectures'), async (c) => {
  const l = await lectureOf(c, (c.req.param('id') ?? ''));
  if (!l) return c.notFound();
  return c.html(
    <Shell c={c} title={`${l.title} 수정`}>
      <Card>
        <LectureForm action={`/admin/lectures/${l.id}`} courseId={l.course_id} x={l} />
      </Card>
      <Card title="공개 중지 및 삭제">
        <div class="row-actions">
          <Confirm action={`/admin/lectures/${l.id}/toggle`} label={l.active ? '공개 중지' : '다시 공개'} message={l.active ? '수강생 화면에서 숨김. 진도 기록은 유지됨.' : '수강생 화면에 다시 표시함.'} />
          <Confirm action={`/admin/lectures/${l.id}/delete`} label="삭제" tone="danger" message="강의와 진도, 시청 기록을 모두 삭제함. 이미 기록된 출결은 유지됨." />
        </div>
      </Card>
      <script src="/assets/lecture-admin.js?v=1" defer></script>
    </Shell>,
  );
});

admin.post('/lectures/:id{[0-9]+}', need('attendance.write', 'lectures'), async (c) => {
  const l = await lectureOf(c, (c.req.param('id') ?? ''));
  const x = await readLecture(c);
  if (!l || !x) return go(c, `/admin/lectures/${(c.req.param('id') ?? '')}/edit`, 'e:invalid');
  await c.env.DB.prepare(
    `UPDATE lectures SET title = ?, source_type = ?, source = ?, duration_sec = ?, train_date = ?, open_at = ?, close_at = ?, late_until = ?, required_pct = ?, max_rate = ?, count_hidden = ?, description = ? WHERE id = ?`,
  )
    .bind(x.title, x.source_type, x.source, x.duration_sec, x.train_date, x.open_at, x.close_at, x.late_until, x.required_pct, x.max_rate, x.count_hidden, x.description, l.id)
    .run();
  await audit(c, 'lecture.update', x.title);
  return go(c, `/admin/lectures/${l.id}`, 'saved');
});

admin.post('/lectures/:id{[0-9]+}/toggle', need('attendance.write', 'lectures'), async (c) => {
  const l = await lectureOf(c, (c.req.param('id') ?? ''));
  if (!l) return c.notFound();
  await c.env.DB.prepare('UPDATE lectures SET active = ? WHERE id = ?').bind(l.active ? 0 : 1, l.id).run();
  await audit(c, l.active ? 'lecture.hide' : 'lecture.show', l.title);
  return go(c, `/admin/lectures?course=${l.course_id}`, 'saved');
});

admin.post('/lectures/:id{[0-9]+}/delete', need('attendance.write', 'lectures'), async (c) => {
  const l = await lectureOf(c, (c.req.param('id') ?? ''));
  if (!l) return c.notFound();
  const db = c.env.DB;
  await db.batch([
    db.prepare('DELETE FROM lecture_logs WHERE lecture_id = ?').bind(l.id),
    db.prepare('DELETE FROM lecture_progress WHERE lecture_id = ?').bind(l.id),
    db.prepare('DELETE FROM lectures WHERE id = ?').bind(l.id),
  ]);
  await audit(c, 'lecture.delete', l.title);
  return go(c, `/admin/lectures?course=${l.course_id}`, 'deleted');
});

admin.post('/lectures/absent', need('attendance.write', 'lectures'), async (c) => {
  const f = await c.req.parseBody();
  const course = await getCourse(c, str(f.course_id, 10));
  if (!course) return go(c, '/admin/lectures', 'e:invalid');
  const today = todayKST();
  const db = c.env.DB;
  const { results: days } = await db
    .prepare('SELECT train_date, MAX(COALESCE(late_until, close_at)) AS last FROM lectures WHERE course_id = ? AND active = 1 GROUP BY train_date')
    .bind(course.id)
    .all<{ train_date: string; last: string }>();
  const trainees = (await traineesOf(c, course.id)).filter((t) => t.status === '수강중');
  const stmts = [];
  for (const d of days.filter((x) => today > x.last)) {
    const { results: done } = await db
      .prepare(
        `SELECT p.trainee_id FROM lecture_progress p JOIN lectures l ON l.id = p.lecture_id
          WHERE l.course_id = ? AND l.train_date = ? AND l.active = 1 AND p.completed_at IS NOT NULL
          GROUP BY p.trainee_id HAVING COUNT(*) = (SELECT COUNT(*) FROM lectures WHERE course_id = ? AND train_date = ? AND active = 1)`,
      )
      .bind(course.id, d.train_date, course.id, d.train_date)
      .all<{ trainee_id: number }>();
    const ok = new Set(done.map((x) => x.trainee_id));
    for (const t of trainees)
      if (!ok.has(t.id) && (!t.dropped_at || t.dropped_at >= d.train_date))
        stmts.push(
          db
            .prepare("INSERT INTO attendance (course_id, trainee_id, date, status, note, source) VALUES (?, ?, ?, '결석', '영상 강의 미이수', 'video') ON CONFLICT(trainee_id, date) DO NOTHING")
            .bind(course.id, t.id, d.train_date),
        );
  }
  if (stmts.length) await db.batch(stmts);
  await audit(c, 'lecture.absent', `${course.name} ${course.cohort}`, `${stmts.length}건 검토`);
  return go(c, `/admin/lectures?course=${course.id}`, 'applied', { n: stmts.length });
});

admin.get('/lectures/:id{[0-9]+}', need('attendance.write', 'lectures'), async (c) => {
  const l = await lectureOf(c, (c.req.param('id') ?? ''));
  if (!l) return c.notFound();
  const course = (await getCourse(c, l.course_id))!;
  const trainees = await traineesOf(c, course.id);
  const { results } = await c.env.DB.prepare('SELECT * FROM lecture_progress WHERE lecture_id = ?').bind(l.id).all<Progress>();
  const byT = new Map(results.map((p) => [p.trainee_id, p]));
  const att = await c.env.DB.prepare('SELECT trainee_id, status, source FROM attendance WHERE course_id = ? AND date = ?').bind(course.id, l.train_date).all<{ trainee_id: number; status: string; source: string }>();
  const attBy = new Map(att.results.map((a) => [a.trainee_id, a]));
  const done = results.filter((p) => p.completed_at).length;
  return c.html(
    <Shell
      c={c}
      title={l.title}
      sub={`${course.name} ${course.cohort}, ${dateLabel(l.train_date)} 훈련일`}
      actions={
        <>
          <a class="btn ghost" href={`/admin/lectures/${l.id}.csv`}>
            진도 현황 내려받기
          </a>
          <a class="btn ghost" href={`/admin/lectures/${l.id}/logs.csv`}>
            시청 기록 내려받기
          </a>
          <a class="btn ghost" href={`/admin/lectures/${l.id}/edit`}>
            수정
          </a>
        </>
      }
    >
      <div class="stats">
        <Stat label="재생 시간" value={formatDuration(l.duration_sec)} />
        <Stat label="인정 기간" value={`${dateLabel(l.open_at)} ~ ${dateLabel(l.close_at)}`} note={l.late_until ? `지각 ${dateLabel(l.late_until)}까지` : '지각 인정 없음'} />
        <Stat label="기준" value={`${l.required_pct}%`} note={l.max_rate > 1 ? `${l.max_rate}배속까지 인정` : '배속 미인정'} />
        <Stat label="이수" value={`${done}명`} note={`대상 ${trainees.filter((t) => t.status === '수강중').length}명`} />
      </div>
      <Card title="수강생별 진도">
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>성명</th>
                <th>상태</th>
                <th>진도율</th>
                <th>시청 시간</th>
                <th>이수</th>
                <th>훈련일 출결</th>
                <th>최근 재생</th>
                <th>접속 IP</th>
              </tr>
            </thead>
            <tbody>
              {trainees.map((t) => {
                const p = byT.get(t.id);
                const a = attBy.get(t.id);
                return (
                  <tr class={t.status === '수강중' ? '' : 'muted-row'}>
                    <td>
                      <a href={`/admin/trainees/${t.id}`}>{t.name}</a>
                    </td>
                    <td>{t.status}</td>
                    <td>
                      <Meter value={p?.pct ?? 0} warn={l.required_pct} />
                    </td>
                    <td class="nowrap">{p ? formatDuration(p.watched_sec) : '-'}</td>
                    <td>{p?.completed_at ? <span class={`tag ${p.completed_status === '지각' ? 'y' : 'g'}`}>{p.completed_status === '지각' ? '지각 이수' : '이수'}</span> : <span class="tag n">미이수</span>}</td>
                    <td class="nowrap">
                      {a ? (
                        <>
                          {a.status} <span class="muted small">{a.source === 'video' ? '영상' : '직접 입력 등'}</span>
                        </>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td class="nowrap small">{p?.last_beat_at ? kst(p.last_beat_at) : '-'}</td>
                    <td class="small">{p?.ip ?? ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p class="hint">시청 기록에는 15초 단위 재생 구간, 배속, 창 이탈 여부, 인정 시간, 접속 IP가 남음. 출결 이의 제기 시 증빙 자료로 활용</p>
      </Card>
    </Shell>,
  );
});

admin.get('/lectures/:id{[0-9]+\\.csv}', need('attendance.write', 'lectures'), async (c) => {
  const l = await lectureOf(c, (c.req.param('id') ?? '').replace('.csv', ''));
  if (!l) return c.notFound();
  const trainees = await traineesOf(c, l.course_id);
  const { results } = await c.env.DB.prepare('SELECT * FROM lecture_progress WHERE lecture_id = ?').bind(l.id).all<Progress>();
  const byT = new Map(results.map((p) => [p.trainee_id, p]));
  await audit(c, 'export.lecture', l.title);
  return csvResponse(
    c,
    `영상강의_진도_${l.train_date}_${l.title}.csv`,
    toCsv(
      ['성명', '수강 상태', '진도율(%)', '시청 시간(초)', '이수', '이수 구분', '이수 시각', '최근 재생', '접속 IP'],
      trainees.map((t) => {
        const p = byT.get(t.id);
        return [t.name, t.status, p?.pct ?? 0, p?.watched_sec ?? 0, p?.completed_at ? 'Y' : 'N', p?.completed_status ?? '', p?.completed_at ?? '', p?.last_beat_at ? kst(p.last_beat_at) : '', p?.ip ?? ''];
      }),
    ),
  );
});

admin.get('/lectures/:id{[0-9]+}/logs.csv', need('attendance.write', 'lectures'), async (c) => {
  const l = await lectureOf(c, (c.req.param('id') ?? ''));
  if (!l) return c.notFound();
  const { results } = await c.env.DB.prepare(
    `SELECT g.*, t.name FROM lecture_logs g JOIN trainees t ON t.id = g.trainee_id WHERE g.lecture_id = ? ORDER BY t.name, g.at`,
  )
    .bind(l.id)
    .all<{ name: string; at: number; from_sec: number; to_sec: number; credited: number; rate: number | null; hidden: number; note: string | null; ip: string | null; ua: string | null }>();
  const NOTE: Record<string, string> = { start: '재생 시작', rate: '배속 초과', hidden: '창 이탈', range: '구간 오류', clipped: '실제 시간 초과분 제외', window: '인정 기간 외', daily: '1일 8시간 초과분 제외' };
  await audit(c, 'export.lecture.logs', l.title);
  return csvResponse(
    c,
    `영상강의_시청기록_${l.train_date}_${l.title}.csv`,
    toCsv(
      ['성명', '시각', '시작(초)', '종료(초)', '인정(초)', '배속', '창 이탈', '비고', '접속 IP', '브라우저'],
      results.map((g) => [g.name, kst(g.at), g.from_sec, g.to_sec, g.credited, g.rate ?? '', g.hidden ? 'Y' : '', g.note ? (NOTE[g.note] ?? g.note) : '', g.ip ?? '', g.ua ?? '']),
    ),
  );
});

export default defineModule({
  key: 'lectures',
  label: '영상 강의 출결',
  desc: '영상 강의 시청 진도 기준 기관 내부 출석 인정 (배속, 건너뛰기, 창 이탈, 중복 재생 통제)',
  requires: ['attendance'],
  tables: TABLES,
  tableNames: ['lectures', 'lecture_progress', 'lecture_logs'],
  menu: [{ section: '출결 및 수당', href: '/admin/lectures', label: '영상 강의 출결', perm: 'attendance.write', order: 25 }],
  admin,
  portal,
});

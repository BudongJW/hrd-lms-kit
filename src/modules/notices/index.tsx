/** Notices for the institution or a course */
import { Hono } from 'hono';
import { WEEKDAY_LABEL } from '../../config';
import { audit, getCourse, go, listCourses, mod, need, resolveCourse, scheduleOf, terms, tid, today } from '../../lib/ctx';
import { weekday } from '../../lib/rules';
import { dateLabel, isDate, str } from '../../lib/util';
import type { AppEnv } from '../../types';
import { Card, Confirm, CourseSelect, Empty, Field, Select, Shell, Stat } from '../../views/ui';
import { defineModule } from '../types';
import { courseOptions, csvResponse, readUpload, safeBack } from '../../lib/http';
import { ipAllowed, me } from '../../lib/portal';
import { postNotice } from '../discord';

const admin = new Hono<AppEnv>();

/* ---------- Notices ---------- */

admin.get('/notices', need('notice.write', 'notices'), async (c) => {
  const courses = await listCourses(c);
  const { results } = await c.env.DB.prepare(
    'SELECT n.*, c.name AS course_name, c.cohort FROM notices n LEFT JOIN courses c ON c.id = n.course_id WHERE n.tenant_id = ? ORDER BY n.pinned DESC, n.created_at DESC LIMIT 200',
  )
    .bind(tid(c))
    .all<{ id: number; title: string; body: string; pinned: number; author: string | null; created_at: string; course_name: string | null; cohort: string | null }>();
  return c.html(
    <Shell c={c} title="공지사항" sub={`${terms(c).trainee} 포털에 표시됨`}>
      <Card title="공지 등록">
        <form method="post" action="/admin/notices" class="form-grid compact">
          <Field label="대상">
            <Select name="course_id" options={[['', '기관 전체'], ...courses.map((x) => [x.id, `${x.name} ${x.cohort}`] as [number, string])]} />
          </Field>
          <label class="check field">
            <input type="checkbox" name="pinned" value="1" /> 상단 고정
          </label>
          {mod(c, 'discord') ? (
            <label class="check field">
              <input type="checkbox" name="discord" value="1" /> 디스코드에도 게시
            </label>
          ) : null}
          <Field label="제목" wide>
            <input name="title" required maxlength={100} />
          </Field>
          <Field label="내용" wide>
            <textarea name="body" rows={4} required maxlength={5000}></textarea>
          </Field>
          <div class="form-actions wide">
            <button class="btn">등록</button>
          </div>
        </form>
      </Card>
      <Card title="공지 목록">
        {results.length === 0 ? (
          <Empty />
        ) : (
          <ul class="timeline">
            {results.map((n) => (
              <li>
                <div class="tl-head">
                  {n.pinned ? <span class="tag b">고정</span> : null} <strong>{n.title}</strong>{' '}
                  <span class="muted small">
                    {n.course_name ? `${n.course_name} ${n.cohort}` : '기관 전체'} | {n.author} | {dateLabel(n.created_at)}
                  </span>
                  <Confirm action={`/admin/notices/${n.id}/delete`} label="삭제" message="공지를 삭제함." />
                </div>
                <div class="pre">{n.body}</div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </Shell>,
  );
});

admin.post('/notices', need('notice.write', 'notices'), async (c) => {
  const f = await c.req.parseBody();
  const title = str(f.title, 100);
  const body = str(f.body, 5000);
  if (!title || !body) return go(c, '/admin/notices', 'e:invalid');
  const course = f.course_id ? await getCourse(c, str(f.course_id, 10)) : null;
  await c.env.DB.prepare('INSERT INTO notices (tenant_id, course_id, title, body, pinned, author) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(tid(c), course?.id ?? null, title, body, f.pinned === '1' ? 1 : 0, c.get('user')!.name)
    .run();
  await audit(c, 'notice.create', title);
  if (f.discord === '1') {
    const err = await postNotice(c, { title, body, courseId: course?.id ?? null });
    if (err) return go(c, '/admin/notices', 'e:discord');
  }
  return go(c, '/admin/notices', 'created');
});

admin.post('/notices/:id/delete', need('notice.write', 'notices'), async (c) => {
  await c.env.DB.prepare('DELETE FROM notices WHERE id = ? AND tenant_id = ?').bind(Number(c.req.param('id')), tid(c)).run();
  await audit(c, 'notice.delete', `id:${c.req.param('id')}`);
  return go(c, '/admin/notices', 'deleted');
});

export default defineModule({
  key: 'notices',
  label: '공지사항',
  desc: '기관 및 과정별 공지',
  tableNames: ['notices'],
  tables: [
    `CREATE TABLE IF NOT EXISTS notices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    course_id INTEGER,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    pinned INTEGER NOT NULL DEFAULT 0,
    author TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  ],
  menu: [
    { section: '기록', href: '/admin/notices', label: '공지사항', perm: 'notice.write', order: 10 },
  ],
  admin,
});

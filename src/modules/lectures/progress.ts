/**
 * Viewing progress for video lectures (pure functions, no I/O)
 *
 * Progress is a per-second bitmap of the lecture, stored base64. A heartbeat claims that the
 * range [from, to) was played. The server credits only what real elapsed time allows, so a
 * client cannot report an hour of viewing in one minute, and skipped parts never count.
 */

export interface LectureRules {
  duration: number; // seconds
  maxRate: number; // highest playback rate that still earns credit (1 means normal speed only)
  countHidden: boolean; // whether time with the tab hidden earns credit
}

export interface Beat {
  ranges: [number, number][]; // played ranges since the last accepted beat, in seconds
  rate: number; // highest playback rate seen in the interval
  hidden: boolean; // tab hidden at any point in the interval
}

export interface BeatResult {
  credit: [number, number][]; // ranges that earn credit
  seconds: number; // total credited seconds
  reason: '' | 'rate' | 'hidden' | 'range' | 'clipped' | 'daily';
}

/** Most ranges accepted in one beat (each seek starts a new range) */
export const MAX_RANGES = 50;

/** Seconds of slack for timer jitter and network delay */
export const TOLERANCE = 3;
/** Longest gap between beats that still counts (the player sends one every 15 s); longer pauses bank nothing */
export const MAX_GAP = 45;
/** Viewing credited per trainee per day (사업주 직업능력개발훈련 지원규정 제11조, 국민내일배움카드 운영규정 제19조: 1일 8시간) */
export const DAILY_CAP = 8 * 3600;

/** Cuts credited ranges so their total does not exceed max seconds */
export function capRanges(credit: [number, number][], max: number): [number, number][] {
  const out: [number, number][] = [];
  let left = Math.max(0, max);
  for (const [a, b] of credit) {
    if (left <= 0) break;
    const take = Math.min(b - a, left);
    out.push([a, a + take]);
    left -= take;
  }
  return out;
}

/**
 * Credits played ranges within a real-time budget: elapsed wall time since the last accepted beat
 * times the allowed rate, plus a small tolerance. Ranges beyond the budget are cut.
 */
export function checkBeat(rules: LectureRules, beat: Beat, elapsed: number): BeatResult {
  const ranges = (Array.isArray(beat.ranges) ? beat.ranges : [])
    .slice(0, MAX_RANGES)
    .map(([a, b]) => [Math.max(0, Math.floor(Number(a) || 0)), Math.min(rules.duration, Math.floor(Number(b) || 0))] as [number, number])
    .filter(([a, b]) => b > a);
  if (!ranges.length) return { credit: [], seconds: 0, reason: 'range' };
  if (beat.rate > rules.maxRate + 0.01) return { credit: [], seconds: 0, reason: 'rate' };
  if (beat.hidden && !rules.countHidden) return { credit: [], seconds: 0, reason: 'hidden' };
  let budget = Math.max(0, Math.min(elapsed, MAX_GAP)) * Math.max(1, rules.maxRate) + TOLERANCE;
  const credit: [number, number][] = [];
  let seconds = 0;
  let clipped = false;
  for (const [a, b] of ranges) {
    const take = Math.min(b - a, Math.floor(budget));
    if (take < b - a) clipped = true;
    if (take <= 0) break;
    credit.push([a, a + take]);
    seconds += take;
    budget -= take;
  }
  return { credit, seconds, reason: clipped ? 'clipped' : '' };
}

export function emptyBitmap(duration: number): Uint8Array {
  return new Uint8Array(Math.ceil(Math.max(duration, 1) / 8));
}

export function decodeBitmap(b64: string | null | undefined, duration: number): Uint8Array {
  const out = emptyBitmap(duration);
  if (!b64) return out;
  try {
    const bin = atob(b64);
    for (let i = 0; i < Math.min(bin.length, out.length); i++) out[i] = bin.charCodeAt(i);
  } catch {
    // a damaged value starts over
  }
  return out;
}

export function encodeBitmap(bits: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bits.length; i++) s += String.fromCharCode(bits[i]);
  return btoa(s);
}

export function markRange(bits: Uint8Array, from: number, to: number): void {
  for (let s = Math.max(0, from); s < to && s >> 3 < bits.length; s++) bits[s >> 3] |= 1 << (s & 7);
}

export function countSeconds(bits: Uint8Array, duration: number): number {
  let n = 0;
  for (let s = 0; s < duration; s++) if (bits[s >> 3] & (1 << (s & 7))) n++;
  return n;
}

/** Furthest second reached; the player lets the viewer seek up to here but not beyond */
export function furthest(bits: Uint8Array, duration: number): number {
  for (let s = duration - 1; s >= 0; s--) if (bits[s >> 3] & (1 << (s & 7))) return s + 1;
  return 0;
}

export function percent(watched: number, duration: number): number {
  return duration > 0 ? Math.min(100, Math.floor((watched * 100) / duration)) : 0;
}

/** Attendance status earned by finishing on `day`: 출석 inside the window, 지각 in the late window, none after */
export function earnedStatus(day: string, openAt: string, closeAt: string, lateUntil: string | null): '출석' | '지각' | null {
  if (day < openAt) return null;
  if (day <= closeAt) return '출석';
  if (lateUntil && day <= lateUntil) return '지각';
  return null;
}

/** Parses 45, 45:30, 1:05:00 into seconds */
export function parseDuration(s: string): number {
  const parts = s.trim().split(':').map((p) => Number(p));
  if (!parts.length || parts.some((p) => !Number.isFinite(p) || p < 0)) return 0;
  return Math.round(parts.reduce((acc, p) => acc * 60 + p, 0) * (parts.length === 1 ? 60 : 1));
}

export function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0');
  return h ? `${h}:${mm}:${String(s).padStart(2, '0')}` : `${mm}:${String(s).padStart(2, '0')}`;
}

/** YouTube id from a URL or a bare id */
export function youtubeId(input: string): string {
  const s = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  const m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/.exec(s);
  return m ? m[1] : '';
}

/** Shared utilities: Korean time, formatting, masking, CSV */

const KST = 9 * 3600 * 1000;

export function nowKST(): Date {
  return new Date(Date.now() + KST);
}

/** Today (KST, YYYY-MM-DD) */
export function todayKST(): string {
  return nowKST().toISOString().slice(0, 10);
}

/** Current time (KST, HH:MM) */
export function timeKST(): string {
  return nowKST().toISOString().slice(11, 16);
}

/** Timestamp string for the DB (KST) */
export function stampKST(): string {
  return nowKST().toISOString().slice(0, 19).replace('T', ' ');
}

export function won(n: number): string {
  return `${Math.round(n).toLocaleString('ko-KR')}원`;
}

export function num(n: number): string {
  return Math.round(n).toLocaleString('ko-KR');
}

export function pct(n: number): string {
  return `${n.toFixed(1)}%`;
}

export function dateLabel(s: string | null | undefined): string {
  if (!s) return '';
  const [y, m, d] = s.slice(0, 10).split('-');
  return `${y}. ${Number(m)}. ${Number(d)}.`;
}

export function periodLabel(a: string, b: string): string {
  return `${dateLabel(a)} ~ ${dateLabel(b)}`;
}

/** Mask phone: 010-1234-5678 -> 010-****-5678 */
export function maskPhone(p: string | null | undefined): string {
  if (!p) return '';
  const d = p.replace(/\D/g, '');
  if (d.length < 8) return '****';
  return `${d.slice(0, 3)}-****-${d.slice(-4)}`;
}

/** Mask birth date: 1995-03-12 -> 1995-**-** */
export function maskBirth(b: string | null | undefined): string {
  if (!b) return '';
  return `${b.slice(0, 4)}-**-**`;
}

/** Mask email: hong@example.com -> ho**@example.com */
export function maskEmail(e: string | null | undefined): string {
  if (!e) return '';
  const [id, host] = e.split('@');
  if (!host) return '****';
  return `${id.slice(0, 2)}**@${host}`;
}

export function isHex(c: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(c);
}

/** WCAG relative luminance of a #rrggbb color */
export function luminance(hex: string): number {
  const ch = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Text color for a background: white or near-black, whichever has more contrast (WCAG 2.x) */
export function inkFor(hex: string): string {
  if (!isHex(hex)) return '#ffffff';
  return contrast(hex, '#ffffff') >= contrast(hex, '#111827') ? '#ffffff' : '#111827';
}

export function safeJson<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

export function str(v: unknown, max = 2000): string {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, max);
}

export function int(v: unknown, fallback = 0): number {
  const n = Number(typeof v === 'string' ? v.replace(/,/g, '') : v);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

export function float(v: unknown, fallback = 0): number {
  const n = Number(typeof v === 'string' ? v.replace(/,/g, '') : v);
  return Number.isFinite(n) ? n : fallback;
}

export function isDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s);
}

export function isTime(s: string): boolean {
  return /^\d{2}:\d{2}$/.test(s);
}

/* ---------- CSV ---------- */

function cell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  // Formula injection guard: prefix strings starting with =, +, -, @
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Excel-compatible CSV (UTF-8 with BOM) */
export function toCsv(header: string[], rows: unknown[][]): string {
  const lines = [header.map(cell).join(','), ...rows.map((r) => r.map(cell).join(','))];
  return '﻿' + lines.join('\r\n');
}

/** CSV parser with quotes and newlines. Tab-separated (copied from Excel) also works */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += ch;
      continue;
    }
    if (ch === '"') q = true;
    else if (ch === sep) {
      row.push(cur.trim());
      cur = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cur.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cur = '';
    } else cur += ch;
  }
  row.push(cur.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

/** Find a column index by candidate header names */
export function findCol(header: string[], names: string[]): number {
  const norm = header.map((h) => h.replace(/\s/g, ''));
  for (const n of names) {
    const i = norm.indexOf(n);
    if (i >= 0) return i;
  }
  for (const n of names) {
    const i = norm.findIndex((h) => h.includes(n));
    if (i >= 0) return i;
  }
  return -1;
}

/** Normalize date formats to YYYY-MM-DD */
export function normDate(s: string): string {
  const t = s.trim().replace(/\s/g, '');
  let m = /^(\d{4})[.\-/년](\d{1,2})[.\-/월](\d{1,2})/.exec(t);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return '';
}

/** Normalize time formats to HH:MM */
export function normTime(s: string): string {
  const t = s.trim();
  const m = /(\d{1,2}):(\d{2})/.exec(t);
  if (m) return `${m[1].padStart(2, '0')}:${m[2]}`;
  const m2 = /^(\d{2})(\d{2})$/.exec(t);
  if (m2) return `${m2[1]}:${m2[2]}`;
  return '';
}

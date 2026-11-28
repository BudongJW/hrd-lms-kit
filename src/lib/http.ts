/** Shared request and response helpers used by several modules */
import type { Course, Ctx } from '../types';

/** CSV download response (UTF-8 with BOM, opens correctly in Excel) */
export function csvResponse(c: Ctx, filename: string, csv: string) {
  c.header('Content-Type', 'text/csv; charset=utf-8');
  c.header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
  c.header('Cache-Control', 'no-store');
  return c.body(csv);
}

/** Text from an uploaded CSV file or a pasted textarea (UTF-8 first, then EUC-KR) */
export async function readUpload(f: Record<string, unknown>): Promise<string> {
  const file = f.file;
  if (file && typeof file === 'object' && 'text' in file && (file as File).size > 0) {
    if ((file as File).size > 2 * 1024 * 1024) return '';
    const buf = await (file as File).arrayBuffer();
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(buf);
    } catch {
      try {
        return new TextDecoder('euc-kr').decode(buf);
      } catch {
        return '';
      }
    }
  }
  return typeof f.text === 'string' ? f.text.slice(0, 2 * 1024 * 1024) : '';
}

/** Allow redirects only to admin paths on this site */
export function safeBack(v: unknown, fallback: string): string {
  return typeof v === 'string' && v.startsWith('/admin/') && !v.startsWith('//') ? v : fallback;
}

/** Options for a course <select> */
export const courseOptions = (courses: Course[]): [number, string][] => courses.map((x) => [x.id, `[${x.status}] ${x.name} ${x.cohort}`]);

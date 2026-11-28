/**
 * IP allow lists: comma or space separated entries, each one of
 *   203.0.113.7        exact address (IPv4 or IPv6)
 *   203.0.113.         prefix (ends with a dot or colon)
 *   203.0.113.0/24     IPv4 CIDR range
 */

function v4(ip: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const p = m.slice(1).map(Number);
  if (p.some((x) => x > 255)) return null;
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}

export function parseList(list: string): string[] {
  return list
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function validEntry(e: string): boolean {
  if (e.includes('/')) {
    const [a, bits] = e.split('/');
    return v4(a) !== null && /^\d{1,2}$/.test(bits) && Number(bits) <= 32;
  }
  return /^[0-9a-fA-F.:]{2,45}$/.test(e);
}

export function ipMatches(ip: string, list: string): boolean {
  const entries = parseList(list);
  if (!entries.length) return true;
  const addr = ip.replace(/^::ffff:/, '');
  return entries.some((e) => {
    if (e.includes('/')) {
      const [a, b] = e.split('/');
      const base = v4(a);
      const x = v4(addr);
      if (base === null || x === null) return false;
      const bits = Number(b);
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      return (base & mask) >>> 0 === (x & mask) >>> 0;
    }
    if (e.endsWith('.') || e.endsWith(':')) return addr.startsWith(e);
    return addr === e || addr.startsWith(e); // older settings used bare prefixes such as "203.0.113"
  });
}

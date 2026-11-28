/**
 * Column sync for existing databases
 *
 * Tables are created with CREATE TABLE IF NOT EXISTS, which never touches a table that already exists. When a
 * later version adds a column to a CREATE statement, an older database (a self-hosted install after an update,
 * or a long-lived Cloudflare database) would lack it and every query using it would fail. These helpers find
 * such columns and build the ALTER TABLE ... ADD COLUMN statements, within what SQLite allows:
 * no PRIMARY KEY or UNIQUE columns, no expression defaults, and NOT NULL only with a constant default.
 * Pure functions (tests in test/columns.test.ts).
 */

export interface TableDef {
  table: string;
  columns: { name: string; def: string }[];
}

/** Splits on commas that are not inside parentheses or quotes */
function splitTop(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let cur = '';
  for (const ch of body) {
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === "'" || ch === '"') quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

export function parseCreate(sql: string): TableDef | null {
  const m = /^\s*CREATE TABLE IF NOT EXISTS\s+([A-Za-z_][\w]*)\s*\(([\s\S]*)\)\s*;?\s*$/i.exec(sql);
  if (!m) return null;
  const columns = splitTop(m[2])
    .filter((p) => !/^(UNIQUE|PRIMARY\s+KEY|FOREIGN\s+KEY|CHECK|CONSTRAINT)\b/i.test(p))
    .map((p) => {
      const [name, ...rest] = p.split(/\s+/);
      return { name: name.replace(/^["`]|["`]$/g, ''), def: rest.join(' ') };
    });
  return { table: m[1], columns };
}

/** Column definition SQLite accepts in ADD COLUMN, or null when the column cannot be added this way */
export function addableDef(def: string): string | null {
  if (/\bPRIMARY\s+KEY\b|\bUNIQUE\b/i.test(def)) return null;
  let d = def;
  // Expression defaults such as (datetime('now')) are not allowed: drop the default, and NOT NULL with it
  if (/\bDEFAULT\s*\(/i.test(d)) d = d.replace(/\s*\bDEFAULT\s*\((?:[^()]|\([^()]*\))*\)/i, '').replace(/\s*\bNOT\s+NULL\b/i, '');
  // NOT NULL needs a constant default for the rows already there
  if (/\bNOT\s+NULL\b/i.test(d) && !/\bDEFAULT\b/i.test(d)) d = d.replace(/\s*\bNOT\s+NULL\b/i, '');
  return d.trim();
}

/**
 * Query listing one table's columns. pragma_table_info is allowed on D1 (sqlite_master is not), and D1 also
 * refuses long UNION chains, so run one of these per table inside a single batch
 */
export function columnQuery(table: string): string {
  if (!/^[A-Za-z_]\w*$/.test(table)) throw new Error(`bad table name ${table}`);
  return `SELECT '${table}' AS tbl, name AS col FROM pragma_table_info('${table}')`;
}

/** Same for several tables in one statement (tests and small sets only) */
export function columnsQuery(tables: string[]): string {
  return tables.map(columnQuery).join(' UNION ALL ');
}

/** ALTER statements for columns present in the CREATE statements but missing from existing tables */
export function missingColumnStatements(defs: TableDef[], existing: { tbl: string; col: string }[]): string[] {
  const have = new Map<string, Set<string>>();
  for (const r of existing) {
    if (!have.has(r.tbl)) have.set(r.tbl, new Set());
    have.get(r.tbl)!.add(r.col.toLowerCase());
  }
  const out: string[] = [];
  for (const d of defs) {
    const cols = have.get(d.table);
    if (!cols) continue; // table did not exist: CREATE just made it complete
    for (const c of d.columns) {
      if (cols.has(c.name.toLowerCase())) continue;
      const def = addableDef(c.def);
      if (def !== null) out.push(`ALTER TABLE ${d.table} ADD COLUMN ${c.name}${def ? ` ${def}` : ''}`);
    }
  }
  return out;
}

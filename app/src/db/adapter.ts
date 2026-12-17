// One tiny DB interface. Tauri (real app) or sql.js (browser dev preview + tests).
export type Row = Record<string, any>;
export interface Stmt { sql: string; params?: any[] }
export interface Adapter {
  select(sql: string, params?: any[]): Promise<Row[]>;
  tx(stmts: Stmt[]): Promise<number>; // returns last insert rowid
  saveBytes(rel: string, bytes: Uint8Array): Promise<{ sha256: string; size: number }>;
  copyInto(src: string, relDir: string): Promise<{ file_name: string; rel_path: string; sha256: string; size: number }>;
  ensureDir(rel: string): Promise<void>;
  open(rel: string): Promise<void>;
  backup(): Promise<string>;
  readonly kind: "tauri" | "memory";
}

let adapter: Adapter | null = null;
export const setAdapter = (a: Adapter) => { adapter = a; };
export const db = (): Adapter => { if (!adapter) throw new Error("DB not ready"); return adapter; };

export const q = (sql: string, params: any[] = []) => db().select(sql, params);
export const q1 = async (sql: string, params: any[] = []) => (await q(sql, params))[0] as Row | undefined;
export const run = (sql: string, params: any[] = []) => db().tx([{ sql, params }]);
export const tx = (stmts: Stmt[]) => db().tx(stmts);

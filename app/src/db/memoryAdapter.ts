import initSqlJs from "sql.js";
import type { Adapter } from "./adapter";

/** In-memory SQLite (sql.js). Used for tests and the browser preview; files are kept in a Map. */
export async function createMemoryAdapter(migrationSql: string, wasmUrl?: string): Promise<Adapter & { files: Map<string, Uint8Array> }> {
  const SQL = await initSqlJs(wasmUrl ? { locateFile: () => wasmUrl } : undefined);
  const d = new SQL.Database();
  // sql.js ships without FTS5; the real app (rusqlite) has it, so drop those two tables here.
  d.exec(migrationSql.replace(/CREATE VIRTUAL TABLE[\s\S]*?\);/g, ""));
  const files = new Map<string, Uint8Array>();
  const sha = async (b: Uint8Array) => {
    const h = await crypto.subtle.digest("SHA-256", b as BufferSource);
    return Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, "0")).join("");
  };
  return {
    kind: "memory",
    files,
    async select(sql, params = []) {
      const st = d.prepare(sql);
      st.bind(params as any);
      const out: any[] = [];
      while (st.step()) out.push(st.getAsObject());
      st.free();
      return out;
    },
    async tx(stmts) {
      let last = 0;
      d.exec("BEGIN");
      try {
        for (const s of stmts) {
          d.run(s.sql, (s.params ?? []) as any);
          last = d.exec("SELECT last_insert_rowid()")[0].values[0][0] as number;
        }
        d.exec("COMMIT");
      } catch (e) { d.exec("ROLLBACK"); throw e; }
      return last;
    },
    async saveBytes(rel, bytes) { files.set(rel, bytes); return { sha256: await sha(bytes), size: bytes.length }; },
    async copyInto(src, relDir) {
      const name = src.split(/[\\/]/).pop() || "file";
      const rel = `${relDir}/${name}`; files.set(rel, new Uint8Array());
      return { file_name: name, rel_path: rel, sha256: "", size: 0 };
    },
    async ensureDir() {},
    async open(rel) { console.info("open", rel); },
    async backup() { return "Backups/memory.db"; },
  };
}

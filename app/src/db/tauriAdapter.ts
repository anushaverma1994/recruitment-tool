import { invoke } from "@tauri-apps/api/core";
import type { Adapter } from "./adapter";

export async function createTauriAdapter(): Promise<Adapter> {
  const root = await invoke<string>("default_root");
  await invoke("init_app", { root });
  return {
    kind: "tauri",
    select: (sql, params = []) => invoke("db_select", { sql, params }),
    tx: (statements) => invoke("db_tx", { statements: statements.map((s) => ({ sql: s.sql, params: s.params ?? [] })) }),
    saveBytes: (rel, bytes) => invoke("fs_save_bytes", { rel, bytes: Array.from(bytes) }),
    copyInto: (src, relDir) => invoke("fs_copy_into", { src, relDir }),
    ensureDir: (rel) => invoke("fs_ensure_dir", { rel }),
    open: (rel) => invoke("fs_open", { rel }),
    backup: () => invoke("fs_backup"),
  };
}

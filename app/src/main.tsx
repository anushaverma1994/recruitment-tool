import { createRoot } from "react-dom/client";
import "./styles.css";
import { setAdapter } from "./db/adapter";
import { App } from "./App";

async function boot() {
  const root = document.getElementById("root")!;
  try {
    if ("__TAURI_INTERNALS__" in window) {
      const { createTauriAdapter } = await import("./db/tauriAdapter");
      setAdapter(await createTauriAdapter());
    } else {
      // Browser preview (npm run dev without Tauri): in-memory database, nothing is saved.
      const [{ createMemoryAdapter }, sql, wasm] = await Promise.all([
        import("./db/memoryAdapter"), import("../src-tauri/migrations/0001_init.sql?raw"), import("sql.js/dist/sql-wasm.wasm?url"),
      ]);
      setAdapter(await createMemoryAdapter(sql.default, wasm.default));
    }
    createRoot(root).render(<App />);
  } catch (e: any) {
    root.innerHTML = `<pre style="padding:24px;color:#b24a3b">Could not start: ${String(e?.message ?? e)}</pre>`;
  }
}
boot();

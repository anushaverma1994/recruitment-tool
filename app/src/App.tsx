import { useEffect, useState } from "react";
import { db, q1 } from "./db/adapter";
import { refreshReminders } from "./db/services";
import { Toaster, useData, refreshAll } from "./components/ui";
import { Dashboard } from "./pages/Dashboard";
import { Clients } from "./pages/Clients";
import { Requisitions } from "./pages/Requisitions";
import { Candidates } from "./pages/Candidates";
import { Pipeline } from "./pages/Pipeline";
import { Submissions } from "./pages/Submissions";
import { Invoices } from "./pages/Invoices";
import { Settings } from "./pages/Settings";

const NAV = [
  ["dash", "Today"], ["clients", "Clients"], ["reqs", "Requisitions"], ["cands", "Talent Pool"], ["pipe", "Pipeline"],
  ["subs", "Submissions"], ["inv", "Invoicing"], ["set", "Settings"],
] as const;
type Page = (typeof NAV)[number][0];

export function App() {
  const [page, setPage] = useState<Page>("dash");
  const [openClient, setOpenClient] = useState<number | null>(null);
  const [badge] = useData(async () => (await q1("SELECT COUNT(*) n FROM reminders WHERE status='open'"))!.n as number);
  useEffect(() => {
    const run = () => refreshReminders().then(refreshAll).catch(console.error);
    run(); const t = setInterval(run, 15 * 60_000); return () => clearInterval(t);
  }, []);
  const go = (p: Page, clientId?: number) => { setPage(p); setOpenClient(clientId ?? null); };
  return <>
    <nav className="side">
      <h1>Recruitment Tool</h1>
      {NAV.map(([k, l]) => <button key={k} className={page === k ? "on" : ""} onClick={() => go(k)}>{l}{k === "dash" && badge ? <span className="badge warn">{badge}</span> : null}</button>)}
      <div className="foot">{db().kind === "tauri" ? "Local database ✓" : "Preview mode: data is not saved"}</div>
    </nav>
    <main>
      {page === "dash" && <Dashboard go={go} />}
      {page === "clients" && <Clients initialId={openClient} />}
      {page === "reqs" && <Requisitions />}
      {page === "cands" && <Candidates />}
      {page === "pipe" && <Pipeline />}
      {page === "subs" && <Submissions />}
      {page === "inv" && <Invoices />}
      {page === "set" && <Settings />}
    </main>
    <Toaster />
  </>;
}

import { q, q1 } from "../db/adapter";
import { openReminders, completeReminder, snoozeReminder, thresholdStatus } from "../db/services";
import { cad, fmtDate } from "../lib/format";
import { hasAnyData, seedSampleData } from "../db/sampleData";
import { Badge, Empty, guard, useData } from "../components/ui";

export function Dashboard({ go }: { go: (p: any) => void }) {
  const [rem] = useData(openReminders);
  const [hasData] = useData(hasAnyData);
  const empty = hasData === false;
  const [th] = useData(() => thresholdStatus());
  const [k] = useData(async () => ({
    reqs: (await q1("SELECT COUNT(*) n FROM requisitions WHERE status='open'"))!.n,
    active: (await q1("SELECT COUNT(*) n FROM applications WHERE status='active'"))!.n,
    waiting: (await q1("SELECT COUNT(*) n FROM submissions WHERE feedback_received_at IS NULL"))!.n,
    unpaid: (await q1("SELECT COALESCE(SUM(total_cents),0) n FROM invoices WHERE status IN ('sent','partially_paid','overdue')"))!.n,
  }));
  const [fc] = useData(async () => q("SELECT client, title, est_fee_cents, best_stage_pct, weighted_fee_cents FROM v_pipeline_forecast WHERE weighted_fee_cents>0 ORDER BY weighted_fee_cents DESC LIMIT 6"));
  const total = (fc ?? []).reduce((a, r) => a + r.weighted_fee_cents, 0);
  return <>
    <h2>Today</h2><div className="sub">{new Date().toLocaleDateString("en-CA", { weekday: "long", month: "long", day: "numeric" })}</div>
    {empty && <div className="card row spread" style={{ marginBottom: 14 }}><span>New here? Load a fictional client (XYZ Cedarbrook Software), a requisition and four sample candidates to explore.</span>
      <button className="btn" onClick={() => guard(async () => { await seedSampleData(); go("pipe"); }, "Sample data loaded")}>Load sample data</button></div>}
    <div className="grid g4">
      <div className="card kpi">{k?.reqs ?? 0}<small>Open requisitions</small></div>
      <div className="card kpi">{k?.active ?? 0}<small>Active candidates</small></div>
      <div className="card kpi">{k?.waiting ?? 0}<small>Awaiting client feedback</small></div>
      <div className="card kpi">{cad(k?.unpaid ?? 0)}<small>Outstanding invoices</small></div>
    </div>
    <div className="grid g2" style={{ marginTop: 16 }}>
      <div className="card"><h3 style={{ marginTop: 0 }}>Needs attention</h3>
        {!rem?.length ? <Empty>Nothing due. Nice and calm.</Empty> : rem.slice(0, 10).map((r) =>
          <div key={r.id} className="row spread" style={{ padding: "6px 0", borderBottom: "1px solid #efebe2" }}>
            <div><Badge kind={r.severity === "urgent" ? "urgent" : r.severity === "warn" ? "warn" : "grey"}>{r.kind.replace("_", " ")}</Badge> {r.title}</div>
            <div className="row"><button className="btn ghost sm" onClick={() => guard(() => snoozeReminder(r.id, 1))}>Snooze 1d</button><button className="btn sm" onClick={() => guard(() => completeReminder(r.id))}>Done</button></div>
          </div>)}
      </div>
      <div className="card"><h3 style={{ marginTop: 0 }}>Small-supplier tracker (rolling 12 months)</h3>
        {th && <><div className="row spread"><span className="kpi" style={{ fontSize: 22 }}>{cad(th.revenue)}</span><span className="muted">of {cad(th.threshold)}</span></div>
          <div className="bar" style={{ margin: "8px 0" }}><i className={th.state === "ok" ? "" : th.state} style={{ width: `${Math.min(100, th.pct)}%` }} /></div>
          <div className="muted">{th.state === "ok" ? `${Math.round(th.pct)}% used. No GST/HST charged yet.` : th.state === "warn" ? "Approaching the threshold. Plan your GST/HST registration." : "Over $30,000. Register for GST/HST within 29 days of the end of the month you crossed."}</div>
          <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => go("set")}>Tax settings</button></>}
        <h3>Weighted forecast <span className="muted" style={{ fontWeight: 400 }}>{cad(total)}</span></h3>
        {fc?.length ? fc.map((r, i) => <div key={i} className="row spread"><span>{r.client}: {r.title}</span><span>{cad(r.weighted_fee_cents)} <span className="muted">({r.best_stage_pct}%)</span></span></div>) : <Empty>Add candidates to a pipeline to see a forecast.</Empty>}
      </div>
    </div>
  </>;
}
export { fmtDate };

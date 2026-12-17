import { q } from "../db/adapter";
import { recordFeedback } from "../db/services";
import { slaState } from "../lib/sla";
import { Badge, Empty, guard, useData } from "../components/ui";
import { useState } from "react";

export function Submissions() {
  const [rows] = useData(() => q(`SELECT s.*, c.first_name||' '||c.last_name candidate, r.title, cl.name client FROM submissions s JOIN applications a ON a.id=s.application_id JOIN candidates c ON c.id=a.candidate_id
    JOIN requisitions r ON r.id=a.requisition_id JOIN clients cl ON cl.id=r.client_id ORDER BY s.feedback_received_at IS NOT NULL, s.submitted_at`));
  const [fb, setFb] = useState<number | null>(null);
  const now = new Date();
  return <>
    <h2>Submissions</h2><div className="sub">Alerts appear on Today 48 hours after a submission with no client feedback, and escalate at 72.</div>
    <div className="card">{!rows?.length ? <Empty>No submissions yet. Drag a candidate to “Client Submitted” on the pipeline.</Empty> :
      <table><thead><tr><th>Candidate</th><th>Role</th><th>Client</th><th>Submitted</th><th>Feedback</th><th></th></tr></thead><tbody>
        {rows.map((s) => { const st = s.feedback_received_at ? "done" : slaState(now, s.feedback_due_at, s.escalate_at);
          return <tr key={s.id}><td><b>{s.candidate}</b> {s.is_blind ? <Badge kind="grey">blind</Badge> : null}</td><td>{s.title}</td><td>{s.client}</td><td>{s.submitted_at.slice(0, 10)}</td>
            <td>{st === "done" ? <Badge kind="ok">{s.feedback_outcome}</Badge> : st === "ok" ? <Badge>waiting</Badge> : <Badge kind={st === "urgent" ? "urgent" : "warn"}>{st === "urgent" ? "72h+ overdue" : "48h+ overdue"}</Badge>}</td>
            <td>{!s.feedback_received_at && (fb === s.id ? <span className="row">{["interview", "hold", "rejected"].map((o) => <button key={o} className="btn sm ghost" onClick={async () => { await guard(() => recordFeedback(s.id, o), "Feedback recorded"); setFb(null); }}>{o}</button>)}</span> : <button className="btn sm" onClick={() => setFb(s.id)}>Got feedback</button>)}</td></tr>; })}
      </tbody></table>}</div></>;
}

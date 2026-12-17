import { useState } from "react";
import { db, q, q1, run } from "../db/adapter";
import { createInvoice, recordPayment, thresholdStatus } from "../db/services";
import { buildInvoiceFile } from "../db/documents";
import { cad, toCents, today } from "../lib/format";
import { lastFourQuarters } from "../lib/tax";
import { Badge, Empty, Field, Modal, download, guard, toast, useData } from "../components/ui";

export function Invoices() {
  const [rows] = useData(() => q(`SELECT i.*, c.name client, COALESCE((SELECT SUM(amount_cents) FROM payments p WHERE p.invoice_id=i.id),0) paid FROM invoices i JOIN clients c ON c.id=i.client_id ORDER BY i.id DESC`));
  const [th] = useData(() => thresholdStatus());
  const [q4] = useData(async () => lastFourQuarters((await q("SELECT issue_date, subtotal_cents FROM invoices WHERE status NOT IN ('draft','void')")) as any, today()));
  const [adding, setAdding] = useState(false);
  const [pay, setPay] = useState<any>(null);
  const open = async (id: number) => { const f = await buildInvoiceFile(id); if (db().kind === "memory") download(f.fileName, f.bytes); else await db().open(f.rel.split("/").slice(0, -1).join("/")); toast(`Saved ${f.fileName}`); };
  return <>
    <div className="row spread"><div><h2>Invoicing</h2><div className="sub">Small supplier mode: no GST/HST is charged. Change this in Settings after you register.</div></div><button className="btn" onClick={() => setAdding(true)}>+ New invoice</button></div>
    {th && <div className="card" style={{ marginBottom: 14 }}><div className="row spread"><b>Rolling 12 months: {cad(th.revenue)} / {cad(th.threshold)}</b><span className="muted">Last 4 quarters: {cad(q4?.total ?? 0)} · best single quarter: {cad(q4?.maxQuarter ?? 0)}</span></div>
      <div className="bar" style={{ marginTop: 8 }}><i className={th.state === "ok" ? "" : th.state} style={{ width: `${Math.min(100, th.pct)}%` }} /></div></div>}
    <div className="card">{!rows?.length ? <Empty>No invoices yet.</Empty> : <table><thead><tr><th>Number</th><th>Client</th><th>Issued</th><th>Due</th><th>Total</th><th>Status</th><th></th></tr></thead><tbody>
      {rows.map((i) => <tr key={i.id}><td><b>{i.number}</b></td><td>{i.client}</td><td>{i.issue_date}</td><td>{i.due_date}</td><td>{cad(i.total_cents)}{i.tax_total_cents ? <span className="muted"> incl. {cad(i.tax_total_cents)} tax</span> : null}</td>
        <td><Badge kind={i.status === "paid" ? "ok" : i.due_date < today() && i.status !== "paid" ? "urgent" : undefined}>{i.status}</Badge></td>
        <td className="row"><button className="btn ghost sm" onClick={() => guard(() => open(i.id))}>Word</button>
          {i.status === "draft" && <button className="btn ghost sm" onClick={() => guard(() => run("UPDATE invoices SET status='sent', sent_at=? WHERE id=?", [new Date().toISOString(), i.id]), "Marked sent")}>Mark sent</button>}
          {i.status !== "paid" && <button className="btn sm" onClick={() => setPay(i)}>Payment</button>}</td></tr>)}</tbody></table>}</div>
    {adding && <NewInvoice onClose={() => setAdding(false)} />}
    {pay && <Modal title={`Payment for ${pay.number}`} onClose={() => setPay(null)}><PayForm inv={pay} onDone={() => setPay(null)} /></Modal>}
  </>;
}
function PayForm({ inv, onDone }: { inv: any; onDone: () => void }) {
  const [amt, setAmt] = useState(String((inv.total_cents - inv.paid) / 100)); const [m, setM] = useState("eft");
  return <><div className="grid g2"><Field label="Amount (CAD)"><input value={amt} onChange={(e) => setAmt(e.target.value)} /></Field><Field label="Method"><select value={m} onChange={(e) => setM(e.target.value)}><option value="eft">EFT</option><option value="e_transfer">Interac e-Transfer</option><option value="cheque">Cheque</option><option value="wire">Wire</option></select></Field></div>
    <button className="btn" style={{ marginTop: 14 }} onClick={async () => { await guard(() => recordPayment(inv.id, toCents(amt)!, m), "Payment recorded"); onDone(); }}>Record</button></>;
}
function NewInvoice({ onClose }: { onClose: () => void }) {
  const [clients] = useData(() => q("SELECT id, name FROM clients ORDER BY name"));
  const [places] = useData(() => q(`SELECT p.id, p.fee_cents, c.first_name||' '||c.last_name cand, r.title, r.client_id FROM placements p JOIN applications a ON a.id=p.application_id JOIN candidates c ON c.id=a.candidate_id JOIN requisitions r ON r.id=a.requisition_id WHERE p.id NOT IN (SELECT placement_id FROM invoices WHERE placement_id IS NOT NULL AND status<>'void')`));
  const [pl, setPl] = useState(0);
  const [f, setF] = useState({ client_id: 0, desc: "", amt: "" });
  const sel = places?.find((p) => p.id === pl);
  const cid = sel?.client_id ?? (f.client_id || clients?.[0]?.id || 0);
  return <Modal title="New invoice" onClose={onClose}>
    <Field label="From a placement (optional)"><select value={pl} onChange={(e) => { const p = places?.find((x) => x.id === +e.target.value); setPl(+e.target.value); if (p) setF({ ...f, desc: `Placement fee: ${p.cand}, ${p.title}`, amt: String(p.fee_cents / 100) }); }}><option value={0}>None</option>{places?.map((p) => <option key={p.id} value={p.id}>{p.cand}: {p.title}</option>)}</select></Field>
    <div className="grid g2" style={{ marginTop: 10 }}><Field label="Client"><select disabled={!!sel} value={cid} onChange={(e) => setF({ ...f, client_id: +e.target.value })}>{clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Amount (CAD, before tax)"><input value={f.amt} onChange={(e) => setF({ ...f, amt: e.target.value })} /></Field>
      <Field label="Description" span={2}><input value={f.desc} onChange={(e) => setF({ ...f, desc: e.target.value })} /></Field></div>
    <button className="btn" style={{ marginTop: 14 }} disabled={!cid || !f.desc || !toCents(f.amt)} onClick={async () => { const id = await guard(() => createInvoice({ client_id: cid, placement_id: pl || null, lines: [{ description: f.desc, qty: 1, unit_cents: toCents(f.amt)! }] }), "Invoice created"); if (id) onClose(); }}>Create</button>
  </Modal>;
}
export { q1 };

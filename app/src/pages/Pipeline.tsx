import { useState } from "react";
import { DndContext, useDraggable, useDroppable, type DragEndEvent, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { q, q1 } from "../db/adapter";
import { estimateFee } from "../lib/fees";
import { createPlacement, moveApplication, rejectApplication } from "../db/services";
import { submitCandidate } from "../db/documents";
import { cad, hoursSince, toCents, today } from "../lib/format";
import { Badge, Empty, Field, Modal, download, guard, toast, useData } from "../components/ui";
import { db } from "../db/adapter";

export function Pipeline() {
  const [reqs] = useData(() => q("SELECT r.id, r.title, r.code, c.name client FROM requisitions r JOIN clients c ON c.id=r.client_id WHERE r.status IN ('open','intake','on_hold') ORDER BY r.id DESC"));
  const [reqId, setReqId] = useState(0);
  const rid = reqId || reqs?.[0]?.id || 0;
  const [stages] = useData(() => q("SELECT * FROM pipeline_stages ORDER BY sort_order"));
  const [cards] = useData(() => q(`SELECT a.id, a.match_score, a.stage_entered_at, ps.key stage, c.first_name, c.last_name, c.code, c.province_code
      FROM applications a JOIN candidates c ON c.id=a.candidate_id JOIN pipeline_stages ps ON ps.id=a.stage_id WHERE a.requisition_id=? AND a.status IN ('active','placed') ORDER BY a.match_score DESC`, [rid]), [rid]);
  const [dlg, setDlg] = useState<{ kind: "submit" | "place" | "reject"; appId: number } | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const onEnd = (e: DragEndEvent) => {
    if (!e.over) return;
    const stage = String(e.over.id), appId = Number(e.active.id);
    const cur = cards?.find((c) => c.id === appId)?.stage;
    if (stage === cur) return;
    if (stage === "client_submitted") setDlg({ kind: "submit", appId });
    else if (stage === "placed") setDlg({ kind: "place", appId });
    else guard(() => moveApplication(appId, stage));
  };
  return <>
    <div className="row spread"><div><h2>Pipeline</h2><div className="sub">Drag candidates between stages. Moving to “Client Submitted” builds the submission document.</div></div>
      <select style={{ width: 300 }} value={rid} onChange={(e) => setReqId(+e.target.value)}>{reqs?.map((r) => <option key={r.id} value={r.id}>{r.title} · {r.client}</option>)}</select></div>
    {!reqs?.length ? <div className="card"><Empty>No open requisitions. Create one (or reopen a filled one) and add candidates to see the board.</Empty></div> :
      <DndContext sensors={sensors} onDragEnd={onEnd}><div className="kanban">
        {stages?.map((s) => <Column key={s.key} id={s.key} label={s.label} count={cards?.filter((c) => c.stage === s.key).length ?? 0}>
          {cards?.filter((c) => c.stage === s.key).map((c) => <Card key={c.id} c={c} onReject={() => setDlg({ kind: "reject", appId: c.id })} />)}</Column>)}
      </div></DndContext>}
    {dlg?.kind === "submit" && <SubmitDlg appId={dlg.appId} onClose={() => setDlg(null)} />}
    {dlg?.kind === "place" && <PlaceDlg appId={dlg.appId} onClose={() => setDlg(null)} />}
    {dlg?.kind === "reject" && <RejectDlg appId={dlg.appId} onClose={() => setDlg(null)} />}
  </>;
}

function Column({ id, label, count, children }: { id: string; label: string; count: number; children: any }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return <div ref={setNodeRef} className={`col ${isOver ? "over" : ""}`}><h4>{label}<span>{count}</span></h4>{children}</div>;
}
function Card({ c, onReject }: { c: any; onReject: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: c.id });
  const days = Math.floor(hoursSince(c.stage_entered_at.replace(" ", "T") + (c.stage_entered_at.endsWith("Z") ? "" : "Z")) / 24);
  return <div ref={setNodeRef} className="kcard" style={{ transform: transform ? `translate(${transform.x}px,${transform.y}px)` : undefined, opacity: isDragging ? 0.6 : 1 }} {...listeners} {...attributes}>
    <b>{c.first_name} {c.last_name}</b>
    <div className="row spread" style={{ marginTop: 4 }}><span className="muted">{c.province_code ?? ""} · {days}d in stage</span>{c.match_score != null && <Badge kind={c.match_score >= 75 ? "ok" : c.match_score >= 50 ? undefined : "warn"}>{c.match_score}</Badge>}</div>
    {c.stage !== "placed" && <button className="btn ghost sm" style={{ marginTop: 6 }} onPointerDown={(e) => e.stopPropagation()} onClick={onReject}>Reject / withdraw</button>}
  </div>;
}

function SubmitDlg({ appId, onClose }: { appId: number; onClose: () => void }) {
  const [blind, setBlind] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return <Modal title="Submit to client" onClose={onClose}>
    <p className="muted">Creates a branded Word summary in the requisition’s Submissions folder and starts the 48/72-hour feedback timers. A Right-to-Represent must be on file.</p>
    <label className="row"><input type="checkbox" style={{ width: "auto" }} checked={blind} onChange={(e) => setBlind(e.target.checked)} /> Blind version (hides name, contact and employer)</label>
    {err && <div className="err">{err}</div>}
    <div className="row" style={{ marginTop: 14 }}><button className="btn" disabled={busy} onClick={async () => {
      setBusy(true); setErr("");
      try { const r = await submitCandidate(appId, blind); toast(`Saved ${r.fileName}`); if (db().kind === "memory") download(r.fileName, r.bytes); else await db().open(r.rel.split("/").slice(0, -1).join("/")); onClose(); (await import("../components/ui")).refreshAll(); }
      catch (e: any) { setErr(e.message ?? String(e)); setBusy(false); }
    }}>Generate and submit</button></div>
  </Modal>;
}
function PlaceDlg({ appId, onClose }: { appId: number; onClose: () => void }) {
  const [f, setF] = useState({ start: today(), base: "", fee: "" });
  const [feeTouched, setFeeTouched] = useState(false);
  const [card] = useData(() => q1(`SELECT fa.* FROM applications a JOIN requisitions r ON r.id=a.requisition_id
      JOIN fee_agreements fa ON fa.id = COALESCE(r.fee_agreement_id, (SELECT id FROM fee_agreements WHERE client_id=r.client_id AND is_default=1)) WHERE a.id=?`, [appId]), [appId]);
  const onBase = (base: string) => {
    const est = feeTouched ? null : estimateFee(card ?? undefined, toCents(base) ?? null);
    setF({ ...f, base, fee: est != null ? (est / 100).toFixed(2) : feeTouched ? f.fee : "" });
  };
  return <Modal title="Record placement" onClose={onClose}>
    <div className="grid g3"><Field label="Start date"><input type="date" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
      <Field label="Base salary (CAD)"><input value={f.base} onChange={(e) => onBase(e.target.value)} /></Field><Field label="Fee (CAD)"><input value={f.fee} onChange={(e) => { setFeeTouched(true); setF({ ...f, fee: e.target.value }); }} /></Field></div>
    <p className="muted">Day 1/30/60/90 check-ins and the guarantee end date are created automatically.</p>
    <button className="btn" disabled={!toCents(f.base) || !toCents(f.fee)} onClick={async () => { await guard(() => createPlacement(appId, { start_date: f.start, base_cents: toCents(f.base)!, fee_cents: toCents(f.fee)! }), `Placed. Fee ${cad(toCents(f.fee))}`); onClose(); }}>Save placement</button>
  </Modal>;
}
function RejectDlg({ appId, onClose }: { appId: number; onClose: () => void }) {
  const [by, setBy] = useState<"client" | "candidate" | "recruiter">("client"); const [why, setWhy] = useState("");
  return <Modal title="Close this application" onClose={onClose}>
    <div className="grid g2"><Field label="Decision by"><select value={by} onChange={(e) => setBy(e.target.value as any)}><option value="client">Client</option><option value="candidate">Candidate withdrew</option><option value="recruiter">Me</option></select></Field>
      <Field label="Reason"><input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="e.g. salary too high" /></Field></div>
    <button className="btn" style={{ marginTop: 14 }} onClick={async () => { await guard(() => rejectApplication(appId, why, by), "Application closed"); onClose(); }}>Close application</button>
  </Modal>;
}

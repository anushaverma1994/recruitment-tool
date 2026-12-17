import { useCallback, useState } from "react";
import { db, q, q1 } from "../db/adapter";
import { createClient, createFeeCard, registerDocument } from "../db/services";
import { cad, safeName, toCents } from "../lib/format";
import { Badge, Empty, Field, Modal, guard, refreshAll, useData, useFileDrop } from "../components/ui";

const PROVS = ["AB","BC","MB","NB","NL","NS","NT","NU","ON","PE","QC","SK","YT"];

export function Clients({ initialId }: { initialId: number | null }) {
  const [sel, setSel] = useState<number | null>(initialId);
  const [adding, setAdding] = useState(false);
  const [list] = useData(() => q(`SELECT c.*, (SELECT COUNT(*) FROM requisitions r WHERE r.client_id=c.id AND r.status='open') open_reqs FROM clients c WHERE archived_at IS NULL ORDER BY name`));
  if (sel) return <ClientDetail id={sel} back={() => setSel(null)} />;
  return <>
    <div className="row spread"><div><h2>Clients</h2><div className="sub">Each client gets its own folder, fee card and requisitions.</div></div><button className="btn" onClick={() => setAdding(true)}>+ New client</button></div>
    <div className="card">{!list?.length ? <Empty>No clients yet. Add your first one.</Empty> :
      <table><thead><tr><th>Client</th><th>Location</th><th>Open reqs</th><th>Status</th></tr></thead><tbody>
        {list.map((c) => <tr key={c.id} className="click" onClick={() => setSel(c.id)}><td><b>{c.name}</b> <span className="muted">{c.code}</span></td><td>{[c.city, c.province_code].filter(Boolean).join(", ") || "—"}</td><td>{c.open_reqs}</td><td><Badge>{c.status}</Badge></td></tr>)}
      </tbody></table>}</div>
    {adding && <NewClient onClose={() => setAdding(false)} onDone={(id) => { setAdding(false); setSel(id); }} />}
  </>;
}

function NewClient({ onClose, onDone }: { onClose: () => void; onDone: (id: number) => void }) {
  const [f, setF] = useState({ name: "", industry: "", city: "", province_code: "ON", billing_email: "", preferred_language: "EN" as "EN" | "FR" });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return <Modal title="New client" onClose={onClose}>
    <div className="grid g2">
      <Field label="Client name" span={2}><input autoFocus value={f.name} onChange={set("name")} /></Field>
      <Field label="Industry"><input value={f.industry} onChange={set("industry")} /></Field>
      <Field label="Billing email"><input value={f.billing_email} onChange={set("billing_email")} /></Field>
      <Field label="City"><input value={f.city} onChange={set("city")} /></Field>
      <Field label="Province (used for tax)"><select value={f.province_code} onChange={set("province_code")}>{PROVS.map((p) => <option key={p}>{p}</option>)}</select></Field>
      <Field label="Preferred language"><select value={f.preferred_language} onChange={set("preferred_language")}><option value="EN">English</option><option value="FR">French</option></select></Field>
    </div>
    <div className="row" style={{ marginTop: 16 }}><button className="btn" disabled={!f.name.trim()} onClick={async () => { const id = await guard(() => createClient(f), "Client created with folders"); if (id) onDone(id); }}>Create</button></div>
  </Modal>;
}

export function DocList({ entity, id, kinds, folderOf, defaultKind }: { entity: string; id: number; kinds: string[]; folderOf: () => Promise<string>; defaultKind: string }) {
  const [kind, setKind] = useState(defaultKind);
  const [docs] = useData(() => q("SELECT * FROM documents WHERE entity_type=? AND entity_id=? ORDER BY created_at DESC", [entity, id]), [entity, id]);
  const onFiles = useCallback(async (paths: string[]) => {
    const base = await folderOf();
    const sub = kind === "client_agreement" ? "_Agreements" : kind === "resume" ? "Resumes" : kind === "rtr_form" || kind === "privacy_consent" ? "Consent" : kind === "offer_letter" ? "Offers" : kind === "jd" ? "JD" : "";
    for (const p of paths) {
      const r = await db().copyInto(p, sub ? `${base}/${sub}` : base);
      await registerDocument({ entity_type: entity, entity_id: id, kind, rel_path: r.rel_path, file_name: r.file_name, sha256: r.sha256, size: r.size });
    }
    refreshAll();
  }, [kind, entity, id]);
  const { hot, props } = useFileDrop(onFiles);
  return <>
    <div className={`drop ${hot ? "hot" : ""}`} {...props}>Drop files here (PDF, DOCX…) &nbsp;as&nbsp;
      <select style={{ width: "auto", display: "inline-block" }} value={kind} onChange={(e) => setKind(e.target.value)}>{kinds.map((k) => <option key={k} value={k}>{k.replace(/_/g, " ")}</option>)}</select></div>
    <table style={{ marginTop: 8 }}><tbody>{(docs ?? []).map((d) => <tr key={d.id}><td>{d.file_name}</td><td><Badge kind="grey">{d.kind.replace(/_/g, " ")}</Badge></td><td className="muted">{d.created_at.slice(0, 10)}</td><td><button className="btn ghost sm" onClick={() => guard(() => db().open(d.rel_path.split("/").slice(0, -1).join("/")))}>Open folder</button></td></tr>)}</tbody></table>
  </>;
}

function ClientDetail({ id, back }: { id: number; back: () => void }) {
  const [c] = useData(() => q1("SELECT * FROM clients WHERE id=?", [id]), [id]);
  const [cards] = useData(() => q("SELECT * FROM fee_agreements WHERE client_id=? ORDER BY id", [id]), [id]);
  const [reqs] = useData(() => q("SELECT * FROM requisitions WHERE client_id=? ORDER BY id DESC", [id]), [id]);
  const [contacts] = useData(() => q("SELECT * FROM client_contacts WHERE client_id=?", [id]), [id]);
  const [addFee, setAddFee] = useState(false);
  const [cn, setCn] = useState({ full_name: "", email: "" });
  if (!c) return null;
  return <>
    <div className="row spread"><div><button className="btn ghost sm" onClick={back}>← Clients</button><h2 style={{ marginTop: 8 }}>{c.name} <span className="muted" style={{ fontSize: 14 }}>{c.code}</span></h2>
      <div className="sub">{[c.city, c.province_code].filter(Boolean).join(", ")} · {c.preferred_language === "FR" ? "French" : "English"}</div></div>
      <button className="btn ghost" onClick={() => guard(() => db().open(c.folder_path))}>Open in File Explorer</button></div>
    <div className="grid g2">
      <div className="card"><div className="row spread"><h3 style={{ margin: 0 }}>Fee cards</h3><button className="btn sm" onClick={() => setAddFee(true)}>+ Add</button></div>
        {!cards?.length ? <Empty>Add a fee card so fees and invoices calculate automatically.</Empty> : cards.map((f) => <div key={f.id} style={{ padding: "8px 0", borderBottom: "1px solid #efebe2" }}>
          <b>{f.name}</b> {f.is_default ? <Badge>default</Badge> : null}<div className="muted">{f.fee_type === "contingency_pct" ? `${f.pct_bp / 100}% of base` : f.fee_type === "flat_fee" ? `Flat ${cad(f.flat_fee_cents)}` : f.fee_type === "retainer" ? `Retainer ${cad(f.retainer_total_cents)}` : `${cad(f.hourly_rate_cents)}/hr`} · {f.guarantee_days}-day {f.guarantee_remedy.replace("_", " ")} · Net {f.payment_terms_days}</div></div>)}</div>
      <div className="card"><h3 style={{ margin: 0 }}>Contacts</h3>
        {(contacts ?? []).map((k) => <div key={k.id} style={{ padding: "5px 0" }}>{k.full_name} <span className="muted">{k.email}</span></div>)}
        <div className="row" style={{ marginTop: 8 }}><input placeholder="Name" value={cn.full_name} onChange={(e) => setCn({ ...cn, full_name: e.target.value })} /><input placeholder="Email" value={cn.email} onChange={(e) => setCn({ ...cn, email: e.target.value })} />
          <button className="btn sm" disabled={!cn.full_name} onClick={async () => { await guard(() => db().tx([{ sql: "INSERT INTO client_contacts(client_id,full_name,email,is_primary) VALUES(?,?,?,?)", params: [id, cn.full_name, cn.email || null, contacts?.length ? 0 : 1] }])); setCn({ full_name: "", email: "" }); }}>Add</button></div></div>
    </div>
    <h3>Requisitions</h3><div className="card">{!reqs?.length ? <Empty>No requisitions for this client yet.</Empty> : <table><tbody>{reqs.map((r) => <tr key={r.id}><td><b>{r.title}</b> <span className="muted">{r.code}</span></td><td>{r.city ?? ""} {r.province_code ?? ""}</td><td>{cad(r.est_fee_cents)}</td><td><Badge>{r.status}</Badge></td></tr>)}</tbody></table>}</div>
    <h3>Documents</h3><div className="card"><DocList entity="client" id={id} kinds={["client_agreement", "other"]} defaultKind="client_agreement" folderOf={async () => c.folder_path} /></div>
    {addFee && <FeeModal clientId={id} onClose={() => setAddFee(false)} />}
  </>;
}

function FeeModal({ clientId, onClose }: { clientId: number; onClose: () => void }) {
  const [f, setF] = useState({ name: "Standard", fee_type: "contingency_pct", amount: "20", min_fee: "", guarantee_days: "90", remedy: "replacement", terms: "30" });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const unit = f.fee_type === "contingency_pct" ? "% of first-year base" : f.fee_type === "hourly" ? "CAD per hour" : "CAD";
  return <Modal title="New fee card" onClose={onClose}><div className="grid g2">
    <Field label="Name"><input value={f.name} onChange={set("name")} /></Field>
    <Field label="Fee type"><select value={f.fee_type} onChange={set("fee_type")}><option value="contingency_pct">Contingency %</option><option value="flat_fee">Flat fee</option><option value="retainer">Retainer</option><option value="hourly">Hourly</option></select></Field>
    <Field label={`Amount (${unit})`}><input value={f.amount} onChange={set("amount")} /></Field>
    <Field label="Minimum fee (CAD, optional)"><input value={f.min_fee} onChange={set("min_fee")} /></Field>
    <Field label="Guarantee (days)"><input value={f.guarantee_days} onChange={set("guarantee_days")} /></Field>
    <Field label="If candidate leaves"><select value={f.remedy} onChange={set("remedy")}><option value="replacement">Replacement</option><option value="prorated_refund">Prorated refund</option><option value="full_refund">Full refund</option><option value="credit">Credit</option><option value="none">None</option></select></Field>
    <Field label="Payment terms (Net days)"><input value={f.terms} onChange={set("terms")} /></Field>
  </div><button className="btn" style={{ marginTop: 16 }} onClick={async () => {
    const amt = parseFloat(f.amount) || 0;
    await guard(() => createFeeCard({ client_id: clientId, name: f.name, fee_type: f.fee_type, pct: f.fee_type === "contingency_pct" ? amt : null, flat: f.fee_type === "flat_fee" ? toCents(amt) : null, retainer: f.fee_type === "retainer" ? toCents(amt) : null, hourly: f.fee_type === "hourly" ? toCents(amt) : null, min_fee: toCents(f.min_fee), guarantee_days: parseInt(f.guarantee_days) || 90, remedy: f.remedy, terms: parseInt(f.terms) || 30 }), "Fee card saved");
    onClose();
  }}>Save</button></Modal>;
}
export { safeName };

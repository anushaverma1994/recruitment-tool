import { useState } from "react";
import { q, q1, tx } from "../db/adapter";
import { addToPipeline, createCandidate, findDuplicates, logConsent, ownershipElsewhere } from "../db/services";
import { matchCandidate } from "../lib/match";
import { authLabel } from "../lib/docgen";
import { addDays, today, toCents } from "../lib/format";
import { Badge, Empty, Field, Modal, guard, useData } from "../components/ui";
import { DocList } from "./Clients";

const PROVS = ["AB","BC","MB","NB","NL","NS","NT","NU","ON","PE","QC","SK","YT"];
const AUTH = ["CITIZEN", "PR", "OPEN_WP", "CLOSED_WP", "LMIA_REQUIRED"];

export function Candidates() {
  const [f, setF] = useState({ text: "", skill: "", prov: "", lang: "", silver: false });
  const [adding, setAdding] = useState(false);
  const [sel, setSel] = useState<number | null>(null);
  const [rows] = useData(() => q(`SELECT c.*, (SELECT GROUP_CONCAT(s.name, ', ') FROM candidate_skills cs JOIN skills s ON s.id=cs.skill_id WHERE cs.candidate_id=c.id) skills
    FROM candidates c WHERE c.anonymized_at IS NULL
      AND (?='' OR (c.first_name||' '||c.last_name||' '||COALESCE(c.current_title,'')||' '||COALESCE(c.city,'')||' '||COALESCE(c.summary,'')) LIKE '%'||?||'%')
      AND (?='' OR EXISTS (SELECT 1 FROM candidate_skills cs JOIN skills s ON s.id=cs.skill_id WHERE cs.candidate_id=c.id AND s.name LIKE '%'||?||'%'))
      AND (?='' OR c.province_code=?) AND (?='' OR c.languages=? OR c.languages='BILINGUAL') AND (?=0 OR c.is_silver_medalist=1) ORDER BY c.id DESC`,
    [f.text, f.text, f.skill, f.skill, f.prov, f.prov, f.lang, f.lang, f.silver ? 1 : 0]), [f]);
  if (sel) return <CandidateDetail id={sel} back={() => setSel(null)} />;
  return <>
    <div className="row spread"><div><h2>Talent Pool</h2><div className="sub">Everyone you have sourced, reusable across clients.</div></div><button className="btn" onClick={() => setAdding(true)}>+ Add candidate</button></div>
    <div className="row wrap" style={{ marginBottom: 12 }}>
      <input style={{ width: 220 }} placeholder="Search name, title, city…" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} />
      <input style={{ width: 150 }} placeholder="Skill" value={f.skill} onChange={(e) => setF({ ...f, skill: e.target.value })} />
      <select style={{ width: 110 }} value={f.prov} onChange={(e) => setF({ ...f, prov: e.target.value })}><option value="">Province</option>{PROVS.map((p) => <option key={p}>{p}</option>)}</select>
      <select style={{ width: 120 }} value={f.lang} onChange={(e) => setF({ ...f, lang: e.target.value })}><option value="">Language</option><option value="EN">English</option><option value="FR">French</option></select>
      <label className="row"><input type="checkbox" style={{ width: "auto" }} checked={f.silver} onChange={(e) => setF({ ...f, silver: e.target.checked })} /> Silver medalists</label>
    </div>
    <div className="card">{!rows?.length ? <Empty>No candidates match. Add one or clear the filters.</Empty> :
      <table><thead><tr><th>Name</th><th>Title</th><th>Location</th><th>Skills</th><th>Language</th></tr></thead><tbody>
        {rows.map((c) => <tr key={c.id} className="click" onClick={() => setSel(c.id)}><td><b>{c.first_name} {c.last_name}</b> {c.is_silver_medalist ? <Badge kind="warn">silver</Badge> : null}</td><td>{c.current_title}</td><td>{[c.city, c.province_code].filter(Boolean).join(", ")}</td><td className="muted">{c.skills}</td><td>{c.languages}</td></tr>)}
      </tbody></table>}</div>
    {adding && <NewCandidate onClose={() => setAdding(false)} onDone={(id) => { setAdding(false); setSel(id); }} />}
  </>;
}

function NewCandidate({ onClose, onDone }: { onClose: () => void; onDone: (id: number) => void }) {
  const [f, setF] = useState({ first_name: "", last_name: "", email: "", phone: "", linkedin_url: "", city: "", province_code: "ON", current_title: "", current_employer: "", languages: "EN", work_auth: "CITIZEN", salary_min: "", salary_max: "", skills: "", years: "", summary: "" });
  const [dups, setDups] = useState<any[]>([]);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const save = async (force = false) => {
    if (!force) { const d = await findDuplicates(f); if (d.length) { setDups(d); return; } }
    const id = await guard(() => createCandidate({ ...f, salary_min: toCents(f.salary_min), salary_max: toCents(f.salary_max), years_experience: f.years ? +f.years : null, skills: f.skills.split(",").map((s) => s.trim()).filter(Boolean), source: "manual" }), "Candidate added");
    if (id) onDone(id);
  };
  return <Modal title="Add candidate" onClose={onClose}>
    <div className="grid g2">
      <Field label="First name"><input autoFocus value={f.first_name} onChange={set("first_name")} /></Field><Field label="Last name"><input value={f.last_name} onChange={set("last_name")} /></Field>
      <Field label="Email"><input value={f.email} onChange={set("email")} /></Field><Field label="Phone"><input value={f.phone} onChange={set("phone")} /></Field>
      <Field label="LinkedIn URL" span={2}><input value={f.linkedin_url} onChange={set("linkedin_url")} /></Field>
      <Field label="Current title"><input value={f.current_title} onChange={set("current_title")} /></Field><Field label="Current employer"><input value={f.current_employer} onChange={set("current_employer")} /></Field>
      <Field label="City"><input value={f.city} onChange={set("city")} /></Field><Field label="Province"><select value={f.province_code} onChange={set("province_code")}>{PROVS.map((p) => <option key={p}>{p}</option>)}</select></Field>
      <Field label="Language"><select value={f.languages} onChange={set("languages")}><option value="EN">English</option><option value="FR">French</option><option value="BILINGUAL">Bilingual</option></select></Field>
      <Field label="Work authorization"><select value={f.work_auth} onChange={set("work_auth")}>{AUTH.map((a) => <option key={a} value={a}>{authLabel(a)}</option>)}</select></Field>
      <Field label="Salary expectation min (CAD/yr)"><input value={f.salary_min} onChange={set("salary_min")} /></Field><Field label="Salary expectation max"><input value={f.salary_max} onChange={set("salary_max")} /></Field>
      <Field label="Years of experience"><input value={f.years} onChange={set("years")} /></Field><Field label="Skills (comma separated)"><input value={f.skills} onChange={set("skills")} /></Field>
      <Field label="Summary" span={2}><textarea value={f.summary} onChange={set("summary")} /></Field>
    </div>
    {dups.length > 0 && <div className="err">Possible duplicate: {dups.map((d) => `${d.first_name} ${d.last_name} (${d.code})`).join(", ")}. <button className="btn ghost sm" onClick={() => save(true)}>Save anyway</button></div>}
    <button className="btn" style={{ marginTop: 14 }} disabled={!f.first_name || !f.last_name} onClick={() => save()}>Save</button>
  </Modal>;
}

function CandidateDetail({ id, back }: { id: number; back: () => void }) {
  const [c] = useData(() => q1("SELECT * FROM candidates WHERE id=?", [id]), [id]);
  const [skills] = useData(() => q("SELECT s.name FROM candidate_skills cs JOIN skills s ON s.id=cs.skill_id WHERE cs.candidate_id=?", [id]), [id]);
  const [apps] = useData(() => q(`SELECT a.id, r.title, r.code, cl.name client, ps.label stage, a.status, a.match_score FROM applications a JOIN requisitions r ON r.id=a.requisition_id JOIN clients cl ON cl.id=r.client_id JOIN pipeline_stages ps ON ps.id=a.stage_id WHERE a.candidate_id=?`, [id]), [id]);
  const [consents] = useData(() => q(`SELECT k.*, cl.name client FROM consents k LEFT JOIN clients cl ON cl.id=k.client_id WHERE k.candidate_id=? ORDER BY k.id DESC`, [id]), [id]);
  const [reqs] = useData(() => q("SELECT r.id, r.title, r.code, c.name client, r.client_id FROM requisitions r JOIN clients c ON c.id=r.client_id WHERE r.status IN ('open','intake')"));
  const [clients] = useData(() => q("SELECT id, name FROM clients"));
  const [pick, setPick] = useState(0);
  const [cons, setCons] = useState({ type: "right_to_represent", client_id: 0, method: "email", days: "90" });
  if (!c) return null;
  const add = async () => {
    const rid = pick || reqs?.[0]?.id; if (!rid) return;
    const r = reqs!.find((x) => x.id === rid)!;
    const other = await ownershipElsewhere(id, r.client_id);
    const reqSk = await q("SELECT s.name, rs.kind FROM requisition_skills rs JOIN skills s ON s.id=rs.skill_id WHERE rs.requisition_id=?", [rid]);
    const full = await q1("SELECT * FROM requisitions WHERE id=?", [rid]);
    const provs = (await q("SELECT province_code p FROM requisition_provinces WHERE requisition_id=?", [rid])).map((x) => x.p);
    const m = matchCandidate({ must: reqSk.filter((s) => s.kind === "must").map((s) => s.name), nice: reqSk.filter((s) => s.kind === "nice").map((s) => s.name), language: full!.language_req, salaryMax: full!.salary_max_cents, provinces: provs }, c, (skills ?? []).map((s) => s.name));
    const appId = await addToPipeline(id, rid);
    await tx([{ sql: "UPDATE applications SET match_score=?, match_breakdown=?, matched_at=datetime('now') WHERE id=?", params: [m.score, JSON.stringify(m), appId] }]);
    return other.length ? `Added. Note: ${c.first_name} is already owned by ${other.map((o) => o.client).join(", ")}` : `Added to pipeline (match ${m.score}/100)`;
  };
  return <>
    <div className="row spread"><div><button className="btn ghost sm" onClick={back}>← Talent pool</button><h2 style={{ marginTop: 8 }}>{c.first_name} {c.last_name} <span className="muted" style={{ fontSize: 14 }}>{c.code}</span></h2>
      <div className="sub">{c.current_title} {c.current_employer ? `at ${c.current_employer}` : ""} · {[c.city, c.province_code].filter(Boolean).join(", ")} · {c.languages} · {authLabel(c.work_auth)}</div></div>
      <div className="row"><button className="btn ghost" onClick={() => guard(() => tx([{ sql: "UPDATE candidates SET is_silver_medalist=1-is_silver_medalist WHERE id=?", params: [id] }]))}>{c.is_silver_medalist ? "Remove silver medalist" : "Mark silver medalist"}</button>
        <button className="btn ghost" onClick={() => guard(() => import("../db/adapter").then((m) => m.db().open(c.folder_path)))}>Open folder</button></div></div>
    <div className="chips">{(skills ?? []).map((s) => <Badge key={s.name}>{s.name}</Badge>)}</div>
    <div className="grid g2" style={{ marginTop: 14 }}>
      <div className="card"><h3 style={{ marginTop: 0 }}>Pipeline</h3>
        {(apps ?? []).map((a) => <div key={a.id} className="row spread" style={{ padding: "4px 0" }}><span>{a.title} <span className="muted">· {a.client}</span></span><span><Badge>{a.stage}</Badge> {a.match_score != null && <Badge kind="grey">{a.match_score}</Badge>}</span></div>)}
        <div className="row" style={{ marginTop: 8 }}><select value={pick || reqs?.[0]?.id || ""} onChange={(e) => setPick(+e.target.value)}>{reqs?.map((r) => <option key={r.id} value={r.id}>{r.title} · {r.client}</option>)}</select>
          <button className="btn sm" disabled={!reqs?.length} onClick={() => guard(async () => { const m = await add(); if (m) (await import("../components/ui")).toast(m); })}>Add to requisition</button></div></div>
      <div className="card"><h3 style={{ marginTop: 0 }}>Consent & Right-to-Represent</h3>
        {!consents?.length ? <div className="muted">No consent recorded yet.</div> : consents.map((k) => <div key={k.id} style={{ padding: "3px 0" }}><Badge kind={k.expires_at && k.expires_at < today() ? "urgent" : "ok"}>{k.type.replace(/_/g, " ")}</Badge> {k.client ?? ""} <span className="muted">{k.granted_at}{k.expires_at ? ` → ${k.expires_at}` : ""}</span></div>)}
        <div className="row wrap" style={{ marginTop: 8 }}>
          <select style={{ width: 150 }} value={cons.type} onChange={(e) => setCons({ ...cons, type: e.target.value })}><option value="right_to_represent">Right to represent</option><option value="privacy_collection">Privacy consent</option></select>
          {cons.type === "right_to_represent" && <select style={{ width: 150 }} value={cons.client_id} onChange={(e) => setCons({ ...cons, client_id: +e.target.value })}><option value={0}>Client…</option>{clients?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
          <input style={{ width: 70 }} value={cons.days} onChange={(e) => setCons({ ...cons, days: e.target.value })} title="Valid for (days)" />
          <button className="btn sm" disabled={cons.type === "right_to_represent" && !cons.client_id} onClick={() => guard(() => logConsent({ candidate_id: id, type: cons.type, client_id: cons.type === "right_to_represent" ? cons.client_id : null, method: cons.method, jurisdiction: c.province_code === "QC" ? "QC_LAW25" : c.province_code === "BC" ? "BC_PIPA" : c.province_code === "AB" ? "AB_PIPA" : "PIPEDA", expires_at: addDays(today(), parseInt(cons.days) || 90) }), "Consent logged")}>Log consent</button></div></div>
    </div>
    <h3>Documents</h3><div className="card"><DocList entity="candidate" id={id} kinds={["resume", "rtr_form", "privacy_consent", "offer_letter", "other"]} defaultKind="resume" folderOf={async () => c.folder_path} /></div>
  </>;
}

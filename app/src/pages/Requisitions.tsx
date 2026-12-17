import { useState } from "react";
import { q } from "../db/adapter";
import { createRequisition } from "../db/services";
import { parseJD } from "../lib/jdParser";
import { cad, fromCents, toCents } from "../lib/format";
import { Badge, Empty, Field, Modal, guard, useData } from "../components/ui";

const PROVS = ["AB","BC","MB","NB","NL","NS","NT","NU","ON","PE","QC","SK","YT"];
const AUTHS: [string, string][] = [["CITIZEN", "Citizen"], ["PR", "PR"], ["OPEN_WP", "Open work permit"], ["CLOSED_WP", "Closed work permit"], ["LMIA_REQUIRED", "LMIA required"]];

export function Requisitions() {
  const [adding, setAdding] = useState(false);
  const [list] = useData(() => q(`SELECT r.*, c.name client, (SELECT COUNT(*) FROM applications a WHERE a.requisition_id=r.id AND a.status='active') cands FROM requisitions r JOIN clients c ON c.id=r.client_id ORDER BY r.id DESC`));
  return <>
    <div className="row spread"><div><h2>Requisitions</h2><div className="sub">Roles you are working for your clients.</div></div><button className="btn" onClick={() => setAdding(true)}>+ New requisition</button></div>
    <div className="card">{!list?.length ? <Empty>No requisitions yet. Paste a job description to start.</Empty> :
      <table><thead><tr><th>Role</th><th>Client</th><th>Location</th><th>Salary</th><th>Est. fee</th><th>Candidates</th><th>Status</th></tr></thead><tbody>
        {list.map((r) => <tr key={r.id}><td><b>{r.title}</b> <span className="muted">{r.code}</span></td><td>{r.client}</td><td>{[r.city, r.province_code].filter(Boolean).join(", ")} {r.work_mode ? <Badge kind="grey">{r.work_mode}</Badge> : null}</td>
          <td>{r.salary_min_cents ? `${cad(r.salary_min_cents)}–${cad(r.salary_max_cents)}${r.salary_period === "hour" ? "/hr" : ""}` : "—"}</td><td>{cad(r.est_fee_cents)}</td><td>{r.cands}</td><td><Badge>{r.status}</Badge></td></tr>)}
      </tbody></table>}</div>
    {adding && <NewReq onClose={() => setAdding(false)} />}
  </>;
}

function NewReq({ onClose }: { onClose: () => void }) {
  const [clients] = useData(() => q("SELECT id, name, province_code FROM clients WHERE archived_at IS NULL ORDER BY name"));
  const [raw, setRaw] = useState("");
  const [conf, setConf] = useState<number | null>(null);
  const [f, setF] = useState({ client_id: 0, title: "", city: "", province_code: "ON", work_mode: "hybrid", worker_class: "T4", employment_type: "permanent", language_req: "EN", salary_min: "", salary_max: "", salary_period: "year", seniority: "", must: "", nice: "", provinces: [] as string[], work_auth: ["CITIZEN", "PR"] as string[], openings: "1" });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const toggle = (k: "provinces" | "work_auth", v: string) => setF({ ...f, [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v] });
  const parse = () => {
    const d = parseJD(raw); setConf(d.confidence);
    setF({ ...f, title: d.title || f.title, city: d.city, province_code: d.province || f.province_code, work_mode: d.workMode || f.work_mode, worker_class: d.workerClass, employment_type: d.employmentType, language_req: d.language,
      salary_min: fromCents(d.salaryMinCents), salary_max: fromCents(d.salaryMaxCents), salary_period: d.salaryPeriod, must: d.must.join(", "), nice: d.nice.join(", "), provinces: d.province ? [d.province] : f.provinces });
  };
  const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
  const cid = f.client_id || clients?.[0]?.id || 0;
  return <Modal title="New requisition" onClose={onClose}>
    <Field label="Paste a job description (optional): we pull out the fields for you"><textarea value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="Paste text from Indeed, LinkedIn, Job Bank or a career page…" /></Field>
    <div className="row" style={{ margin: "8px 0 14px" }}><button className="btn ghost sm" disabled={!raw.trim()} onClick={parse}>Extract fields</button>{conf != null && <span className="muted">Confidence {Math.round(conf * 100)}%. Please review below.</span>}</div>
    <div className="grid g2">
      <Field label="Client"><select value={cid} onChange={(e) => setF({ ...f, client_id: +e.target.value })}>{clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Role title"><input value={f.title} onChange={set("title")} /></Field>
      <Field label="City"><input value={f.city} onChange={set("city")} /></Field>
      <Field label="Province"><select value={f.province_code} onChange={set("province_code")}>{PROVS.map((p) => <option key={p}>{p}</option>)}</select></Field>
      <Field label="Work mode"><select value={f.work_mode} onChange={set("work_mode")}><option value="onsite">On-site</option><option value="hybrid">Hybrid</option><option value="remote">Remote</option></select></Field>
      <Field label="Worker classification"><select value={f.worker_class} onChange={set("worker_class")}><option value="T4">T4 employee</option><option value="T4A_CONTRACTOR">Incorporated contractor / T4A</option><option value="EOR">EOR</option></select></Field>
      <Field label="Salary min (CAD)"><input value={f.salary_min} onChange={set("salary_min")} /></Field>
      <Field label="Salary max (CAD)"><input value={f.salary_max} onChange={set("salary_max")} /></Field>
      <Field label="Pay period"><select value={f.salary_period} onChange={set("salary_period")}><option value="year">Per year</option><option value="hour">Per hour</option></select></Field>
      <Field label="Language"><select value={f.language_req} onChange={set("language_req")}><option value="EN">English</option><option value="FR">French</option><option value="BILINGUAL">Bilingual</option></select></Field>
      <Field label="Must-have skills (comma separated)" span={2}><input value={f.must} onChange={set("must")} /></Field>
      <Field label="Nice-to-have skills" span={2}><input value={f.nice} onChange={set("nice")} /></Field>
    </div>
    <h3>Eligible provinces</h3><div className="chips">{PROVS.map((p) => <button key={p} className={`btn sm ${f.provinces.includes(p) ? "" : "ghost"}`} onClick={() => toggle("provinces", p)}>{p}</button>)}</div>
    <h3>Accepted work authorization</h3><div className="chips">{AUTHS.map(([k, l]) => <button key={k} className={`btn sm ${f.work_auth.includes(k) ? "" : "ghost"}`} onClick={() => toggle("work_auth", k)}>{l}</button>)}</div>
    <button className="btn" style={{ marginTop: 18 }} disabled={!f.title.trim() || !cid} onClick={async () => {
      const ok = await guard(() => createRequisition({ client_id: cid, title: f.title, city: f.city, province_code: f.province_code, work_mode: f.work_mode, worker_class: f.worker_class, employment_type: f.employment_type, language_req: f.language_req,
        salary_min: toCents(f.salary_min), salary_max: toCents(f.salary_max), salary_period: f.salary_period, must: list(f.must), nice: list(f.nice), provinces: f.provinces, work_auth: f.work_auth, raw_jd: raw || undefined, openings: parseInt(f.openings) || 1 }), "Requisition created");
      if (ok) onClose();
    }}>Create requisition</button>
  </Modal>;
}

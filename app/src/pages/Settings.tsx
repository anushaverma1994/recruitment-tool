import { useEffect, useState } from "react";
import { db } from "../db/adapter";
import { getSetting, setSetting } from "../db/services";
import { Field, guard, toast, useData } from "../components/ui";

export function Settings() {
  const [s] = useData(async () => ({
    biz: await getSetting<any>("business_profile", {}), mode: await getSetting<string>("tax_mode", "small_supplier"),
    sla: await getSetting<number>("sla_feedback_hours", 48), esc: await getSetting<number>("sla_escalate_hours", 72), warn: await getSetting<number>("threshold_warn_pct", 80),
  }));
  const [biz, setBiz] = useState<any>({}); const [sla, setSla] = useState("48"); const [esc, setEsc] = useState("72");
  useEffect(() => { if (s) { setBiz(s.biz); setSla(String(s.sla)); setEsc(String(s.esc)); } }, [s]);
  if (!s) return null;
  const b = (k: string) => (e: any) => setBiz({ ...biz, [k]: e.target.value });
  return <>
    <h2>Settings</h2><div className="sub">Everything is stored on this computer.</div>
    <div className="grid g2">
      <div className="card"><h3 style={{ marginTop: 0 }}>Your business</h3><div className="grid g2">
        <Field label="Business name" span={2}><input value={biz.name ?? ""} onChange={b("name")} /></Field><Field label="Email"><input value={biz.email ?? ""} onChange={b("email")} /></Field><Field label="Phone"><input value={biz.phone ?? ""} onChange={b("phone")} /></Field>
        <Field label="Address" span={2}><input value={biz.address ?? ""} onChange={b("address")} /></Field>
        <Field label="GST/HST number (once registered)" span={2}><input value={biz.gstNumber ?? ""} onChange={b("gstNumber")} /></Field></div>
        <button className="btn" style={{ marginTop: 12 }} onClick={() => guard(() => setSetting("business_profile", biz), "Saved")}>Save</button></div>
      <div className="card"><h3 style={{ marginTop: 0 }}>GST/HST/QST</h3>
        <label className="row"><input type="checkbox" style={{ width: "auto" }} checked={s.mode === "registered"} onChange={(e) => guard(() => setSetting("tax_mode", e.target.checked ? "registered" : "small_supplier"), e.target.checked ? "Tax ON for new invoices" : "Small supplier mode")} />
          <span><b>I am registered for GST/HST</b><div className="muted">Off: invoices show “Small Supplier — No GST/HST charged”. On: GST, HST or QST is added from the client’s province. Existing invoices are not changed.</div></span></label>
        <h3>Reminders</h3><div className="grid g2"><Field label="Client feedback alert after (hours)"><input value={sla} onChange={(e) => setSla(e.target.value)} /></Field><Field label="Escalate after (hours)"><input value={esc} onChange={(e) => setEsc(e.target.value)} /></Field></div>
        <button className="btn" style={{ marginTop: 12 }} onClick={() => guard(async () => { await setSetting("sla_feedback_hours", +sla || 48); await setSetting("sla_escalate_hours", +esc || 72); }, "Saved")}>Save</button>
        <h3>Backup</h3><button className="btn ghost" onClick={() => guard(async () => toast(`Backup saved: ${await db().backup()}`))}>Back up database now</button></div>
    </div></>;
}

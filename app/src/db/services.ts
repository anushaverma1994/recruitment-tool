import { q, q1, tx, db, type Stmt, type Row } from "./adapter";
import { nowIso, today, addDays, pad, safeName } from "../lib/format";
import { slaDates, slaState } from "../lib/sla";
import { computeTax } from "../lib/tax";
import { estimateFee } from "../lib/fees";

export const getSetting = async <T = any>(key: string, fallback?: T): Promise<T> => {
  const r = await q1("SELECT value FROM settings WHERE key=?", [key]);
  return r ? JSON.parse(r.value) : (fallback as T);
};
export const setSetting = (key: string, value: any) =>
  tx([{ sql: "INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at", params: [key, JSON.stringify(value), nowIso()] },
      { sql: "INSERT INTO audit_log(action,entity_type,diff_json) VALUES('settings_change','settings',?)", params: [JSON.stringify({ key, value })] }]);

export async function nextCode(prefix: "CLI" | "REQ" | "CAN", table: "clients" | "requisitions" | "candidates") {
  const r = await q1(`SELECT COUNT(*) n, COALESCE(MAX(CAST(SUBSTR(code, 5) AS INTEGER)),0) m FROM ${table}`);
  return `${prefix}-${pad((r?.m ?? 0) + 1)}`;
}

export const audit = (action: string, type: string, id: number | null, diff?: any): Stmt => ({
  sql: "INSERT INTO audit_log(action,entity_type,entity_id,diff_json) VALUES(?,?,?,?)",
  params: [action, type, id, diff ? JSON.stringify(diff) : null],
});

// ---------- clients ----------
export interface ClientInput { name: string; industry?: string; city?: string; province_code?: string; billing_email?: string; preferred_language?: "EN" | "FR"; notes?: string }
export async function createClient(i: ClientInput) {
  const code = await nextCode("CLI", "clients");
  const folder = `Clients/${safeName(i.name)}`;
  const id = await tx([{
    sql: `INSERT INTO clients(code,name,industry,city,province_code,billing_email,preferred_language,notes,folder_path,status) VALUES(?,?,?,?,?,?,?,?,?,'active')`,
    params: [code, i.name, i.industry ?? null, i.city ?? null, i.province_code || null, i.billing_email ?? null, i.preferred_language ?? "EN", i.notes ?? null, folder],
  }]);
  await tx([audit("create", "client", id, i)]);
  for (const sub of ["_Agreements", "_Invoices"]) await db().ensureDir(`${folder}/${sub}`);
  return id;
}

export interface FeeInput { client_id: number; name: string; fee_type: string; pct: number | null; flat: number | null; retainer: number | null; hourly: number | null; min_fee: number | null; guarantee_days: number; remedy: string; terms: number }
export const createFeeCard = (f: FeeInput) => tx([{
  sql: `INSERT INTO fee_agreements(client_id,name,fee_type,pct_bp,flat_fee_cents,retainer_total_cents,hourly_rate_cents,min_fee_cents,guarantee_days,guarantee_remedy,payment_terms_days,effective_from,is_default)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?, (SELECT COUNT(*)=0 FROM fee_agreements WHERE client_id=?))`,
  params: [f.client_id, f.name, f.fee_type, f.pct != null ? Math.round(f.pct * 100) : null, f.flat, f.retainer, f.hourly, f.min_fee, f.guarantee_days, f.remedy, f.terms, today(), f.client_id],
}]);

// ---------- requisitions ----------
export interface ReqInput {
  client_id: number; title: string; city?: string; province_code?: string; work_mode?: string; worker_class: string; employment_type: string;
  language_req: string; salary_min?: number | null; salary_max?: number | null; salary_period: string; seniority?: string;
  must: string[]; nice: string[]; provinces: string[]; work_auth: string[]; fee_agreement_id?: number | null; description?: string; raw_jd?: string; openings?: number;
}
export async function upsertSkill(name: string): Promise<number> {
  const a = await q1("SELECT skill_id FROM skill_aliases WHERE alias=?", [name]);
  if (a) return a.skill_id;
  const s = await q1("SELECT id FROM skills WHERE name=?", [name]);
  if (s) return s.id;
  return tx([{ sql: "INSERT INTO skills(name) VALUES(?)", params: [name] }]);
}
export async function createRequisition(r: ReqInput) {
  const code = await nextCode("REQ", "requisitions");
  const client = await q1("SELECT name, folder_path FROM clients WHERE id=?", [r.client_id]);
  const folder = `${client!.folder_path}/${safeName(r.title)} (${code})`;
  const card = r.fee_agreement_id ? await q1("SELECT * FROM fee_agreements WHERE id=?", [r.fee_agreement_id]) : await q1("SELECT * FROM fee_agreements WHERE client_id=? AND is_default=1", [r.client_id]);
  const annual = r.salary_period === "year" ? (r.salary_max ?? r.salary_min ?? null) : null;
  const est = estimateFee(card, annual);
  const id = await tx([{
    sql: `INSERT INTO requisitions(code,client_id,fee_agreement_id,title,seniority,city,province_code,work_mode,worker_class,employment_type,salary_min_cents,salary_max_cents,salary_period,language_req,openings,est_fee_cents,description_md,raw_jd,folder_path,status,opened_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'open',?)`,
    params: [code, r.client_id, card?.id ?? null, r.title, r.seniority || null, r.city || null, r.province_code || null, r.work_mode || null, r.worker_class, r.employment_type, r.salary_min ?? null, r.salary_max ?? null, r.salary_period, r.language_req, r.openings ?? 1, est, r.description ?? null, r.raw_jd ?? null, folder, nowIso()],
  }]);
  const st: Stmt[] = [audit("create", "requisition", id)];
  for (const [list, kind] of [[r.must, "must"], [r.nice, "nice"]] as const)
    for (const name of list) { const sid = await upsertSkill(name); st.push({ sql: "INSERT OR IGNORE INTO requisition_skills(requisition_id,skill_id,kind) VALUES(?,?,?)", params: [id, sid, kind] }); }
  for (const p of r.provinces) st.push({ sql: "INSERT OR IGNORE INTO requisition_provinces VALUES(?,?)", params: [id, p] });
  for (const w of r.work_auth) st.push({ sql: "INSERT OR IGNORE INTO requisition_work_auth VALUES(?,?)", params: [id, w] });
  await tx(st);
  for (const sub of ["JD", "Submissions", "Offers"]) await db().ensureDir(`${folder}/${sub}`);
  return id;
}

// ---------- candidates ----------
export interface CandInput {
  first_name: string; last_name: string; email?: string; phone?: string; linkedin_url?: string; city?: string; province_code?: string;
  current_title?: string; current_employer?: string; languages: string; work_auth?: string; salary_min?: number | null; salary_max?: number | null;
  skills: string[]; summary?: string; years_experience?: number | null; source?: string;
}
export async function findDuplicates(c: { email?: string; linkedin_url?: string; first_name: string; last_name: string }) {
  return q(`SELECT id, code, first_name, last_name, email FROM candidates WHERE anonymized_at IS NULL AND (
      (? <> '' AND email = ? COLLATE NOCASE) OR (? <> '' AND linkedin_url = ?) OR (lower(first_name)=lower(?) AND lower(last_name)=lower(?)))`,
    [c.email ?? "", c.email ?? "", c.linkedin_url ?? "", c.linkedin_url ?? "", c.first_name, c.last_name]);
}
export async function createCandidate(c: CandInput) {
  const code = await nextCode("CAN", "candidates");
  const folder = `Candidates/${safeName(`${c.first_name} ${c.last_name}`)} (${code})`;
  const id = await tx([{
    sql: `INSERT INTO candidates(code,first_name,last_name,email,phone,linkedin_url,city,province_code,current_title,current_employer,languages,work_auth,salary_expect_min_cents,salary_expect_max_cents,summary,years_experience,source,folder_path,next_follow_up_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    params: [code, c.first_name, c.last_name, c.email || null, c.phone || null, c.linkedin_url || null, c.city || null, c.province_code || null, c.current_title || null, c.current_employer || null, c.languages, c.work_auth || null, c.salary_min ?? null, c.salary_max ?? null, c.summary || null, c.years_experience ?? null, c.source || null, folder, null],
  }]);
  const st: Stmt[] = [audit("create", "candidate", id)];
  for (const name of c.skills) { const sid = await upsertSkill(name); st.push({ sql: "INSERT OR IGNORE INTO candidate_skills(candidate_id,skill_id) VALUES(?,?)", params: [id, sid] }); }
  await tx(st);
  for (const sub of ["Resumes", "Consent", "Offers", "Notes"]) await db().ensureDir(`${folder}/${sub}`);
  return id;
}

// ---------- pipeline ----------
export async function addToPipeline(candidateId: number, requisitionId: number) {
  const stage = await q1("SELECT id FROM pipeline_stages WHERE key='sourced'");
  const exists = await q1("SELECT id FROM applications WHERE candidate_id=? AND requisition_id=?", [candidateId, requisitionId]);
  if (exists) return exists.id as number;
  const id = await tx([{ sql: "INSERT INTO applications(candidate_id,requisition_id,stage_id) VALUES(?,?,?)", params: [candidateId, requisitionId, stage!.id] }]);
  await tx([{ sql: "INSERT INTO stage_history(application_id,to_stage_id) VALUES(?,?)", params: [id, stage!.id] }]);
  return id;
}
export async function moveApplication(appId: number, stageKey: string, note?: string) {
  const stage = await q1("SELECT id FROM pipeline_stages WHERE key=?", [stageKey]);
  const cur = await q1("SELECT stage_id FROM applications WHERE id=?", [appId]);
  if (!stage || !cur || cur.stage_id === stage.id) return;
  const now = nowIso();
  await tx([
    { sql: "UPDATE applications SET stage_id=?, stage_entered_at=?, status=CASE WHEN ?='placed' THEN 'placed' ELSE status END WHERE id=?", params: [stage.id, now, stageKey, appId] },
    { sql: "INSERT INTO stage_history(application_id,from_stage_id,to_stage_id,changed_at,note) VALUES(?,?,?,?,?)", params: [appId, cur.stage_id, stage.id, now, note ?? null] },
  ]);
}
export const rejectApplication = (appId: number, reason: string, by: "client" | "candidate" | "recruiter") =>
  tx([{ sql: "UPDATE applications SET status='rejected', outcome_reason=?, outcome_by=?, closed_at=? WHERE id=?", params: [reason, by, nowIso(), appId] }]);

// ---------- submissions ----------
export async function hasRtr(candidateId: number, clientId: number) {
  const r = await q1(`SELECT id FROM consents WHERE candidate_id=? AND type='right_to_represent' AND client_id=? AND withdrawn_at IS NULL AND (expires_at IS NULL OR expires_at>=?)`, [candidateId, clientId, today()]);
  return r?.id as number | undefined;
}
export async function logConsent(c: { candidate_id: number; type: string; client_id?: number | null; method: string; jurisdiction: string; expires_at?: string | null; note?: string; document_id?: number | null }) {
  return tx([{ sql: `INSERT INTO consents(candidate_id,type,client_id,method,jurisdiction,granted_at,expires_at,evidence_note,document_id) VALUES(?,?,?,?,?,?,?,?,?)`,
    params: [c.candidate_id, c.type, c.client_id ?? null, c.method, c.jurisdiction, today(), c.expires_at ?? null, c.note ?? null, c.document_id ?? null] }]);
}
/** Creates the submission row, moves the card, starts ownership and SLA. Throws if no Right-to-Represent. */
export async function createSubmission(appId: number, opts: { blind: boolean; documentId?: number | null; contactId?: number | null }) {
  const app = await q1(`SELECT a.id, a.candidate_id, r.client_id, r.id req_id FROM applications a JOIN requisitions r ON r.id=a.requisition_id WHERE a.id=?`, [appId]);
  if (!app) throw new Error("Application not found");
  const rtr = await hasRtr(app.candidate_id, app.client_id);
  if (!rtr) throw new Error("No active Right-to-Represent on file for this client");
  const now = nowIso();
  const hrs = await getSetting<number>("sla_feedback_hours", 48), esc = await getSetting<number>("sla_escalate_hours", 72);
  const sla = slaDates(now, hrs, esc);
  const subId = await tx([{
    sql: `INSERT INTO submissions(application_id,submitted_at,submitted_to_contact_id,is_blind,summary_document_id,rtr_consent_id,feedback_due_at,escalate_at) VALUES(?,?,?,?,?,?,?,?)`,
    params: [appId, now, opts.contactId ?? null, opts.blind ? 1 : 0, opts.documentId ?? null, rtr, sla.feedback_due_at, sla.escalate_at],
  }]);
  const months = (await q1("SELECT f.candidate_ownership_months m FROM requisitions r LEFT JOIN fee_agreements f ON f.id=r.fee_agreement_id WHERE r.id=?", [app.req_id]))?.m ?? 12;
  await tx([
    { sql: "INSERT OR IGNORE INTO candidate_client_ownership(candidate_id,client_id,submission_id,starts_at,expires_at) VALUES(?,?,?,?,?)", params: [app.candidate_id, app.client_id, subId, today(), addDays(today(), Math.round(months * 30.4))] },
    { sql: "UPDATE requisitions SET first_submit_at=COALESCE(first_submit_at,?) WHERE id=?", params: [now, app.req_id] },
  ]);
  await moveApplication(appId, "client_submitted");
  return subId;
}
export const recordFeedback = (subId: number, outcome: string, notes?: string) =>
  tx([{ sql: "UPDATE submissions SET feedback_received_at=?, feedback_outcome=?, feedback_notes=? WHERE id=?", params: [nowIso(), outcome, notes ?? null, subId] }]);

/** Other clients that already own this candidate, for conflict alerts. */
export const ownershipElsewhere = (candidateId: number, clientId: number) =>
  q(`SELECT o.expires_at, c.name client FROM candidate_client_ownership o JOIN clients c ON c.id=o.client_id WHERE o.candidate_id=? AND o.client_id<>? AND o.expires_at>=?`, [candidateId, clientId, today()]);

// ---------- placements & invoices ----------
export async function createPlacement(appId: number, p: { start_date: string; base_cents: number; fee_cents: number }) {
  const app = await q1(`SELECT a.id, r.fee_agreement_id, r.client_id FROM applications a JOIN requisitions r ON r.id=a.requisition_id WHERE a.id=?`, [appId]);
  const card = app?.fee_agreement_id ? await q1("SELECT guarantee_days FROM fee_agreements WHERE id=?", [app.fee_agreement_id]) : undefined;
  const g = card?.guarantee_days ?? 90;
  const id = await tx([{ sql: `INSERT INTO placements(application_id,fee_agreement_id,accepted_at,start_date,base_salary_cents,fee_cents,guarantee_ends_on) VALUES(?,?,?,?,?,?,?)`,
    params: [appId, app?.fee_agreement_id ?? null, nowIso(), p.start_date, p.base_cents, p.fee_cents, addDays(p.start_date, g)] }]);
  const st: Stmt[] = [];
  for (const d of [1, 30, 60, 90]) for (const who of ["candidate", "client"])
    st.push({ sql: "INSERT INTO placement_checkins(placement_id,day_mark,with_party,due_on) VALUES(?,?,?,?)", params: [id, d, who, addDays(p.start_date, d)] });
  await tx(st);
  await moveApplication(appId, "placed");
  await tx([{ sql: "UPDATE requisitions SET filled_at=COALESCE(filled_at,?), status='filled' WHERE id=(SELECT requisition_id FROM applications WHERE id=?)", params: [nowIso(), appId] }]);
  return id;
}

export interface InvoiceLineInput { description: string; qty: number; unit_cents: number }
export async function createInvoice(i: { client_id: number; placement_id?: number | null; lines: InvoiceLineInput[]; issue_date?: string; notes?: string }) {
  const client = await q1("SELECT * FROM clients WHERE id=?", [i.client_id]);
  const mode = await getSetting<"small_supplier" | "registered">("tax_mode", "small_supplier");
  const issue = i.issue_date ?? today();
  const terms = (await q1("SELECT payment_terms_days t FROM fee_agreements WHERE client_id=? AND is_default=1", [i.client_id]))?.t ?? 30;
  const sub = i.lines.reduce((a, l) => a + Math.round(l.qty * l.unit_cents), 0);
  const rates = client?.province_code ? await q("SELECT * FROM tax_rates WHERE province_code=? AND effective_from<=? AND (effective_to IS NULL OR effective_to>=?)", [client.province_code, issue, issue]) : [];
  const t = computeTax(sub, rates, mode);
  const year = issue.slice(0, 4);
  const n = (await q1("SELECT COUNT(*) n FROM invoices WHERE number LIKE ?", [`INV-${year}-%`]))!.n + 1;
  const number = `INV-${year}-${pad(n)}`;
  const note = mode === "small_supplier" ? await getSetting("small_supplier_note", "Small Supplier — No GST/HST charged") : null;
  const id = await tx([{
    sql: `INSERT INTO invoices(number,client_id,placement_id,issue_date,due_date,supply_province,tax_mode,subtotal_cents,tax_total_cents,total_cents,tax_note,status,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,'draft',?)`,
    params: [number, i.client_id, i.placement_id ?? null, issue, addDays(issue, terms), client?.province_code ?? null, mode, sub, t.total, sub + t.total, note, i.notes ?? null],
  }]);
  const st: Stmt[] = [audit("create", "invoice", id)];
  i.lines.forEach((l, k) => st.push({ sql: "INSERT INTO invoice_lines(invoice_id,description,quantity_milli,unit_price_cents,amount_cents,sort_order) VALUES(?,?,?,?,?,?)", params: [id, l.description, Math.round(l.qty * 1000), l.unit_cents, Math.round(l.qty * l.unit_cents), k] }));
  for (const l of t.lines) st.push({ sql: "INSERT INTO invoice_taxes(invoice_id,tax_type,rate_text,amount_cents,registration_no) VALUES(?,?,?,?,NULL)", params: [id, l.type, l.rateText, l.cents] });
  await tx(st);
  return id;
}
export async function recordPayment(invoiceId: number, amountCents: number, method: string, ref?: string) {
  await tx([{ sql: "INSERT INTO payments(invoice_id,received_on,amount_cents,method,reference) VALUES(?,?,?,?,?)", params: [invoiceId, today(), amountCents, method, ref ?? null] }]);
  const r = await q1("SELECT i.total_cents t, COALESCE((SELECT SUM(amount_cents) FROM payments WHERE invoice_id=i.id),0) p FROM invoices i WHERE id=?", [invoiceId]);
  await tx([{ sql: "UPDATE invoices SET status=? WHERE id=?", params: [r!.p >= r!.t ? "paid" : "partially_paid", invoiceId] }]);
}

// ---------- documents ----------
export async function registerDocument(d: { entity_type: string; entity_id: number; kind: string; rel_path: string; file_name: string; sha256?: string; size?: number; generated?: boolean }) {
  return tx([{ sql: "INSERT INTO documents(entity_type,entity_id,kind,rel_path,file_name,sha256,size_bytes,is_generated) VALUES(?,?,?,?,?,?,?,?)",
    params: [d.entity_type, d.entity_id, d.kind, d.rel_path, d.file_name, d.sha256 ?? null, d.size ?? null, d.generated ? 1 : 0] }]);
}

// ---------- reminders (idempotent via dedupe_key) ----------
export async function refreshReminders(now = new Date()) {
  const iso = now.toISOString().replace(/\.\d{3}Z$/, "Z");
  const t = iso.slice(0, 10);
  const st: Stmt[] = [];
  const add = (kind: string, et: string, eid: number, title: string, due: string, sev: string, key: string) =>
    st.push({ sql: "INSERT OR IGNORE INTO reminders(kind,entity_type,entity_id,title,due_at,severity,dedupe_key) VALUES(?,?,?,?,?,?,?)", params: [kind, et, eid, title, due, sev, key] });

  for (const s of await q(`SELECT s.id submission_id, s.feedback_due_at, s.escalate_at, c.first_name||' '||c.last_name candidate, cl.name client, r.title
      FROM submissions s JOIN applications a ON a.id=s.application_id JOIN candidates c ON c.id=a.candidate_id JOIN requisitions r ON r.id=a.requisition_id JOIN clients cl ON cl.id=r.client_id
      WHERE s.feedback_received_at IS NULL AND a.status='active' AND (s.sla_snoozed_until IS NULL OR s.sla_snoozed_until<?)`, [iso])) {
    const state = slaState(now, s.feedback_due_at, s.escalate_at);
    if (state !== "ok") add(state === "urgent" ? "sla_escalate" : "sla_feedback", "submission", s.submission_id, `${state === "urgent" ? "72h+" : "48h+"} no feedback: ${s.candidate} @ ${s.client} (${s.title})`, iso, state, `sla:${state}:${s.submission_id}`);
  }
  for (const c of await q("SELECT id, first_name, last_name, next_follow_up_at FROM candidates WHERE next_follow_up_at IS NOT NULL AND next_follow_up_at<=? AND status<>'do_not_contact'", [iso]))
    add("follow_up", "candidate", c.id, `Follow up with ${c.first_name} ${c.last_name}`, c.next_follow_up_at, "info", `fu:${c.id}:${c.next_follow_up_at}`);
  for (const k of await q(`SELECT k.id, k.day_mark, k.with_party, k.due_on, c.first_name, c.last_name FROM placement_checkins k JOIN placements p ON p.id=k.placement_id JOIN applications a ON a.id=p.application_id JOIN candidates c ON c.id=a.candidate_id WHERE k.completed_at IS NULL AND k.due_on<=?`, [t]))
    add("checkin", "placement", k.id, `Day ${k.day_mark} check-in with ${k.with_party}: ${k.first_name} ${k.last_name}`, k.due_on, "info", `ck:${k.id}`);
  for (const c of await q(`SELECT c.id, c.expires_at, ca.first_name, ca.last_name FROM consents c JOIN candidates ca ON ca.id=c.candidate_id WHERE c.withdrawn_at IS NULL AND c.expires_at IS NOT NULL AND c.expires_at<=?`, [addDays(t, 7)]))
    add("rtr_expiry", "consent", c.id, `Consent/RTR expiring ${c.expires_at}: ${c.first_name} ${c.last_name}`, c.expires_at, "warn", `cx:${c.id}`);
  for (const v of await q(`SELECT id, number, due_date FROM invoices WHERE status IN ('sent','partially_paid','draft') AND due_date<?`, [t]))
    add("invoice_overdue", "invoice", v.id, `Invoice ${v.number} overdue (due ${v.due_date})`, v.due_date, "urgent", `inv:${v.id}`);
  const th = await thresholdStatus(t);
  if (th.state !== "ok") add("threshold", "settings", 0, th.state === "over" ? "Over $30,000 small-supplier threshold: register for GST/HST" : `Approaching $30,000 threshold (${Math.round(th.pct)}%)`, iso, th.state === "over" ? "urgent" : "warn", `th:${th.state}:${t.slice(0, 7)}`);
  if (st.length) await tx(st);
}
export const openReminders = () => q(`SELECT * FROM reminders WHERE status IN ('open','snoozed') AND (snoozed_until IS NULL OR snoozed_until<=?) ORDER BY CASE severity WHEN 'urgent' THEN 0 WHEN 'warn' THEN 1 ELSE 2 END, due_at`, [nowIso()]);
export const completeReminder = (id: number) => tx([{ sql: "UPDATE reminders SET status='done', completed_at=? WHERE id=?", params: [nowIso(), id] }]);
export const snoozeReminder = (id: number, days: number) => tx([{ sql: "UPDATE reminders SET status='snoozed', snoozed_until=? WHERE id=?", params: [addDays(nowIso(), days), id] }]);

// ---------- revenue threshold ----------
export async function thresholdStatus(todayIso = today()) {
  const threshold = await getSetting<number>("small_supplier_threshold_cents", 3_000_000);
  const warn = await getSetting<number>("threshold_warn_pct", 80);
  const r = await q1("SELECT COALESCE(SUM(subtotal_cents),0) s FROM invoices WHERE status NOT IN ('draft','void') AND issue_date>? AND issue_date<=?", [addDays(todayIso, -365), todayIso]);
  const revenue = r!.s as number;
  const state = revenue > threshold ? "over" : revenue >= (threshold * warn) / 100 ? "warn" : "ok";
  return { revenue, threshold, pct: (revenue / threshold) * 100, state } as { revenue: number; threshold: number; pct: number; state: "ok" | "warn" | "over" };
}
export type { Row };

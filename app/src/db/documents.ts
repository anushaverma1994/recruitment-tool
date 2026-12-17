import { db, q, q1 } from "./adapter";
import { getSetting, registerDocument, createSubmission } from "./services";
import { buildInvoiceDocx, buildSubmissionDocx, type BusinessProfile } from "../lib/docgen";
import { cad, fmtDate, safeName, today } from "../lib/format";
import { matchCandidate } from "../lib/match";

export const getBusiness = async (): Promise<BusinessProfile & { gstNumber?: string }> => ({ name: "Your Recruiting Business", ...(await getSetting<any>("business_profile", {})) });

/** Builds the submission summary .docx, files it in the requisition folder, then records the submission. */
export async function submitCandidate(appId: number, blind: boolean) {
  const a = await q1(`SELECT a.id, a.candidate_id, a.match_breakdown, a.match_score, c.*, r.id req_id, r.title, r.code req_code, r.folder_path req_folder, r.client_id, r.language_req, r.salary_max_cents, cl.name client_name
      FROM applications a JOIN candidates c ON c.id=a.candidate_id JOIN requisitions r ON r.id=a.requisition_id JOIN clients cl ON cl.id=r.client_id WHERE a.id=?`, [appId]);
  if (!a) throw new Error("Application not found");
  // Gate first: createSubmission also checks, but we must not write a file for a blocked submission.
  const { hasRtr } = await import("./services");
  if (!(await hasRtr(a.candidate_id, a.client_id))) throw new Error("No active Right-to-Represent on file for this client. Log consent on the candidate first.");
  const skills = (await q("SELECT s.name FROM candidate_skills cs JOIN skills s ON s.id=cs.skill_id WHERE cs.candidate_id=?", [a.candidate_id])).map((s) => s.name);
  const rs = await q("SELECT s.name, rs.kind FROM requisition_skills rs JOIN skills s ON s.id=rs.skill_id WHERE rs.requisition_id=?", [a.req_id]);
  const provs = (await q("SELECT province_code p FROM requisition_provinces WHERE requisition_id=?", [a.req_id])).map((x) => x.p);
  const m = matchCandidate({ must: rs.filter((s) => s.kind === "must").map((s) => s.name), nice: rs.filter((s) => s.kind === "nice").map((s) => s.name), language: a.language_req, salaryMax: a.salary_max_cents, provinces: provs }, a, skills);
  const contact = await q1("SELECT * FROM client_contacts WHERE client_id=? ORDER BY is_primary DESC LIMIT 1", [a.client_id]);
  const bytes = await buildSubmissionDocx({
    business: await getBusiness(), blind, clientName: a.client_name, contactName: contact?.full_name, roleTitle: a.title, reqCode: a.req_code, date: fmtDate(today()),
    candidate: { name: `${a.first_name} ${a.last_name}`, code: a.code, title: a.current_title, employer: a.current_employer, location: [blind ? "" : a.city, a.province_code].filter(Boolean).join(", "), languages: a.languages, workAuth: a.work_auth,
      salary: a.salary_expect_min_cents ? `${cad(a.salary_expect_min_cents)}${a.salary_expect_max_cents ? ` – ${cad(a.salary_expect_max_cents)}` : ""}` : undefined, years: a.years_experience, skills, summary: a.summary, email: a.email, phone: a.phone },
    matchScore: m.score, highlights: m.highlights, gaps: m.gaps,
  });
  const fileName = safeName(`${blind ? "Blind" : "Submission"}_${blind ? a.code : `${a.first_name}${a.last_name}`}_${today()}`) + ".docx";
  const rel = `${a.req_folder}/Submissions/${fileName}`;
  const saved = await db().saveBytes(rel, bytes);
  const docId = await registerDocument({ entity_type: "application", entity_id: appId, kind: blind ? "blind_resume" : "submission_summary", rel_path: rel, file_name: fileName, sha256: saved.sha256, size: saved.size, generated: true });
  const subId = await createSubmission(appId, { blind, documentId: docId, contactId: contact?.id ?? null });
  return { subId, docId, fileName, rel, bytes };
}

export async function buildInvoiceFile(invoiceId: number) {
  const inv = await q1("SELECT i.*, c.name client_name, c.billing_email, c.city, c.province_code cprov, c.folder_path, c.address_line1 FROM invoices i JOIN clients c ON c.id=i.client_id WHERE i.id=?", [invoiceId]);
  if (!inv) throw new Error("Invoice not found");
  const lines = await q("SELECT * FROM invoice_lines WHERE invoice_id=? ORDER BY sort_order", [invoiceId]);
  const taxes = await q("SELECT * FROM invoice_taxes WHERE invoice_id=?", [invoiceId]);
  const biz = await getBusiness();
  const terms = Math.round((new Date(inv.due_date).getTime() - new Date(inv.issue_date).getTime()) / 86400000);
  const bytes = await buildInvoiceDocx({
    business: inv.tax_mode === "registered" ? biz : { ...biz, gstNumber: undefined }, number: inv.number, issueDate: inv.issue_date, dueDate: inv.due_date, terms,
    client: { name: inv.client_name, email: inv.billing_email, address: [inv.address_line1, inv.city, inv.cprov].filter(Boolean).join(", ") || undefined },
    lines: lines.map((l) => ({ description: l.description, qty: l.quantity_milli / 1000, unit: l.unit_price_cents, amount: l.amount_cents })), subtotal: inv.subtotal_cents,
    taxes: taxes.map((t) => ({ type: t.tax_type, rate: t.rate_text, amount: t.amount_cents })), total: inv.total_cents, taxNote: inv.tax_note, notes: inv.notes,
  });
  const fileName = `${inv.number}.docx`, rel = `${inv.folder_path}/_Invoices/${fileName}`;
  const saved = await db().saveBytes(rel, bytes);
  const docId = await registerDocument({ entity_type: "invoice", entity_id: invoiceId, kind: "invoice", rel_path: rel, file_name: fileName, sha256: saved.sha256, size: saved.size, generated: true });
  await db().tx([{ sql: "UPDATE invoices SET document_id=? WHERE id=?", params: [docId, invoiceId] }]);
  return { rel, fileName, bytes };
}

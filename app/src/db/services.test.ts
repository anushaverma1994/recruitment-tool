import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { createMemoryAdapter } from "./memoryAdapter";
import { setAdapter, q, q1, run } from "./adapter";
import * as S from "./services";

let clientId = 0, reqId = 0, candId = 0, appId = 0;

beforeAll(async () => {
  const a = await createMemoryAdapter(readFileSync("src-tauri/migrations/0001_init.sql", "utf8"));
  setAdapter(a);
});

describe("end to end", () => {
  it("client, fee card, requisition with estimated fee", async () => {
    clientId = await S.createClient({ name: "Acme: Corp/Inc", province_code: "ON", city: "Toronto" });
    expect((await q1("SELECT folder_path f FROM clients WHERE id=?", [clientId]))!.f).toBe("Clients/Acme CorpInc");
    await S.createFeeCard({ client_id: clientId, name: "Std", fee_type: "contingency_pct", pct: 20, flat: null, retainer: null, hourly: null, min_fee: null, guarantee_days: 90, remedy: "replacement", terms: 30 });
    reqId = await S.createRequisition({ client_id: clientId, title: "Data Analyst", worker_class: "T4", employment_type: "permanent", language_req: "EN", salary_period: "year", salary_min: 9_000_000, salary_max: 10_000_000, must: ["SQL"], nice: ["Tableau"], provinces: ["ON"], work_auth: ["CITIZEN", "PR"] });
    const r = await q1("SELECT code, est_fee_cents e FROM requisitions WHERE id=?", [reqId]);
    expect(r!.code).toBe("REQ-0001"); expect(r!.e).toBe(2_000_000);
  });
  it("candidate dup detection + pipeline", async () => {
    candId = await S.createCandidate({ first_name: "Jane", last_name: "Doe", email: "jane@x.ca", languages: "EN", skills: ["SQL"] });
    expect((await S.findDuplicates({ first_name: "J", last_name: "D", email: "JANE@x.ca" })).length).toBe(1);
    appId = await S.addToPipeline(candId, reqId);
    expect(await S.addToPipeline(candId, reqId)).toBe(appId);
  });
  it("submission blocked without RTR, works with it, SLA reminders fire", async () => {
    await expect(S.createSubmission(appId, { blind: false })).rejects.toThrow(/Right-to-Represent/);
    await S.logConsent({ candidate_id: candId, type: "right_to_represent", client_id: clientId, method: "email", jurisdiction: "PIPEDA" });
    const subId = await S.createSubmission(appId, { blind: true });
    expect((await q1("SELECT ps.key k FROM applications a JOIN pipeline_stages ps ON ps.id=a.stage_id WHERE a.id=?", [appId]))!.k).toBe("client_submitted");
    await S.refreshReminders(new Date(Date.now() + 49 * 3600_000));
    expect((await q("SELECT * FROM reminders WHERE kind='sla_feedback'")).length).toBe(1);
    await S.refreshReminders(new Date(Date.now() + 49 * 3600_000)); // idempotent
    expect((await q("SELECT * FROM reminders WHERE kind='sla_feedback'")).length).toBe(1);
    await S.recordFeedback(subId, "interview");
    expect((await q("SELECT * FROM v_sla_overdue")).length).toBe(0);
    expect((await S.ownershipElsewhere(candId, clientId + 99)).length).toBe(1);
  });
  it("placement, check-ins, small supplier invoice and threshold", async () => {
    const pid = await S.createPlacement(appId, { start_date: "2027-03-01", base_cents: 10_000_000, fee_cents: 2_000_000 });
    expect((await q("SELECT * FROM placement_checkins WHERE placement_id=?", [pid])).length).toBe(8);
    expect((await q1("SELECT guarantee_ends_on g FROM placements WHERE id=?", [pid]))!.g).toBe("2027-05-30");
    const inv = await S.createInvoice({ client_id: clientId, placement_id: pid, lines: [{ description: "Placement fee", qty: 1, unit_cents: 2_000_000 }] });
    const row = await q1("SELECT * FROM invoices WHERE id=?", [inv]);
    expect(row!.tax_total_cents).toBe(0); expect(row!.tax_note).toMatch(/Small Supplier/); expect(row!.number).toMatch(/^INV-\d{4}-0001$/);
    await run("UPDATE invoices SET status='sent' WHERE id=?", [inv]);
    expect((await S.thresholdStatus()).state).toBe("ok");
    await run("UPDATE invoices SET subtotal_cents=2500000 WHERE id=?", [inv]);
    expect((await S.thresholdStatus()).state).toBe("warn");
    await run("UPDATE invoices SET subtotal_cents=3500000 WHERE id=?", [inv]);
    expect((await S.thresholdStatus()).state).toBe("over");
  });
  it("registered mode charges HST for Ontario client", async () => {
    await S.setSetting("tax_mode", "registered");
    const inv = await S.createInvoice({ client_id: clientId, lines: [{ description: "Fee", qty: 1, unit_cents: 1_000_000 }] });
    const row = await q1("SELECT * FROM invoices WHERE id=?", [inv]);
    expect(row!.tax_total_cents).toBe(130_000); expect(row!.tax_note).toBeNull();
  });
});

describe("documents", () => {
  it("submission file is gated by RTR and recorded", async () => {
    const { submitCandidate, buildInvoiceFile } = await import("./documents");
    const c2 = await S.createCandidate({ first_name: "Sam", last_name: "Roy", languages: "BILINGUAL", skills: ["SQL"] });
    const a2 = await S.addToPipeline(c2, reqId);
    await expect(submitCandidate(a2, false)).rejects.toThrow(/Right-to-Represent/);
    expect((await q("SELECT * FROM documents WHERE kind='submission_summary'")).length).toBe(0);
    await S.logConsent({ candidate_id: c2, type: "right_to_represent", client_id: clientId, method: "email", jurisdiction: "PIPEDA" });
    const r = await submitCandidate(a2, true);
    expect(r.rel).toMatch(/Submissions\/Blind_CAN-0002_/);
    expect((await q1("SELECT is_blind b FROM submissions WHERE id=?", [r.subId]))!.b).toBe(1);
    const inv = (await q1("SELECT id FROM invoices LIMIT 1"))!.id;
    expect((await buildInvoiceFile(inv)).fileName).toMatch(/^INV-/);
  });
});

import { describe, it, expect } from "vitest";
import { buildSubmissionDocx, buildInvoiceDocx } from "./docgen";

const isDocx = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b; // zip magic "PK"
const bz = { name: "Sample Recruiting", email: "v@x.ca" };

describe("docgen", () => {
  it("builds submission docx (normal + blind)", async () => {
    const base = { business: bz, clientName: "Acme", roleTitle: "Analyst", reqCode: "REQ-0001", date: "2026-12-17", blind: false,
      candidate: { name: "Jane Doe", code: "CAN-0001", languages: "BILINGUAL", skills: ["SQL"], title: "Analyst", employer: "Foo" }, highlights: ["SQL 5y"], gaps: [] };
    expect(isDocx(await buildSubmissionDocx(base))).toBe(true);
    expect(isDocx(await buildSubmissionDocx({ ...base, blind: true }))).toBe(true);
  });
  it("builds invoice docx", async () => {
    const b = await buildInvoiceDocx({ business: bz, number: "INV-2026-0001", issueDate: "2026-12-17", dueDate: "2027-01-16", terms: 30, client: { name: "Acme" },
      lines: [{ description: "Placement", qty: 1, unit: 100, amount: 100 }], subtotal: 100, taxes: [], total: 100, taxNote: "Small Supplier — No GST/HST charged" });
    expect(isDocx(b)).toBe(true);
  });
});

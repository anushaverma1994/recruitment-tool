import { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType, BorderStyle, ShadingType, HeadingLevel } from "docx";
import { cad } from "./format";

const SAGE = "5F6F52", GREY = "6B665C";
const p = (text: string, o: { bold?: boolean; size?: number; color?: string; align?: (typeof AlignmentType)[keyof typeof AlignmentType]; after?: number } = {}) =>
  new Paragraph({ alignment: o.align, spacing: { after: o.after ?? 80 }, children: [new TextRun({ text, bold: o.bold, size: o.size ?? 21, color: o.color, font: "Calibri" })] });
const h = (text: string) => new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 240, after: 80 }, border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: SAGE, space: 2 } }, children: [new TextRun({ text, bold: true, size: 24, color: SAGE, font: "Calibri" })] });
const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const cell = (text: string, o: { bold?: boolean; w?: number; fill?: string; right?: boolean } = {}) =>
  new TableCell({ width: o.w ? { size: o.w, type: WidthType.PERCENTAGE } : undefined, shading: o.fill ? { type: ShadingType.CLEAR, fill: o.fill, color: "auto" } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 }, borders: { top: none, left: none, right: none, bottom: { style: BorderStyle.SINGLE, size: 4, color: "DDD8CE" } },
    children: [p(text, { bold: o.bold, align: o.right ? AlignmentType.RIGHT : undefined })] });
const kv = (rows: [string, string][]) => new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: rows.map(([k, v]) => new TableRow({ children: [cell(k, { bold: true, w: 28, fill: "F4F1EA" }), cell(v, { w: 72 })] })) });

export interface BusinessProfile { name: string; email?: string; phone?: string; address?: string }
export interface SubmissionData {
  business: BusinessProfile; blind: boolean; clientName: string; contactName?: string; roleTitle: string; reqCode: string; date: string;
  candidate: { name: string; code: string; title?: string; location?: string; languages: string; workAuth?: string; salary?: string; availability?: string; years?: number | null; skills: string[]; summary?: string; email?: string; phone?: string; employer?: string };
  matchScore?: number | null; highlights: string[]; gaps: string[]; recruiterNotes?: string;
}
const AUTH: Record<string, string> = { CITIZEN: "Canadian citizen", PR: "Permanent resident", OPEN_WP: "Open work permit", CLOSED_WP: "Closed work permit", LMIA_REQUIRED: "LMIA required" };
const LANG: Record<string, string> = { EN: "English", FR: "French", BILINGUAL: "Bilingual (English/French)" };
export const authLabel = (a?: string | null) => (a ? AUTH[a] ?? a : "Not confirmed");

export async function buildSubmissionDocx(d: SubmissionData): Promise<Uint8Array> {
  const c = d.candidate;
  const name = d.blind ? `Candidate ${c.code}` : c.name;
  const kids: any[] = [
    p(d.business.name, { bold: true, size: 32, color: SAGE, after: 0 }),
    p([d.business.email, d.business.phone].filter(Boolean).join("  ·  "), { color: GREY, size: 18, after: 200 }),
    p(`Candidate Submission${d.blind ? " (Blind)" : ""}`, { bold: true, size: 36, after: 40 }),
    p(`${d.roleTitle}  ·  ${d.reqCode}  ·  ${d.clientName}${d.contactName ? ` (attn. ${d.contactName})` : ""}`, { color: GREY, after: 40 }),
    p(d.date, { color: GREY, size: 19, after: 160 }),
    h("Candidate snapshot"),
    kv([
      ["Candidate", name],
      ["Current role", c.title ? (d.blind ? c.title : `${c.title}${c.employer ? ` at ${c.employer}` : ""}`) : "—"],
      ["Location", c.location ?? "—"],
      ["Experience", c.years != null ? `${c.years} years` : "—"],
      ["Languages", LANG[c.languages] ?? c.languages],
      ["Work authorization (Canada)", authLabel(c.workAuth)],
      ["Salary expectation (CAD)", c.salary ?? "To be discussed"],
      ["Availability", c.availability ?? "To be confirmed"],
      ...(d.blind ? [] : ([["Contact", [c.email, c.phone].filter(Boolean).join("  ·  ") || "—"]] as [string, string][])),
    ]),
  ];
  if (d.matchScore != null) kids.push(h("Fit against requirements"), p(`Match score: ${d.matchScore}/100`, { bold: true }));
  if (d.highlights.length) d.highlights.forEach((x) => kids.push(new Paragraph({ bullet: { level: 0 }, children: [new TextRun({ text: x, size: 21, font: "Calibri" })] })));
  if (d.gaps.length) { kids.push(p("Points to probe:", { bold: true })); d.gaps.forEach((x) => kids.push(new Paragraph({ bullet: { level: 0 }, children: [new TextRun({ text: x, size: 21, font: "Calibri" })] }))); }
  if (c.skills.length) kids.push(h("Key skills"), p(c.skills.join("  ·  ")));
  if (c.summary) kids.push(h("Summary"), p(c.summary));
  if (d.recruiterNotes) kids.push(h("Recruiter notes"), p(d.recruiterNotes));
  kids.push(p(""), p("Submitted with the candidate's consent (Right-to-Represent on file). Please treat this information as confidential under applicable Canadian privacy law.", { size: 17, color: GREY }));
  const doc = new Document({ creator: d.business.name, title: `Submission ${name}`, sections: [{ properties: { page: { margin: { top: 1000, bottom: 1000, left: 1100, right: 1100 } } }, children: kids }] });
  return new Uint8Array(await Packer.toArrayBuffer(doc)); // toBuffer is Node-only; fails in the webview
}

export interface InvoiceData {
  business: BusinessProfile & { gstNumber?: string }; number: string; issueDate: string; dueDate: string; terms: number;
  client: { name: string; address?: string; email?: string };
  lines: { description: string; qty: number; unit: number; amount: number }[]; subtotal: number;
  taxes: { type: string; rate: string; amount: number }[]; total: number; taxNote?: string | null; notes?: string | null;
}
export async function buildInvoiceDocx(d: InvoiceData): Promise<Uint8Array> {
  const kids: any[] = [
    p(d.business.name, { bold: true, size: 32, color: SAGE, after: 0 }),
    p([d.business.address, d.business.email, d.business.phone].filter(Boolean).join("  ·  "), { color: GREY, size: 18, after: 0 }),
    ...(d.business.gstNumber ? [p(`GST/HST No. ${d.business.gstNumber}`, { size: 18, color: GREY })] : []),
    p("INVOICE", { bold: true, size: 40, align: AlignmentType.RIGHT, after: 0 }),
    p(`${d.number}`, { bold: true, align: AlignmentType.RIGHT, after: 0 }),
    p(`Issued ${d.issueDate}  ·  Due ${d.dueDate} (Net ${d.terms})`, { align: AlignmentType.RIGHT, color: GREY, after: 200 }),
    p("Bill to", { bold: true, color: SAGE, after: 0 }), p(d.client.name, { bold: true, after: 0 }),
    ...(d.client.address ? [p(d.client.address, { after: 0 })] : []), ...(d.client.email ? [p(d.client.email)] : []),
    p(""),
    new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [
      new TableRow({ tableHeader: true, children: [cell("Description", { bold: true, w: 52, fill: "E4EADC" }), cell("Qty", { bold: true, w: 10, fill: "E4EADC", right: true }), cell("Unit price", { bold: true, w: 19, fill: "E4EADC", right: true }), cell("Amount", { bold: true, w: 19, fill: "E4EADC", right: true })] }),
      ...d.lines.map((l) => new TableRow({ children: [cell(l.description, { w: 52 }), cell(String(l.qty), { w: 10, right: true }), cell(cad(l.unit), { w: 19, right: true }), cell(cad(l.amount), { w: 19, right: true })] })),
    ] }),
    p(""),
    p(`Subtotal: ${cad(d.subtotal)}`, { align: AlignmentType.RIGHT }),
    ...d.taxes.map((t) => p(`${t.type} (${t.rate}): ${cad(t.amount)}`, { align: AlignmentType.RIGHT })),
    p(`Total (CAD): ${cad(d.total)}`, { bold: true, size: 26, align: AlignmentType.RIGHT, after: 200 }),
  ];
  if (d.taxNote) kids.push(p(d.taxNote, { bold: true, color: SAGE }));
  if (d.notes) kids.push(p(d.notes));
  kids.push(p(`Payment terms: Net ${d.terms} days. Thank you for your business.`, { color: GREY, size: 18 }));
  const doc = new Document({ creator: d.business.name, title: `Invoice ${d.number}`, sections: [{ properties: { page: { margin: { top: 1000, bottom: 1000, left: 1100, right: 1100 } } }, children: kids }] });
  return new Uint8Array(await Packer.toArrayBuffer(doc)); // toBuffer is Node-only; fails in the webview
}

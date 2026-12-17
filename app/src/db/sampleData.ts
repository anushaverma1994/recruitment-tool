// Fictional demo data: "XYZ" names are made up and do not refer to any real company or person.
import { q, q1, tx } from "./adapter";
import { addToPipeline, createCandidate, createClient, createFeeCard, createRequisition, createSubmission, logConsent, moveApplication } from "./services";
import { matchCandidate } from "../lib/match";
import { addDays, today } from "../lib/format";

const JD = `Intermediate Full-Stack Developer
XYZ Cedarbrook Software Inc. - Calgary, AB (Hybrid, 3 days in office)
Salary: $90,000 - $110,000 per year
Permanent, full-time

Must have:
- 3+ years building web applications
- TypeScript, React and Node.js
- PostgreSQL

Nice to have:
- AWS
- Docker

Must be legally entitled to work in Canada.`;

const PEOPLE = [
  { first_name: "Avery", last_name: "Demo-Lindqvist", title: "Full-Stack Developer", city: "Calgary", prov: "AB", lang: "EN", auth: "CITIZEN", min: 95000, max: 105000, years: 4, skills: ["TypeScript", "React", "Node.js", "PostgreSQL", "Docker"], stage: "client_submitted" },
  { first_name: "Jordan", last_name: "Demo-Okafor", title: "Software Developer", city: "Edmonton", prov: "AB", lang: "BILINGUAL", auth: "PR", min: 88000, max: 98000, years: 3, skills: ["TypeScript", "React", "Node.js", "AWS"], stage: "screen_scheduled" },
  { first_name: "Morgan", last_name: "Demo-Tremblay", title: "Front-End Developer", city: "Vancouver", prov: "BC", lang: "EN", auth: "OPEN_WP", min: 100000, max: 115000, years: 5, skills: ["React", "TypeScript", "CSS"], stage: "reached_out" },
  { first_name: "Riley", last_name: "Demo-Nguyen", title: "Junior Developer", city: "Calgary", prov: "AB", lang: "EN", auth: "CITIZEN", min: 70000, max: 80000, years: 2, skills: ["JavaScript", "Node.js", "PostgreSQL"], stage: "sourced" },
];

export async function hasAnyData() {
  return ((await q1("SELECT COUNT(*) n FROM clients"))?.n ?? 0) > 0;
}

export async function seedSampleData() {
  const clientId = await createClient({ name: "XYZ Cedarbrook Software Inc. (sample)", industry: "Software", city: "Calgary", province_code: "AB", billing_email: "accounts@xyz-cedarbrook.example", preferred_language: "EN", notes: "Fictional demo client." });
  await createFeeCard({ client_id: clientId, name: "Standard contingency", fee_type: "contingency_pct", pct: 18, flat: null, retainer: null, hourly: null, min_fee: 1200000, guarantee_days: 90, remedy: "replacement", terms: 30 });
  const reqId = await createRequisition({
    client_id: clientId, title: "Intermediate Full-Stack Developer", city: "Calgary", province_code: "AB", work_mode: "hybrid", worker_class: "T4", employment_type: "permanent",
    language_req: "EN", salary_min: 9000000, salary_max: 11000000, salary_period: "year", seniority: "intermediate",
    must: ["TypeScript", "React", "Node.js", "PostgreSQL"], nice: ["AWS", "Docker"], provinces: ["AB", "BC"], work_auth: ["CITIZEN", "PR", "OPEN_WP"], raw_jd: JD, description: JD,
  });
  const reqSk = await q("SELECT s.name, rs.kind FROM requisition_skills rs JOIN skills s ON s.id=rs.skill_id WHERE rs.requisition_id=?", [reqId]);
  for (const p of PEOPLE) {
    const id = await createCandidate({ first_name: p.first_name, last_name: p.last_name, email: `${p.first_name.toLowerCase()}@candidate.example`, city: p.city, province_code: p.prov, current_title: p.title, languages: p.lang, work_auth: p.auth, salary_min: p.min * 100, salary_max: p.max * 100, skills: p.skills, years_experience: p.years, source: "sample", summary: "Fictional sample candidate." });
    const c = await q1("SELECT * FROM candidates WHERE id=?", [id]);
    const m = matchCandidate({ must: reqSk.filter((s) => s.kind === "must").map((s) => s.name), nice: reqSk.filter((s) => s.kind === "nice").map((s) => s.name), language: "EN", salaryMax: 11000000, provinces: ["AB", "BC"] }, c!, p.skills);
    const appId = await addToPipeline(id, reqId);
    await tx([{ sql: "UPDATE applications SET match_score=?, match_breakdown=? WHERE id=?", params: [m.score, JSON.stringify(m), appId] }]);
    if (p.stage === "client_submitted") {
      await logConsent({ candidate_id: id, type: "right_to_represent", client_id: clientId, method: "email", jurisdiction: "AB_PIPA", expires_at: addDays(today(), 90), note: "Sample RTR" });
      await createSubmission(appId, { blind: false });
    } else if (p.stage !== "sourced") await moveApplication(appId, p.stage);
  }
  return { clientId, reqId };
}

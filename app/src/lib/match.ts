import type { Row } from "../db/adapter";
export interface MatchResult { score: number; breakdown: Record<string, number>; highlights: string[]; gaps: string[] }
/** Simple explainable match (full engine with seniority/language/salary weights lands in Phase 2). */
export function matchCandidate(req: { must: string[]; nice: string[]; province?: string | null; language: string; salaryMax?: number | null; provinces: string[] }, c: Row, skills: string[]): MatchResult {
  const have = new Set(skills.map((s) => s.toLowerCase()));
  const mustHit = req.must.filter((s) => have.has(s.toLowerCase())), niceHit = req.nice.filter((s) => have.has(s.toLowerCase()));
  const must = req.must.length ? (mustHit.length / req.must.length) * 50 : 50, nice = req.nice.length ? (niceHit.length / req.nice.length) * 15 : 15;
  const okProv = !c.province_code || !req.provinces.length || req.provinces.includes(c.province_code);
  const loc = okProv ? 15 : 0;
  const langOk = req.language === "EN" || c.languages === "BILINGUAL" || c.languages === req.language;
  const lang = langOk ? 10 : 0;
  const sal = !req.salaryMax || !c.salary_expect_min_cents || c.salary_expect_min_cents <= req.salaryMax ? 10 : 0;
  const highlights = [...(mustHit.length ? [`Must-have skills: ${mustHit.join(", ")} (${mustHit.length}/${req.must.length})`] : []), ...(niceHit.length ? [`Nice-to-have: ${niceHit.join(", ")}`] : []), ...(okProv && c.province_code ? [`Located in an eligible province (${c.province_code})`] : []), ...(langOk ? [] : [])];
  const gaps = [...req.must.filter((s) => !have.has(s.toLowerCase())).map((s) => `No ${s} listed`), ...(okProv ? [] : [`Located in ${c.province_code}, outside eligible provinces`]), ...(langOk ? [] : [`Language: requires ${req.language}`]), ...(sal ? [] : ["Salary expectation above band"])];
  return { score: Math.round(must + nice + loc + lang + sal), breakdown: { must, nice, loc, lang, sal }, highlights, gaps };
}

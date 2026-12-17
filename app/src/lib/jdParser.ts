// Rule-based job description parser. Output is a draft the user reviews and edits.
export interface JobDraft {
  title: string; city: string; province: string; workMode: "" | "onsite" | "hybrid" | "remote";
  salaryMinCents: number | null; salaryMaxCents: number | null; salaryPeriod: "year" | "hour";
  workerClass: "T4" | "T4A_CONTRACTOR" | "EOR"; employmentType: "permanent" | "contract" | "temp_to_perm" | "part_time";
  language: "EN" | "FR" | "BILINGUAL"; must: string[]; nice: string[]; confidence: number;
}

const PROV: Record<string, string> = {
  ontario: "ON", quebec: "QC", québec: "QC", "british columbia": "BC", alberta: "AB", manitoba: "MB", saskatchewan: "SK",
  "nova scotia": "NS", "new brunswick": "NB", "newfoundland and labrador": "NL", newfoundland: "NL",
  "prince edward island": "PE", yukon: "YT", "northwest territories": "NT", nunavut: "NU",
};
const CODES = ["ON", "QC", "BC", "AB", "MB", "SK", "NS", "NB", "NL", "PE", "YT", "NT", "NU"];
const CITIES = ["Toronto","Ottawa","Mississauga","Brampton","Hamilton","London","Waterloo","Kitchener","Markham","Vaughan","Montreal","Montréal","Quebec City","Québec","Laval","Gatineau","Vancouver","Burnaby","Surrey","Victoria","Calgary","Edmonton","Winnipeg","Regina","Saskatoon","Halifax","Moncton","Fredericton","St. John's","Charlottetown","Whitehorse","Yellowknife","Iqaluit"];

export const SKILL_DICT = [
  "SQL","Python","R","Java","JavaScript","TypeScript","React","Node.js","C#",".NET","C++","Go","Rust","PHP","Ruby","Swift","Kotlin",
  "AWS","Azure","GCP","Docker","Kubernetes","Terraform","Linux","Git","CI/CD","REST","GraphQL",
  "Tableau","Power BI","Excel","Looker","Snowflake","Databricks","Spark","Airflow","dbt","ETL","Machine Learning","Data Analysis","Statistics",
  "Salesforce","SAP","Workday","NetSuite","QuickBooks","Project Management","Agile","Scrum","JIRA","PMP",
  "Accounting","CPA","Payroll","Recruitment","Sourcing","HRIS","Customer Service","Sales","Negotiation","Marketing","SEO","Figma","UX","Product Management",
  "Cybersecurity","Networking","ITIL","Nursing","Welding","Bilingual",
];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const has = (text: string, skill: string) => new RegExp(`(?<![A-Za-z0-9])${esc(skill)}(?![A-Za-z0-9])`, "i").test(text);

function money(s: string, k: boolean) {
  let n = parseFloat(s.replace(/,/g, ""));
  if (k || n < 1000 && /k/i.test(s)) n *= 1000;
  return n;
}

export function parseJD(raw: string): JobDraft {
  const text = raw.replace(/\r/g, "");
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  let hits = 0;
  const title = (lines.find((l) => l.length < 90 && !/^(about|job|location|salary|apply)/i.test(l)) ?? "").replace(/^(job title|title|position)\s*[:\-]\s*/i, "");
  if (title) hits++;

  // salary: "$85,000 - $100,000", "$85K–$100K", "$45/hr", "$45 - $60 per hour"
  let salaryMinCents: number | null = null, salaryMaxCents: number | null = null, salaryPeriod: "year" | "hour" = "year";
  const range = text.match(/\$\s*([\d,]+(?:\.\d+)?)\s*(k)?\s*(?:-|–|—|to)\s*\$?\s*([\d,]+(?:\.\d+)?)\s*(k)?(\s*(?:\/|per|an?)\s*(?:hr|hour))?/i);
  const single = text.match(/\$\s*([\d,]+(?:\.\d+)?)\s*(k)?\s*(\/\s*(?:hr|hour)|per hour)/i);
  if (range) {
    const kk = !!(range[2] || range[4]);
    salaryMinCents = Math.round(money(range[1], kk) * 100);
    salaryMaxCents = Math.round(money(range[3], kk) * 100);
    if (range[5]) salaryPeriod = "hour";
    hits++;
  } else if (single) {
    salaryMinCents = salaryMaxCents = Math.round(money(single[1], !!single[2]) * 100);
    salaryPeriod = "hour"; hits++;
  }
  if (salaryPeriod === "year" && salaryMinCents != null && salaryMinCents < 2_000_000) salaryPeriod = "hour"; // < $20k/yr is surely hourly

  // location
  let city = CITIES.find((c) => has(text, c)) ?? "";
  let province = "";
  const lower = text.toLowerCase();
  for (const [name, code] of Object.entries(PROV)) if (lower.includes(name)) { province = code; break; }
  if (!province) {
    const m = text.match(new RegExp(`,\\s*(${CODES.join("|")})\\b`));
    if (m) province = m[1];
  }
  if (city) hits++;
  if (province) hits++;
  const qcCities = ["Montreal","Montréal","Quebec City","Québec","Laval","Gatineau"];
  if (!province && qcCities.includes(city)) province = "QC";

  const workMode = /\bhybrid\b/i.test(text) ? "hybrid" : /\b(fully )?remote\b/i.test(text) ? "remote" : /\bon-?site\b|\bin[- ]office\b/i.test(text) ? "onsite" : "";
  if (workMode) hits++;

  const workerClass = /\b(employer of record|EOR)\b/i.test(text) ? "EOR" : /\b(contractor|T4A|independent|incorporated|C2C)\b/i.test(text) ? "T4A_CONTRACTOR" : "T4";
  const employmentType = /contract(?!or)/i.test(text) && /\b(\d+[- ]month|term|contract)\b/i.test(text) ? "contract"
    : /part[- ]time/i.test(text) ? "part_time" : /contract[- ]to[- ]hire|temp[- ]to[- ]perm/i.test(text) ? "temp_to_perm" : "permanent";

  const bilingual = /bilingual|bilingue|English and French|French and English|anglais et fran/i.test(text);
  const frOnly = /french (is )?required|fran[cç]ais (requis|exigé)/i.test(text);
  const language = bilingual ? "BILINGUAL" : frOnly ? "FR" : "EN";

  // skills: must vs nice by section headings
  const niceIdx = text.search(/nice[- ]to[- ]have|asset|preferred|bonus points|an asset/i);
  const mustPart = niceIdx > 0 ? text.slice(0, niceIdx) : text;
  const nicePart = niceIdx > 0 ? text.slice(niceIdx) : "";
  const must = SKILL_DICT.filter((s) => has(mustPart, s));
  const nice = SKILL_DICT.filter((s) => !must.includes(s) && has(nicePart, s));
  if (must.length) hits++;

  return { title, city, province, workMode, salaryMinCents, salaryMaxCents, salaryPeriod, workerClass, employmentType, language, must, nice, confidence: Math.min(1, hits / 6) };
}

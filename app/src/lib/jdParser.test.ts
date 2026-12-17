import { describe, it, expect } from "vitest";
import { parseJD } from "./jdParser";
import { computeTax, thresholdState, lastFourQuarters } from "./tax";
import { estimateFee } from "./fees";
import { slaDates, slaState } from "./sla";
import { safeName, addDays } from "./format";

describe("parseJD", () => {
  const jd = `Senior Data Analyst
Acme Corp - Toronto, Ontario (Hybrid)
Salary: $95,000 - $115,000 per year
Must have: SQL, Python, Tableau, 5+ years.
Nice to have: Snowflake, Power BI. Bilingual an asset.`;
  const d = parseJD(jd);
  it("extracts basics", () => {
    expect(d.title).toBe("Senior Data Analyst");
    expect(d.city).toBe("Toronto"); expect(d.province).toBe("ON"); expect(d.workMode).toBe("hybrid");
    expect(d.salaryMinCents).toBe(9_500_000); expect(d.salaryMaxCents).toBe(11_500_000); expect(d.salaryPeriod).toBe("year");
  });
  it("splits must and nice skills", () => {
    expect(d.must).toEqual(expect.arrayContaining(["SQL", "Python", "Tableau"]));
    expect(d.nice).toEqual(expect.arrayContaining(["Snowflake", "Power BI"]));
    expect(d.must).not.toContain("Snowflake");
  });
  it("handles K and hourly", () => {
    expect(parseJD("Dev\n$85K - $100K").salaryMinCents).toBe(8_500_000);
    const h = parseJD("Dev\n$45 - $60 per hour");
    expect(h.salaryPeriod).toBe("hour"); expect(h.salaryMinCents).toBe(4500);
  });
});

describe("tax", () => {
  const on = [{ tax_type: "HST", rate_bp: 1300, rate_scale: 10000, applies_to_services: 1 }];
  const qc = [{ tax_type: "GST", rate_bp: 500, rate_scale: 10000, applies_to_services: 1 }, { tax_type: "QST", rate_bp: 99750, rate_scale: 1000000, applies_to_services: 1 }];
  it("zero when small supplier", () => expect(computeTax(1_000_000, on, "small_supplier").total).toBe(0));
  it("HST 13%", () => expect(computeTax(1_000_000, on, "registered").total).toBe(130_000));
  it("QC GST + QST", () => expect(computeTax(1_000_000, qc, "registered").total).toBe(50_000 + 99_750));
  it("threshold states", () => {
    expect(thresholdState(2_000_000, 3_000_000, 80)).toBe("ok");
    expect(thresholdState(2_400_000, 3_000_000, 80)).toBe("warn");
    expect(thresholdState(3_000_001, 3_000_000, 80)).toBe("over");
  });
  it("last four quarters", () => {
    const r = lastFourQuarters([{ issue_date: "2026-12-01", subtotal_cents: 100 }, { issue_date: "2026-01-15", subtotal_cents: 50 }, { issue_date: "2025-12-31", subtotal_cents: 999 }], "2026-12-17");
    expect(r.total).toBe(150); expect(r.sums[0]).toBe(100);
  });
});

describe("fees/sla/format", () => {
  it("contingency fee with minimum", () => {
    expect(estimateFee({ fee_type: "contingency_pct", pct_bp: 2000 }, 10_000_000)).toBe(2_000_000);
    expect(estimateFee({ fee_type: "contingency_pct", pct_bp: 2000, min_fee_cents: 1_500_000 }, 5_000_000)).toBe(1_500_000);
    expect(estimateFee({ fee_type: "flat_fee", flat_fee_cents: 900 }, null)).toBe(900);
  });
  it("sla", () => {
    const s = slaDates("2026-12-01T10:00:00Z");
    expect(s.feedback_due_at).toBe("2026-12-03T10:00:00Z"); expect(s.escalate_at).toBe("2026-12-04T10:00:00Z");
    expect(slaState(new Date("2026-12-02T10:00:00Z"), s.feedback_due_at, s.escalate_at)).toBe("ok");
    expect(slaState(new Date("2026-12-03T11:00:00Z"), s.feedback_due_at, s.escalate_at)).toBe("warn");
    expect(slaState(new Date("2026-12-05T00:00:00Z"), s.feedback_due_at, s.escalate_at)).toBe("urgent");
  });
  it("names", () => { expect(safeName('A/B: "Co."')).toBe("AB Co"); expect(addDays("2026-12-31", 1)).toBe("2027-01-01"); });
});

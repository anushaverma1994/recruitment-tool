import type { Row } from "../db/adapter";

export interface TaxLine { type: "GST" | "HST" | "QST"; rateText: string; cents: number }

/** rates: rows from tax_rates for the client's province, valid on the issue date. */
export function computeTax(subtotalCents: number, rates: Row[], mode: "small_supplier" | "registered"): { lines: TaxLine[]; total: number } {
  if (mode === "small_supplier") return { lines: [], total: 0 };
  const lines: TaxLine[] = rates
    .filter((r) => r.tax_type !== "PST" && r.applies_to_services)
    .map((r) => {
      const rate = r.rate_bp / r.rate_scale;
      const pct = +(rate * 100).toFixed(3);
      return { type: r.tax_type, rateText: `${pct}%`, cents: Math.round(subtotalCents * rate) };
    });
  return { lines, total: lines.reduce((a, l) => a + l.cents, 0) };
}

export type ThresholdState = "ok" | "warn" | "over";
export function thresholdState(revenueCents: number, thresholdCents: number, warnPct: number): ThresholdState {
  if (revenueCents > thresholdCents) return "over";
  return revenueCents >= (thresholdCents * warnPct) / 100 ? "warn" : "ok";
}

/** CRA small supplier test: >$30k in a single calendar quarter or over the last 4 consecutive quarters. */
export function quarterKey(isoDate: string) {
  const y = +isoDate.slice(0, 4), m = +isoDate.slice(5, 7);
  return y * 4 + Math.floor((m - 1) / 3);
}
export function lastFourQuarters(invoices: { issue_date: string; subtotal_cents: number }[], todayIso: string) {
  const cur = quarterKey(todayIso);
  const sums = [0, 0, 0, 0]; // index 0 = current quarter
  for (const inv of invoices) {
    const diff = cur - quarterKey(inv.issue_date);
    if (diff >= 0 && diff < 4) sums[diff] += inv.subtotal_cents;
  }
  return { sums, total: sums.reduce((a, b) => a + b, 0), maxQuarter: Math.max(...sums) };
}

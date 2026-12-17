import type { Row } from "../db/adapter";

/** Expected fee in cents for a requisition's fee card; salary in cents (annual). */
export function estimateFee(card: Row | undefined, salaryCents: number | null): number | null {
  if (!card) return null;
  switch (card.fee_type) {
    case "contingency_pct": {
      if (!salaryCents) return null;
      const fee = Math.round((salaryCents * (card.pct_bp ?? 0)) / 10000);
      return Math.max(fee, card.min_fee_cents ?? 0);
    }
    case "flat_fee": return card.flat_fee_cents ?? null;
    case "retainer": return card.retainer_total_cents ?? null;
    case "hourly": return null;
  }
  return null;
}

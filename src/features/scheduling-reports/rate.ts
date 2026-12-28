import { formatNumber, formatPercent, NO_VALUE } from "@warehouse/ui-kit";

/**
 * A rate as the producer sent it: a share in [0, 1], null where its denominator is zero. null is the dash, never "0%": a
 * site with no scheduled heads has no adherence figure, it does not have a perfect one.
 */
export function formatRate(rate: number | null): string {
  if (rate === null) return NO_VALUE;
  // Rounded once, to a tenth of a percent: 0.8 * 100 is 80.00000000000001, which the kit would print with a decimal.
  return formatPercent(Math.round(rate * 1000) / 10);
}

/** The part against the whole a rate is a share of ("24 of 30"), so a figure is never shown without its denominator. */
export function ofTotal(part: number, whole: number): string {
  return `${formatNumber(part)} of ${formatNumber(whole)}`;
}

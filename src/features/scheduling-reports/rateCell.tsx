import type { ReactElement } from "react";
import { formatRate, ofTotal } from "./rate";

/** A rate and, beside it, the part of the whole it is a share of: "80%" and "24 of 30". A missing rate is the dash. */
export function RateCell({ rate, part, whole }: { rate: number | null; part: number; whole: number }): ReactElement {
  return (
    <>
      <span>{formatRate(rate)}</span>{" "}
      <span style={{ color: "var(--wh-color-text-muted)", fontSize: "var(--wh-font-size-xs)" }}>{ofTotal(part, whole)}</span>
    </>
  );
}

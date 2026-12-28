import type { ReactElement } from "react";
import { formatDuration } from "@warehouse/ui-kit";
import type { FreshnessDto } from "./types";

/**
 * How long the projection may trail the event stream before the screen says so. The producer publishes no threshold of its
 * own; this is the one the ui-kit's FreshnessBadge applies by default (120 s), passed to the badge explicitly so the badge
 * and the banner below cannot disagree.
 */
export const STALE_AFTER_SECONDS = 120;

export interface FreshnessNoticeProps {
  freshness: { data: FreshnessDto | null; error: Error | null };
}

/**
 * The banner of a projection that cannot be trusted to be current: it trails the stream, its lag cannot be read, or it has
 * applied no event yet (an empty report then may only mean nothing was counted). A current projection shows nothing here:
 * the badge beside the title already says "30s behind".
 */
export function FreshnessNotice({ freshness }: FreshnessNoticeProps): ReactElement | null {
  const { data, error } = freshness;
  let message: string | null = null;
  if (data && data.lag_seconds === null) {
    message = "The projection has not applied any event yet: an empty report may only mean nothing has been counted so far.";
  } else if (data && data.lag_seconds !== null && data.lag_seconds > STALE_AFTER_SECONDS) {
    message = `The projection trails the event stream by ${formatDuration(data.lag_seconds)}; changes since then are not counted yet.`;
  } else if (!data && error) {
    message = "The lag of the projection could not be read, so how current these figures are is unknown.";
  }
  if (message === null) return null;
  return (
    <output
      aria-label="Freshness"
      style={{
        padding: "var(--wh-space-3) var(--wh-space-4)",
        borderRadius: "var(--wh-radius-md)",
        border: "1px solid var(--wh-color-status-warning)",
        background: "var(--wh-color-status-warning-bg)",
        color: "var(--wh-color-status-warning)",
      }}
    >
      {message}
    </output>
  );
}

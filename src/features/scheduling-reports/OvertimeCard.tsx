import type { ReactElement } from "react";
import { Card } from "@warehouse/ui-kit";
import type { OvertimeDto } from "./types";

export interface OvertimeCardProps {
  overtime: OvertimeDto;
}

/**
 * The overtime share of scheduled hours. The producer cannot compute it from its own events (no regular threshold exists
 * in them) and says so: `available` is false and `missing_field` names what would make it computable. That is what is
 * shown: "Not available", the reason, the field. Never 0%, never a share derived from some other figure: a missing
 * reading and a reading of zero are different facts.
 */
export function OvertimeCard({ overtime }: OvertimeCardProps): ReactElement {
  return (
    <section aria-label="Overtime share">
      <Card title="Overtime share">
        {overtime.available ? (
          <p style={{ margin: 0 }}>
            The producer reports the overtime share as available, but this report carries no figure for it, so none is shown.
          </p>
        ) : (
          <>
            <p style={{ margin: 0, fontSize: "var(--wh-font-size-lg)", fontWeight: 600, color: "var(--wh-color-status-warning)" }}>Not available</p>
            <p style={{ margin: "var(--wh-space-2) 0 0" }}>{overtime.reason}</p>
            <p style={{ margin: "var(--wh-space-2) 0 0", color: "var(--wh-color-text-muted)" }}>Missing field: {overtime.missing_field}</p>
          </>
        )}
      </Card>
    </section>
  );
}

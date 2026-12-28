import type { ReactElement } from "react";
import { Link, useLocation } from "react-router-dom";
import { SCHEDULING_CONTEXT, SCHEDULING_REPORT_ROUTES, type SchedulingReportRoute } from "./registry";

/**
 * One workforce-scheduling report screen with the links to its siblings above it, kept on the same site and window (the
 * address carries both), so moving from coverage to adherence asks the same question of another report.
 */
export function SchedulingReportRouteScreen({ entry }: { entry: SchedulingReportRoute }): ReactElement {
  const { search } = useLocation();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--wh-space-4)" }}>
      <nav aria-label={`${SCHEDULING_CONTEXT} reports`} style={{ display: "flex", flexWrap: "wrap", gap: "var(--wh-space-3)", fontSize: "var(--wh-font-size-sm)" }}>
        {SCHEDULING_REPORT_ROUTES.map((s) =>
          s.path === entry.path ? (
            <span key={s.path} aria-current="page" style={{ fontWeight: 600 }}>
              {s.title}
            </span>
          ) : (
            <Link key={s.path} to={`/reports/${s.path}${search}`} style={{ color: "var(--wh-color-accent)", textDecoration: "none" }}>
              {s.title}
            </Link>
          ),
        )}
      </nav>
      {entry.element}
    </div>
  );
}

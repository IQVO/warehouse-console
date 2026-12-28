import type { ReactElement } from "react";
import { ListReportScreen } from "./ListReportScreen";
import { adherenceReport, coverageReport, flexReport, stabilityReport } from "./listReports";
import { SummaryScreen } from "./SummaryScreen";

/**
 * Every workforce-scheduling report screen, in one list, so the route table in App.tsx, the sibling links above each screen
 * and the tests all iterate the same one (the counterpart of context-reports/registry.ts, which cannot hold these: its
 * configs fetch one fixed URL, and these reports need a site, a window and a cursor from the operator).
 *
 * `path` is the slug at `/reports/<path>`: the bare context name for the first report, `<context>-<report>` after it.
 */
export interface SchedulingReportRoute {
  path: string;
  title: string;
  /** The endpoint the screen reads (all on the context's own reports service, never the console-bff). */
  reads: string;
  element: ReactElement;
}

export const SCHEDULING_CONTEXT = "workforce-scheduling";

export const SCHEDULING_REPORT_ROUTES: SchedulingReportRoute[] = [
  { path: "workforce-scheduling", title: "Workforce Scheduling: KPI Summary", reads: "/reports/summary", element: <SummaryScreen view="overview" /> },
  { path: "workforce-scheduling-coverage", title: coverageReport.title, reads: "/reports/coverage", element: <ListReportScreen config={coverageReport} /> },
  { path: "workforce-scheduling-stability", title: stabilityReport.title, reads: "/reports/stability", element: <ListReportScreen config={stabilityReport} /> },
  { path: "workforce-scheduling-adherence", title: adherenceReport.title, reads: "/reports/adherence", element: <ListReportScreen config={adherenceReport} /> },
  { path: "workforce-scheduling-flex", title: flexReport.title, reads: "/reports/flex", element: <ListReportScreen config={flexReport} /> },
  { path: "workforce-scheduling-overtime", title: "Workforce Scheduling: Overtime Share", reads: "/reports/summary", element: <SummaryScreen view="overtime" /> },
];

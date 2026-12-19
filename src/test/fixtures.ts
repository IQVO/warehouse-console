import type { DailyBrief } from "../features/floor/types";
import type { OrderLifecycle } from "../features/order-lifecycle/types";
import type { ReportResponse } from "../features/reports/types";

/**
 * Console-side fixtures for the three BFF reads. warehouse-ops-agent's spec types all three as GenericJSON (no
 * shape), so the contract layer cannot derive them: they are written against the console's own types, and the
 * type checker is what keeps them honest until the producer publishes a schema (src/contract/readers.contract.test.ts
 * fails the day it does).
 */

export const DAILY_BRIEF: DailyBrief = {
  generatedAt: "2026-12-19T12:00:00Z",
  sites: [
    {
      siteCode: "WH1",
      siteName: "Dallas",
      paths: [
        {
          pathId: "pick-zone-a",
          processPath: "PICK",
          backlog: { backlogDepth: 12, wip: 30, overAlarmThreshold: false },
          staffing: { plannedHeads: 14, activeHeads: 11, understaffed: true },
          queue: { depth: 22 },
          stuck: { count: 2 },
        },
        {
          pathId: "pack-a",
          processPath: "PACK",
          backlog: null,
          staffing: null,
          queue: { depth: 5 },
          stuck: null,
          unavailable: ["wes-work-planning: connection refused", "workforce-management: client not configured"],
        },
      ],
    },
  ],
  openExceptions: [
    {
      kind: "flow_balance_risk",
      siteCode: "WH1",
      pathId: "pick-zone-a",
      severity: "critical",
      summary: "Pick is understaffed against a growing backlog",
      evidence: ["workforce-management: 3 heads short", "wes-work-planning: backlog over alarm threshold"],
    },
    { kind: "flow_balance_risk", siteCode: "WH1", pathId: "pack-a", severity: "info", summary: "Pack feed is quiet", evidence: [] },
  ],
};

export const EMPTY_BRIEF: DailyBrief = { generatedAt: "2026-12-19T12:00:00Z", sites: [], openExceptions: [] };

export const LIFECYCLE: OrderLifecycle = {
  orderId: "ORD-1",
  orderManagement: {
    status: "Released",
    allowPartialShipment: false,
    promiseDate: "2026-12-21T00:00:00Z",
    receivedAt: "2026-12-19T09:00:00Z",
    lines: [{ lineNo: 1, sku: "SKU-A", quantity: 2, status: "Released" }],
  },
  inventory: { reservations: [{ sku: "SKU-A", quantity: 2, status: "ACTIVE" }] },
  planning: { workUnits: [{ workUnitId: "ORD-1-line-1", pathId: "pick-zone-a", status: "Released", fragile: false, giftWrap: true }] },
  fulfillment: {
    tasks: [{ taskId: "t1", taskType: "PICK", status: "COMPLETED", stationId: "ST-1", weightDiscrepancy: false, leaseExpiredCount: 0 }],
    packageSealed: false,
    labelApplied: false,
  },
};

/** An order whose inventory, planning and fulfilment upstreams did not answer: every later stage is null. */
export const LIFECYCLE_DEGRADED: OrderLifecycle = { ...LIFECYCLE, inventory: null, planning: null, fulfillment: null };

const SECTION = { sourceContext: "order-management", error: null, freshnessLagSeconds: 4 } as const;

export const DASHBOARD: ReportResponse = {
  from: "2026-12-18T12:00:00Z",
  to: "2026-12-19T12:00:00Z",
  generatedAt: "2026-12-19T12:00:03Z",
  sections: [
    { ...SECTION, id: "order-funnel", title: "Order Funnel", chartKind: "funnel", available: true, series: [{ label: "Received", value: 40 }, { label: "Released", value: 31 }] },
    { ...SECTION, id: "flow", title: "Flow", chartKind: "bar", available: true, series: [{ label: "Mon", value: 4 }, { label: "Tue", value: 9 }] },
    { ...SECTION, id: "growth", title: "Catalog Growth", chartKind: "line", available: true, series: [{ label: "Mon", value: 4 }, { label: "Tue", value: 9 }] },
    { ...SECTION, id: "empty", title: "Quiet Section", chartKind: "bar", available: true, series: [] },
    { id: "down", title: "Queue Status", sourceContext: "fulfillment-execution", chartKind: "bar", available: false, error: "fulfillment-execution: connection refused", freshnessLagSeconds: null, series: [] },
  ],
};

export const DASHBOARD_EMPTY: ReportResponse = { ...DASHBOARD, sections: [] };

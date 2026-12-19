import { BFF_BASE_URL, CONSOLE_REPORTS_URL, REPORTS_BASE_URL, SERVICE_BASE_URL } from "../../config";
import { REPORT_ROUTES } from "../../features/context-reports/registry";
import type { OpenApiDoc } from "./openapi";
import { loadSpec } from "./openapi";

/**
 * Every REST read the console makes, as (URL it really calls) -> (producer spec that must describe it).
 * Report URLs come from the report registry itself, so a report added to the console without a row here
 * (or a producer pinned for it) fails the contract test instead of going unchecked.
 */

export type SpecFile = "openapi" | "openapi-reports";
export interface Reader {
  /** Stable label shown in failures. */
  id: string;
  /** The exact URL the console calls (query included). */
  url: string;
  repo: string;
  file: SpecFile;
  /** `report` and `freshness` are the two reads of a ContextReportScreen. */
  kind: "report" | "freshness" | "service" | "bff";
  /** Registry slug (`/reports/<slug>`) for report and freshness reads. */
  slug?: string;
}

/** Which producer repo and which of its spec files serves each `REPORTS_BASE_URL` key. */
export const REPORT_PRODUCERS: Record<keyof typeof REPORTS_BASE_URL, { repo: string; file: SpecFile }> = {
  orderManagement: { repo: "order-management", file: "openapi-reports" },
  inventoryStorage: { repo: "inventory-storage", file: "openapi" },
  wesWorkPlanning: { repo: "wes-work-planning", file: "openapi-reports" },
  fulfillmentExecution: { repo: "fulfillment-execution", file: "openapi-reports" },
  workforceManagement: { repo: "workforce-management", file: "openapi-reports" },
  facilityLayout: { repo: "facility-layout", file: "openapi-reports" },
  laborPerformance: { repo: "labor-performance", file: "openapi-reports" },
  processPathManagement: { repo: "process-path-management", file: "openapi-reports" },
  networkFulfillment: { repo: "network-fulfillment", file: "openapi" },
  warehousePlanning: { repo: "warehouse-planning", file: "openapi" },
  networkInventoryPlanning: { repo: "network-inventory-planning", file: "openapi" },
  productMaster: { repo: "product-master", file: "openapi" },
  inboundReceiving: { repo: "inbound-receiving", file: "openapi" },
  slottingOptimization: { repo: "slotting-optimization", file: "openapi" },
  pickFaceReplenishment: { repo: "pick-face-replenishment", file: "openapi" },
  taskInterleaving: { repo: "task-interleaving", file: "openapi" },
};

function producerOf(url: string): { repo: string; file: SpecFile } {
  const key = (Object.keys(REPORTS_BASE_URL) as (keyof typeof REPORTS_BASE_URL)[]).find((k) =>
    url.startsWith(`${REPORTS_BASE_URL[k]}/`),
  );
  if (!key) throw new Error(`${url} is not under any REPORTS_BASE_URL`);
  return REPORT_PRODUCERS[key];
}

export function readers(): Reader[] {
  const out: Reader[] = [];
  for (const { path, config } of REPORT_ROUTES) {
    out.push({ id: `report ${path}`, url: config.reportUrl, kind: "report", slug: path, ...producerOf(config.reportUrl) });
    out.push({ id: `freshness ${path}`, url: config.freshnessUrl, kind: "freshness", slug: path, ...producerOf(config.freshnessUrl) });
  }
  out.push(
    { id: "queue depth (Contexts badge)", url: `${SERVICE_BASE_URL.fulfillmentExecution}/queues/PICK/depth`, kind: "service", repo: "fulfillment-execution", file: "openapi" },
    { id: "sites (Contexts badge)", url: `${SERVICE_BASE_URL.facilityLayout}/sites`, kind: "service", repo: "facility-layout", file: "openapi" },
    { id: "daily brief (Floor)", url: `${BFF_BASE_URL}/daily-brief`, kind: "bff", repo: "warehouse-ops-agent", file: "openapi" },
    { id: "order lifecycle", url: `${BFF_BASE_URL}/console/orders/ORD-1/lifecycle`, kind: "bff", repo: "warehouse-ops-agent", file: "openapi" },
    { id: "WMS dashboard", url: CONSOLE_REPORTS_URL.wms, kind: "bff", repo: "warehouse-ops-agent", file: "openapi" },
    { id: "WES dashboard", url: CONSOLE_REPORTS_URL.wes, kind: "bff", repo: "warehouse-ops-agent", file: "openapi" },
  );
  return out;
}

/** The pathname a reader calls on its producer (gateway prefix and query stripped). */
export function pathOf(reader: Reader): string {
  const u = new URL(reader.url);
  return u.pathname;
}

export function specOf(reader: Reader): OpenApiDoc {
  return loadSpec(reader.repo, reader.file);
}

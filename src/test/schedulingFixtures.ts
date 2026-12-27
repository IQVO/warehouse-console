import { http, HttpResponse, type JsonBodyType } from "msw";
import { REPORTS_BASE_URL } from "../config";
import { server } from "./mocks/server";

/**
 * Bodies of workforce-scheduling's reports API (contracts/workforce-scheduling/openapi-reports.yaml), written the way
 * the producer serves them. Every one is held to the pinned spec by the fixture guard (src/test/setup.ts), and to the
 * aggregate-only rule by src/test/contract/aggregateOnly.ts: a count of heads or a share of them, never a person.
 * The numbers differ from each other on purpose, so a figure shown against the wrong denominator is visible.
 */

export const SCHEDULING_BASE = `${REPORTS_BASE_URL.workforceScheduling}/reports`;
export const SCHEDULING_QUERY = "site=WH1&from=2027-01-04&to=2027-01-10";

export const coverageRow = (over: Record<string, unknown> = {}) => ({
  shift_date: "2027-01-04",
  path_id: "PICK",
  required_heads: 30,
  scheduled_heads: 27,
  counted_heads: 24,
  gap_heads: 6,
  surplus_heads: 3,
  coverage: 0.8,
  ...over,
});

export const stabilityRow = (over: Record<string, unknown> = {}) => ({
  week_start: "2027-01-04",
  late_added: 5,
  late_removed: 2,
  late_changes: 7,
  ...over,
});

export const adherenceRow = (over: Record<string, unknown> = {}) => ({
  shift_date: "2027-01-04",
  shift_code: "NIGHT",
  scheduled_heads: 40,
  no_shows: 2,
  late_starts: 3,
  no_show_rate: 0.05,
  late_rate: 0.075,
  miss_rate: 0.125,
  ...over,
});

export const FLEX_FIGURES = {
  vet_offers_opened: 4,
  vet_offers_filled: 3,
  vet_fill_rate: 0.75,
  vet_ended_heads_offered: 10,
  vet_ended_heads_accepted: 8,
  vet_head_fill_rate: 0.8,
  vto_offers_opened: 1,
  vto_heads_offered: 6,
  vto_heads_accepted: 2,
  vto_uptake: 0.3333333333333333,
};

export const flexRow = (over: Record<string, unknown> = {}) => ({ shift_date: "2027-01-04", ...FLEX_FIGURES, ...over });

export const OVERTIME_UNAVAILABLE = {
  available: false,
  reason: "the work rules of a site carry a weekly maximum and no regular threshold",
  missing_field: "regular_weekly_minutes",
};

export const summary = (over: Record<string, unknown> = {}) => ({
  site: "WH1",
  from: "2027-01-04",
  to: "2027-01-10",
  as_of: "2027-01-10T12:00:00Z",
  coverage: { required_heads: 30, scheduled_heads: 27, counted_heads: 24, gap_heads: 6, surplus_heads: 3, coverage: 0.8 },
  stability: { late_added: 5, late_removed: 2, late_changes: 7 },
  adherence: { scheduled_heads: 40, no_shows: 2, late_starts: 3, no_show_rate: 0.05, late_rate: 0.075, miss_rate: 0.125 },
  flex: FLEX_FIGURES,
  overtime: OVERTIME_UNAVAILABLE,
  ...over,
});

export const fresh = (lag_seconds: number | null = 30) => ({
  last_event_at: lag_seconds === null ? null : "2027-01-10T11:59:30Z",
  lag_seconds,
});

type Kind = "coverage" | "stability" | "adherence" | "flex" | "summary";

type Responder = (query: URLSearchParams) => unknown;

/**
 * Serves what `respond` makes of each report request's query (a Response is sent as it is, anything else as JSON) and a
 * freshness answer, and returns the query of every report request, in order.
 */
export function serveReportBy(kind: Kind, respond: Responder, lag: number | null = 30): URLSearchParams[] {
  const seen: URLSearchParams[] = [];
  server.use(
    http.get(`${SCHEDULING_BASE}/${kind}`, ({ request }) => {
      const query = new URL(request.url).searchParams;
      seen.push(query);
      const answer = respond(query);
      return answer instanceof Response ? answer : HttpResponse.json(answer as JsonBodyType);
    }),
    http.get(`${SCHEDULING_BASE}/freshness`, () => HttpResponse.json(fresh(lag))),
  );
  return seen;
}

/** Serves `body` for every request of one report, and a freshness answer. */
export function serveReport(kind: Kind, body: unknown, lag: number | null = 30): URLSearchParams[] {
  return serveReportBy(kind, () => body, lag);
}

/** `value` with the identifying keys of a person added to every object: what a producer that leaked one would send. */
export const ASSOCIATE_SENTINEL = "ASSOCIATE-SENTINEL-4417";
export function withAssociateFields(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withAssociateFields);
  if (value && typeof value === "object") {
    const mapped = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withAssociateFields(v)]));
    return { ...mapped, associate_id: ASSOCIATE_SENTINEL, associate_name: ASSOCIATE_SENTINEL, employee_badge: ASSOCIATE_SENTINEL };
  }
  return value;
}

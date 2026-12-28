import { REPORTS_BASE_URL } from "../../config";

/** Rows asked per page: the producer's own default, well under its ceiling of 500. */
export const PAGE_LIMIT = 100;
/** The longest window the producer accepts, both ends counted. */
export const MAX_WINDOW_DAYS = 366;
const DAY_MS = 86_400_000;

/** What every report is cut by: one site and a window of shift dates (`YYYY-MM-DD`, both ends included). Nothing else. */
export interface Scope {
  site: string;
  from: string;
  to: string;
}

export type ListKind = "coverage" | "stability" | "adherence" | "flex";
export type ReportKind = ListKind | "summary";

/**
 * The day number of a `YYYY-MM-DD` date, or null for anything else: a parse that fails, or a date that does not read back
 * exactly as written (a 30th of February, a short or padded form, a trailing character, a year past 9999).
 */
function dayNumber(date: string): number | null {
  const ms = Date.parse(`${date}T00:00:00Z`);
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== date ? null : ms / DAY_MS;
}

/** Two weeks either side of today, as shift dates: the past to read adherence and flex, the future to read coverage. */
export function defaultWindow(nowMs: number = Date.now()): { from: string; to: string } {
  const day = (offset: number): string => new Date(nowMs + offset * DAY_MS).toISOString().slice(0, 10);
  return { from: day(-14), to: day(14) };
}

/** The scope an address asks for; the window defaults, the site does not (no site, no request). */
export function scopeFromParams(params: URLSearchParams, nowMs: number = Date.now()): Scope {
  const window = defaultWindow(nowMs);
  return { site: params.get("site") ?? "", from: params.get("from") ?? window.from, to: params.get("to") ?? window.to };
}

/** Why this scope cannot be asked for, or null: the producer's own rules, checked before a request that would be refused. */
export function scopeProblem(scope: Scope): string | null {
  if (scope.site === "") return "Enter a site.";
  if (scope.site !== scope.site.trim()) return "The site is written exactly, with no surrounding whitespace.";
  if (scope.site.length > 64) return "A site is at most 64 characters.";
  const from = dayNumber(scope.from);
  const to = dayNumber(scope.to);
  if (from === null) return "From must be a date, YYYY-MM-DD.";
  if (to === null) return "To must be a date, YYYY-MM-DD.";
  if (to < from) return "To must be on or after From.";
  if (to - from + 1 > MAX_WINDOW_DAYS) return `The window is at most ${MAX_WINDOW_DAYS} days, both ends counted.`;
  return null;
}

/**
 * The URL of one report request. A list repeats the site and window on every page and adds the cursor of the page before;
 * the summary is one object and takes neither limit nor cursor.
 */
export function reportUrl(kind: ReportKind, scope: Scope, cursor?: string): string {
  const query = new URLSearchParams({ site: scope.site, from: scope.from, to: scope.to });
  if (kind !== "summary") query.set("limit", String(PAGE_LIMIT));
  if (kind !== "summary" && cursor) query.set("cursor", cursor);
  return `${REPORTS_BASE_URL.workforceScheduling}/reports/${kind}?${query.toString()}`;
}

/** The lag of the projection behind the event stream: one read for the whole context, no parameter. */
export function freshnessUrl(): string {
  return `${REPORTS_BASE_URL.workforceScheduling}/reports/freshness`;
}

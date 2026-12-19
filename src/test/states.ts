import { http, HttpResponse, type JsonBodyType } from "msw";
import { BFF_BASE_URL, CONSOLE_REPORTS_URL } from "../config";
import { server } from "./mocks/server";
import { DAILY_BRIEF, DASHBOARD, EMPTY_BRIEF, DASHBOARD_EMPTY, LIFECYCLE } from "./fixtures";
import { matchPath, responseExample, responseSchema } from "./contract/openapi";
import { pathOf, readers, specOf, type Reader } from "./contract/readers";
import { sampleOf } from "./contract/sample";

/**
 * The four states every console screen has, served for EVERY backend the console reads, so a page can be rendered
 * in any of them with one call. Producer-spec reads (reports, freshness, the two Contexts badges) answer with the
 * producer's own example (or a body derived from its schema); the BFF reads answer with src/test/fixtures.ts.
 *
 *   loading  the request never settles
 *   error    503 from every backend
 *   empty    a well-formed answer with nothing in it
 *   data     a populated answer
 */
export type State = "loading" | "error" | "empty" | "data";

/** `value` with every array emptied (objects keep their keys): the fullest answer that has nothing to show. */
export function emptied(value: unknown): JsonBodyType {
  if (Array.isArray(value)) return [];
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, emptied(v)]));
  return value as JsonBodyType;
}

/** What the producer's spec says a 200 for this reader looks like: its own example when it has one. */
export function specBody(reader: Reader): JsonBodyType {
  const doc = specOf(reader);
  const path = matchPath(doc, pathOf(reader))!;
  return (responseExample(doc, path) ?? sampleOf(doc, responseSchema(doc, path)!)) as JsonBodyType;
}

function answer(state: State, data: JsonBodyType, empty: JsonBodyType) {
  return async () => {
    if (state === "loading") return new Promise<never>(() => {});
    if (state === "error") return new HttpResponse(null, { status: 503 });
    return HttpResponse.json(state === "empty" ? empty : data);
  };
}

export function serve(state: State): void {
  const handlers = [];
  for (const reader of readers()) {
    if (reader.kind === "bff") continue;
    const url = reader.url.split("?")[0]!;
    const body = specBody(reader);
    handlers.push(http.get(url, answer(state, body, reader.id.startsWith("sites") ? { items: [] } : emptied(body))));
  }
  handlers.push(
    http.get(`${BFF_BASE_URL}/daily-brief`, answer(state, DAILY_BRIEF, EMPTY_BRIEF)),
    http.get(`${BFF_BASE_URL}/console/orders/:id/lifecycle`, answer(state, LIFECYCLE, LIFECYCLE)),
    http.get(CONSOLE_REPORTS_URL.wms, answer(state, DASHBOARD, DASHBOARD_EMPTY)),
    http.get(CONSOLE_REPORTS_URL.wes, answer(state, DASHBOARD, DASHBOARD_EMPTY)),
  );
  server.use(...handlers);
}

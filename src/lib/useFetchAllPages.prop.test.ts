import { afterEach, describe, expect, vi } from "vitest";
import { it } from "@fast-check/vitest";
import * as fc from "fast-check";
import { FetchError } from "@warehouse/ui-kit";
import { fetchAllPages, MAX_PAGES } from "./useFetchAllPages";
import { fcParams, PROP_TIMEOUT_MS } from "../test/fc";

const params = fcParams();
// Properties scale with FC_RUNS (nightly: 50000), so the default 5s test timeout cannot apply.
vi.setConfig({ testTimeout: PROP_TIMEOUT_MS });

type Call = { url: URL };

/** Serves `pages` in order, keyed by the cursor the client sent; records every request. */
function serve(pages: Array<{ items: unknown[]; nextCursor?: string | null }>) {
  const calls: Call[] = [];
  const cursorOf = (i: number) => `c${i}`;
  // Plain functions, not vi.fn: vitest keeps every spy it creates alive until restoreAllMocks, which
  // leaks one per generated case and exhausts the heap at nightly depth.
  const fetchMock = async (input: string | URL | Request) => {
    const url = new URL(String(input));
    calls.push({ url });
    const cursor = url.searchParams.get("cursor");
    const idx = cursor === null ? 0 : Number(cursor.slice(1));
    const page = pages[idx];
    const nextCursor = idx + 1 < pages.length ? cursorOf(idx + 1) : page.nextCursor;
    return new Response(JSON.stringify({ items: page.items, ...(nextCursor == null ? {} : { nextCursor }) }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  vi.stubGlobal("fetch", fetchMock);
  return { calls, fetchMock };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const item = fc.record({ id: fc.integer(), name: fc.string({ maxLength: 6 }) });
const pagesArb = fc.array(fc.record({ items: fc.array(item, { maxLength: 6 }) }), { minLength: 1, maxLength: 12 });
const path = fc.stringMatching(/^\/api\/[a-z]{1,8}\/[a-z]{1,8}$/);

describe("fetchAllPages", () => {
  it.prop([path, pagesArb], params)(
    "pages concatenate to the full list in order: no duplicates, no gaps, one request per page",
    async (p, pages) => {
      const { calls } = serve(pages);
      const all = await fetchAllPages<{ id: number; name: string }>(p);
      expect(all).toEqual(pages.flatMap((pg) => pg.items));
      expect(calls).toHaveLength(pages.length);
    },
  );

  it.prop([path, pagesArb], params)(
    "every request asks for limit=500 on the same path; the first has no cursor, each later one carries the previous nextCursor",
    async (p, pages) => {
      const { calls } = serve(pages);
      await fetchAllPages(p);
      calls.forEach(({ url }, i) => {
        expect(url.pathname).toBe(p);
        expect(url.searchParams.get("limit")).toBe("500");
        expect(url.searchParams.get("cursor")).toBe(i === 0 ? null : `c${i}`);
      });
    },
  );

  it.prop([fc.stringMatching(/^[a-z]{1,6}$/), fc.stringMatching(/^[a-z0-9]{1,6}$/), pagesArb], params)(
    "query parameters already on the URL survive the walk",
    async (k, v, pages) => {
      fc.pre(k !== "limit" && k !== "cursor");
      const { calls } = serve(pages);
      await fetchAllPages(`/api/x/y?${k}=${v}`);
      for (const { url } of calls) expect(url.searchParams.get(k)).toBe(v);
    },
  );

  it.prop([fc.jsonValue()], params)(
    "whatever a 200 carries, the result is an array or a FetchError (a non-page is refused, never read as empty)",
    async (body) => {
      vi.stubGlobal("fetch", async () => new Response(JSON.stringify(body), { status: 200 }));
      const outcome = await fetchAllPages("/api/x/y").then(
        (v) => ({ ok: true as const, v }),
        (e: unknown) => ({ ok: false as const, e }),
      );
      if (outcome.ok) {
        expect(Array.isArray(outcome.v)).toBe(true);
        // Only a well-formed page can be accepted.
        expect(body).toMatchObject({ items: expect.any(Array) });
      } else {
        expect(outcome.e).toBeInstanceOf(FetchError);
      }
    },
  );

  it.prop([fc.integer({ min: 400, max: 599 }), fc.integer({ min: 0, max: 5 }), pagesArb], params)(
    "an error status on ANY page fails the whole walk with that status (no partial list returned)",
    async (status, failAt, pages) => {
      const real = serve(pages);
      const n = Math.min(failAt, pages.length - 1);
      let seen = 0;
      vi.stubGlobal("fetch", async (input: string | URL | Request) => {
        if (seen++ === n) return new Response("nope", { status });
        return real.fetchMock(input);
      });
      await expect(fetchAllPages("/api/x/y")).rejects.toMatchObject({ status });
    },
  );

  it.prop([fc.integer({ min: 1, max: 5 })], params)(
    "a producer that never stops returning nextCursor is cut off at MAX_PAGES with a FetchError, not truncated silently",
    async (perPage) => {
      let calls = 0;
      vi.stubGlobal("fetch", async () => {
        calls++;
        return new Response(JSON.stringify({ items: Array.from({ length: perPage }, (_, i) => i), nextCursor: "again" }), { status: 200 });
      });
      await expect(fetchAllPages("/api/x/y")).rejects.toBeInstanceOf(FetchError);
      expect(calls).toBe(MAX_PAGES);
    },
  );

  it.prop([fc.integer({ min: 1, max: MAX_PAGES })], params)(
    "a walk of exactly 1..MAX_PAGES pages is accepted in full (the boundary is inclusive)",
    async (n) => {
      const pages = Array.from({ length: n }, (_, i) => ({ items: [i] }));
      serve(pages);
      expect(await fetchAllPages("/api/x/y")).toEqual(pages.map((_, i) => i));
    },
  );
});

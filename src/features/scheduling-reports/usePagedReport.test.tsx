import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { invalidOnPurpose } from "../../test/contract/fixtureGuard";
import { server } from "../../test/mocks/server";
import { coverageRow, SCHEDULING_BASE } from "../../test/schedulingFixtures";
import { MAX_PAGES, usePagedReport } from "./usePagedReport";
import type { Scope } from "./scope";
import type { CoverageRowDto } from "./types";

/**
 * The pager under the four list screens, read through its result and the requests it makes: what is on offer while a page
 * is on its way, when it fails or is not a page, when the scope changes under a page in flight, and which cursor follows
 * which.
 */
const A: Scope = { site: "WH1", from: "2027-01-04", to: "2027-01-10" };
const B: Scope = { site: "WH2", from: "2027-02-01", to: "2027-02-07" };
const row = (path: string) => coverageRow({ path_id: path }) as unknown as CoverageRowDto;
const paths = (rows: CoverageRowDto[]): string[] => rows.map((r) => r.path_id);
const NOT_A_PAGE = "Response is not a {items,nextCursor} page";

interface Served {
  queries: URLSearchParams[];
}

/** Serves each request by its cursor and site: `pages[site][cursor ?? ""]` (a Response or a JSON body). */
function serve(pages: Record<string, Record<string, unknown>>): Served {
  const served: Served = { queries: [] };
  server.use(
    http.get(`${SCHEDULING_BASE}/coverage`, ({ request }) => {
      const q = new URL(request.url).searchParams;
      served.queries.push(q);
      const body = pages[q.get("site")!]?.[q.get("cursor") ?? ""];
      return body instanceof Response ? body : HttpResponse.json(body as never);
    }),
  );
  return served;
}

/** A page request that stays open until `release` is called with its answer. */
function hold(cursor: string | null, site = "WH1"): { release: (body: unknown) => void; seen: () => boolean; hits: () => number } {
  let release: (body: unknown) => void = () => {};
  let seen = false;
  let hits = 0;
  const answer = new Promise<unknown>((resolve) => (release = resolve));
  server.use(
    http.get(`${SCHEDULING_BASE}/coverage`, async ({ request }) => {
      const q = new URL(request.url).searchParams;
      if (q.get("cursor") !== cursor || q.get("site") !== site) return undefined;
      seen = true;
      hits++;
      return HttpResponse.json((await answer) as never);
    }),
  );
  return { release, seen: () => seen, hits: () => hits };
}

const mount = (scope: Scope | null) => renderHook(({ scope: s }) => usePagedReport<CoverageRowDto>("coverage", s), { initialProps: { scope } });

describe("before and without a first page", () => {
  it("has nothing, offers nothing and asks for nothing while there is no scope", async () => {
    const served = serve({});
    const { result } = mount(null);
    expect(result.current).toMatchObject({ rows: [], loading: false, error: null, moreError: null, loadingMore: false, hasMore: false, truncated: false });
    act(() => result.current.loadMore());
    expect(served.queries).toEqual([]);
  });

  it("has no rows while the first page is on its way, and says it is loading", async () => {
    const first = hold(null);
    const { result } = mount(A);
    expect(result.current.rows).toEqual([]);
    expect(result.current.loading).toBe(true);
    expect(result.current.hasMore).toBe(false);
    first.release({ items: [row("PICK")] });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(paths(result.current.rows)).toEqual(["PICK"]);
  });

  it("asks for the first page with the site, the window and the page size, and no cursor", async () => {
    const served = serve({ WH1: { "": { items: [row("PICK")] } } });
    const { result } = mount(A);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(served.queries.map((q) => Object.fromEntries(q))).toEqual([{ site: "WH1", from: "2027-01-04", to: "2027-01-10", limit: "100" }]);
  });

  it("a page that has no further page offers none, whether nextCursor is absent or null, and loadMore asks for nothing", async () => {
    for (const body of [{ items: [row("PICK")] }, { items: [row("PICK")], nextCursor: null }]) {
      invalidOnPurpose("a null nextCursor is outside the spec; the console tolerates it");
      const served = serve({ WH1: { "": body } });
      const { result, unmount } = mount(A);
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.error).toBeNull();
      expect(paths(result.current.rows)).toEqual(["PICK"]);
      expect(result.current.hasMore).toBe(false);
      expect(result.current.truncated).toBe(false);
      act(() => result.current.loadMore());
      expect(served.queries).toHaveLength(1);
      unmount();
    }
  });
});

describe("a first answer that is not a page is an error, and shows no row", () => {
  it.each([
    ["a bare array", []],
    ["a null items", { items: null }],
    ["no items", { nextCursor: "c1" }],
    ["items that are not a list", { items: "none" }],
    ["a numeric nextCursor", { items: [], nextCursor: 7 }],
    ["a string", "text"],
    ["an object nextCursor", { items: [], nextCursor: {} }],
  ])("%s", async (_name, body) => {
    invalidOnPurpose("not a {items,nextCursor} page: the console must refuse it");
    serve({ WH1: { "": body } });
    const { result } = mount(A);
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.error!.message).toBe(NOT_A_PAGE);
    expect(result.current.rows).toEqual([]);
    expect(result.current.hasMore).toBe(false);
  });

  it("a failed first read is that error, not the invalid-page one", async () => {
    serve({ WH1: { "": new Response(null, { status: 503 }) } });
    const { result } = mount(A);
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.error!.message).not.toBe(NOT_A_PAGE);
    expect(result.current.rows).toEqual([]);
  });
});

describe("the pages after the first", () => {
  it("follows each page's own cursor, one request per ask, and ends when a page has none", async () => {
    const served = serve({
      WH1: {
        "": { items: [row("P1")], nextCursor: "c1" },
        c1: { items: [row("P2")], nextCursor: "c2" },
        c2: { items: [row("P3")] },
      },
    });
    const { result } = mount(A);
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    act(() => result.current.loadMore());
    await waitFor(() => expect(paths(result.current.rows)).toEqual(["P1", "P2"]));
    expect(result.current.hasMore).toBe(true);
    act(() => result.current.loadMore());
    await waitFor(() => expect(paths(result.current.rows)).toEqual(["P1", "P2", "P3"]));
    expect(result.current.hasMore).toBe(false);
    expect(result.current.truncated).toBe(false);
    act(() => result.current.loadMore());
    expect(served.queries.map((q) => q.get("cursor"))).toEqual([null, "c1", "c2"]);
    expect(served.queries.every((q) => q.get("site") === "WH1" && q.get("from") === "2027-01-04" && q.get("limit") === "100")).toBe(true);
  });

  it("says it is loading more while the page is on its way, and asks once however often it is asked", async () => {
    serve({ WH1: { "": { items: [row("P1")], nextCursor: "c1" } } });
    const second = hold("c1");
    const { result } = mount(A);
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    expect(result.current.loadingMore).toBe(false);
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.loadingMore).toBe(true));
    act(() => result.current.loadMore());
    act(() => result.current.loadMore());
    expect(second.hits()).toBe(1);
    expect(paths(result.current.rows)).toEqual(["P1"]);
    second.release({ items: [row("P2")] });
    await waitFor(() => expect(result.current.loadingMore).toBe(false));
    expect(paths(result.current.rows)).toEqual(["P1", "P2"]);
    expect(result.current.moreError).toBeNull();
  });

  it.each([
    ["a bare array", []],
    ["a null", null],
    ["a string", "text"],
    ["a number", 5],
    ["a null items", { items: null }],
    ["items that are not a list", { items: "none" }],
    ["a numeric nextCursor", { items: [], nextCursor: 1 }],
  ])("%s is an error that keeps the rows, and the page can be asked again", async (_name, body) => {
    invalidOnPurpose("not a {items,nextCursor} page: the console must refuse it");
    serve({ WH1: { "": { items: [row("P1")], nextCursor: "c1" }, c1: body } });
    const { result } = mount(A);
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.moreError).not.toBeNull());
    expect(result.current.moreError!.message).toBe(NOT_A_PAGE);
    expect(paths(result.current.rows)).toEqual(["P1"]);
    expect(result.current.loadingMore).toBe(false);
    expect(result.current.hasMore).toBe(true);
    expect(result.current.error).toBeNull();
  });

  it("a refused page names the status, keeps the rows, and is cleared by the next ask", async () => {
    serve({ WH1: { "": { items: [row("P1")], nextCursor: "c1" }, c1: new Response(null, { status: 503, statusText: "Service Unavailable" }) } });
    const { result } = mount(A);
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.moreError).not.toBeNull());
    expect(result.current.moreError!.message).toBe("Request failed with 503 Service Unavailable");
    expect(result.current.loadingMore).toBe(false);
    expect(paths(result.current.rows)).toEqual(["P1"]);

    const retry = hold("c1");
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.loadingMore).toBe(true));
    expect(result.current.moreError).toBeNull();
    retry.release({ items: [row("P2")] });
    await waitFor(() => expect(paths(result.current.rows)).toEqual(["P1", "P2"]));
    expect(result.current.moreError).toBeNull();
  });
});

describe("when the scope changes", () => {
  it("drops the pages of the old scope and offers the new scope's own first page and cursor", async () => {
    const served = serve({
      WH1: { "": { items: [row("A1")], nextCursor: "a1" }, a1: { items: [row("A2")], nextCursor: "a2" } },
      WH2: { "": { items: [row("B1")], nextCursor: "b1" }, b1: { items: [row("B2")] } },
    });
    const { result, rerender } = mount(A);
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    act(() => result.current.loadMore());
    await waitFor(() => expect(paths(result.current.rows)).toEqual(["A1", "A2"]));

    rerender({ scope: B });
    await waitFor(() => expect(paths(result.current.rows)).toEqual(["B1"]));
    expect(result.current.hasMore).toBe(true);
    expect(result.current.moreError).toBeNull();
    act(() => result.current.loadMore());
    await waitFor(() => expect(paths(result.current.rows)).toEqual(["B1", "B2"]));
    expect(result.current.hasMore).toBe(false);
    expect(served.queries.at(-1)!.get("cursor")).toBe("b1");
    expect(served.queries.at(-1)!.get("site")).toBe("WH2");
  });

  it("drops an error of the old scope too", async () => {
    serve({
      WH1: { "": { items: [row("A1")], nextCursor: "a1" }, a1: new Response(null, { status: 503 }) },
      WH2: { "": { items: [row("B1")] } },
    });
    const { result, rerender } = mount(A);
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.moreError).not.toBeNull());
    rerender({ scope: B });
    await waitFor(() => expect(paths(result.current.rows)).toEqual(["B1"]));
    expect(result.current.moreError).toBeNull();
  });

  it("ignores a page of the old scope that arrives late: it neither adds rows nor ends the new scope's own page in flight", async () => {
    serve({ WH2: { "": { items: [row("B1")], nextCursor: "b1" } }, WH1: { "": { items: [row("A1")], nextCursor: "a1" } } });
    const late = hold("a1", "WH1");
    const own = hold("b1", "WH2");
    const { result, rerender } = mount(A);
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    act(() => result.current.loadMore());
    await waitFor(() => expect(late.seen()).toBe(true));

    rerender({ scope: B });
    await waitFor(() => expect(paths(result.current.rows)).toEqual(["B1"]));
    act(() => result.current.loadMore());
    await waitFor(() => expect(own.seen()).toBe(true));
    expect(result.current.loadingMore).toBe(true);

    late.release({ items: [row("A2")], nextCursor: "a2" });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(paths(result.current.rows)).toEqual(["B1"]);
    expect(result.current.loadingMore).toBe(true);

    own.release({ items: [row("B2")] });
    await waitFor(() => expect(paths(result.current.rows)).toEqual(["B1", "B2"]));
    expect(result.current.loadingMore).toBe(false);
  });

  it("ignores a failure of the old scope's page that arrives late", async () => {
    serve({ WH2: { "": { items: [row("B1")], nextCursor: "b1" } }, WH1: { "": { items: [row("A1")], nextCursor: "a1" } } });
    server.use(
      http.get(`${SCHEDULING_BASE}/coverage`, async ({ request }) => {
        const q = new URL(request.url).searchParams;
        if (q.get("cursor") !== "a1") return undefined;
        await new Promise((r) => setTimeout(r, 80));
        return HttpResponse.error();
      }),
    );
    const { result, rerender } = mount(A);
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    act(() => result.current.loadMore());
    rerender({ scope: B });
    await waitFor(() => expect(paths(result.current.rows)).toEqual(["B1"]));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 200));
    });
    expect(result.current.moreError).toBeNull();
    expect(result.current.loadingMore).toBe(false);
    expect(paths(result.current.rows)).toEqual(["B1"]);
  });
});

describe("the page cap", () => {
  it("is 20 pages", () => {
    expect(MAX_PAGES).toBe(20);
  });
});

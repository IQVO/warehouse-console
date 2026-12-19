import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { FetchError } from "@warehouse/ui-kit";
import { fetchAllPages, MAX_PAGES, useFetchAllPages } from "./useFetchAllPages";

afterEach(() => vi.unstubAllGlobals());

describe("useFetchAllPages", () => {
  /**
   * Regression (found by the model-based property in useFetchAllPages.model.prop.test.ts, shrunk to
   * `lateAnswerForOldUrl(null, ...)`): turning the url off while a walk was in flight did not
   * invalidate that walk, so its late answer was published as the data of "no url".
   */
  it("drops the answer of a walk that was in flight when the url became null", async () => {
    let answer!: () => void;
    const gate = new Promise<void>((res) => (answer = res));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        await gate;
        return new Response(JSON.stringify({ items: [7] }), { status: 200 });
      }),
    );
    const { result, rerender } = renderHook(({ url }) => useFetchAllPages<number>(url), {
      initialProps: { url: "/api/a/items" as string | null },
    });

    rerender({ url: null });
    await act(async () => {
      answer();
      await gate;
    });

    expect(result.current).toEqual({ data: null, error: null });
  });
});

describe("fetchAllPages page shape and errors", () => {
  const page = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, statusText: status === 200 ? "OK" : "Unavailable" });

  it("a null nextCursor ends the walk like an absent one", async () => {
    vi.stubGlobal("fetch", async () => page({ items: [1, 2], nextCursor: null }));
    await expect(fetchAllPages<number>("/api/a/items")).resolves.toEqual([1, 2]);
  });

  it.each([5, true, {}, ["c"]])("a nextCursor that is not a string (%j) is refused, not followed", async (next) => {
    vi.stubGlobal("fetch", async () => page({ items: [1], nextCursor: next }));
    await expect(fetchAllPages<number>("/api/a/items")).rejects.toThrow(
      new FetchError("Response is not a {items,nextCursor} page", 200, "/api/a/items"),
    );
  });

  it("names the status of a failed page and the collection's url", async () => {
    vi.stubGlobal("fetch", async () => page({}, 503));
    const err = await fetchAllPages<number>("/api/a/items").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FetchError);
    expect((err as FetchError).message).toBe("Request failed with 503 Unavailable");
    expect((err as FetchError).status).toBe(503);
  });

  it("an endless walk says how many pages it refused to go past", async () => {
    vi.stubGlobal("fetch", async () => page({ items: [], nextCursor: "again" }));
    await expect(fetchAllPages<number>("/api/a/items")).rejects.toThrow(
      `Collection exceeds ${String(MAX_PAGES)} pages; refusing to truncate`,
    );
  });

  it("passes the abort signal to every request", async () => {
    const signals: (AbortSignal | null | undefined)[] = [];
    vi.stubGlobal("fetch", async (_u: string, init?: RequestInit) => {
      signals.push(init?.signal);
      return page({ items: [] });
    });
    const controller = new AbortController();
    await fetchAllPages<number>("/api/a/items", controller.signal);
    expect(signals).toEqual([controller.signal]);
  });
});

describe("useFetchAllPages lifecycle", () => {
  it("a null url sends nothing and stays empty", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => {
      calls.push(u);
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    });
    const { result } = renderHook(() => useFetchAllPages<number>(null));
    await act(async () => undefined);
    expect(calls).toEqual([]);
    expect(result.current).toEqual({ data: null, error: null });
  });

  it("without pollMs it walks once and never again", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    try {
      let calls = 0;
      vi.stubGlobal("fetch", async () => {
        calls += 1;
        return new Response(JSON.stringify({ items: [1] }), { status: 200 });
      });
      const { result } = renderHook(() => useFetchAllPages<number>("/api/a/items"));
      await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
      expect(calls).toBe(1);
      expect(result.current.data).toEqual([1]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("unmounting aborts the walk in flight", async () => {
    let signal: AbortSignal | undefined;
    vi.stubGlobal("fetch", (_u: string, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>(() => undefined);
    });
    const { unmount } = renderHook(() => useFetchAllPages<number>("/api/a/items"));
    await act(async () => undefined);
    expect(signal?.aborted).toBe(false);
    unmount();
    expect(signal?.aborted).toBe(true);
  });
});

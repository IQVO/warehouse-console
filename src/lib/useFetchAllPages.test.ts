import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useFetchAllPages } from "./useFetchAllPages";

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

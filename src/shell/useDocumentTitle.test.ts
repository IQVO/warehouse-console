import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import { useDocumentTitle } from "./useDocumentTitle";

describe("useDocumentTitle", () => {
  it("prefixes the console name with the screen's title, and follows a title change", () => {
    const { rerender } = renderHook(({ title }: { title?: string }) => useDocumentTitle(title), {
      initialProps: { title: "Contexts" },
    });
    expect(document.title).toBe("Contexts · Warehouse Console");
    rerender({ title: "Order ORD-1" });
    expect(document.title).toBe("Order ORD-1 · Warehouse Console");
  });

  it.each([undefined, ""])("without a title (%j) the tab reads just the console name", (title) => {
    document.title = "stale";
    renderHook(() => useDocumentTitle(title));
    expect(document.title).toBe("Warehouse Console");
  });
});

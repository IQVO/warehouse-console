import { describe, expect, it } from "vitest";
import { REPORTS_BASE_URL } from "../../config";
import { defaultWindow, freshnessUrl, PAGE_LIMIT, reportUrl, scopeFromParams, scopeProblem } from "./scope";

const NOW = Date.UTC(2027, 0, 10, 12, 0, 0);
const scope = { site: "WH1", from: "2027-01-04", to: "2027-01-10" };

describe("the window", () => {
  it("defaults to two weeks either side of today, as shift dates", () => {
    expect(defaultWindow(NOW)).toEqual({ from: "2026-12-27", to: "2027-01-24" });
  });

  it("is read from the address, with the default where a part is missing and no site until one is chosen", () => {
    expect(scopeFromParams(new URLSearchParams(""), NOW)).toEqual({ site: "", from: "2026-12-27", to: "2027-01-24" });
    expect(scopeFromParams(new URLSearchParams("site=WH1&from=2027-01-04"), NOW)).toEqual({
      site: "WH1",
      from: "2027-01-04",
      to: "2027-01-24",
    });
  });
});

describe("scopeProblem", () => {
  it("accepts a site and a window of at most 366 days, both ends counted", () => {
    expect(scopeProblem(scope)).toBeNull();
    expect(scopeProblem({ site: "WH1", from: "2027-01-01", to: "2027-01-01" })).toBeNull();
    expect(scopeProblem({ site: "WH1", from: "2027-01-01", to: "2027-12-31" })).toBeNull(); // 365 days
    expect(scopeProblem({ site: "WH1", from: "2028-01-01", to: "2028-12-31" })).toBeNull(); // 366 days (leap year)
    expect(scopeProblem({ ...scope, site: "x".repeat(64) })).toBeNull(); // 64 characters is the longest site
  });

  it.each([
    [{ ...scope, site: "" }, /site/i],
    [{ ...scope, site: " WH1" }, /whitespace/i],
    [{ ...scope, site: "WH1 " }, /whitespace/i],
    [{ ...scope, site: "x".repeat(65) }, /64/],
    [{ ...scope, from: "2027-1-4" }, /From/],
    [{ ...scope, to: "2027-02-30" }, /^To must be a date, YYYY-MM-DD\.$/],
    [{ ...scope, from: "2027-02-30" }, /^From must be a date, YYYY-MM-DD\.$/],
    [{ ...scope, to: "2027-01-10x" }, /^To must be a date/],
    [{ ...scope, to: "x2027-01-10" }, /^To must be a date/],
    [{ ...scope, to: "+002027-01-10" }, /^To must be a date/],
    [{ ...scope, to: "27-01-10" }, /^To must be a date/],
    [{ ...scope, to: "2027-01-1" }, /^To must be a date/],
    [{ ...scope, to: "2027/01/10" }, /^To must be a date/],
    [{ ...scope, to: "" }, /^To must be a date/],
    [{ ...scope, to: "٢٠٢٧-٠١-١٠" }, /^To must be a date/],
    [{ ...scope, from: "2027-01-10", to: "2027-01-04" }, /on or after/i],
    [{ site: "WH1", from: "2027-01-01", to: "2028-01-02" }, /366/],
  ])("refuses %j before any request is made", (bad, message) => {
    expect(scopeProblem(bad)).toMatch(message);
  });
});

describe("the requests", () => {
  it("asks each list for its page of PAGE_LIMIT rows of one site and window, and nothing else", () => {
    for (const kind of ["coverage", "stability", "adherence", "flex"] as const) {
      const url = new URL(reportUrl(kind, scope));
      expect(url.origin + url.pathname).toBe(`${REPORTS_BASE_URL.workforceScheduling}/reports/${kind}`);
      expect([...url.searchParams.entries()]).toEqual([
        ["site", "WH1"],
        ["from", "2027-01-04"],
        ["to", "2027-01-10"],
        ["limit", String(PAGE_LIMIT)],
      ]);
    }
    expect(PAGE_LIMIT).toBe(100);
  });

  it("repeats every filter with the cursor of the page before", () => {
    const url = new URL(reportUrl("adherence", scope, "c-1"));
    expect(url.searchParams.get("cursor")).toBe("c-1");
    expect(url.searchParams.get("site")).toBe("WH1");
    expect(url.searchParams.get("from")).toBe("2027-01-04");
    expect(url.searchParams.get("to")).toBe("2027-01-10");
    expect(url.searchParams.get("limit")).toBe("100");
  });

  it("asks the summary for one object: no limit, no cursor", () => {
    const url = new URL(reportUrl("summary", scope));
    expect(url.pathname.endsWith("/reports/summary")).toBe(true);
    expect([...url.searchParams.keys()]).toEqual(["site", "from", "to"]);
  });

  it("never sends a cursor with the summary, whatever it is given", () => {
    const url = new URL(reportUrl("summary", scope, "c-1"));
    expect([...url.searchParams.keys()]).toEqual(["site", "from", "to"]);
  });

  it("sends no cursor on a first page, and an empty cursor is no cursor", () => {
    for (const cursor of [undefined, ""]) {
      expect(new URL(reportUrl("flex", scope, cursor)).searchParams.has("cursor")).toBe(false);
    }
  });

  it("reads the freshness of the projection, which takes no parameter", () => {
    expect(freshnessUrl()).toBe(`${REPORTS_BASE_URL.workforceScheduling}/reports/freshness`);
  });
});

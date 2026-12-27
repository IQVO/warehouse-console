import { readFileSync } from "node:fs";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { App } from "../../App";
import { a11yViolations, describeViolations } from "../../test/a11y";
import { expectPageStructure } from "../../test/pageStructure";
import { adherenceRow, coverageRow, serveReport, serveReportBy } from "../../test/schedulingFixtures";

vi.setConfig({ testTimeout: 30_000 });

/**
 * The scheduling report screens by keyboard and under axe in the states the generic route sweep (pages.a11y.test.tsx)
 * cannot reach: a page with more rows to ask for, a stale projection, a page that failed after the first.
 */
beforeAll(() => {
  // The page language lives in index.html, which jsdom does not load: read it from there, as pages.a11y.test.tsx does.
  const lang = /<html[^>]*\blang="([^"]+)"/.exec(readFileSync("index.html", "utf8"))?.[1];
  expect(lang, "index.html must declare the page language").toBeTruthy();
  document.documentElement.lang = lang!;
});

afterEach(() => {
  window.history.pushState({}, "", "/");
});

const AT = "/reports/workforce-scheduling-coverage?site=WH1&from=2027-01-04&to=2027-01-10";

async function expectNoViolations(): Promise<void> {
  const violations = await a11yViolations(document);
  expect(violations, describeViolations(violations)).toEqual([]);
}

describe("keyboard", () => {
  it("reaches the site, the window, the button and the next page in reading order, and activates them without a pointer", async () => {
    const user = userEvent.setup();
    const seen = serveReportBy("coverage", (q) => (q.get("cursor") === "c1" ? { items: [coverageRow({ path_id: "PACK" })] } : { items: [coverageRow()], nextCursor: "c1" }));
    serveReport("adherence", { items: [adherenceRow()] });
    window.history.pushState({}, "", AT);
    render(<App />);
    await screen.findByRole("table");

    await user.click(screen.getByRole("link", { name: "Workforce Scheduling: Adherence" })); // lands on a screen that keeps the site and window
    await screen.findByRole("heading", { level: 1, name: "Workforce Scheduling: Adherence" });
    expect(window.location.search).toBe("?site=WH1&from=2027-01-04&to=2027-01-10");
    await user.click(screen.getByRole("link", { name: "Workforce Scheduling: Coverage" }));
    await screen.findByRole("table");

    await user.click(screen.getByLabelText("Site"));
    const names: string[] = [screen.getByLabelText("Site").getAttribute("name")!];
    for (const label of ["From", "To", "Show report", "Show more"]) {
      await user.tab();
      names.push(document.activeElement?.getAttribute("name") ?? document.activeElement?.textContent ?? "");
      expect(document.activeElement, label).toBe(label.startsWith("Show") ? screen.getByRole("button", { name: label }) : screen.getByLabelText(label));
    }
    expect(names).toEqual(["site", "from", "to", "Show report", "Show more"]);

    const before = seen.length;
    await user.keyboard("{Enter}"); // Show more is focused
    await waitFor(() => expect(seen).toHaveLength(before + 1));
    expect(seen.at(-1)!.get("cursor")).toBe("c1");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Show more" })).toBeNull());
  });

  it("submits a site typed into the form with Enter and asks for that site", async () => {
    const user = userEvent.setup();
    const seen = serveReport("adherence", { items: [adherenceRow()] });
    window.history.pushState({}, "", "/reports/workforce-scheduling-adherence");
    render(<App />);
    await user.type(await screen.findByLabelText("Site"), "WH7{Enter}");
    await screen.findByRole("table");
    expect(seen).toHaveLength(1);
    expect(seen[0]!.get("site")).toBe("WH7");
    expect(window.location.search).toContain("site=WH7");
  });
});

describe("axe", () => {
  it("a page with more rows to ask for, a stale banner and a failed second page", async () => {
    const user = userEvent.setup();
    serveReportBy("coverage", (q) => (q.has("cursor") ? new Response(null, { status: 503 }) : { items: [coverageRow()], nextCursor: "c1" }), 3600);
    window.history.pushState({}, "", AT);
    render(<App />);
    await screen.findByRole("table");
    await screen.findByText(/trails the event stream/);
    expectPageStructure("Workforce Scheduling: Coverage");
    await expectNoViolations();
    await user.click(screen.getByRole("button", { name: "Show more" }));
    await screen.findByText(/The next page could not be read/);
    await expectNoViolations();
  });
});

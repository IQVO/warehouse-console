import { readFileSync } from "node:fs";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { REPORT_ROUTES } from "./features/context-reports/registry";
import { SCHEDULING_REPORT_ROUTES } from "./features/scheduling-reports/registry";
import { REMOTES } from "./remotes-manifest";
import { a11yViolations, describeViolations } from "./test/a11y";
import { allowConsoleError } from "./test/strictConsole";
import { expectPageStructure } from "./test/pageStructure";
import { serve, type State } from "./test/states";

// axe walks the whole accessibility tree: a case takes 0.2-1 s here, so the 5 s default is too tight on a busy runner,
// and a timed-out case leaves axe running into the next one (hence one axe run per test).
vi.setConfig({ testTimeout: 30_000 });

/**
 * Every route of the console, rendered through the real `App` (router, shell, nav) in each state the screen has --
 * loading, error, empty, data -- with the backends served by src/test/states.ts. axe runs on the whole document, so
 * its page-level rules apply too: a title, a `lang`, exactly one `main`, a level-one heading.
 */

const NAV_ROUTES = ["/", "/contexts", "/order-lifecycle", "/wms-dashboard", "/wes-dashboard"];
const STATES: State[] = ["loading", "error", "empty", "data"];

beforeAll(() => {
  // The page language lives in index.html, which jsdom does not load: read it from there, do not invent it.
  const lang = /<html[^>]*\blang="([^"]+)"/.exec(readFileSync("index.html", "utf8"))?.[1];
  expect(lang, "index.html must declare the page language").toBeTruthy();
  document.documentElement.lang = lang!;
});

afterEach(() => {
  window.history.pushState({}, "", "/");
});

async function expectAccessiblePage(path: string, state: State): Promise<void> {
  serve(state);
  window.history.pushState({}, "", path);
  render(<App />);
  // Wait for the screen's heading, not for the data: every state has one, and the data states settle after it.
  await screen.findByRole("heading", { level: 1 }).catch(() => screen.findAllByRole("heading"));
  if (state === "data") await settleData();
  expectPageStructure();
  const violations = await a11yViolations(document);
  expect(violations, describeViolations(violations)).toEqual([]);
}

/** A data state is settled once nothing says "Loading" any more. */
async function settleData(): Promise<void> {
  await waitFor(() => {
    expect(screen.queryByText(/^Loading…$/)).toBeNull();
    expect(screen.queryByText(/Reading the floor…/)).toBeNull();
  });
}

describe("the oracle itself", () => {
  // A check that cannot fail proves nothing: an untitled page with an image that has no alternative text. (axe
  // reports `landmark-one-main` and `page-has-heading-one` as "needs review" in jsdom, which has no layout to decide
  // visibility, so `expectPageStructure` below asserts those two directly.)
  it("reports an untitled page with an unnamed image", async () => {
    const title = document.title;
    document.title = "";
    document.body.innerHTML = "<div><img src='x.png'></div>";
    const ids = (await a11yViolations(document)).map((v) => v.id);
    document.body.innerHTML = "";
    document.title = title;
    expect(ids).toEqual(expect.arrayContaining(["image-alt", "document-title"]));
  });

  it("expectPageStructure refuses a page with two mains or no heading", () => {
    document.body.innerHTML = "<main></main><main></main>";
    expect(() => expectPageStructure()).toThrow();
    document.body.innerHTML = "<main><p>no heading</p></main>";
    expect(() => expectPageStructure()).toThrow();
    document.body.innerHTML = "<main><h2>a heading</h2></main>";
    expect(() => expectPageStructure()).not.toThrow();
    document.body.innerHTML = "";
  });
});

describe("shell routes", () => {
  describe.each(NAV_ROUTES)("%s", (path) => {
    it.each(STATES)("%s state", async (state) => {
      await expectAccessiblePage(path, state);
    });
  });

  it("the order lifecycle after a search: loading, found, not found", async () => {
    const user = userEvent.setup();
    for (const state of ["loading", "data", "error"] as const) {
      serve(state);
      window.history.pushState({}, "", "/order-lifecycle");
      render(<App />);
      await user.type(await screen.findByPlaceholderText(/Order ID/), "ORD-1");
      await user.click(screen.getByRole("button", { name: "Track order" }));
      if (state === "data") await screen.findByText("Order ORD-1");
      if (state === "error") await screen.findByText(/Couldn't load order ORD-1/);
      const violations = await a11yViolations(document);
      expect(violations, `${state}: ${describeViolations(violations)}`).toEqual([]);
      cleanup();
    }
  });

  it("a URL that matches no screen", async () => {
    serve("data");
    window.history.pushState({}, "", "/no-such-screen");
    render(<App />);
    await screen.findByText("Page not found", { selector: "h2, h3, h1, [role=heading]" }).catch(() => screen.findByText(/Page not found/));
    const violations = await a11yViolations(document);
    expect(violations, describeViolations(violations)).toEqual([]);
  });
});

describe("context report routes", () => {
  const cases = REPORT_ROUTES.flatMap(({ path }) => STATES.map((state) => [path, state] as const));
  it.each(cases)("/reports/%s, %s state", async (slug, state) => {
    await expectAccessiblePage(`/reports/${slug}`, state);
  });
});

describe("workforce-scheduling report routes", () => {
  // Without a site nothing is requested (the screen asks for one); with a site the four states of the backends apply.
  const ASKED = "?site=WH1&from=2027-01-04&to=2027-01-10";
  const cases = SCHEDULING_REPORT_ROUTES.flatMap(({ path }) => [
    [`/reports/${path}`, "data"] as const,
    ...STATES.map((state) => [`/reports/${path}${ASKED}`, state] as const),
  ]);
  it.each(cases)("%s, %s state", async (path, state) => {
    await expectAccessiblePage(path, state);
  });
});

describe("remote routes while the remote is down", () => {
  // The unit-test stub throws exactly like an unreachable remoteEntry.js; React reports the error its boundary caught.
  it.each(REMOTES.slice(0, 3).map((r) => [r.route, r.label] as const))("%s", async (route, label) => {
    allowConsoleError(/remote unavailable \(unit test stub\)/);
    serve("data");
    window.history.pushState({}, "", route);
    render(<App />);
    await screen.findByText(/This module is unavailable right now/);
    expect(screen.getByText(label)).toBeInTheDocument();
    const violations = await a11yViolations(document);
    expect(violations, describeViolations(violations)).toEqual([]);
  });
});

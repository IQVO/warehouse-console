import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { REPORT_ROUTES } from "./features/context-reports/registry";
import { SCHEDULING_REPORT_ROUTES } from "./features/scheduling-reports/registry";
import { REMOTES } from "./remotes-manifest";
import { expectPageStructure } from "./test/pageStructure";
import { serve } from "./test/states";
import { allowConsoleError } from "./test/strictConsole";

// The first render of `App` in a worker is cold (every screen is imported by it): well past the 5 s default on a busy runner.
vi.setConfig({ testTimeout: 30_000 });

/**
 * Route and navigation smoke: every destination the console has renders a page with one `main` landmark and a
 * heading, and logs nothing to console.error while it does (src/test/strictConsole.ts makes that a failure).
 *
 *  - the top nav is READ from the rendered shell and every item is clicked: the URL changes without a document
 *    load and the page behind it is a real page;
 *  - every launchpad link on /contexts points at a route the console owns;
 *  - every remote route (src/remotes-manifest.json) and every report route (REPORT_ROUTES) renders.
 */

afterEach(() => {
  window.history.pushState({}, "", "/");
});

/** What React logs when the unit-test stub for an unreachable remote throws inside its error boundary. */
/** The level-one heading each top-nav destination names itself with. */
const NAV_HEADINGS: Record<string, string> = {
  "/": "Floor",
  "/order-lifecycle": "Order Lifecycle",
  "/wms-dashboard": "WMS Dashboard",
  "/wes-dashboard": "WES Dashboard",
  "/contexts": "Bounded contexts",
};

const REMOTE_STUB_ERROR = /remote unavailable \(unit test stub\)/;

function open(path: string): void {
  serve("data");
  window.history.pushState({}, "", path);
  render(<App />);
}

/** Every screen shows one of these while its first read is in flight. */
async function loaded(): Promise<void> {
  await waitFor(() => {
    expect(screen.queryByText("Loading…")).toBeNull();
    expect(screen.queryByText(/Reading the floor…/)).toBeNull();
  });
}

describe("top nav", () => {
  it("every item routes, client-side, to a page with a main landmark and a heading", async () => {
    open("/");
    const nav = within(await screen.findByRole("navigation", { name: "Primary" }));
    const items = nav.getAllByRole("link").map((a) => ({ label: a.textContent!, href: a.getAttribute("href")! }));
    expect(items.map((i) => i.href)).toEqual(Object.keys(NAV_HEADINGS));

    const user = userEvent.setup();
    const visited: string[] = [];
    for (const { label, href } of [...items].reverse()) {
      await user.click(screen.getByRole("link", { name: label }));
      expect(window.location.pathname, `clicking ${label}`).toBe(href);
      await loaded();
      expectPageStructure(NAV_HEADINGS[href]);
      expect(screen.queryByText("Page not found")).toBeNull();
      expect(screen.getByRole("link", { name: label }), `${label} is the current page`).toHaveAttribute("aria-current", "page");
      visited.push(href);
    }
    expect(visited).toHaveLength(items.length);
  });

  it("the launchpad links only to routes the console owns", async () => {
    open("/contexts");
    await screen.findByRole("heading", { level: 1 });
    const owned = new Set<string>([
      "/",
      "/order-lifecycle",
      "/wms-dashboard",
      "/wes-dashboard",
      ...REMOTES.map((r) => r.route),
      ...REPORT_ROUTES.map((r) => `/reports/${r.path}`),
      ...SCHEDULING_REPORT_ROUTES.map((r) => `/reports/${r.path}`),
    ]);
    const hrefs = [...document.querySelectorAll("main a[href]")].map((a) => a.getAttribute("href")!);
    expect(hrefs.length).toBeGreaterThan(20);
    expect(hrefs.filter((h) => !owned.has(h))).toEqual([]);
  });
});

describe("routes", () => {
  it.each(Object.entries(NAV_HEADINGS))("%s", async (path, heading) => {
    open(path);
    await screen.findAllByRole("heading");
    await loaded();
    expectPageStructure(heading);
  });

  it.each(["/no-such-screen", "/reports/no-such-context"])("%s is the not-found page, still inside the shell", async (path) => {
    open(path);
    expect(await screen.findByText("Page not found")).toBeInTheDocument();
    expectPageStructure();
  });

  it.each(REPORT_ROUTES.map((r) => [`/reports/${r.path}`, r.config.title] as const))("%s shows its report", async (path, title) => {
    open(path);
    expect(await screen.findByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    await loaded();
    expectPageStructure(title);
    expect(screen.queryByText("Report temporarily unavailable")).toBeNull();
  });

  it.each(SCHEDULING_REPORT_ROUTES.map((r) => [`/reports/${r.path}`, r.title] as const))("%s shows its report, asking for a site first", async (path, title) => {
    open(path);
    expect(await screen.findByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByText("Enter a site.")).toBeInTheDocument();
    expectPageStructure(title);
    expect(screen.getByRole("navigation", { name: "workforce-scheduling reports" })).toBeInTheDocument();
  });

  it.each(REMOTES.map((r) => [r.route, r.label] as const))("%s falls back to its card when the remote is down", async (route, label) => {
    allowConsoleError(REMOTE_STUB_ERROR);
    open(route);
    expect(await screen.findByText(/This module is unavailable right now/)).toBeInTheDocument();
    expect(screen.getByText(label)).toBeInTheDocument();
    expectPageStructure();
  });
});

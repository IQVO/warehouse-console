import { cleanup, render, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { invalidOnPurpose } from "../../test/contract/fixtureGuard";
import { server } from "../../test/mocks/server";
import { reportSettled } from "../../test/reportScreen";
import {
  ASSOCIATE_SENTINEL, fresh, OVERTIME_UNAVAILABLE, SCHEDULING_BASE, SCHEDULING_QUERY, serveReport, summary, withAssociateFields,
} from "../../test/schedulingFixtures";
import { SCHEDULING_REPORT_ROUTES } from "./registry";

/**
 * The two screens read from GET /reports/summary: the KPI overview (every KPI of one site over the window, as the sums of
 * its reports) and the overtime share, which the producer says it cannot compute and which is shown as exactly that.
 */
function open(slug: string, search = SCHEDULING_QUERY) {
  const entry = SCHEDULING_REPORT_ROUTES.find((r) => r.path === slug)!;
  return render(<MemoryRouter initialEntries={[`/reports/${slug}?${search}`]}>{entry.element}</MemoryRouter>);
}

const OVERVIEW = "workforce-scheduling";
const OVERTIME = "workforce-scheduling-overtime";

describe("KPI overview", () => {
  it("shows every KPI with the counts its rate is a share of", async () => {
    const seen = serveReport("summary", summary());
    open(OVERVIEW);
    await reportSettled();
    expect(screen.getByRole("heading", { level: 1, name: "Workforce Scheduling: KPI Summary" })).toBeInTheDocument();
    const card = (name: string) => within(screen.getByRole("region", { name }));

    card("Coverage").getByText("80%");
    card("Coverage").getByText(/24 of 30 heads/);
    card("Schedule stability").getByText("7");
    card("Schedule stability").getByText(/5 added · 2 removed/);
    card("Adherence").getByText("5%");
    card("Adherence").getByText("2 of 40 heads");
    card("Adherence").getByText("7.5%");
    card("Adherence").getByText("3 of 40 heads");
    card("Adherence").getByText("12.5%");
    card("Adherence").getByText("5 of 40 heads");
    card("Flex offers").getByText("75%");
    card("Flex offers").getByText("3 of 4 offers");
    card("Flex offers").getByText("80%");
    card("Flex offers").getByText("8 of 10 heads");
    card("Flex offers").getByText("33.3%");
    card("Flex offers").getByText("2 of 6 heads");

    expect(seen).toHaveLength(1);
    expect(Object.fromEntries(seen[0]!)).toEqual({ site: "WH1", from: "2027-01-04", to: "2027-01-10" }); // one object: no limit, no cursor
  });

  it("says which window and site, and when adherence took as now", async () => {
    serveReport("summary", summary());
    open(OVERVIEW);
    await reportSettled();
    expect(screen.getByText(/WH1 · 2027-01-04 to 2027-01-10/)).toBeInTheDocument();
    expect(screen.getByText(/Adherence counts the shifts that had started as of/)).toBeInTheDocument();
  });

  it("shows a rate with a zero denominator as the dash, never as 0%", async () => {
    const none = { scheduled_heads: 0, no_shows: 0, late_starts: 0, no_show_rate: null, late_rate: null, miss_rate: null };
    serveReport("summary", summary({ adherence: none, coverage: { required_heads: 0, scheduled_heads: 0, counted_heads: 0, gap_heads: 0, surplus_heads: 0, coverage: null } }));
    open(OVERVIEW);
    await reportSettled();
    expect(within(screen.getByRole("region", { name: "Adherence" })).getAllByText("—")).toHaveLength(3);
    expect(within(screen.getByRole("region", { name: "Coverage" })).getByText("—")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Adherence" })).queryByText("0%")).toBeNull();
  });

  it("shows the overtime share as not available, with the producer's reason and the field it lacks, never as 0%", async () => {
    serveReport("summary", summary());
    open(OVERVIEW);
    await reportSettled();
    const overtime = within(screen.getByRole("region", { name: "Overtime share" }));
    overtime.getByText("Not available");
    overtime.getByText(OVERTIME_UNAVAILABLE.reason);
    overtime.getByText(`Missing field: ${OVERTIME_UNAVAILABLE.missing_field}`);
    expect(screen.getByRole("region", { name: "Overtime share" }).textContent).not.toMatch(/\d\s*%/);
  });

  it("names the states a list screen names: loading, error, no site, stale", async () => {
    server.use(http.get(`${SCHEDULING_BASE}/summary`, () => new Promise(() => {})), http.get(`${SCHEDULING_BASE}/freshness`, () => HttpResponse.json(fresh())));
    open(OVERVIEW);
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    cleanup();

    server.use(http.get(`${SCHEDULING_BASE}/summary`, () => new HttpResponse(null, { status: 503 })));
    open(OVERVIEW);
    expect(await screen.findByText("Report temporarily unavailable")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Coverage" })).toBeNull();
    cleanup();

    open(OVERVIEW, "");
    expect(screen.getByText("Enter a site.")).toBeInTheDocument();
    cleanup();

    serveReport("summary", summary(), 7200);
    open(OVERVIEW);
    await reportSettled();
    expect(await screen.findByText(/trails the event stream by 2h/)).toBeInTheDocument();
  });

  it("renders the same with an associate's fields on every object as without them", async () => {
    invalidOnPurpose("the fixture names an associate: the aggregate-only ratchet refuses it, the screen must not show it");
    const text = async (body: unknown) => {
      serveReport("summary", body);
      const view = open(OVERVIEW);
      await reportSettled();
      const shown = document.body.textContent;
      view.unmount();
      return shown;
    };
    const plain = await text(summary());
    const keyed = await text(withAssociateFields(summary()));
    expect(keyed).not.toContain(ASSOCIATE_SENTINEL);
    expect(keyed).toBe(plain);
  });
});

describe("overtime share", () => {
  it("is a screen of its own that says plainly the figure is not available, and why", async () => {
    serveReport("summary", summary());
    open(OVERTIME);
    await reportSettled();
    expect(screen.getByRole("heading", { level: 1, name: "Workforce Scheduling: Overtime Share" })).toBeInTheDocument();
    expect(screen.getByText("Not available")).toBeInTheDocument();
    expect(screen.getByText(OVERTIME_UNAVAILABLE.reason)).toBeInTheDocument();
    expect(screen.getByText(`Missing field: ${OVERTIME_UNAVAILABLE.missing_field}`)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\d\s*%/);
  });

  it("does not invent a figure when the producer one day says it is available", async () => {
    serveReport("summary", summary({ overtime: { ...OVERTIME_UNAVAILABLE, available: true } }));
    open(OVERTIME);
    await reportSettled();
    expect(screen.queryByText("Not available")).toBeNull();
    expect(screen.getByText(/carries no figure for it/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\d\s*%/);
  });
});

import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { invalidOnPurpose } from "../../test/contract/fixtureGuard";
import { server } from "../../test/mocks/server";
import { reportSettled } from "../../test/reportScreen";
import {
  adherenceRow, ASSOCIATE_SENTINEL, coverageRow, fresh, flexRow, SCHEDULING_BASE, SCHEDULING_QUERY, serveReport, serveReportBy, stabilityRow,
  withAssociateFields,
} from "../../test/schedulingFixtures";
import { SCHEDULING_REPORT_ROUTES } from "./registry";

/**
 * The four list screens of workforce-scheduling's reports (coverage, schedule stability, adherence, flex offers), one table
 * each, through the real registry entry: loading, error, empty, populated, stale, a page at a time, and aggregate-only.
 */
interface Case {
  slug: string;
  title: string;
  kind: "coverage" | "stability" | "adherence" | "flex";
  row: (over?: Record<string, unknown>) => Record<string, unknown>;
  /** A second page's row, distinguishable from the first. */
  other: Record<string, unknown>;
  empty: string;
  /** Text a populated row must show (a figure, then the part of the whole it is a share of). */
  shown: string[];
}

const CASES: Case[] = [
  {
    slug: "workforce-scheduling-coverage",
    title: "Workforce Scheduling: Coverage",
    kind: "coverage",
    row: coverageRow,
    other: coverageRow({ shift_date: "2027-01-05", path_id: "PACK", coverage: 0.5, counted_heads: 5, required_heads: 10 }),
    empty: "No coverage figures in this window.",
    shown: ["2027-01-04", "PICK", "30", "27", "6", "3", "80%", "24 of 30"],
  },
  {
    slug: "workforce-scheduling-stability",
    title: "Workforce Scheduling: Schedule Stability",
    kind: "stability",
    row: stabilityRow,
    other: stabilityRow({ week_start: "2027-01-11", late_changes: 9, late_added: 6, late_removed: 3 }),
    empty: "No late changes in this window.",
    shown: ["2027-01-04", "5", "2", "7"],
  },
  {
    slug: "workforce-scheduling-adherence",
    title: "Workforce Scheduling: Adherence",
    kind: "adherence",
    row: adherenceRow,
    other: adherenceRow({ shift_date: "2027-01-05", shift_code: "DAY" }),
    empty: "No shifts have started in this window.",
    shown: ["2027-01-04", "NIGHT", "40", "5%", "2 of 40", "7.5%", "3 of 40", "12.5%", "5 of 40"],
  },
  {
    slug: "workforce-scheduling-flex",
    title: "Workforce Scheduling: Flex Offers",
    kind: "flex",
    row: flexRow,
    other: flexRow({ shift_date: "2027-01-05" }),
    empty: "No flex offers in this window.",
    shown: ["2027-01-04", "75%", "3 of 4", "80%", "8 of 10", "33.3%", "2 of 6"],
  },
];

function open(slug: string, search = SCHEDULING_QUERY) {
  const entry = SCHEDULING_REPORT_ROUTES.find((r) => r.path === slug)!;
  return render(<MemoryRouter initialEntries={[`/reports/${slug}?${search}`]}>{entry.element}</MemoryRouter>);
}

describe.each(CASES)("$title", ({ slug, title, kind, row, other, empty, shown }) => {
  it("names itself and shows the freshness of the projection", async () => {
    serveReport(kind, { items: [row()] }, 30);
    open(slug);
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    await reportSettled();
    expect(await screen.findByText("30s behind")).toBeInTheDocument();
  });

  it("asks nothing until a site is chosen, and says so", async () => {
    server.use(http.get(`${SCHEDULING_BASE}/freshness`, () => HttpResponse.json(fresh())));
    open(slug, "");
    expect(screen.getByText("Enter a site.")).toBeInTheDocument();
    expect(screen.queryByText("Loading…")).toBeNull();
  });

  it("refuses a window the producer would refuse, before asking", async () => {
    server.use(http.get(`${SCHEDULING_BASE}/freshness`, () => HttpResponse.json(fresh())));
    open(slug, "site=WH1&from=2027-01-10&to=2027-01-04");
    expect(screen.getByText("To must be on or after From.")).toBeInTheDocument();
    expect(screen.queryByText("Loading…")).toBeNull();
  });

  it("shows a loading state before the first page arrives", () => {
    server.use(
      http.get(`${SCHEDULING_BASE}/${kind}`, () => new Promise(() => {})),
      http.get(`${SCHEDULING_BASE}/freshness`, () => new Promise(() => {})),
    );
    open(slug);
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    expect(screen.getByText(/Reading the analytical projection from workforce-scheduling/)).toBeInTheDocument();
  });

  it("shows one error card on a failed read, and no figure", async () => {
    server.use(
      http.get(`${SCHEDULING_BASE}/${kind}`, () => new HttpResponse(null, { status: 503 })),
      http.get(`${SCHEDULING_BASE}/freshness`, () => HttpResponse.json(fresh())),
    );
    open(slug);
    expect(await screen.findByText("Report temporarily unavailable")).toBeInTheDocument();
    expect(screen.getByText(/Couldn't reach workforce-scheduling's reports service/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("says an empty window is empty", async () => {
    serveReport(kind, { items: [] });
    open(slug);
    await reportSettled();
    expect(screen.getByText(empty)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("asks for one site and window, a page of 100, and shows every figure beside what it is a share of", async () => {
    const seen = serveReport(kind, { items: [row()] });
    open(slug);
    await reportSettled();
    for (const text of shown) expect(screen.getAllByText(text).length, text).toBeGreaterThan(0);
    expect(seen).toHaveLength(1);
    expect(Object.fromEntries(seen[0]!)).toEqual({ site: "WH1", from: "2027-01-04", to: "2027-01-10", limit: "100" });
  });

  it("follows nextCursor one page at a time, repeating every filter, and stops at the last page", async () => {
    const user = userEvent.setup();
    const seen = serveReportBy(kind, (q) => (q.get("cursor") === "c1" ? { items: [other] } : { items: [row()], nextCursor: "c1" }));
    open(slug);
    await reportSettled();
    expect(seen).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(seen).toHaveLength(2));
    expect(Object.fromEntries(seen[1]!)).toEqual({ site: "WH1", from: "2027-01-04", to: "2027-01-10", limit: "100", cursor: "c1" });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Show more" })).toBeNull());
    expect(screen.getAllByRole("row")).toHaveLength(3); // header + both pages
    expect(screen.getByText("2 rows shown.")).toBeInTheDocument();
  });

  it("keeps the rows it has when a later page fails, and lets the page be asked again", async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.get(`${SCHEDULING_BASE}/${kind}`, ({ request }) => {
        if (!new URL(request.url).searchParams.has("cursor")) return HttpResponse.json({ items: [row()], nextCursor: "c1" });
        return ++calls === 1 ? new HttpResponse(null, { status: 503 }) : HttpResponse.json({ items: [other] });
      }),
      http.get(`${SCHEDULING_BASE}/freshness`, () => HttpResponse.json(fresh())),
    );
    open(slug);
    await reportSettled();
    await user.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByText(/The next page could not be read/)).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(screen.getAllByRole("row")).toHaveLength(3));
    expect(screen.queryByText(/The next page could not be read/)).toBeNull();
  });

  it("shows a stale projection as stale: a banner with how far it trails", async () => {
    serveReport(kind, { items: [row()] }, 3600);
    open(slug);
    await reportSettled();
    expect(await screen.findByText(/trails the event stream by 1h/)).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Freshness" })).toHaveTextContent(/not counted yet/);
  });

  it("shows no stale banner for a projection that keeps up", async () => {
    serveReport(kind, { items: [row()] }, 30);
    open(slug);
    await reportSettled();
    await screen.findByText("30s behind");
    expect(screen.queryByRole("status", { name: "Freshness" })).toBeNull();
  });

  it("says the lag is unknown when it cannot be read, and when the projection holds no event", async () => {
    server.use(
      http.get(`${SCHEDULING_BASE}/${kind}`, () => HttpResponse.json({ items: [row()] })),
      http.get(`${SCHEDULING_BASE}/freshness`, () => new HttpResponse(null, { status: 503 })),
    );
    open(slug);
    await reportSettled();
    expect(await screen.findByText(/lag of the projection could not be read/)).toBeInTheDocument();
    cleanup();

    serveReport(kind, { items: [row()] }, null);
    open(slug);
    await reportSettled();
    expect(await screen.findByText(/has not applied any event yet/)).toBeInTheDocument();
  });

  it("renders the same with an associate's fields on every object as without them, and never shows them", async () => {
    invalidOnPurpose("the fixture names an associate: the aggregate-only ratchet refuses it, the screen must not show it");
    const text = async (body: unknown) => {
      serveReport(kind, body);
      const view = open(slug);
      await reportSettled();
      const shownText = document.body.textContent;
      view.unmount();
      return shownText;
    };
    const plain = await text({ items: [row()], nextCursor: undefined });
    const keyed = await text(withAssociateFields({ items: [row()] }));
    expect(keyed).not.toContain(ASSOCIATE_SENTINEL);
    expect(keyed).toBe(plain);
  });

  it("offers no way to sort or filter: its only controls are the site and window and the page button", async () => {
    serveReport(kind, { items: [row()], nextCursor: "c1" });
    open(slug);
    await reportSettled();
    expect(screen.getAllByRole("textbox").map((e) => e.getAttribute("name"))).toEqual(["site"]);
    expect(
      screen.getAllByRole("button").map((b) => b.textContent),
    ).toEqual(["Show report", "Show more"]);
    expect(within(screen.getByRole("table")).queryAllByRole("button")).toEqual([]);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });
});

describe("a bounded read", () => {
  it("stops offering more after 20 pages, says so, and keeps what it read", async () => {
    const user = userEvent.setup();
    const seen = serveReportBy("coverage", (q) => {
      const n = Number(q.get("cursor")?.slice(1) ?? 0);
      return { items: [coverageRow({ path_id: `P${n}` })], nextCursor: `c${n + 1}` };
    });
    open("workforce-scheduling-coverage");
    await reportSettled();
    for (let page = 1; page < 20; page++) {
      await user.click(screen.getByRole("button", { name: "Show more" }));
      await waitFor(() => expect(seen).toHaveLength(page + 1));
    }
    await waitFor(() => expect(screen.queryByRole("button", { name: "Show more" })).toBeNull());
    expect(seen).toHaveLength(20);
    expect(seen.at(-1)!.get("cursor")).toBe("c19");
    expect(screen.getByText(/20 rows shown\. Stopped after 2,000 rows: narrow the window to see the rest\./)).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(21);
  });
});

describe("nulls and zeros", () => {
  it("shows a rate whose denominator is zero as the dash, and a true zero as 0%", async () => {
    serveReport("adherence", {
      items: [
        adherenceRow({ scheduled_heads: 0, no_shows: 0, late_starts: 0, no_show_rate: null, late_rate: null, miss_rate: null }),
        adherenceRow({ shift_date: "2027-01-05", no_shows: 0, late_starts: 0, no_show_rate: 0, late_rate: 0, miss_rate: 0 }),
      ],
    });
    open("workforce-scheduling-adherence");
    await reportSettled();
    const [none, zero] = screen.getAllByRole("row").slice(1);
    expect(within(none!).getAllByText("—")).toHaveLength(3);
    expect(within(none!).queryByText("0%")).toBeNull();
    expect(within(zero!).getAllByText("0%")).toHaveLength(3);
  });

  it("notes that an adherence miss reads zero where attendance is not collected", async () => {
    serveReport("adherence", { items: [adherenceRow()] });
    open("workforce-scheduling-adherence");
    await reportSettled();
    expect(screen.getByText(/where the attendance facts of the floor are not collected, every miss reads zero/i)).toBeInTheDocument();
  });

  it("notes that coverage counts only the shifts that announced a gap", async () => {
    serveReport("coverage", { items: [coverageRow()] });
    open("workforce-scheduling-coverage");
    await reportSettled();
    expect(screen.getByText(/announced a gap at least once/i)).toBeInTheDocument();
  });
});

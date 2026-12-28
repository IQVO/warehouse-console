import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { SCHEDULING_REPORT_ROUTES } from "../features/scheduling-reports/registry";
import { disagreements } from "../test/contract/compare";
import { deref, matchPath, responseSchema, violations } from "../test/contract/openapi";
import { pathOf, schedulingReaders, specOf } from "../test/contract/readers";
import { sampleOf } from "../test/contract/sample";
import { declaredShape } from "../test/contract/tsShapes";
import { SCHEDULING_BASE, serveReport } from "../test/schedulingFixtures";
import { emptied, specBody } from "../test/states";

vi.setConfig({ testTimeout: 60_000 });

/**
 * The consumer contract (see readers.contract.test.ts) for workforce-scheduling's reports, whose screens are not
 * ContextReportScreens and so are not in REPORT_ROUTES:
 *
 *  R1  (readers.contract.test.ts, with every other reader) each read is a GET with a JSON 200 in the pinned spec and sends the
 *      parameters it requires;
 *  R2  every fixture a test serves for them satisfies the spec (src/test/setup.ts);
 *  R3  the producer's own example, a body derived from its schema and the same with every array empty render on the screen
 *      that reads it;
 *  R4  the console's response types agree with the response schemas: no field the producer does not declare, none treated as
 *      always present or never null that the spec lets be absent or null.
 */
const READERS = schedulingReaders();
const reader = (id: string) => READERS.find((r) => r.id === id)!;

describe("R4: the console's types agree with the response schemas", () => {
  it.each([
    ["scheduling coverage", "CoveragePageDto"],
    ["scheduling stability", "StabilityPageDto"],
    ["scheduling adherence", "AdherencePageDto"],
    ["scheduling flex", "FlexPageDto"],
    ["scheduling summary", "SummaryDto"],
    ["scheduling freshness", "FreshnessDto"],
  ])("%s is read as %s", (id, type) => {
    const r = reader(id);
    const doc = specOf(r);
    const schema = responseSchema(doc, matchPath(doc, pathOf(r))!)!;
    expect(disagreements(doc, declaredShape("src/features/scheduling-reports/types.ts", type), schema)).toEqual([]);
  });
});

const SCREENS: [string, string, string][] = [
  ["workforce-scheduling", "scheduling summary", "Workforce Scheduling: KPI Summary"],
  ["workforce-scheduling-coverage", "scheduling coverage", "Workforce Scheduling: Coverage"],
  ["workforce-scheduling-stability", "scheduling stability", "Workforce Scheduling: Schedule Stability"],
  ["workforce-scheduling-adherence", "scheduling adherence", "Workforce Scheduling: Adherence"],
  ["workforce-scheduling-flex", "scheduling flex", "Workforce Scheduling: Flex Offers"],
  ["workforce-scheduling-overtime", "scheduling summary", "Workforce Scheduling: Overtime Share"],
];

describe("R3: what the producer's spec describes renders", () => {
  it("every registered screen is covered here, and reads a path the spec has", () => {
    expect(SCREENS.map(([slug]) => slug)).toEqual(SCHEDULING_REPORT_ROUTES.map((r) => r.path));
    for (const r of SCHEDULING_REPORT_ROUTES) expect(responseSchema(specOf(READERS[0]!), r.reads), r.reads).not.toBeNull();
  });

  describe.each(SCREENS)("%s", (slug, readerId, title) => {
    const r = reader(readerId);
    const kind = r.id.replace("scheduling ", "") as "coverage" | "stability" | "adherence" | "flex" | "summary";
    const example = specBody(r);
    const doc = specOf(r);
    const schema = responseSchema(doc, matchPath(doc, pathOf(r))!)!;

    it.each([
      ["the producer's example (or a body derived from its schema)", example],
      ["no rows", emptied(example)],
      ["a body derived from the schema alone", sampleOf(doc, schema)],
    ])("renders %s", async (_name, body) => {
      expect(violations(doc, schema, body)).toEqual([]);
      serveReport(kind, body);
      const entry = SCHEDULING_REPORT_ROUTES.find((e) => e.path === slug)!;
      render(<MemoryRouter initialEntries={[`/reports/${slug}?site=WH1&from=2027-01-04&to=2027-01-10`]}>{entry.element}</MemoryRouter>);
      expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
      await screen.findByText(/behind|freshness unknown/);
      await vi.waitFor(() => expect(screen.queryByText("Loading…")).toBeNull());
      expect(screen.queryByText("Report temporarily unavailable")).toBeNull();
      cleanup();
    });
  });

  it("the reads are on the context's own reports service, never the console-bff", () => {
    for (const r of READERS) expect(r.url.startsWith(`${SCHEDULING_BASE}/`), r.id).toBe(true);
  });

  it("the spec says what the screens rely on: rates may be null, the overtime object carries available/reason/missing_field", () => {
    const doc = specOf(READERS[0]!);
    const rate = deref(doc, { $ref: "#/components/schemas/Rate" }) as Record<string, unknown>;
    expect(rate.type).toEqual(["number", "null"]);
    const overtime = deref(doc, { $ref: "#/components/schemas/Overtime" }) as Record<string, unknown>;
    expect(overtime.required).toEqual(["available", "reason", "missing_field"]);
  });
});

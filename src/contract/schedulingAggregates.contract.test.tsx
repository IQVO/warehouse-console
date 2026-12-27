import { readFileSync, readdirSync } from "node:fs";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { SCHEDULING_REPORT_ROUTES } from "../features/scheduling-reports/registry";
import { reportUrl, type ReportKind } from "../features/scheduling-reports/scope";
import {
  ALLOWED_PARAMETERS, ALLOWED_PROPERTIES, IDENTITY_WORDS, responseSchemas, schemaPropertyNames,
} from "../test/contract/aggregateOnly";
import { fixtureProblem } from "../test/contract/fixtureCheck";
import { loadSpec, parametersOf, type OpenApiDoc } from "../test/contract/openapi";
import { schedulingReaders } from "../test/contract/readers";
import { declaredShape, type Shape } from "../test/contract/tsShapes";
import { reportSettled } from "../test/reportScreen";
import {
  adherenceRow, ASSOCIATE_SENTINEL, coverageRow, flexRow, serveReport, stabilityRow, summary, withAssociateFields,
} from "../test/schedulingFixtures";
import { specBody } from "../test/states";

vi.setConfig({ testTimeout: 60_000 });

/**
 * Decision (docs/docs/adr/0003): workforce-scheduling's reports are aggregates only. No response names an associate, no
 * request filters on one, no screen shows, sorts by or ranks one, and nothing is scored or rated. The ratchets below fail the
 * day any of that changes, in the pinned spec, in a mocked body, in a screen's types or in its source; each can fail.
 *
 *  A1  the response schemas of the pinned spec declare exactly ALLOWED_PROPERTIES, and none of them names a person;
 *  A2  the query parameters of the spec, and of every request a screen makes, are site, window and page, nothing else;
 *  A3  a mocked body that names an associate is refused by the fixture oracle (the spec alone would let it through);
 *  A4  no type a screen reads or takes as props has a property that names a person, and every DTO property is one the spec declares;
 *  A5  no screen's source or visible text uses the vocabulary of scoring, rating or ranking, and nothing sorts the rows.
 */
const doc = loadSpec("workforce-scheduling", "openapi-reports");

describe("A1: the pinned response schemas declare aggregates only", () => {
  const names = [...new Set(responseSchemas(doc).flatMap(({ schema }) => schemaPropertyNames(doc, schema)))].sort();

  it("the spec declares exactly the properties this console knows are aggregates", () => {
    expect(
      names,
      "workforce-scheduling's reports spec now declares a response property this ratchet does not know: if it names or measures an associate, the console must not read it (docs/docs/adr/0003); if it is another aggregate, add it to ALLOWED_PROPERTIES in src/test/contract/aggregateOnly.ts",
    ).toEqual([...ALLOWED_PROPERTIES].sort());
  });

  it("no declared property names a person, and no allowed entry could", () => {
    expect(names.filter((n) => IDENTITY_WORDS.test(n))).toEqual([]);
    expect(ALLOWED_PROPERTIES.filter((n) => IDENTITY_WORDS.test(n))).toEqual([]);
  });

  it("it can fail: a schema that gains an associate property is reported", () => {
    const leaky = { ...doc, components: { ...doc.components, schemas: { ...doc.components!.schemas, CoverageRow: { ...doc.components!.schemas!.CoverageRow, properties: { ...(doc.components!.schemas!.CoverageRow!.properties as object), associate_id: { type: "string" } } } } } } as OpenApiDoc;
    const leaked = [...new Set(responseSchemas(leaky).flatMap(({ schema }) => schemaPropertyNames(leaky, schema)))].filter((n) => !ALLOWED_PROPERTIES.includes(n));
    expect(leaked).toEqual(["associate_id"]);
    expect(leaked.some((n) => IDENTITY_WORDS.test(n))).toBe(true);
  });
});

describe("A2: a report is cut by a site, a window and a page, and nothing else", () => {
  it("every operation of the spec takes only those query parameters", () => {
    const declared = new Set<string>();
    for (const path of Object.keys(doc.paths)) {
      for (const p of parametersOf(doc, path)) declared.add(p.name);
    }
    expect([...declared].sort()).toEqual([...ALLOWED_PARAMETERS].sort());
  });

  it("every request a screen can make sends only those", () => {
    const scope = { site: "WH1", from: "2027-01-04", to: "2027-01-10" };
    for (const kind of ["coverage", "stability", "adherence", "flex", "summary"] as ReportKind[]) {
      for (const cursor of [undefined, "c1"]) {
        const keys = [...new URL(reportUrl(kind, scope, cursor)).searchParams.keys()];
        expect(keys.filter((k) => !ALLOWED_PARAMETERS.includes(k)), `${kind} ${cursor ?? ""}`).toEqual([]);
      }
    }
    expect(schedulingReaders().every((r) => [...new URL(r.url).searchParams.keys()].every((k) => ALLOWED_PARAMETERS.includes(k)))).toBe(true);
  });
});

describe("A3: a mocked body that names an associate is refused", () => {
  const readers = schedulingReaders().filter((r) => r.id !== "scheduling freshness");

  it.each(readers.map((r) => [r.id, r] as const))("%s: the spec's own body passes, the same body with an associate on every object does not", (_id, reader) => {
    const body = specBody(reader);
    expect(fixtureProblem(reader.url, body)).toBeNull();
    const refused = fixtureProblem(reader.url, withAssociateFields(body));
    expect(refused).toMatch(/associate_id: names or scores an individual/);
    expect(refused).toMatch(/employee_badge/);
  });

  it("a ranking or a score is refused the same way", () => {
    const url = readers.find((r) => r.id === "scheduling adherence")!.url;
    expect(fixtureProblem(url, { items: [{ ...adherenceRow(), rank: 1 }] })).toMatch(/rank: names or scores/);
    expect(fixtureProblem(url, { items: [{ ...adherenceRow(), reliability_score: 0.9 }] })).toMatch(/reliability_score/);
  });

  it("a benign extra key (the optional scheduled_shift_id) is still tolerated", () => {
    const url = readers.find((r) => r.id === "scheduling coverage")!.url;
    expect(fixtureProblem(url, { items: [{ ...coverageRow(), scheduled_shift_id: "S-1" }] })).toBeNull();
  });
});

describe("A4: no screen type has a property that names a person", () => {
  const propertyNames = (shape: Shape): string[] => {
    switch (shape.kind) {
      case "object":
        if ("stack" in shape.props && "message" in shape.props) return []; // an Error (a failed read), not a record of the report
        return Object.entries(shape.props).flatMap(([k, p]) => [k, ...propertyNames(p.shape)]);
      case "array":
        return propertyNames(shape.item);
      case "map":
        return propertyNames(shape.value);
      default:
        return [];
    }
  };
  const FEATURE = "src/features/scheduling-reports";
  const DTOS = [
    "CoverageRowDto", "CoveragePageDto", "StabilityRowDto", "StabilityPageDto", "AdherenceRowDto", "AdherencePageDto",
    "FlexFiguresDto", "FlexRowDto", "FlexPageDto", "CoverageTotalsDto", "StabilityTotalsDto", "AdherenceTotalsDto",
    "OvertimeDto", "SummaryDto", "FreshnessDto",
  ];
  const PROPS: [string, string][] = [
    ["ScopeForm.tsx", "ScopeFormProps"], ["FreshnessNotice.tsx", "FreshnessNoticeProps"], ["OvertimeCard.tsx", "OvertimeCardProps"],
    ["ReportFrame.tsx", "ReportFrameProps"], ["usePagedReport.ts", "PagedReport"],
  ];

  it.each(DTOS)("%s declares only properties the spec declares, none of which names a person", (name) => {
    const names = propertyNames(declaredShape(`${FEATURE}/types.ts`, name));
    expect(names.length).toBeGreaterThan(0);
    expect(names.filter((n) => IDENTITY_WORDS.test(n))).toEqual([]);
    expect(names.filter((n) => n !== "nextCursor" && !ALLOWED_PROPERTIES.includes(n))).toEqual([]);
  });

  it.each(PROPS)("%s: %s has no property that names a person", (file, name) => {
    const names = propertyNames(declaredShape(`${FEATURE}/${file}`, name));
    expect(names.length).toBeGreaterThan(0);
    expect(names.filter((n) => IDENTITY_WORDS.test(n))).toEqual([]);
  });

  it("it can fail: a type with an associate property is reported", () => {
    const leaky: Shape = { kind: "object", props: { items: { shape: { kind: "array", item: { kind: "object", props: { associateId: { shape: { kind: "string" }, optional: false, nullable: false } } } }, optional: false, nullable: false } } };
    expect(propertyNames(leaky).filter((n) => IDENTITY_WORDS.test(n))).toEqual(["associateId"]);
  });
});

describe("A5: no vocabulary of scoring, rating or ranking, and nothing sorts the rows", () => {
  const VOCABULARY = /\b(rank(s|ed|ing)?|scor(e|es|ed|ing)|scorecards?|ratings?|rated|leaderboards?|percentiles?|performers?|performance|best|worst|top)\b/i;
  const SORTING = /\.sort\(|\.toSorted\(|orderBy|sortBy|localeCompare/;
  const dir = "src/features/scheduling-reports";
  const sources = readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));

  it.each(sources)("%s: no scoring vocabulary and no sorting", (file) => {
    const text = readFileSync(`${dir}/${file}`, "utf8");
    expect(text.match(VOCABULARY)?.[0] ?? null).toBeNull();
    expect(text.match(SORTING)?.[0] ?? null).toBeNull();
  });

  it("the vocabulary check can fail", () => {
    for (const bad of ["a ranking of sites", "Top performers", "reliability score", "worst shift"]) expect(bad).toMatch(VOCABULARY);
    expect("shift_date").not.toMatch(VOCABULARY);
  });

  const BODIES: Record<string, () => unknown> = {
    "workforce-scheduling": () => summary(),
    "workforce-scheduling-coverage": () => ({ items: [coverageRow()], nextCursor: "c1" }),
    "workforce-scheduling-stability": () => ({ items: [stabilityRow()] }),
    "workforce-scheduling-adherence": () => ({ items: [adherenceRow()] }),
    "workforce-scheduling-flex": () => ({ items: [flexRow()] }),
    "workforce-scheduling-overtime": () => summary(),
  };
  it.each(SCHEDULING_REPORT_ROUTES.map((r) => [r.path, r] as const))("%s: the text on screen has none of it, and shows no associate", async (path, entry) => {
    const kind = path.endsWith("coverage") ? "coverage" : path.endsWith("stability") ? "stability" : path.endsWith("adherence") ? "adherence" : path.endsWith("flex") ? "flex" : "summary";
    serveReport(kind, BODIES[path]!());
    render(<MemoryRouter initialEntries={[`/reports/${path}?site=WH1&from=2027-01-04&to=2027-01-10`]}>{entry.element}</MemoryRouter>);
    await reportSettled();
    const shown = document.body.textContent ?? "";
    expect(shown.match(VOCABULARY)?.[0] ?? null).toBeNull();
    expect(shown).not.toContain(ASSOCIATE_SENTINEL);
    expect(document.querySelectorAll("button, [role=button]")).not.toHaveLength(0);
    cleanup();
  });
});

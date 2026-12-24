import { render, screen } from "@testing-library/react";
import { http, HttpResponse, type JsonBodyType } from "msw";
import { describe, expect, it, vi } from "vitest";
import { ContextReportScreen } from "../features/context-reports/ContextReportScreen";
import { REPORT_ROUTES } from "../features/context-reports/registry";
import { matchPath, responseSchema, violations } from "../test/contract/openapi";
import { pathOf, readers, specOf } from "../test/contract/readers";
import { sampleOf } from "../test/contract/sample";
import { server } from "../test/mocks/server";
import { reportSettled } from "../test/reportScreen";
import { emptied, specBody } from "../test/states";

vi.setConfig({ testTimeout: 30_000 });

/**
 * R3 of the consumer contract (see readers.contract.test.ts): the answer the PRODUCER's spec describes -- its own
 * example, else a body derived from the schema, else the same with every array empty -- renders on the console's
 * screen for it: the title, no error card, and nothing logged to console.error. A producer change that keeps the
 * spec honest but that a renderer cannot take (a field that becomes null, a column that turns into a map) lands here.
 */

const ALL = readers();

describe.each(REPORT_ROUTES.map(({ path, config }) => [path, config] as const))("%s", (path, config) => {
  const report = ALL.find((r) => r.kind === "report" && r.slug === path)!;
  const freshness = ALL.find((r) => r.kind === "freshness" && r.slug === path)!;
  const body = specBody(report) as JsonBodyType;

  it.each([
    ["the producer's example", body],
    ["no rows", emptied(body)],
  ])("renders %s", async (_name, answer) => {
    server.use(
      http.get(config.reportUrl.split("?")[0]!, () => HttpResponse.json(answer)),
      http.get(config.freshnessUrl, () => HttpResponse.json(specBody(freshness) as JsonBodyType)),
    );
    render(<ContextReportScreen config={config} />);
    await reportSettled();
    expect(screen.getByText(config.title)).toBeInTheDocument();
    expect(screen.queryByText("Report temporarily unavailable")).toBeNull();
  });

  it("the body used here is one the producer's schema allows", () => {
    const doc = specOf(report);
    const schema = responseSchema(doc, matchPath(doc, pathOf(report))!)!;
    expect(violations(doc, schema, body)).toEqual([]);
    expect(violations(doc, schema, emptied(body))).toEqual([]);
    expect(violations(doc, schema, sampleOf(doc, schema))).toEqual([]);
  });
});

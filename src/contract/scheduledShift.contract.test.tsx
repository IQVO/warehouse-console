import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse, type JsonBodyType } from "msw";
import { describe, expect, it, vi } from "vitest";
import { BFF_BASE_URL } from "../config";
import { ContextReportScreen } from "../features/context-reports/ContextReportScreen";
import { REPORT_ROUTES } from "../features/context-reports/registry";
import { FloorScreen } from "../features/floor/FloorScreen";
import { deref, matchPath, responseSchema, type OpenApiDoc, type Schema, violations } from "../test/contract/openapi";
import { fixtureProblem } from "../test/contract/fixtureCheck";
import { pathOf, readers, specOf } from "../test/contract/readers";
import { server } from "../test/mocks/server";
import { DAILY_BRIEF } from "../test/fixtures";
import { reportSettled } from "../test/reportScreen";
import { specBody } from "../test/states";

vi.setConfig({ testTimeout: 60_000 });

/**
 * The fleet adds an optional `scheduled_shift_id` (the id of a workforce-scheduling shift) NEXT TO the legacy free-string
 * `shift_id`. This console models, shows and sends no shift id anywhere (the only shift words on a screen are the
 * workforce-management report's counters `shiftsStarted` / `shiftsEnded`), so the adoption is a tolerance, not a feature
 * (docs/docs/adr/0002):
 *
 *  S1  no response a console reader reads declares a shift id today: the day a pinned producer spec does, this fails and
 *      the reader is decided one by one (show it where the shell already shows a shift id, otherwise tolerate it);
 *  S2  a body that carries the optional key, anywhere, still satisfies the strict oracle that holds every mocked fixture
 *      to the pinned spec, and a body without it still does (the key is additive);
 *  S3  every screen renders the same with the key on every object as without it: tolerated, and not shown.
 */

const ALL = readers();
const SHIFT_KEY = /shift_?id/i;
const SENTINEL = "SCHEDULED-SHIFT-SENTINEL-7731";

/** Every property name of `schema` and of everything it reaches (`$ref`, `allOf`/`oneOf`/`anyOf`, items, properties, additionalProperties). */
function propertyNames(doc: OpenApiDoc, schema: Schema, seen = new Set<string>()): string[] {
  const ref = (schema as { $ref?: string }).$ref;
  if (ref) {
    if (seen.has(ref)) return [];
    seen.add(ref);
    return propertyNames(doc, deref(doc, schema), seen);
  }
  const out: string[] = [];
  const props = (schema.properties ?? {}) as Record<string, Schema>;
  for (const [name, sub] of Object.entries(props)) out.push(name, ...propertyNames(doc, sub, seen));
  for (const key of ["allOf", "oneOf", "anyOf"] as const) {
    for (const sub of (schema[key] ?? []) as Schema[]) out.push(...propertyNames(doc, sub, seen));
  }
  if (schema.items) out.push(...propertyNames(doc, schema.items as Schema, seen));
  if (schema.additionalProperties && typeof schema.additionalProperties === "object") {
    out.push(...propertyNames(doc, schema.additionalProperties as Schema, seen));
  }
  return out;
}

/** `value` with the optional key added to every object, both spellings the fleet uses (snake_case REST/events, camelCase BFF). */
function withScheduledShiftKey(value: unknown, id = SENTINEL): unknown {
  if (Array.isArray(value)) return value.map((v) => withScheduledShiftKey(v, id));
  if (value && typeof value === "object") {
    const mapped = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withScheduledShiftKey(v, id)]));
    return { ...mapped, scheduled_shift_id: id, scheduledShiftId: id };
  }
  return value;
}

describe("S1: no console read declares a shift id", () => {
  it.each(ALL.map((r) => [r.id, r] as const))("%s", (_id, reader) => {
    const doc = specOf(reader);
    const schema = responseSchema(doc, matchPath(doc, pathOf(reader))!)!;
    expect(
      propertyNames(doc, schema).filter((n) => SHIFT_KEY.test(n)),
      `${reader.id}: ${reader.repo} now declares a shift id on a response this console reads. Decide it per docs/docs/adr/0002: show it only where the screen already shows a shift id, otherwise leave it tolerated`,
    ).toEqual([]);
  });

  it("the walker finds a shift id under a $ref, an array and an allOf (it can fail)", () => {
    const doc = { openapi: "3.0.3", paths: {}, components: { schemas: { Row: { type: "object", properties: { scheduled_shift_id: { type: "string" } } } } } } as OpenApiDoc;
    const body = { type: "object", properties: { rows: { type: "array", items: { allOf: [{ $ref: "#/components/schemas/Row" }] } } } };
    expect(propertyNames(doc, body)).toEqual(["rows", "scheduled_shift_id"]);
  });
});

describe("S2: the strict fixture oracle tolerates the optional key", () => {
  it.each(ALL.map((r) => [r.id, r] as const))("%s", (_id, reader) => {
    const body = specBody(reader);
    expect(fixtureProblem(reader.url, body), "without the key").toBeNull();
    expect(fixtureProblem(reader.url, withScheduledShiftKey(body)), "with the key on every object").toBeNull();
  });

  it("the strict oracle still refuses a body that is wrong in another way (it can fail)", () => {
    const reader = ALL.find((r) => r.kind === "report")!;
    const doc = specOf(reader);
    const schema = responseSchema(doc, matchPath(doc, pathOf(reader))!)!;
    expect(violations(doc, schema, withScheduledShiftKey({ rows: "not-an-array" }))).not.toEqual([]);
  });
});

describe("S3: screens render the same with the key as without it", () => {
  it.each(REPORT_ROUTES.map(({ path, config }) => [path, config] as const))("report %s", async (path, config) => {
    const report = ALL.find((r) => r.kind === "report" && r.slug === path)!;
    const freshness = ALL.find((r) => r.kind === "freshness" && r.slug === path)!;
    const text = async (body: unknown) => {
      server.use(
        http.get(config.reportUrl.split("?")[0]!, () => HttpResponse.json(body as JsonBodyType)),
        http.get(config.freshnessUrl, () => HttpResponse.json(withScheduledShiftKey(specBody(freshness)) as JsonBodyType)),
      );
      render(<ContextReportScreen config={config} />);
      await reportSettled();
      const shown = document.body.textContent;
      cleanup();
      return shown;
    };
    const plain = await text(specBody(report));
    const keyed = await text(withScheduledShiftKey(specBody(report)));
    expect(keyed).not.toContain(SENTINEL);
    expect(keyed).toBe(plain);
  });

  it("the Floor (daily brief) renders the same and does not show the key", async () => {
    const text = async (body: unknown) => {
      server.use(http.get(`${BFF_BASE_URL}/daily-brief`, () => HttpResponse.json(body as JsonBodyType)));
      render(<FloorScreen />);
      await waitFor(() => expect(screen.getByText(/WH1 · pick-zone-a/)).toBeInTheDocument());
      const shown = document.body.textContent;
      cleanup();
      return shown;
    };
    const plain = await text(DAILY_BRIEF);
    const keyed = await text(withScheduledShiftKey(DAILY_BRIEF));
    expect(keyed).not.toContain(SENTINEL);
    expect(keyed).toBe(plain);
  });
});

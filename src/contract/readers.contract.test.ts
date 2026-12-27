import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { disagreements } from "../test/contract/compare";
import { fixtureProblem } from "../test/contract/fixtureCheck";
import { deref, matchPath, operationOf, parametersOf, responseSchema, violations } from "../test/contract/openapi";
import { pathOf, readers, REPORT_PRODUCERS, specOf } from "../test/contract/readers";
import { sampleOf } from "../test/contract/sample";
import { declaredShape, reportShape, type Shape } from "../test/contract/tsShapes";
import { KNOWN_DISAGREEMENTS } from "./knownDisagreements";

// The compiler reads ~30 files per run: well past the 5 s default on a busy runner.
vi.setConfig({ testTimeout: 60_000 });

/**
 * Consumer contract for the REST reads of the console (the producers' specs are pinned under contracts/, see
 * contracts/pinned.json and the CI job `pinned-contracts`, which fails when a pin differs from the producer's develop).
 *
 *  R1  every URL the console calls is a GET with a JSON 200 in the producer's spec, every query parameter it sends is
 *      declared and every required one is sent;
 *  R2  every fixture a test serves for such a URL satisfies the spec (src/test/setup.ts, checked after each test);
 *  R3  the producer's own example (or a body derived from its schema) renders on the screen that reads it
 *      (src/contract/reportsFromSpec.test.tsx);
 *  R4  the console's TypeScript response types agree with the response schema: no field the producer does not declare,
 *      no kind or enum mismatch, no field the console treats as always-present or non-null that the spec lets be absent
 *      or null (those are written down in knownDisagreements.ts, each with its reason, and may not grow unnoticed).
 */

const ALL = readers();
const pins = JSON.parse(readFileSync("contracts/pinned.json", "utf8")).pins as { local: string; repo: string; path: string }[];

describe("pins", () => {
  it("every pinned file is read by the console, and every console read has its producer pinned", () => {
    const pinned = new Set(pins.map((p) => `${p.repo.replace("IQVO/", "")}/${p.path.replace("apis/", "").replace(".yaml", "")}`));
    const used = new Set(ALL.map((r) => `${r.repo}/${r.file}`));
    expect([...used].filter((u) => !pinned.has(u))).toEqual([]);
    expect([...pinned].filter((p) => !used.has(p))).toEqual([]);
  });

  it("every producer the console has a report reader for is in REPORT_PRODUCERS, and the reverse", () => {
    const withReader = new Set(ALL.filter((r) => r.kind === "report" || r.kind === "scheduling-report").map((r) => r.repo));
    expect([...withReader].sort()).toEqual(Object.values(REPORT_PRODUCERS).map((p) => p.repo).sort());
  });
});

describe("R1: every console read is in the producer's spec", () => {
  it.each(ALL.map((r) => [r.id, r] as const))("%s", (_id, reader) => {
    const doc = specOf(reader);
    const path = matchPath(doc, pathOf(reader));
    expect(path, `${pathOf(reader)} is not a path of ${reader.repo}/${reader.file}.yaml`).not.toBeNull();
    expect(operationOf(doc, path!), `GET ${path} is not an operation of ${reader.repo}`).not.toBeNull();
    expect(responseSchema(doc, path!), `GET ${path} has no application/json 200 schema`).not.toBeNull();

    const sent = [...new URL(reader.url).searchParams.keys()];
    const declared = parametersOf(doc, path!).filter((p) => p.in === "query");
    expect(sent.filter((k) => !declared.some((p) => p.name === k)), "query parameters the producer does not declare").toEqual([]);
    expect(declared.filter((p) => p.required && !sent.includes(p.name)).map((p) => p.name), "required query parameters the console does not send").toEqual([]);
  });
});

describe("R4: the console's response types agree with the response schemas", () => {
  const issues: Record<string, string[]> = {};
  const check = (id: string, shape: Shape, reader: (typeof ALL)[number], itemsOf = false) => {
    const doc = specOf(reader);
    const path = matchPath(doc, pathOf(reader))!;
    let schema = responseSchema(doc, path)!;
    if (itemsOf) schema = ((deref(doc, schema).properties as Record<string, { items: object }>).items.items) as typeof schema;
    issues[id] = disagreements(doc, shape, schema);
  };

  it("report DTOs, the Contexts badges and the freshness readers", () => {
    for (const r of ALL.filter((x) => x.kind === "report")) check(r.id, reportShape(r.slug!), r);
    const find = (id: string) => ALL.find((r) => r.id.startsWith(id))!;
    check("queue depth", declaredShape("src/features/contexts/ContextsScreen.tsx", "QueueDepth"), find("queue depth"));
    check("sites", declaredShape("src/features/contexts/ContextsScreen.tsx", "Site"), find("sites"), true);

    // The freshness DTO is the union of two generations; hold the properties the producer's schema declares.
    const fresh = declaredShape("src/features/context-reports/types.ts", "ReportFreshness") as Extract<Shape, { kind: "object" }>;
    for (const r of ALL.filter((x) => x.kind === "freshness")) {
      const doc = specOf(r);
      const schema = deref(doc, responseSchema(doc, matchPath(doc, pathOf(r))!)!);
      const declared = Object.keys((schema.properties ?? {}) as object);
      const read = declared.filter((k) => k in fresh.props);
      issues[r.id] = [
        ...(read.length === 0 ? [`$: none of ${declared.join(", ") || "(no properties)"} is a freshness field the console reads`] : []),
        ...disagreements(doc, { kind: "object", props: Object.fromEntries(read.map((k) => [k, fresh.props[k]!])) }, schema),
      ];
    }
    // exact: nothing new, and nothing recorded that the producer has since fixed
    const found = Object.fromEntries(Object.entries(issues).filter(([, v]) => v.length));
    expect(found).toEqual(KNOWN_DISAGREEMENTS);
  });

  it("the BFF reads are typed GenericJSON by the producer today, so only path, method and window parameters can be held", () => {
    const bff = ALL.filter((r) => r.kind === "bff");
    expect(bff.length).toBe(4);
    for (const r of bff) {
      const doc = specOf(r);
      const schema = deref(doc, responseSchema(doc, matchPath(doc, pathOf(r))!)!);
      expect(
        schema.properties,
        `${r.id}: warehouse-ops-agent now declares a response shape: compare src/features/floor/types.ts, order-lifecycle/types.ts and reports/types.ts against it (see disagreements() in src/test/contract/compare.ts), then remove this ratchet`,
      ).toBeUndefined();
    }
  });
});

describe("the oracles can fail", () => {
  const doc = specOf(ALL.find((r) => r.id === "report network-fulfillment")!);
  const schema = responseSchema(doc, "/reports/acknowledgement")!;
  const obj = (props: Record<string, { shape: Shape; optional?: boolean; nullable?: boolean }>): Shape => ({
    kind: "object",
    props: Object.fromEntries(Object.entries(props).map(([k, v]) => [k, { shape: v.shape, optional: v.optional ?? false, nullable: v.nullable ?? false }])),
  });
  const row = (extra: Record<string, { shape: Shape; optional?: boolean; nullable?: boolean }>): Shape =>
    obj({ rows: { shape: { kind: "array", item: obj({ ordersReceived: { shape: { kind: "number" } }, ...extra }) } } });

  it("compare: a field the producer does not declare", () => {
    expect(disagreements(doc, row({ ordersRecieved: { shape: { kind: "number" } } }), schema)).toEqual([expect.stringContaining("ordersRecieved: not in spec")]);
  });
  it("compare: another JSON kind", () => {
    expect(disagreements(doc, row({ ordersReceived: { shape: { kind: "string" } } }), schema)).toEqual([expect.stringContaining("kind: the console reads a string")]);
  });
  it("compare: a field the spec does not require, typed as always present", () => {
    const loose = { type: "object", properties: { rows: { type: "array", items: { type: "object", properties: { ordersReceived: { type: "integer" } } } } }, required: ["rows"] };
    expect(disagreements(doc, row({}), loose)).toEqual([expect.stringContaining("ordersReceived: may be absent")]);
  });
  it("compare: a nullable field typed as never null", () => {
    const nullable = { type: "object", required: ["a"], properties: { a: { type: "integer", nullable: true } } };
    expect(disagreements(doc, obj({ a: { shape: { kind: "number" } } }), nullable)).toEqual([expect.stringContaining("$.a: may be null")]);
    expect(disagreements(doc, obj({ a: { shape: { kind: "number" }, nullable: true } }), nullable)).toEqual([]);
  });
  it("compare: a literal the producer's enum does not have", () => {
    const e = { type: "object", required: ["a"], properties: { a: { type: "string", enum: ["x", "y"] } } };
    expect(disagreements(doc, obj({ a: { shape: { kind: "string", literals: ["x", "z"] } } }), e)).toEqual([expect.stringContaining("the console admits z")]);
  });
  it("fixtures: a body without a required field is refused, a conforming one is not", () => {
    const url = ALL.find((r) => r.id === "report network-fulfillment")!.url;
    const good = sampleOf(doc, schema);
    expect(violations(doc, schema, good)).toEqual([]);
    expect(fixtureProblem(url, good)).toBeNull();
    expect(fixtureProblem(url, {})).toContain("must have required property 'rows'");
    const row = (good as { rows: Record<string, unknown>[] }).rows[0]!;
    expect(fixtureProblem(url, { rows: [{ ...row, ordersReceived: "many" }] })).toContain("/rows/0/ordersReceived must be integer");
  });
});

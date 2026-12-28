import { describe, expect, vi } from "vitest";
import { it } from "@fast-check/vitest";
import * as fc from "fast-check";
import { fcParams, PROP_TIMEOUT_MS } from "../../test/fc";
import { identityProblems } from "../../test/contract/aggregateOnly";
import { formatRate } from "./rate";
import { defaultWindow, reportUrl, scopeProblem } from "./scope";

const params = fcParams();
vi.setConfig({ testTimeout: PROP_TIMEOUT_MS });

const DAY_MS = 86_400_000;
const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const start = fc.integer({ min: Date.UTC(2000, 0, 1), max: Date.UTC(2100, 0, 1) });
const site = fc.string({ minLength: 1, maxLength: 64 }).filter((s) => s === s.trim() && s.length > 0);

describe("formatRate", () => {
  it.prop([fc.double({ min: 0, max: 1, noNaN: true })], params)("is a percent in [0, 100] within half a tenth of the rate", (rate) => {
    const shown = formatRate(rate);
    expect(shown).toMatch(/^\d{1,3}(\.\d)?%$/);
    expect(Math.abs(parseFloat(shown) / 100 - rate)).toBeLessThanOrEqual(0.0005 + 1e-9);
  });

  it.prop([fc.constant(null)], params)("a missing rate is the dash, never a percent", (rate) => {
    expect(formatRate(rate)).toBe("—");
    expect(formatRate(rate)).not.toMatch(/%/);
  });
});

describe("scopeProblem", () => {
  it.prop([start, fc.integer({ min: 0, max: 365 }), site], params)("a window of 1 to 366 days is accepted", (from, extra, s) => {
    expect(scopeProblem({ site: s, from: day(from), to: day(from + extra * DAY_MS) })).toBeNull();
  });

  it.prop([start, fc.integer({ min: 366, max: 2000 }), site], params)("a window of more than 366 days is refused", (from, extra, s) => {
    expect(scopeProblem({ site: s, from: day(from), to: day(from + extra * DAY_MS) })).not.toBeNull();
  });

  it.prop([start, fc.integer({ min: 1, max: 2000 }), site], params)("a window that ends before it starts is refused", (from, back, s) => {
    expect(scopeProblem({ site: s, from: day(from), to: day(from - back * DAY_MS) })).not.toBeNull();
  });

  it.prop([start], params)("the default window is always one the producer accepts", (now) => {
    expect(scopeProblem({ site: "S", ...defaultWindow(now) })).toBeNull();
  });
});

describe("reportUrl", () => {
  it.prop([site, fc.option(fc.string({ minLength: 1 }), { nil: undefined })], params)(
    "any site and cursor survive the encoding, and no other parameter is ever sent",
    (s, cursor) => {
      const q = new URL(reportUrl("coverage", { site: s, from: "2027-01-04", to: "2027-01-10" }, cursor)).searchParams;
      expect(q.get("site")).toBe(s);
      expect(q.get("cursor")).toBe(cursor ?? null);
      expect([...q.keys()].every((k) => ["site", "from", "to", "limit", "cursor"].includes(k))).toBe(true);
    },
  );
});

describe("the aggregate-only walker", () => {
  const allowed = fc.constantFrom("shift_date", "path_id", "scheduled_heads", "no_show_rate", "items", "nextCursor", "coverage");
  const identifying = fc.constantFrom("associate_id", "associateName", "employee", "worker_id", "operator", "user", "badge_number", "rank", "score", "rating", "person");
  const tree: fc.Arbitrary<unknown> = fc.letrec((t) => ({
    leaf: fc.oneof(fc.integer(), fc.string(), fc.constant(null)),
    node: fc.oneof(
      { depthSize: "small" },
      t("leaf"),
      fc.array(t("node"), { maxLength: 3 }),
      fc.dictionary(allowed, t("node"), { maxKeys: 4 }),
    ),
  })).node;

  it.prop([tree], params)("a body with only the producer's names is clean", (body) => {
    expect(identityProblems(body)).toEqual([]);
  });

  it.prop([tree, identifying], params)("an identifying name anywhere is reported", (body, key) => {
    const found = identityProblems({ items: [{ shift_date: "2027-01-04", nested: [body] }, { [key]: "x" }] });
    expect(found.some((p) => p.includes(key))).toBe(true);
  });
});

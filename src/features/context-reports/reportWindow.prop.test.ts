import { describe, expect, vi } from "vitest";
import { it } from "@fast-check/vitest";
import * as fc from "fast-check";
import { formatReportDay, trailingDays, trailingHours, withWindow } from "./reportWindow";
import { fcParams, PROP_TIMEOUT_MS } from "../../test/fc";

const params = fcParams();
// Properties scale with FC_RUNS (nightly: 50000), so the default 5s test timeout cannot apply.
vi.setConfig({ testTimeout: PROP_TIMEOUT_MS });
const HOUR_MS = 3_600_000;

// Dates stay inside the range Date can represent AFTER subtracting the window.
const nowMs = fc.integer({ min: Date.UTC(1971, 0, 1), max: Date.UTC(2200, 0, 1) });
const hours = fc.integer({ min: 0, max: 24 * 365 });

describe("trailingHours / trailingDays", () => {
  it.prop([hours, nowMs], params)("the window ends at now and is exactly `hours` long", (h, now) => {
    const w = trailingHours(h, now);
    expect(Date.parse(w.to)).toBe(now);
    expect(Date.parse(w.to) - Date.parse(w.from)).toBe(h * HOUR_MS);
  });

  it.prop([hours, nowMs], params)("both ends are RFC3339 UTC instants that round-trip through Date", (h, now) => {
    const w = trailingHours(h, now);
    for (const t of [w.from, w.to]) {
      expect(t).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(new Date(t).toISOString()).toBe(t);
    }
  });

  it.prop([fc.integer({ min: 0, max: 365 }), nowMs], params)("trailingDays(d) is trailingHours(24d)", (d, now) => {
    expect(trailingDays(d, now)).toEqual(trailingHours(d * 24, now));
  });

  it.prop([hours, hours, nowMs], params)("a longer window starts no later than a shorter one (monotone)", (a, b, now) => {
    const [short, long] = a <= b ? [a, b] : [b, a];
    expect(Date.parse(trailingHours(long, now).from)).toBeLessThanOrEqual(
      Date.parse(trailingHours(short, now).from),
    );
  });
});

describe("withWindow", () => {
  const path = fc.stringMatching(/^\/[a-z0-9/-]{0,20}$/);

  it.prop([path, hours, nowMs], params)(
    "round-trips: the query parses back to the same from/to and the path is untouched",
    (p, h, now) => {
      const w = trailingHours(h, now);
      const url = withWindow(p, w);
      const [base, query] = url.split("?");
      expect(base).toBe(p);
      const parsed = new URLSearchParams(query);
      expect(parsed.get("from")).toBe(w.from);
      expect(parsed.get("to")).toBe(w.to);
      expect([...parsed.keys()]).toEqual(["from", "to"]);
    },
  );

  it.prop([path, fc.string(), fc.string()], params)(
    "any from/to text survives the encoding (no injection of extra parameters)",
    (p, from, to) => {
      const parsed = new URLSearchParams(withWindow(p, { from, to }).split("?")[1]);
      expect(parsed.get("from")).toBe(from);
      expect(parsed.get("to")).toBe(to);
      expect([...parsed.keys()]).toEqual(["from", "to"]);
    },
  );
});

describe("formatReportDay", () => {
  it.prop([fc.string({ minLength: 1 })], params)("a served day is shown verbatim (never re-zoned)", (day) => {
    expect(formatReportDay(day)).toBe(day);
  });

  it.prop([fc.date({ noInvalidDate: true }).map((d) => d.toISOString().slice(0, 10))], params)(
    "a UTC calendar date is shown as served in every timezone",
    (day) => {
      expect(formatReportDay(day)).toBe(day);
    },
  );

  it.prop([fc.constantFrom<string | null | undefined>(null, undefined, "")], params)(
    "a missing day is the em dash, not an empty string",
    (day) => {
      expect(formatReportDay(day)).toBe("—");
    },
  );
});

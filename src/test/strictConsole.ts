import { afterEach, beforeEach, expect, vi, type MockInstance } from "vitest";

/**
 * A console.error during a render is a React warning or an error the screen swallowed: for the test files named
 * `*.a11y.test.tsx`, `*.smoke.test.tsx` and `*.contract.test.ts(x)` (the layers added with it) it fails the test. The
 * older suites predate the rule and are left as they are. A test that EXPECTS an error says which with
 * `allowConsoleError(pattern)`; an excused pattern that never matches is itself a failure, so an excuse cannot go stale.
 *
 * Unhandled promise rejections need no hook here: vitest already fails the run on one, in every file.
 */
const STRICT = /\.(a11y|smoke|contract)\.test\.tsx?$/;

let spy: MockInstance<typeof console.error> | null = null;
let excused: { pattern: RegExp; hits: number }[] = [];

export function allowConsoleError(pattern: RegExp): void {
  excused.push({ pattern, hits: 0 });
}

const text = (args: unknown[]): string =>
  args.map((a) => (a instanceof Error ? `${a.name}: ${a.message}` : typeof a === "string" ? a : String(a))).join(" ");

beforeEach(() => {
  if (!STRICT.test(expect.getState().testPath ?? "")) return;
  excused = [];
  spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  if (!spy) return;
  const calls = spy.mock.calls.map((c) => text(c));
  spy.mockRestore();
  spy = null;
  const unexpected = calls.filter((line) => {
    const hit = excused.find((e) => e.pattern.test(line));
    if (hit) hit.hits++;
    return !hit;
  });
  const stale = excused.filter((e) => e.hits === 0).map((e) => String(e.pattern));
  expect(unexpected, "console.error during the test").toEqual([]);
  expect(stale, "allowConsoleError patterns that matched nothing").toEqual([]);
});

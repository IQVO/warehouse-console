import { afterEach, beforeEach, describe, expect, vi } from "vitest";
import { it } from "@fast-check/vitest";
import * as fc from "fast-check";
import { act, renderHook } from "@testing-library/react";
import { useFetchAllPages } from "./useFetchAllPages";
import { fcParams, PROP_TIMEOUT_MS } from "../test/fc";

/**
 * Model-based test of the polling hook. The model is three facts: the URL, the last GOOD complete
 * walk for THAT url (null until the first), and whether the latest attempt failed. Commands are
 * the things a console session does: a poll tick that succeeds or fails, a URL change, and the
 * race that matters most -- a response for the OLD url that lands after the url changed.
 */
const params = fcParams();
// Properties scale with FC_RUNS (nightly: 50000), so the default 5s test timeout cannot apply.
vi.setConfig({ testTimeout: PROP_TIMEOUT_MS });
const POLL = 1000;

type Outcome = { ok: number[] } | { fail: number };
type Model = { url: string | null; data: number[] | null; failed: boolean };
type Real = {
  hook: ReturnType<typeof renderHook<ReturnType<typeof useFetchAllPages<number>>, { url: string | null }>>;
  /** What the next fetch answers. */
  next: { current: Outcome };
  /** When set, fetches hang on `gate` and then answer with whatever `next` held when they STARTED. */
  hold: { current: { gate: Promise<void> } | null };
};

const respond = (o: Outcome) =>
  "ok" in o
    ? new Response(JSON.stringify({ items: o.ok }), { status: 200 })
    : new Response("x", { status: o.fail, statusText: "Err" });

const flush = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));
const tick = () => act(async () => void (await vi.advanceTimersByTimeAsync(POLL)));

function applyToModel(m: Model, o: Outcome) {
  if ("ok" in o) {
    m.data = o.ok;
    m.failed = false;
  } else {
    m.failed = true; // data is KEPT: a failed refresh must not blank the screen
  }
}

function agree(m: Model, r: Real) {
  const { data, error } = r.hook.result.current;
  expect(data).toEqual(m.data);
  expect(error !== null).toBe(m.failed);
}

const outcome = fc.oneof(
  fc.array(fc.integer({ min: 0, max: 99 }), { maxLength: 4 }).map((ok): Outcome => ({ ok })),
  fc.integer({ min: 400, max: 599 }).map((fail): Outcome => ({ fail })),
);
const urls = fc.constantFrom("/api/a/items", "/api/b/items", null);

class Poll implements fc.AsyncCommand<Model, Real> {
  readonly o: Outcome;
  constructor(o: Outcome) {
    this.o = o;
  }
  check = (m: Readonly<Model>) => m.url !== null;
  async run(m: Model, r: Real) {
    r.next.current = this.o;
    await tick();
    applyToModel(m, this.o);
    agree(m, r);
  }
  toString = () => `poll(${JSON.stringify(this.o)})`;
}

class ChangeUrl implements fc.AsyncCommand<Model, Real> {
  readonly url: string | null;
  readonly o: Outcome;
  constructor(url: string | null, o: Outcome) {
    this.url = url;
    this.o = o;
  }
  check = (m: Readonly<Model>) => m.url !== this.url;
  async run(m: Model, r: Real) {
    r.next.current = this.o;
    r.hook.rerender({ url: this.url });
    await flush();
    m.url = this.url;
    m.data = null; // a different collection: the old rows must never be shown under the new url
    m.failed = false;
    if (this.url !== null) applyToModel(m, this.o);
    agree(m, r);
  }
  toString = () => `changeUrl(${this.url}, ${JSON.stringify(this.o)})`;
}

/** A poll for the old url is still in flight when the url changes; its late answer must be dropped. */
class LateAnswerForOldUrl implements fc.AsyncCommand<Model, Real> {
  readonly url: string | null;
  readonly late: number[];
  readonly o: Outcome;
  constructor(url: string | null, late: number[], o: Outcome) {
    this.url = url;
    this.late = late;
    this.o = o;
  }
  check = (m: Readonly<Model>) => m.url !== null && m.url !== this.url;
  async run(m: Model, r: Real) {
    let release!: () => void;
    const gate = new Promise<void>((res) => (release = res));
    r.hold.current = { gate };
    r.next.current = { ok: this.late };
    await tick(); // poll starts, hangs on the gate
    r.hold.current = null;
    r.next.current = this.o;
    r.hook.rerender({ url: this.url });
    await flush();
    m.url = this.url;
    m.data = null;
    m.failed = false;
    if (this.url !== null) applyToModel(m, this.o);
    release(); // the old answer lands now
    await flush();
    agree(m, r);
  }
  toString = () => `lateAnswerForOldUrl(${this.url}, late=${JSON.stringify(this.late)}, ${JSON.stringify(this.o)})`;
}

const commands = [
  outcome.map((o) => new Poll(o)),
  fc.tuple(urls, outcome).map(([u, o]) => new ChangeUrl(u, o)),
  fc.tuple(urls, fc.array(fc.constant(7), { minLength: 1, maxLength: 3 }), outcome).map(
    ([u, late, o]) => new LateAnswerForOldUrl(u, late, o),
  ),
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useFetchAllPages (model-based)", () => {
  it.prop([urls.filter((u) => u !== null), outcome, fc.commands(commands, { maxCommands: 12 })], params)(
    "state always equals the model: last good walk kept across failures, cleared on url change, stale answers dropped",
    async (url0, first, cmds) => {
      const next = { current: first };
      const hold: Real["hold"] = { current: null };
      vi.stubGlobal(
        "fetch",
        async () => {
          const o = next.current;
          const h = hold.current;
          if (h) await h.gate;
          return respond(o);
        },
      );
      const hook = renderHook(({ url }) => useFetchAllPages<number>(url, { pollMs: POLL }), {
        initialProps: { url: url0 as string | null },
      });
      await flush();
      const model: Model = { url: url0, data: null, failed: false };
      applyToModel(model, first);
      const real: Real = { hook, next, hold };
      agree(model, real);
      try {
        await fc.asyncModelRun(() => ({ model, real }), cmds);
      } finally {
        hook.unmount();
        vi.clearAllTimers();
      }
    },
  );
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fc from "fast-check";
import { act, renderHook } from "@testing-library/react";
import { useFetchAllPages } from "./useFetchAllPages";
import { fcParams, PROP_TIMEOUT_MS } from "../test/fc";
import { modelCoverage } from "../test/modelCoverage";

/**
 * Model-based test of the polling hook (fleet standard section 2). The model is three facts: the URL, the last
 * GOOD complete walk for THAT url (null until the first), and whether the latest attempt failed. Commands are the
 * things a console session does: a poll tick that succeeds or fails (a no-op while the url is off), a URL change,
 * the race where a response for the OLD url lands after the url changed, and a burst of overlapping polls whose
 * answers a `fc.scheduler()` delivers in an arbitrary order (only the LAST poll started may land).
 * Every command checks the hook's state against the model and the number of requests it sent.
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
  /** When set, every fetch answer is a task of this scheduler (it decides the order they land in). */
  sched: { current: fc.Scheduler | null };
  /** Path of every request sent so far. */
  calls: { current: string[] };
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
  if (error !== null) expect(error).toBeInstanceOf(Error);
}

/** Runs `step`, then checks it sent exactly `expected` requests, every one for `url`. */
async function sending(r: Real, expected: number, url: string | null, step: () => Promise<void>) {
  const before = r.calls.current.length;
  await step();
  expect(r.calls.current.slice(before)).toEqual(Array.from({ length: expected }, () => url));
}

const outcome = fc.oneof(
  fc.array(fc.integer({ min: 0, max: 99 }), { maxLength: 4 }).map((ok): Outcome => ({ ok })),
  fc.integer({ min: 400, max: 599 }).map((fail): Outcome => ({ fail })),
);
const urls = fc.constantFrom("/api/a/items", "/api/b/items", null);

/** A poll tick. While the url is off (null) it must send nothing and change nothing. */
class Poll implements fc.AsyncCommand<Model, Real> {
  readonly o: Outcome;
  constructor(o: Outcome) {
    this.o = o;
  }
  check = () => true;
  async run(m: Model, r: Real) {
    r.next.current = this.o;
    await sending(r, m.url === null ? 0 : 1, m.url, tick);
    if (m.url !== null) applyToModel(m, this.o);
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
    await sending(r, this.url === null ? 0 : 1, this.url, async () => {
      r.hook.rerender({ url: this.url });
      await flush();
    });
    m.url = this.url;
    m.data = null; // a different collection: the old rows must never be shown under the new url
    m.failed = false;
    if (this.url !== null) applyToModel(m, this.o);
    agree(m, r);
  }
  toString = () => `changeUrl(${this.url}, ${JSON.stringify(this.o)})`;
}

/**
 * A poll for the old url is still in flight when the url changes (and, with `back`, changes back to the old url
 * before the answer lands: a brand-new walk of the same collection); the late answer must be dropped either way.
 */
class LateAnswerForOldUrl implements fc.AsyncCommand<Model, Real> {
  readonly url: string | null;
  readonly late: number[];
  readonly o: Outcome;
  readonly back: Outcome | null;
  constructor(url: string | null, late: number[], o: Outcome, back: Outcome | null) {
    this.url = url;
    this.late = late;
    this.o = o;
    this.back = back;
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
    const old = m.url;
    m.url = this.url;
    m.data = null;
    m.failed = false;
    if (this.url !== null) applyToModel(m, this.o);
    if (this.back !== null) {
      r.next.current = this.back;
      r.hook.rerender({ url: old });
      await flush();
      m.url = old;
      m.data = null;
      m.failed = false;
      applyToModel(m, this.back);
    }
    release(); // the old answer lands now
    await flush();
    agree(m, r);
  }
  toString = () =>
    `lateAnswerForOldUrl(${this.url}, late=${JSON.stringify(this.late)}, ${JSON.stringify(this.o)}, back=${JSON.stringify(this.back)})`;
}

/**
 * Several poll ticks fire before any answer arrives (a slow producer, a short pollMs); the scheduler then delivers
 * the answers in any order. Each new poll supersedes the one before, so the state afterwards is exactly what the
 * LAST poll alone would have produced: an earlier answer landing last must never overwrite it.
 */
class OverlappingPolls implements fc.AsyncCommand<Model, Real> {
  readonly os: Outcome[];
  readonly s: fc.Scheduler;
  constructor(os: Outcome[], s: fc.Scheduler) {
    this.os = os;
    this.s = s;
  }
  check = (m: Readonly<Model>) => m.url !== null;
  async run(m: Model, r: Real) {
    r.sched.current = this.s;
    await sending(r, this.os.length, m.url, async () => {
      for (const o of this.os) {
        r.next.current = o;
        await tick();
      }
    });
    r.sched.current = null;
    // One answer at a time, each fully processed (body read, state set) before the next is released, so the
    // order the scheduler picks is the order the hook sees them complete in.
    while (this.s.count() > 0) {
      await act(async () => {
        await this.s.waitOne();
      });
      await flush();
    }
    applyToModel(m, this.os[this.os.length - 1]);
    agree(m, r);
  }
  toString = () => `overlappingPolls(${JSON.stringify(this.os)}, ${this.s.toString()})`;
}

const cov = modelCoverage();
const commands = [
  cov.countedAsync("poll", outcome.map((o) => new Poll(o))),
  cov.countedAsync("changeUrl", fc.tuple(urls, outcome).map(([u, o]) => new ChangeUrl(u, o))),
  cov.countedAsync(
    "lateAnswerForOldUrl",
    fc
      .tuple(urls, fc.array(fc.constant(7), { minLength: 1, maxLength: 3 }), outcome, fc.option(outcome))
      .map(([u, late, o, back]) => new LateAnswerForOldUrl(u, late, o, back)),
  ),
  cov.countedAsync(
    "overlappingPolls",
    fc
      .tuple(fc.array(outcome, { minLength: 2, maxLength: 4 }), fc.scheduler())
      .map(([os, s]) => new OverlappingPolls(os, s)),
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
  it("state always equals the model: last good walk kept across failures, cleared on url change, stale answers dropped", async () => {
    await fc.assert(
      fc.asyncProperty(
        urls.filter((u) => u !== null),
        outcome,
        fc.commands(commands, { maxCommands: 12 }),
        async (url0, first, cmds) => {
          const next = { current: first };
          const hold: Real["hold"] = { current: null };
          const sched: Real["sched"] = { current: null };
          const calls: Real["calls"] = { current: [] };
          vi.stubGlobal("fetch", async (u: string) => {
            calls.current.push(new URL(u).pathname);
            const o = next.current;
            const s = sched.current;
            if (s) return s.schedule(Promise.resolve(respond(o)), JSON.stringify(o));
            const h = hold.current;
            if (h) await h.gate;
            return respond(o);
          });
          const hook = renderHook(({ url }) => useFetchAllPages<number>(url, { pollMs: POLL }), {
            initialProps: { url: url0 as string | null },
          });
          await flush();
          const model: Model = { url: url0, data: null, failed: false };
          applyToModel(model, first);
          const real: Real = { hook, next, hold, sched, calls };
          agree(model, real);
          expect(calls.current).toEqual([url0]);
          try {
            await fc.asyncModelRun(() => ({ model, real }), cmds);
            cov.note(model.url === null ? "state: url off" : model.failed ? "state: failed" : "state: ok");
            if (model.failed && model.data !== null) cov.note("state: failed with kept data");
          } finally {
            hook.unmount();
            vi.clearAllTimers();
          }
        },
      ),
      params,
    );
    cov.expectReached([
      "cmd: poll",
      "cmd: changeUrl",
      "cmd: lateAnswerForOldUrl",
      "cmd: overlappingPolls",
      "state: url off",
      "state: failed",
      "state: ok",
      "state: failed with kept data",
    ]);
  });
});

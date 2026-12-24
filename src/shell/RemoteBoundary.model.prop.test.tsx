import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as fc from "fast-check";
import { lazy, type ComponentType } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { RemoteBoundary } from "./RemoteBoundary";
import { fcParams, PROP_TIMEOUT_MS } from "../test/fc";
import { modelCoverage } from "../test/modelCoverage";

/**
 * Model-based test of the remote host boundary (fleet standard section 2). The shell re-renders a RemoteBoundary
 * with whatever the remote currently is: a healthy remote, one still loading (Suspense), or one that throws while
 * rendering (a remote that is down or broken). The model is a latch: `failed` is the message of the FIRST error,
 * and once set it is terminal for that mounted boundary (a remote that broke is not retried by a parent
 * re-render), plus the current label. Every step checks exactly one of: the remote's own content, the loading
 * skeleton (neither content nor the unavailable card), or the unavailable card titled with the CURRENT label and
 * naming the first error (DEV build).
 */
const params = fcParams();
vi.setConfig({ testTimeout: PROP_TIMEOUT_MS });

type Remote = { kind: "healthy"; text: string } | { kind: "loading" } | { kind: "broken"; message: string };
type Model = { label: string; remote: Remote; failed: string | null };
type Real = { rerender: (label: string, component: ComponentType) => void; container: HTMLElement };

const UNAVAILABLE = "This module is unavailable right now";
const neverLoads = lazy(() => new Promise<{ default: ComponentType }>(() => undefined));

function componentFor(remote: Remote): ComponentType {
  switch (remote.kind) {
    case "healthy":
      return () => <p>{remote.text}</p>;
    case "loading":
      return neverLoads;
    case "broken":
      return () => {
        throw new Error(remote.message);
      };
  }
}

/** The remote content a user can see (React keeps a suspended remote's previous tree mounted but hidden). */
function visibleContent(r: Real): string[] {
  return [...r.container.querySelectorAll("p")]
    .filter((p) => !p.closest('[style*="display: none"]'))
    .map((p) => p.textContent ?? "");
}

function agree(m: Model, r: Real) {
  const text = r.container.textContent ?? "";
  if (m.failed !== null) {
    expect(text).toContain(`${UNAVAILABLE}: ${m.failed}`);
    expect(text.startsWith(m.label)).toBe(true); // the card is titled with the current label
    expect(visibleContent(r)).toEqual([]); // terminal: the remote is never shown again
    return;
  }
  expect(text).not.toContain(UNAVAILABLE);
  if (m.remote.kind === "healthy") {
    expect(visibleContent(r)).toEqual([m.remote.text]);
  } else {
    expect(visibleContent(r)).toEqual([]); // the skeleton: neither content nor the error card
    expect(r.container.firstElementChild).not.toBeNull();
  }
}

class Show implements fc.AsyncCommand<Model, Real> {
  readonly label: string;
  readonly remote: Remote;
  constructor(label: string, remote: Remote) {
    this.label = label;
    this.remote = remote;
  }
  check = () => true;
  async run(m: Model, r: Real) {
    cov.note(`cmd: show ${this.remote.kind}`);
    await act(async () => r.rerender(this.label, componentFor(this.remote)));
    m.label = this.label;
    m.remote = this.remote;
    if (m.failed === null && this.remote.kind === "broken") m.failed = this.remote.message;
    agree(m, r);
  }
  toString = () => `show(${JSON.stringify(this.label)}, ${JSON.stringify(this.remote)})`;
}

const word = fc.stringMatching(/^[A-Za-z][A-Za-z0-9 ]{0,8}[A-Za-z0-9]$/);
const remote: fc.Arbitrary<Remote> = fc.oneof(
  word.map((text): Remote => ({ kind: "healthy", text: `remote ${text}` })),
  fc.constant<Remote>({ kind: "loading" }),
  word.map((message): Remote => ({ kind: "broken", message: `boom ${message}` })),
);
const label = fc.constantFrom("Orders", "Inventory", "Planning");

const cov = modelCoverage();
const commands = [
  cov.countedAsync(
    "show",
    fc.tuple(label, remote).map(([l, rem]) => new Show(l, rem)),
  ),
];

// React reports every error a boundary catches on console.error: expected here, so keep the output readable.
const consoleError = console.error;
beforeAll(() => {
  console.error = () => undefined;
});
afterAll(() => {
  console.error = consoleError;
});

describe("RemoteBoundary (model-based)", () => {
  it("shows the remote, the skeleton or the unavailable card exactly as the model says; a failure latches", async () => {
    await fc.assert(
      fc.asyncProperty(label, remote, fc.commands(commands, { maxCommands: 8 }), async (l0, r0, cmds) => {
        const view = render(<RemoteBoundary label={l0} component={componentFor(r0)} />);
        await act(async () => undefined);
        const real: Real = {
          container: view.container,
          rerender: (l, c) => view.rerender(<RemoteBoundary label={l} component={c} />),
        };
        const model: Model = { label: l0, remote: r0, failed: r0.kind === "broken" ? r0.message : null };
        agree(model, real);
        try {
          await fc.asyncModelRun(() => ({ model, real }), cmds);
          cov.note(model.failed === null ? `state: ${model.remote.kind}` : "state: failed");
          if (model.failed !== null && model.remote.kind !== "broken") cov.note("state: failed, remote recovered");
        } finally {
          cleanup();
        }
      }),
      params,
    );
    cov.expectReached([
      "cmd: show",
      "cmd: show healthy",
      "cmd: show loading",
      "cmd: show broken",
      "state: healthy",
      "state: loading",
      "state: failed",
      "state: failed, remote recovered",
    ]);
  });
});

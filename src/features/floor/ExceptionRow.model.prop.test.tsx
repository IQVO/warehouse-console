import { describe, expect, it, vi } from "vitest";
import * as fc from "fast-check";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { ExceptionRow } from "./ExceptionRow";
import type { OpenException } from "./types";
import { fcParams, PROP_TIMEOUT_MS } from "../../test/fc";
import { modelCoverage } from "../../test/modelCoverage";

/**
 * Model-based test of the evidence disclosure on a Floor exception (fleet standard section 2). The model is one
 * boolean, `open`, starting closed. Commands: toggle (illegal when the exception has no evidence: there is no
 * button to press, and nothing may be shown) and a re-render with new evidence for the same row (the open state is
 * kept, the list shows the NEW lines). Every step checks aria-expanded, the button label (with the line count) and
 * that the evidence list is rendered, in order, exactly while open.
 */
const params = fcParams();
vi.setConfig({ testTimeout: PROP_TIMEOUT_MS });

type Model = { open: boolean; evidence: string[] };
type Real = { container: HTMLElement; rerender: (evidence: string[]) => void };

const base: Omit<OpenException, "evidence"> = {
  kind: "flow_balance_risk",
  siteCode: "SITE-1",
  pathId: "PATH-A",
  severity: "warning",
  summary: "Pick backlog outruns pack capacity",
};

function agree(m: Model, r: Real) {
  const button = r.container.querySelector("button");
  const list = r.container.querySelector("ul.wh-exception__evidence");
  if (m.evidence.length === 0) {
    expect(button).toBeNull();
    expect(list).toBeNull();
    return;
  }
  expect(button).not.toBeNull();
  expect(button?.getAttribute("aria-expanded")).toBe(String(m.open));
  expect(button?.textContent).toBe(m.open ? "Hide evidence" : `Evidence (${String(m.evidence.length)})`);
  if (m.open) {
    expect([...(list?.querySelectorAll("li") ?? [])].map((li) => li.textContent)).toEqual(m.evidence);
  } else {
    expect(list).toBeNull();
  }
}

class Toggle implements fc.AsyncCommand<Model, Real> {
  check = () => true;
  async run(m: Model, r: Real) {
    const button = r.container.querySelector("button");
    if (m.evidence.length === 0) {
      expect(button).toBeNull(); // illegal: nothing to toggle
    } else {
      await act(async () => void fireEvent.click(button as HTMLButtonElement));
      m.open = !m.open;
    }
    agree(m, r);
  }
  toString = () => "toggle";
}

class NewEvidence implements fc.AsyncCommand<Model, Real> {
  readonly evidence: string[];
  constructor(evidence: string[]) {
    this.evidence = evidence;
  }
  check = () => true;
  async run(m: Model, r: Real) {
    await act(async () => r.rerender(this.evidence));
    m.evidence = this.evidence;
    agree(m, r);
  }
  toString = () => `newEvidence(${JSON.stringify(this.evidence)})`;
}

const line = fc.stringMatching(/^[a-z][a-z0-9 =.]{0,14}[a-z0-9]$/);
const evidence = fc.array(line, { maxLength: 4 });

const cov = modelCoverage();
const commands = [
  cov.countedAsync("toggle", fc.constant(new Toggle())),
  cov.countedAsync("newEvidence", evidence.map((e) => new NewEvidence(e))),
];

describe("ExceptionRow evidence (model-based)", () => {
  it("evidence is listed exactly while open; toggling without evidence is impossible", async () => {
    await fc.assert(
      fc.asyncProperty(evidence, fc.commands(commands, { maxCommands: 10 }), async (e0, cmds) => {
        const view = render(<ExceptionRow exception={{ ...base, evidence: e0 }} />);
        const real: Real = {
          container: view.container,
          rerender: (e) => view.rerender(<ExceptionRow exception={{ ...base, evidence: e }} />),
        };
        const model: Model = { open: false, evidence: e0 };
        agree(model, real);
        try {
          await fc.asyncModelRun(() => ({ model, real }), cmds);
          cov.note(model.evidence.length === 0 ? "state: no evidence" : model.open ? "state: open" : "state: closed");
        } finally {
          cleanup();
        }
      }),
      params,
    );
    cov.expectReached(["cmd: toggle", "cmd: newEvidence", "state: no evidence", "state: open", "state: closed"]);
  });
});

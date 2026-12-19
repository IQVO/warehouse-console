import { afterEach, describe, expect, it, vi } from "vitest";
import * as fc from "fast-check";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { OrderLifecycleScreen } from "./OrderLifecycleScreen";
import { BFF_BASE_URL } from "../../config";
import { fcParams, PROP_TIMEOUT_MS } from "../../test/fc";
import { modelCoverage } from "../../test/modelCoverage";

/**
 * Model-based test of the Order Lifecycle search (fleet standard section 2). The screen's state is the text in
 * the box and the order being tracked. The model: `query` (what was typed), `orderId` (the TRIMMED query of the
 * last accepted submit, or null) and what the screen shows (the empty prompt, the order, or the load error).
 * Commands: type any text, submit (blank or whitespace-only is the illegal one: it must send nothing and change
 * nothing), and submitting the order already shown (no second request). Every step checks the input value, the
 * requests sent (exactly one per newly tracked order, to `/console/orders/<encoded id>/lifecycle`), the loading
 * card while the answer is pending, and the card shown once it lands.
 */
const params = fcParams();
vi.setConfig({ testTimeout: PROP_TIMEOUT_MS });

type Shown = { kind: "prompt" } | { kind: "order"; id: string; status: string | null } | { kind: "error"; id: string; status: number };
type Model = { query: string; orderId: string | null; shown: Shown };
type Real = {
  input: HTMLInputElement;
  form: HTMLFormElement;
  /** Every URL the screen requested, in order. */
  requests: string[];
  /** Status the next answer carries (200 = the order), and the order-management status in it (null: no answer). */
  status: { current: number };
  omStatus: { current: string | null };
  /** Releases the pending answer, if any. */
  pending: { current: (() => void) | null };
};

const PROMPT = "Enter an order ID above to see its lifecycle.";
/** Order statuses whose text appears nowhere else on the screen (not a timeline title). */
const OM_STATUSES = ["Received", "Shipped"] as const;
const lifecycleUrl = (id: string) => `${BFF_BASE_URL}/console/orders/${encodeURIComponent(id)}/lifecycle`;
const flush = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

function agree(m: Model, r: Real) {
  expect(r.input.value).toBe(m.query);
  const text = document.body.textContent ?? "";
  expect(screen.queryByText("Loading…")).toBeNull();
  switch (m.shown.kind) {
    case "prompt":
      expect(text).toContain(PROMPT);
      expect(text).not.toContain("Couldn't load order");
      break;
    case "order":
      expect(screen.getByText(`Order ${m.shown.id}`)).toBeInTheDocument();
      // The order-management status pill sits in the card header, only when that stage answered.
      for (const s of OM_STATUSES) {
        expect(screen.queryAllByText(s)).toHaveLength(s === m.shown.status ? 1 : 0);
      }
      expect(text).not.toContain(PROMPT);
      expect(text).not.toContain("Couldn't load order");
      break;
    case "error":
      expect(text).toContain(`Couldn't load order ${m.shown.id}: Request failed with ${String(m.shown.status)}`);
      expect(text).not.toContain(PROMPT);
      expect(screen.queryAllByText(/^Order (?!Lifecycle$)/)).toEqual([]); // no stale order card under the error
      break;
  }
}

/** Order ids as an operator pastes them: real-looking ids, URL-hostile characters, padding to be trimmed. */
const id = fc.oneof(
  fc.stringMatching(/^ORD-20[0-9]{2}-[0-9]{6}$/),
  fc.stringMatching(/^[A-Za-z0-9\-_/?#%&.+é]{1,10}$/),
);
const pad = fc.constantFrom("", " ", "  ", "\t", " \n");
const text = fc.oneof(
  fc.tuple(pad, id, pad).map(([a, s, b]) => a + s + b),
  pad, // blank: the illegal submit
);

class Type implements fc.AsyncCommand<Model, Real> {
  readonly value: string;
  constructor(value: string) {
    this.value = value;
  }
  check = () => true;
  async run(m: Model, r: Real) {
    const before = r.requests.length;
    await act(async () => void fireEvent.change(r.input, { target: { value: this.value } }));
    m.query = this.value.replace(/[\r\n]/g, ""); // a single-line <input> drops line breaks (HTML value sanitization)
    expect(r.requests.length).toBe(before); // typing alone never fetches
    agree(m, r);
  }
  toString = () => `type(${JSON.stringify(this.value)})`;
}

class Submit implements fc.AsyncCommand<Model, Real> {
  readonly status: number;
  readonly omStatus: string | null;
  constructor(status: number, omStatus: string | null) {
    this.status = status;
    this.omStatus = omStatus;
  }
  check = () => true;
  async run(m: Model, r: Real) {
    const before = r.requests.length;
    r.status.current = this.status;
    r.omStatus.current = this.omStatus;
    let navigated = true;
    await act(async () => void (navigated = fireEvent.submit(r.form)));
    expect(navigated).toBe(false); // the form never does a full-page submit, whatever was typed
    const trimmed = m.query.trim();
    if (trimmed === "" || trimmed === m.orderId) {
      // Illegal (blank) or the order already tracked: nothing sent, nothing changes.
      expect(r.requests.length).toBe(before);
      agree(m, r);
      return;
    }
    expect(r.requests.slice(before)).toEqual([lifecycleUrl(trimmed)]);
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    m.orderId = trimmed;
    await act(async () => {
      r.pending.current?.();
      r.pending.current = null;
    });
    await flush();
    m.shown = this.status === 200 ? { kind: "order", id: trimmed, status: this.omStatus } : { kind: "error", id: trimmed, status: this.status };
    agree(m, r);
  }
  toString = () => `submit(${String(this.status)}, ${String(this.omStatus)})`;
}

const cov = modelCoverage();
const commands = [
  cov.countedAsync("type", text.map((v) => new Type(v))),
  cov.countedAsync(
    "submit",
    fc
      .tuple(fc.constantFrom(200, 200, 404, 500, 503), fc.constantFrom(null, ...OM_STATUSES))
      .map(([s, om]) => new Submit(s, om)),
  ),
];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("OrderLifecycleScreen search (model-based)", () => {
  it("the screen always agrees with the model: trimmed id tracked, blank submit refused, one request per new order", async () => {
    await fc.assert(
      fc.asyncProperty(fc.commands(commands, { maxCommands: 10 }), async (cmds) => {
        const requests: string[] = [];
        const status = { current: 200 };
        const omStatus: Real["omStatus"] = { current: null };
        const pending: Real["pending"] = { current: null };
        vi.stubGlobal("fetch", async (url: string) => {
          requests.push(url);
          const s = status.current;
          const om = omStatus.current;
          await new Promise<void>((res) => (pending.current = res));
          const orderId = decodeURIComponent(url.split("/console/orders/")[1].split("/lifecycle")[0]);
          return s === 200
            ? new Response(
                JSON.stringify({
                  orderId,
                  orderManagement:
                    om === null
                      ? null
                      : { status: om, allowPartialShipment: false, promiseDate: null, lines: [], receivedAt: null },
                  inventory: null,
                  planning: null,
                  fulfillment: null,
                }),
                { status: 200, headers: { "content-type": "application/json" } },
              )
            : new Response("x", { status: s, statusText: "Err" });
        });
        const { container } = render(<OrderLifecycleScreen />);
        const real: Real = {
          input: container.querySelector("input") as HTMLInputElement,
          form: container.querySelector("form") as HTMLFormElement,
          requests,
          status,
          omStatus,
          pending,
        };
        const model: Model = { query: "", orderId: null, shown: { kind: "prompt" } };
        agree(model, real);
        try {
          await fc.asyncModelRun(() => ({ model, real }), cmds);
          cov.note(`state: ${model.shown.kind}`);
          if (model.orderId !== null && model.query.trim() === "") cov.note("state: tracking, box blank");
        } finally {
          cleanup();
        }
      }),
      params,
    );
    cov.expectReached([
      "cmd: type",
      "cmd: submit",
      "state: prompt",
      "state: order",
      "state: error",
      "state: tracking, box blank",
    ]);
  });
});

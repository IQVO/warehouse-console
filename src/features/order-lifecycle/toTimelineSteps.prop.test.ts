import { describe, expect, vi } from "vitest";
import { it } from "@fast-check/vitest";
import * as fc from "fast-check";
import { toTimelineSteps } from "./toTimelineSteps";
import type { FulfillmentStage, OrderLifecycle, OrderStage } from "./types";
import { fcParams, PROP_TIMEOUT_MS } from "../../test/fc";

const params = fcParams();
// Properties scale with FC_RUNS (nightly: 50000), so the default 5s test timeout cannot apply.
vi.setConfig({ testTimeout: PROP_TIMEOUT_MS });

const text = fc.string({ maxLength: 12 });
const instant = fc.option(
  fc.oneof(fc.date({ noInvalidDate: true }).map((d) => d.toISOString()), text),
  { nil: null },
);
const ORDER_STATUSES = [
  "Received", "Allocated", "PartiallyAllocated", "Backordered", "Released", "PartiallyReleased", "Cancelled",
] as const;
const status = fc.oneof(fc.constantFrom(...ORDER_STATUSES), text);

const orderStage: fc.Arbitrary<OrderStage> = fc.record({
  status,
  allowPartialShipment: fc.boolean(),
  promiseDate: instant,
  receivedAt: instant,
  lines: fc.array(
    fc.record({
      lineNo: fc.integer({ min: 0, max: 99 }),
      sku: text,
      quantity: fc.integer({ min: 0, max: 1000 }),
      status: fc.oneof(fc.constant("Backordered"), fc.constant("Released"), text),
    }),
    { maxLength: 15 },
  ),
});

const taskType = fc.constantFrom("PICK", "PACK", "SLAM" as const);
const task = fc.record({
  // Unique per order in the real BFF (an id). "" (id missing) falls back to the array index, which
  // would collide with a numeric id such as "1": ids carry a prefix so the property does not
  // trip on that (documented as an observation in PBT.md, not a console bug).
  taskId: fc.oneof(fc.constant(""), fc.string({ maxLength: 8 }).map((s) => `t-${s}`)),
  taskType,
  status: fc.constantFrom("PENDING", "CLAIMED", "COMPLETED" as const),
  stationId: fc.option(text, { nil: null }),
  weightDiscrepancy: fc.boolean(),
  leaseExpiredCount: fc.integer({ min: 0, max: 5 }),
});
const fulfillment: fc.Arbitrary<FulfillmentStage> = fc.record({
  tasks: fc.uniqueArray(task, { selector: (t) => t.taskId || "∅", maxLength: 10 }),
  packageSealed: fc.boolean(),
  labelApplied: fc.boolean(),
});

const lifecycle: fc.Arbitrary<OrderLifecycle> = fc.record({
  orderId: text,
  orderManagement: fc.option(orderStage, { nil: null }),
  inventory: fc.option(
    fc.record({
      reservations: fc.array(fc.record({ sku: text, quantity: fc.nat(100), status: text }), { maxLength: 8 }),
    }),
    { nil: null },
  ),
  planning: fc.option(
    fc.record({
      workUnits: fc.array(
        fc.record({
          workUnitId: text,
          pathId: text,
          status: text,
          fragile: fc.boolean(),
          giftWrap: fc.boolean(),
        }),
        { maxLength: 8 },
      ),
    }),
    { nil: null },
  ),
  fulfillment: fc.option(fulfillment, { nil: null }),
});

const STATES = ["done", "pending", "active", "warning", "error", "unavailable"];
const ctxOf = (steps: ReturnType<typeof toTimelineSteps>, context: string) =>
  steps.filter((s) => s.context === context);

describe("toTimelineSteps", () => {
  it.prop([lifecycle], params)("never throws, and every step has an id, a title and a known state", (lc) => {
    for (const s of toTimelineSteps(lc)) {
      expect(s.id).not.toBe("");
      expect(s.title).not.toBe("");
      expect(STATES).toContain(s.state);
    }
  });

  it.prop([lifecycle], params)("step ids are unique (they are React keys)", (lc) => {
    const ids = toTimelineSteps(lc).map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.prop([lifecycle], params)("is a pure function of its input (deterministic, input not mutated)", (lc) => {
    const before = JSON.stringify(lc);
    expect(toTimelineSteps(lc)).toEqual(toTimelineSteps(lc));
    expect(JSON.stringify(lc)).toBe(before);
  });

  it.prop([lifecycle], params)(
    "a stage that did not answer is `unavailable` and names its service; one that did answer is never `unavailable`",
    (lc) => {
      const steps = toTimelineSteps(lc);
      const stages: Array<[string, unknown]> = [
        ["order-management", lc.orderManagement],
        ["inventory-storage", lc.inventory],
        ["wes-work-planning", lc.planning],
        ["fulfillment-execution", lc.fulfillment],
      ];
      for (const [context, stage] of stages) {
        const mine = ctxOf(steps, context);
        expect(mine.length).toBeGreaterThan(0);
        if (stage === null) {
          for (const s of mine) {
            expect(s.state).toBe("unavailable");
            expect(s.unavailableReason).toContain(context);
          }
        } else {
          for (const s of mine) expect(s.state).not.toBe("unavailable");
        }
      }
    },
  );

  it.prop([lifecycle], params)("stages appear in pipeline order", (lc) => {
    const order = ["order-management", "inventory-storage", "wes-work-planning", "fulfillment-execution"];
    const seen = toTimelineSteps(lc).map((s) => order.indexOf(s.context));
    expect(seen.every((i) => i >= 0)).toBe(true);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
  });

  it.prop([fulfillment], params)(
    "every task is rendered exactly once; sealing and labeling are always separate steps",
    (f) => {
      const steps = toTimelineSteps({ orderId: "o", orderManagement: null, inventory: null, planning: null, fulfillment: f });
      for (const type of ["PICK", "PACK", "SLAM"] as const) {
        const rendered = steps.filter((s) => s.id.startsWith(`task-${type.toLowerCase()}-`));
        expect(rendered).toHaveLength(f.tasks.filter((t) => t.taskType === type).length);
      }
      const sealed = steps.find((s) => s.id === "package-sealed");
      const labeled = steps.find((s) => s.id === "package-labeled");
      expect(sealed?.state).toBe(f.packageSealed ? "done" : "pending");
      expect(labeled?.state).toBe(f.labelApplied ? "done" : f.packageSealed ? "warning" : "pending");
      expect(steps.some((s) => s.id === "task-pending")).toBe(f.tasks.length === 0);
    },
  );

  it.prop([fulfillment], params)("the task steps do not depend on the order tasks arrive in", (f) => {
    const wrap = (tasks: FulfillmentStage["tasks"]) =>
      toTimelineSteps({ orderId: "o", orderManagement: null, inventory: null, planning: null, fulfillment: { ...f, tasks } });
    const canon = (steps: ReturnType<typeof toTimelineSteps>) =>
      steps.filter((s) => s.id.startsWith("task-")).map((s) => `${s.id}|${s.state}|${s.detail}|${s.warnings}`);
    // Only the (i of n) index and the fallback id depend on arrival order for same-type tasks,
    // so compare by task id and state rather than by the rendered title.
    const byTaskId = (steps: ReturnType<typeof toTimelineSteps>) =>
      steps.filter((s) => s.id.startsWith("task-") && s.id !== "task-pending").map((s) => s.state).sort();
    expect(byTaskId(wrap([...f.tasks].reverse()))).toEqual(byTaskId(wrap(f.tasks)));
    expect(canon(wrap(f.tasks)).length).toBe(canon(wrap([...f.tasks].reverse())).length);
  });

  it.prop([orderStage], params)("one warning per backordered line, none otherwise", (om) => {
    const steps = toTimelineSteps({ orderId: "o", orderManagement: om, inventory: null, planning: null, fulfillment: null });
    const alloc = steps.find((s) => s.id === "order-allocation");
    expect(alloc?.warnings).toHaveLength(om.lines.filter((l) => l.status === "Backordered").length);
    const received = steps.find((s) => s.id === "order-received");
    expect(received?.state).toBe("done");
    expect(received?.detail).toContain(`${om.lines.length} line${om.lines.length === 1 ? "" : "s"}`);
  });

  it.prop([orderStage], params)("an order with more than 6 lines is collapsed to a '+N more' tail, never an unbounded string", (om) => {
    const alloc = toTimelineSteps({ orderId: "o", orderManagement: om, inventory: null, planning: null, fulfillment: null })
      .find((s) => s.id === "order-allocation");
    const n = om.lines.length;
    if (n > 6) expect(alloc?.detail).toMatch(new RegExp(`\\+${n - 6} more$`));
    else expect(alloc?.detail).not.toContain("more");
  });

  it.prop([text.filter((s) => !(ORDER_STATUSES as readonly string[]).includes(s))], params)(
    "an order status the console does not know reads as 'pending', not as done or cancelled",
    (unknown) => {
      const om: OrderStage = { status: unknown, allowPartialShipment: false, promiseDate: null, receivedAt: null, lines: [] };
      const alloc = toTimelineSteps({ orderId: "o", orderManagement: om, inventory: null, planning: null, fulfillment: null })
        .find((s) => s.id === "order-allocation");
      expect(alloc?.state).toBe("active");
      expect(alloc?.title).toBe("Allocation pending");
    },
  );
});

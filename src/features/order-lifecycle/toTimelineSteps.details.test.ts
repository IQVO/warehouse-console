import { describe, expect, it } from "vitest";
import { formatInstant } from "@warehouse/ui-kit";
import { toTimelineSteps } from "./toTimelineSteps";
import type { FulfillmentStage, OrderLifecycle, OrderStage, PlanningStage } from "./types";

/**
 * The exact text and state of each step: what the operator reads. The properties in toTimelineSteps.prop.test.ts
 * pin the structure (ids, order, which states are possible); these pin the wording, the pluralisation and the
 * per-status mapping, which a mutation run showed no test was reading.
 */
const none: OrderLifecycle = { orderId: "ORD-1", orderManagement: null, inventory: null, planning: null, fulfillment: null };

const order = (over: Partial<OrderStage> = {}): OrderStage => ({
  status: "Allocated",
  allowPartialShipment: false,
  promiseDate: null,
  receivedAt: null,
  lines: [{ lineNo: 1, sku: "SKU-A", quantity: 2, status: "Allocated" }],
  ...over,
});
const unit = (over: Partial<PlanningStage["workUnits"][number]> = {}): PlanningStage["workUnits"][number] => ({
  workUnitId: "WU-1",
  pathId: "P1",
  status: "RELEASED",
  fragile: false,
  giftWrap: false,
  ...over,
});
const task = (over: Partial<FulfillmentStage["tasks"][number]> = {}): FulfillmentStage["tasks"][number] => ({
  taskId: "T1",
  taskType: "PICK",
  status: "COMPLETED",
  stationId: null,
  weightDiscrepancy: false,
  leaseExpiredCount: 0,
  ...over,
});
const fulfillment = (over: Partial<FulfillmentStage> = {}): FulfillmentStage => ({
  tasks: [],
  packageSealed: false,
  labelApplied: false,
  ...over,
});

const step = (lc: OrderLifecycle, id: string) => {
  const s = toTimelineSteps(lc).find((x) => x.id === id);
  if (!s) throw new Error(`no step ${id}`);
  return s;
};

describe("toTimelineSteps wording", () => {
  it("order received: line count with singular/plural and the promise date when there is one", () => {
    expect(step({ ...none, orderManagement: order() }, "order-received").detail).toBe("1 line");
    const two = order({
      lines: [
        { lineNo: 1, sku: "A", quantity: 1, status: "Allocated" },
        { lineNo: 2, sku: "B", quantity: 3, status: "Allocated" },
      ],
      promiseDate: "2026-12-20T10:00:00Z",
      receivedAt: "2026-12-19T09:00:00Z",
    });
    const received = step({ ...none, orderManagement: two }, "order-received");
    expect(received.detail).toBe(`2 lines · promise ${formatInstant("2026-12-20T10:00:00Z")}`);
    expect(received.timestamp).toBe(formatInstant("2026-12-19T09:00:00Z"));
  });

  it("allocation: every line spelled out as L<no> <sku> ×<qty>, a warning naming each backordered line", () => {
    const om = order({
      status: "PartiallyAllocated",
      lines: [
        { lineNo: 1, sku: "A", quantity: 1, status: "Allocated" },
        { lineNo: 2, sku: "B", quantity: 3, status: "Backordered" },
      ],
    });
    const s = step({ ...none, orderManagement: om }, "order-allocation");
    expect(s.detail).toBe("L1 A ×1 · L2 B ×3");
    expect(s.warnings).toEqual(["Line 2 (B) is backordered"]);
  });

  it("allocation: more than 6 lines shows the first 6 and a '+N more' tail", () => {
    const lines = Array.from({ length: 8 }, (_, i) => ({ lineNo: i + 1, sku: `S${String(i + 1)}`, quantity: 1, status: "Allocated" }));
    const s = step({ ...none, orderManagement: order({ lines }) }, "order-allocation");
    expect(s.detail).toBe("L1 S1 ×1 · L2 S2 ×1 · L3 S3 ×1 · L4 S4 ×1 · L5 S5 ×1 · L6 S6 ×1 · +2 more");
  });

  it.each([
    ["Allocated", "Fully allocated", "done"],
    ["PartiallyAllocated", "Partially allocated", "warning"],
    ["Backordered", "Backordered", "warning"],
    ["Released", "Allocated", "done"],
    ["PartiallyReleased", "Allocated", "done"],
    ["Cancelled", "Cancelled before allocation", "error"],
    ["Received", "Allocation pending", "active"],
  ])("order status %s reads %s (%s)", (status, title, state) => {
    const s = step({ ...none, orderManagement: order({ status }) }, "order-allocation");
    expect(s.title).toBe(title);
    expect(s.state).toBe(state);
  });

  it("reservations: done with one entry per reservation, pending with a 'no reservations' note when empty", () => {
    const some = step(
      {
        ...none,
        inventory: {
          reservations: [
            { sku: "A", quantity: 2, status: "HELD" },
            { sku: "B", quantity: 1, status: "PICKED" },
          ],
        },
      },
      "inventory-reserved",
    );
    expect(some.state).toBe("done");
    expect(some.detail).toBe("A ×2 (HELD) · B ×1 (PICKED)");
    const empty = step({ ...none, inventory: { reservations: [] } }, "inventory-reserved");
    expect(empty.state).toBe("pending");
    expect(empty.detail).toBe("No reservations yet");
  });

  it("work released: unit count, each path once, 'special handling' iff a unit is fragile or gift-wrapped", () => {
    const one = step({ ...none, planning: { workUnits: [unit()] } }, "work-released");
    expect(one.state).toBe("done");
    expect(one.detail).toBe("1 work unit · P1");
    const many = step(
      {
        ...none,
        planning: { workUnits: [unit(), unit({ workUnitId: "WU-2" }), unit({ workUnitId: "WU-3", pathId: "P2", giftWrap: true })] },
      },
      "work-released",
    );
    expect(many.detail).toBe("3 work units · P1, P2 · special handling");
    const fragileOnly = step({ ...none, planning: { workUnits: [unit({ fragile: true })] } }, "work-released");
    expect(fragileOnly.detail).toBe("1 work unit · P1 · special handling");
    const notYet = step({ ...none, planning: { workUnits: [] } }, "work-released");
    expect(notYet.state).toBe("pending");
    expect(notYet.detail).toBe("Not released yet");
  });

  it("tasks: lease and weight warnings, station detail, 'n of m' titles only when a type repeats", () => {
    const lc: OrderLifecycle = {
      ...none,
      fulfillment: fulfillment({
        tasks: [
          task({ taskId: "P1", leaseExpiredCount: 2, stationId: "ST-4", status: "CLAIMED" }),
          task({ taskId: "P2", status: "PENDING" }),
          task({ taskId: "S1", taskType: "SLAM", weightDiscrepancy: true }),
        ],
      }),
    };
    const steps = toTimelineSteps(lc);
    const p1 = steps.find((s) => s.id === "task-pick-P1");
    expect(p1).toMatchObject({ title: "Picked (1 of 2)", state: "active", detail: "Station ST-4" });
    expect(p1?.warnings).toEqual(["Lease expired 2× before completion"]);
    const p2 = steps.find((s) => s.id === "task-pick-P2");
    expect(p2).toMatchObject({ title: "Picked (2 of 2)", state: "pending", detail: undefined, warnings: [] });
    const slam = steps.find((s) => s.id === "task-slam-S1");
    expect(slam).toMatchObject({ title: "SLAM / weigh-check", state: "done" });
    expect(slam?.warnings).toEqual(["Weight discrepancy detected at SLAM"]);
  });

  it("a task without an id is keyed by its index", () => {
    const steps = toTimelineSteps({ ...none, fulfillment: fulfillment({ tasks: [task({ taskId: "" })] }) });
    expect(steps.map((s) => s.id)).toContain("task-pick-0");
  });

  it("no tasks yet: one pending 'awaiting' step with its note", () => {
    expect(step({ ...none, fulfillment: fulfillment() }, "task-pending")).toMatchObject({
      title: "Awaiting task creation",
      state: "pending",
      detail: "No tasks created for this order yet",
    });
  });

  it.each([
    [false, false, "pending", "pending", undefined],
    [true, false, "done", "warning", "Sealed, but no label has been applied yet"],
    [true, true, "done", "done", undefined],
    [false, true, "pending", "done", undefined],
  ])("sealed=%s labeled=%s: sealed %s, label %s", (sealed, labeled, sealedState, labelState, detail) => {
    const lc = { ...none, fulfillment: fulfillment({ packageSealed: sealed, labelApplied: labeled }) };
    expect(step(lc, "package-sealed").state).toBe(sealedState);
    expect(step(lc, "package-labeled")).toMatchObject({ state: labelState, detail });
  });
});

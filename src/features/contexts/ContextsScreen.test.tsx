import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { http, HttpResponse } from "msw";
import { server } from "../../test/mocks/server";
import { SERVICE_BASE_URL } from "../../config";
import { ContextsScreen } from "./ContextsScreen";

// A tile is found by its title, not by `getByRole("link", { name })`: that computes the accessible name of every
// link on the launchpad (hundreds of CPU ms on a cold run), which tipped this file over the default test budget
// on a loaded runner and had earned it a 15 s timeout. The anchor is still what is asserted on.
const tileLink = (title: string): HTMLElement =>
  screen.getByText(title, { selector: ".wh-launch-tile__title" }).closest("a") as HTMLElement;

describe("ContextsScreen launchpad", () => {
  it("lists a Capacity Planning tile that links to the warehouse-planning remote", () => {
    // The two live badges (queue depth, sites) are best-effort; stub them so
    // the unhandled-request guard in test/setup.ts stays strict.
    server.use(
      http.get(`${SERVICE_BASE_URL.fulfillmentExecution}/queues/PICK/depth`, () =>
        HttpResponse.json({ taskType: "PICK", depth: 3 }),
      ),
      http.get(`${SERVICE_BASE_URL.facilityLayout}/sites`, () => HttpResponse.json({ items: [] })),
    );
    render(
      <MemoryRouter>
        <ContextsScreen />
      </MemoryRouter>,
    );

    const tile = tileLink("Capacity Planning");
    expect(tile).toHaveAttribute("href", "/capacity");
  });

  it("lists a Product Master tile that links to the product-master remote", () => {
    server.use(
      http.get(`${SERVICE_BASE_URL.fulfillmentExecution}/queues/PICK/depth`, () =>
        HttpResponse.json({ taskType: "PICK", depth: 3 }),
      ),
      http.get(`${SERVICE_BASE_URL.facilityLayout}/sites`, () => HttpResponse.json({ items: [] })),
    );
    render(
      <MemoryRouter>
        <ContextsScreen />
      </MemoryRouter>,
    );

    const tile = tileLink("Product Master");
    expect(tile).toHaveAttribute("href", "/product-master");
    expect(tile).toHaveTextContent("product-master");
  });

  it("lists a Network Inventory tile that links to the network-inventory-planning remote", () => {
    server.use(
      http.get(`${SERVICE_BASE_URL.fulfillmentExecution}/queues/PICK/depth`, () =>
        HttpResponse.json({ taskType: "PICK", depth: 3 }),
      ),
      http.get(`${SERVICE_BASE_URL.facilityLayout}/sites`, () => HttpResponse.json({ items: [] })),
    );
    render(
      <MemoryRouter>
        <ContextsScreen />
      </MemoryRouter>,
    );

    const tile = tileLink("Network Inventory");
    expect(tile).toHaveAttribute("href", "/network-inventory");
    expect(tile).toHaveTextContent("network-inventory-planning");
  });

  it("lists an Inbound Receiving tile that links to the inbound-receiving remote", () => {
    server.use(
      http.get(`${SERVICE_BASE_URL.fulfillmentExecution}/queues/PICK/depth`, () =>
        HttpResponse.json({ taskType: "PICK", depth: 3 }),
      ),
      http.get(`${SERVICE_BASE_URL.facilityLayout}/sites`, () => HttpResponse.json({ items: [] })),
    );
    render(
      <MemoryRouter>
        <ContextsScreen />
      </MemoryRouter>,
    );

    const tile = tileLink("Inbound Receiving");
    expect(tile).toHaveAttribute("href", "/inbound-receiving");
    expect(tile).toHaveTextContent("inbound-receiving");
  });

  it("lists a Slotting Optimization tile that links to the slotting-optimization remote", () => {
    server.use(
      http.get(`${SERVICE_BASE_URL.fulfillmentExecution}/queues/PICK/depth`, () =>
        HttpResponse.json({ taskType: "PICK", depth: 3 }),
      ),
      http.get(`${SERVICE_BASE_URL.facilityLayout}/sites`, () => HttpResponse.json({ items: [] })),
    );
    render(
      <MemoryRouter>
        <ContextsScreen />
      </MemoryRouter>,
    );

    const tile = tileLink("Slotting Optimization");
    expect(tile).toHaveAttribute("href", "/slotting");
    expect(tile).toHaveTextContent("slotting-optimization");
  });

  it("lists a Pick-Face Replenishment tile that links to the pick-face-replenishment remote", () => {
    server.use(
      http.get(`${SERVICE_BASE_URL.fulfillmentExecution}/queues/PICK/depth`, () =>
        HttpResponse.json({ taskType: "PICK", depth: 3 }),
      ),
      http.get(`${SERVICE_BASE_URL.facilityLayout}/sites`, () => HttpResponse.json({ items: [] })),
    );
    render(
      <MemoryRouter>
        <ContextsScreen />
      </MemoryRouter>,
    );

    const tile = tileLink("Pick-Face Replenishment");
    expect(tile).toHaveAttribute("href", "/pick-face-replenishment");
    expect(tile).toHaveTextContent("pick-face-replenishment");
  });

  it("lists a Task Interleaving tile that links to the task-interleaving remote", () => {
    server.use(
      http.get(`${SERVICE_BASE_URL.fulfillmentExecution}/queues/PICK/depth`, () =>
        HttpResponse.json({ taskType: "PICK", depth: 3 }),
      ),
      http.get(`${SERVICE_BASE_URL.facilityLayout}/sites`, () => HttpResponse.json({ items: [] })),
    );
    render(
      <MemoryRouter>
        <ContextsScreen />
      </MemoryRouter>,
    );

    const tile = tileLink("Task Interleaving");
    expect(tile).toHaveAttribute("href", "/task-interleaving");
    expect(tile).toHaveTextContent("task-interleaving");
  });

  it("lists a Returns tile that links to the returns-processing remote", () => {
    server.use(
      http.get(`${SERVICE_BASE_URL.fulfillmentExecution}/queues/PICK/depth`, () =>
        HttpResponse.json({ taskType: "PICK", depth: 3 }),
      ),
      http.get(`${SERVICE_BASE_URL.facilityLayout}/sites`, () => HttpResponse.json({ items: [] })),
    );
    render(
      <MemoryRouter>
        <ContextsScreen />
      </MemoryRouter>,
    );

    const tile = tileLink("Returns");
    expect(tile).toHaveAttribute("href", "/returns-processing");
    expect(tile).toHaveTextContent("returns-processing");
  });

  it("lists a Problem Solve tile that links to the exception-management remote", () => {
    server.use(
      http.get(`${SERVICE_BASE_URL.fulfillmentExecution}/queues/PICK/depth`, () =>
        HttpResponse.json({ taskType: "PICK", depth: 3 }),
      ),
      http.get(`${SERVICE_BASE_URL.facilityLayout}/sites`, () => HttpResponse.json({ items: [] })),
    );
    render(
      <MemoryRouter>
        <ContextsScreen />
      </MemoryRouter>,
    );

    const tile = tileLink("Problem Solve");
    expect(tile).toHaveAttribute("href", "/exception-management");
    expect(tile).toHaveTextContent("exception-management");
  });
});

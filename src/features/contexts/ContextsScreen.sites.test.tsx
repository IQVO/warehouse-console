import { describe, expect, it } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { http, HttpResponse } from "msw";
import { server } from "../../test/mocks/server";
import { SERVICE_BASE_URL } from "../../config";
import { invalidOnPurpose } from "../../test/contract/fixtureGuard";
import { ContextsScreen } from "./ContextsScreen";

// facility-layout GET /sites answers {items,nextCursor} since 2026-11-01
// (REST guideline 5.2); the Facility tile badge counts every site.
const site = (siteCode: string) => ({ siteCode, name: `Site ${siteCode}`, status: "Active", siteRole: "NON_SORTABLE_FC" });

function stubPick(): void {
  server.use(
    http.get(`${SERVICE_BASE_URL.fulfillmentExecution}/queues/PICK/depth`, () =>
      HttpResponse.json({ taskType: "PICK", depth: 3 }),
    ),
  );
}

// One cheap lookup of the Facility tile. `getByRole("link", { name: /Facility/ })` computes the accessible name of
// every link on the launchpad (about 60 CPU ms warm, 370 cold) and `waitFor` re-runs it on every DOM mutation and
// every 50 ms tick: on a loaded runner that polling alone outlasts the 5 s test budget.
const facilityTile = (): HTMLElement => screen.getByText("facility-layout").closest("a") as HTMLElement;

/** Resolves when msw has delivered a response for `path`; the listener is removed again (the shared guard keeps its own). */
function responseDelivered(path: string): Promise<void> {
  return new Promise((resolve) => {
    const listener = ({ request }: { request: Request }) => {
      if (new URL(request.url).pathname !== path) return;
      server.events.removeListener("response:mocked", listener);
      resolve();
    };
    server.events.on("response:mocked", listener);
  });
}

/** A few macrotask turns, inside act, for the consumer to read a delivered body and re-render. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

function renderScreen(): void {
  render(
    <MemoryRouter>
      <ContextsScreen />
    </MemoryRouter>,
  );
}

describe("ContextsScreen Facility badge (paged GET /sites)", () => {
  it("counts the sites on every page, following nextCursor to the last page", async () => {
    stubPick();
    const cursors: Array<string | null> = [];
    server.use(
      http.get(`${SERVICE_BASE_URL.facilityLayout}/sites`, ({ request }) => {
        const cursor = new URL(request.url).searchParams.get("cursor");
        cursors.push(cursor);
        if (cursor === null) {
          return HttpResponse.json({ items: [site("A1"), site("A2")], nextCursor: "c1" });
        }
        if (cursor === "c1") {
          return HttpResponse.json({ items: [site("B1"), site("B2")], nextCursor: "c2" });
        }
        return HttpResponse.json({ items: [site("C1")] });
      }),
    );
    renderScreen();

    await waitFor(() => expect(facilityTile()).toHaveTextContent("5 sites"));
    expect(cursors).toEqual([null, "c1", "c2"]);
  });

  it("singularises a one-site page", async () => {
    stubPick();
    server.use(
      http.get(`${SERVICE_BASE_URL.facilityLayout}/sites`, () =>
        HttpResponse.json({ items: [site("A1")] }),
      ),
    );
    renderScreen();

    await waitFor(() => expect(facilityTile()).toHaveTextContent("1 site"));
    expect(facilityTile()).not.toHaveTextContent("1 sites");
  });

  it("shows an empty-but-valid page as 0 sites", async () => {
    stubPick();
    server.use(
      http.get(`${SERVICE_BASE_URL.facilityLayout}/sites`, () => HttpResponse.json({ items: [] })),
    );
    renderScreen();

    await waitFor(() => expect(facilityTile()).toHaveTextContent("0 sites"));
  });

  it.each([
    ["a bare array (the retired shape)", [site("A1")]],
    ["an object without items", { sites: [site("A1")] }],
    ["items null", { items: null }],
  ])("refuses %s instead of reading it as a count", async (_name, body) => {
    stubPick();
    invalidOnPurpose("the console must refuse a /sites body that is not the {items,nextCursor} page the producer promises");
    server.use(http.get(`${SERVICE_BASE_URL.facilityLayout}/sites`, () => HttpResponse.json(body)));
    const delivered = responseDelivered("/sites");
    renderScreen();

    // Wait for the response itself (not for a fixed delay), then let the consumer read it: the badge must stay
    // absent, never "0 sites" / "undefined sites".
    await delivered;
    await settle();
    expect(facilityTile()).not.toHaveTextContent(/\d+ sites?\b/);
    expect(facilityTile()).not.toHaveTextContent("undefined");
  });
});

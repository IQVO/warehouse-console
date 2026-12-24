import { afterEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { server } from "./test/mocks/server";
import { App } from "./App";

/**
 * Which top-nav item is marked current (`aria-current="page"`, the only signal a screen reader gets) for each kind
 * of route. Every backend answers 503 here: the screens render their error states, the nav is what is under test.
 */
afterEach(() => {
  window.history.pushState({}, "", "/");
});

const current = () =>
  screen
    .getAllByRole("link")
    .filter((a) => a.getAttribute("aria-current") === "page")
    .map((a) => a.textContent);

describe("top nav: the current item", () => {
  it.each([
    ["/", ["Floor"]],
    ["/order-lifecycle", ["Order Lifecycle"]],
    ["/order-lifecycle/ORD-1", ["Order Lifecycle"]],
    ["/order-lifecyclex", []],
    ["/wms-dashboard", ["WMS Dashboard"]],
    ["/wes-dashboard", ["WES Dashboard"]],
    ["/contexts", ["Contexts"]],
    ["/contexts/extra", ["Contexts"]],
    ["/reports/order-management", ["Contexts"]],
    ["/capacity", ["Contexts"]],
    ["/capacity/plans", ["Contexts"]],
    ["/floor", []],
    ["/nowhere", []],
  ])("%s marks %j", async (path, expected) => {
    server.use(http.get(/.*/, () => new HttpResponse(null, { status: 503 })));
    window.history.pushState({}, "", path);
    render(<App />);
    await screen.findAllByRole("link", { name: "Floor" });
    expect(current()).toEqual(expected);
  });
});

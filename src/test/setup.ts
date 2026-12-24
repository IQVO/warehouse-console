import "@testing-library/jest-dom/vitest";
import { beforeAll, afterEach, afterAll } from "vitest";
import { cleanup, configure } from "@testing-library/react";
import { server } from "./mocks/server";
import { installFixtureGuard } from "./contract/fixtureGuard";
// Registered before the cleanup hook below, so it runs after it (afterEach hooks run last-registered first).
import "./strictConsole";

const fixtures = installFixtureGuard(server);

// findBy*/waitFor give up after 1 s by default, a budget unrelated to the 5 s a test gets: a wait on a lazy remote
// or a report that is merely slow (CPU-starved runner) then failed with "Unable to find" while the screen was
// still on its way. A wait returns the moment its condition holds, so a larger ceiling costs a passing test
// nothing; it stays below the test timeout so a real miss still reports the readable "Unable to find".
configure({ asyncUtilTimeout: 4000 });

// "error" rather than "bypass": a screen that reaches for an endpoint no
// test has stubbed should fail loudly, not quietly render its error state
// and still pass.
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));

afterEach(async () => {
  try {
    await fixtures.assertClean();
  } finally {
    server.resetHandlers();
    // Unmount between cases so a getByText never matches a leftover tree (also when the guard above throws).
    cleanup();
  }
});

afterAll(() => server.close());

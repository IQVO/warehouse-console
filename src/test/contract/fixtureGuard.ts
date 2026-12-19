import type { SetupServer } from "msw/node";

/**
 * Holds every 200 JSON body a test makes msw serve against the producer's pinned response schema, when the URL is one
 * the console really reads (src/test/contract/fixtureCheck.ts). A fixture the producer's contract does not allow is a
 * test that proves the console works against a response nobody will ever send.
 *
 * A test that serves an invalid body ON PURPOSE (a bare array where a page is promised, a null `items`) says so with
 * `invalidOnPurpose(reason)`; the guard then insists the body really is invalid.
 */

/** Paths the console reads from any producer; anything else a test mocks is not this guard's business (and costs it no import). */
const CONSOLE_PATHS = /^\/(reports\/|queues\/|sites$|daily-brief$|console\/)/;

interface Guard {
  assertClean(): Promise<void>;
  expectInvalid(reason: string): void;
}
let installed: Guard | null = null;

/** Starts holding mocked bodies to their producer spec (setup.ts calls this once per test file). */
export function installFixtureGuard(server: SetupServer): Guard {
  const pending: Promise<void>[] = [];
  const bad: string[] = [];
  let onPurpose: string | null = null;
  server.events.on("response:mocked", ({ request, response }) => {
    if (request.method !== "GET" || response.status !== 200 || !CONSOLE_PATHS.test(new URL(request.url).pathname)) return;
    const copy = response.clone();
    const url = request.url;
    pending.push(
      copy.text().then(async (text) => {
        let body: unknown;
        try {
          body = JSON.parse(text);
        } catch {
          return; // not JSON: the console's own parse error path, not a contract question
        }
        const { fixtureProblem } = await import("./fixtureCheck");
        const problem = fixtureProblem(url, body);
        if (problem) bad.push(problem);
      }),
    );
  });
  installed = {
    async assertClean() {
      await Promise.all(pending.splice(0));
      const found = bad.splice(0);
      const reason = onPurpose;
      onPurpose = null;
      if (reason !== null) {
        if (found.length === 0) throw new Error(`the test declared its fixture invalid on purpose (${reason}), but the producer's spec allows it: drop the declaration`);
        return;
      }
      if (found.length) throw new Error(`a test served a body the producer's pinned spec does not allow:\n- ${found.join("\n- ")}`);
    },
    expectInvalid(reason: string) {
      onPurpose = reason;
    },
  };
  return installed;
}

/**
 * For a test whose point is the console's refusal of a malformed body (a bare array where a page is promised): says so,
 * with the reason. The guard then requires the body to BE invalid, so the declaration cannot outlive a spec change.
 */
export function invalidOnPurpose(reason: string): void {
  if (!installed) throw new Error("the fixture guard is not installed (src/test/setup.ts)");
  installed.expectInvalid(reason);
}

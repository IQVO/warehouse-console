# Property-based tests

> Fleet rule: `.claude/rules/fleet/property-and-fuzz-testing.md` (TypeScript: `fast-check` with `@fast-check/vitest`).
> Run: `npm run test:prop` (`FC_RUNS=2000 npm run test:prop` for the CI depth). They also run inside `npm test` (`vitest run`) at the default 200 cases.

- Files: `*.prop.test.ts` next to the code, same vitest project as the unit tests (jsdom, MSW server from `src/test/setup.ts`; fetch is stubbed per test, no network). `npm run test:prop` is `vitest run prop.test` (the filter matches the file name).
- Case count: `FC_RUNS` (default 200; CI job `prop-fuzz` uses 2000; `.github/workflows/fuzz-nightly.yml` uses 50000 daily and on `workflow_dispatch`). Helper: `src/test/fc.ts` (`fcParams()`).
- Failure output carries fast-check's `seed` and the shrunk counterexample; replay with `FC_SEED=<seed> FC_RUNS=<n> npm run test:prop`.
- A failure in the nightly run uploads the vitest log and opens/comments the `harness:red` issue (job `fuzz`); it never blocks a PR.
- Authoring notes: set `vi.setConfig({ testTimeout: PROP_TIMEOUT_MS })` per file (the 5s default fails at nightly depth), and stub `fetch` with a plain function, not `vi.fn` (vitest keeps every spy until `restoreAllMocks`, one per generated case: heap exhaustion at 20000 cases). Verified green at `FC_RUNS=20000`.
- `ci.yml` and the nightly check out `warehouse-ui-kit` (develop) as a sibling and build it first, exactly like the `test` job (`file:../warehouse-ui-kit`).

## Properties

| File | Property |
|---|---|
| `src/runtime-config.prop.test.ts` | `validateRuntimeConfig`: any input (`fc.anything()`) either validates or throws an `Error`, never another value; an accepted value is always `new URL(x).origin` of an http(s) URL (no path/query/fragment/credentials survive); a bare origin with or without `/` is accepted and normalised; idempotent; path/query/fragment/credentials are rejected, never trimmed; non-http(s) schemes and non-string `apiOrigin` rejected. `loadRuntimeConfig`: publishes exactly the validated config; a non-OK status or non-JSON content type rejects with a VALID body and publishes nothing; any JSON 200 either publishes a valid config or rejects with an `Error` and leaves `window.__WAREHOUSE_CONFIG__` unset |
| `src/config.prop.test.ts` | `resolveServiceBaseUrls` / `resolveReportsBaseUrls` / `resolveBffBaseUrl`: every URL is `<origin>/api/...`, no `//`, no trailing `/`, trailing slashes on the origin irrelevant; configured and dev fallback expose the same context keys and no two contexts share a URL; production without an origin throws the one documented error, development falls back to `http://localhost:*`; arbitrary `apiOrigin` text either throws that error (only when it is empty after stripping slashes) or yields URLs under the stripped text |
| `src/features/context-reports/reportWindow.prop.test.ts` | `trailingHours/Days`: window ends at `now`, is exactly `hours` long, both ends are RFC3339 UTC round-tripping through `Date`, `trailingDays(d) == trailingHours(24d)`, longer window starts no later (monotone). `withWindow`: the query parses back to the same `from`/`to` for any text, path untouched, no extra parameters (no injection). `formatReportDay`: a served day is echoed verbatim (never re-zoned), null/undefined/"" is the dash |
| `src/features/order-lifecycle/toTimelineSteps.prop.test.ts` | Any `OrderLifecycle` (every stage nullable, any status text, unparseable instants): never throws; every step has id/title/known state; ids unique (React keys); pure and non-mutating; a stage that did not answer is `unavailable` and names its service, one that answered is never `unavailable`; stages in pipeline order; every task rendered exactly once per type, `task-pending` iff no tasks, sealed/labeled always separate (`warning` iff sealed and not labeled); task states independent of arrival order; one warning per backordered line; > 6 lines collapses to a `+N more` tail; an unknown order status reads "Allocation pending", never done/cancelled |
| `src/lib/useFetchAllPages.prop.test.ts` | `fetchAllPages` against a fake paged server: pages concatenate to the full list in order, one request per page, no duplicates/gaps; every request is `limit=500` on the same path, first without cursor, later ones carrying the previous `nextCursor`; pre-existing query parameters survive; any 200 body (`fc.jsonValue()`) yields an array or a `FetchError` (a non-page is refused, never read as empty); an error status on ANY page fails the whole walk with that status; an endless producer is cut at `MAX_PAGES` with a `FetchError`; a walk of exactly 1..`MAX_PAGES` pages is accepted |
| `src/lib/useFetchAllPages.model.prop.test.ts` | **Model-based** (`fc.commands` + `asyncModelRun`, fake timers): `useFetchAllPages` state equals the model after every step of poll-ok / poll-fail / change-url (incl. to `null`) / late-answer-for-the-old-url: last good walk kept across a failed refresh, cleared on url change, a response that lands after the url changed is dropped |
| `src/remotes-manifest.prop.test.ts` | `federationRemotes`: one entry per remote keyed by name (container name when it differs), build entries address `/mfes/<path>/remoteEntry.js` and never localhost, dev entries `localhost:<port>`, pure; manifest invariants (no two remotes share a name/path/port/route, routes are single absolute segments) |

## Mutation check

Each property was checked by breaking the code under test, seeing it fail, then reverting (23 mutants, all killed after one test fix: the first version of the `loadRuntimeConfig` content-type property fed an invalid body, so the mutant `if (!contentType.includes("json"))` -> `if (false)` survived; it now uses a valid body so the header alone decides).

| Mutation | Killed by |
|---|---|
| `validateRuntimeConfig`: drop the `pathname !== "/"` check; return raw input instead of `parsed.origin`; accept any scheme; drop the JSON content-type check | `runtime-config.prop` |
| `config.ts`: strip one trailing slash instead of all; do not throw in production; wire `taskInterleaving` to the wrong path | `config.prop` |
| `reportWindow`: minutes instead of hours; `trailingDays` off by one hour; `formatReportDay` truncating | `reportWindow.prop` |
| `toTimelineSteps`: `unavailable` -> `pending`; render only the first task per type; sealed-unlabeled no longer `warning`; `MAX_LINES_SHOWN` 7 | `toTimelineSteps.prop` |
| `fetchAllPages`: cursor not sent; keep only the last page; `MAX_PAGES + 1`; accept a page without `items` | `useFetchAllPages.prop` |
| `useFetchAllPages`: success lands without the request-id guard; failed refresh blanks `data`; url change keeps the old data; (reverting the fix below) | `useFetchAllPages.model.prop` / `useFetchAllPages.test.ts` |
| `federationRemotes`: gateway path built from `name`; container name ignored | `remotes-manifest.prop` |

## Findings

1. **Fixed (own commit): `useFetchAllPages` published a late answer under `url = null`.** The model-based property shrank to `[url "/api/a/items", lateAnswerForOldUrl(null, ...)]`: a walk in flight when the caller turned the url off (`null`) was never invalidated (the effect returned early before touching the request id or the abort controller), so its answer landed as `data` of "no url". Fix: the `!url` branch of the effect bumps the request id and aborts. Regression test: `src/lib/useFetchAllPages.test.ts` (fails on the old code, passes now).

## Observations (no behavior changed)

- `toTimelineSteps` builds task step ids as `task-<type>-<taskId || index>`. Two tasks of one type with the same `taskId`, or one with an empty `taskId` at index `i` next to another whose id is the string `"<i>"`, yield duplicate step ids (React keys). The BFF's task ids are unique and non-empty, so this needs an upstream contract violation; the property generates ids that cannot collide that way and does not cover the collision.
- `fetchAllPages` on a 200 whose body is not JSON rejects with the `SyntaxError` from `res.json()`, not a `FetchError` (the non-page and non-OK paths are `FetchError`). `useFetchAllPages` wraps any `Error` as-is, so the screen still shows an error; only the class differs. Left unchanged and not asserted.

## Not covered, and why

- Screens and components (`FloorScreen`, `OrderLifecycleScreen`, the WMS/WES dashboards, `ContextReportScreen`, the 17 `*.config.tsx` report configs, `ContextsScreen`, `RemoteBoundary`, `RouterLink`): rendering and layout around data from the BFF, covered by the Testing Library + MSW example tests; the logic worth a property is already in the pure functions above, and snapshotting DOM from random data is not useful.
- `remotes-manifest.json` content (ports, labels) and `remoteComponents.ts`: static data; `src/remotes-manifest.test.tsx` pins manifest/`remoteComponents` parity.
- `vite.config.ts` federation wiring and `main.tsx` boot order: only observable in a browser (`verify:routes`, `verify:dashboards`).
- `formatInstant` and the other formatters live in `@warehouse/ui-kit` and carry their properties there.

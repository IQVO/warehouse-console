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
| `src/lib/useFetchAllPages.model.prop.test.ts` | **Model-based** (`fc.commands` + `asyncModelRun`, fake timers, `fc.scheduler()`): `useFetchAllPages` state equals the model after every step of poll-ok / poll-fail / poll-while-off (sends nothing) / change-url (incl. to `null`) / late-answer-for-the-old-url / overlapping-polls (2-4 ticks before any answer, answers delivered by the scheduler in any order: the state is what the LAST poll alone gives): last good walk kept across a failed refresh, cleared on url change, a response that lands after the url changed or after a newer poll started is dropped; exactly one request per poll tick and per url change |
| `src/features/order-lifecycle/OrderLifecycleScreen.model.prop.test.tsx` | **Model-based** (`asyncModelRun`, rendered screen): type / submit (200, 404, 500, 503). The tracked order is the TRIMMED query; a blank or whitespace-only submit and a resubmit of the tracked order send nothing and change nothing; a new order sends exactly one request to `/console/orders/<encodeURIComponent(id)>/lifecycle`, shows `Loading…` until it answers, then the order card or `Couldn't load order <id>: Request failed with <status>` (never the prompt, never a stale order card) |
| `src/shell/RemoteBoundary.model.prop.test.tsx` | **Model-based** (`asyncModelRun`): re-render with a healthy / loading (never-resolving `lazy`) / broken (throws) remote and any label. Healthy shows exactly the remote's content, loading shows the skeleton (nothing visible), broken shows the unavailable card titled with the CURRENT label and naming the FIRST error; the failure latches (a later healthy remote is never shown by that mounted boundary) |
| `src/features/floor/ExceptionRow.model.prop.test.tsx` | **Model-based** (`asyncModelRun`): toggle / new evidence. `aria-expanded`, the button label (`Evidence (n)` / `Hide evidence`) and the evidence list (in order, exactly while open) follow the model; with no evidence there is no button and nothing is listed (toggle is impossible) |
| `src/remotes-manifest.prop.test.ts` | `federationRemotes`: one entry per remote keyed by name (container name when it differs), build entries address `/mfes/<path>/remoteEntry.js` and never localhost, dev entries `localhost:<port>`, pure; manifest invariants (no two remotes share a name/path/port/route, routes are single absolute segments) |

## Model-based coverage

Fleet standard section 1 classes (wave 2). This repo models no bounded context (AGENTS.md: no aggregates, no domain
events), so class A here is every piece of client state that changes under a sequence of operations. Each class A
module has a model-based test (`fc.commands` + `fc.asyncModelRun`; `fc.scheduler()` where answers race). Every
model test counts the commands that ran and the end states reached with `src/test/modelCoverage.ts` and FAILS if one
was never reached (skipped below 100 runs, i.e. on a `FC_SEED` replay). Model tests use plain `it` + `fc.assert`
with `fcParams()`, so the test name never carries a seed (see `MUTATION.md`). All of them match `npm run test:prop`
(`*.model.prop.test.ts(x)`).

| Module | Class | Test |
|---|---|---|
| `src/lib/useFetchAllPages.ts` `useFetchAllPages` (polling, url change, request-id guard, abort) | A | `useFetchAllPages.model.prop.test.ts` (asyncModelRun + `fc.scheduler()` for overlapping polls) |
| `src/lib/useFetchAllPages.ts` `fetchAllPages` (cursor walk) | B (+D: any JSON body) | `useFetchAllPages.prop.test.ts`: postcondition (concatenation, one request per page), invariants (limit/cursor), reference oracle (fake paged server), bounds (`MAX_PAGES`) |
| `src/features/order-lifecycle/OrderLifecycleScreen.tsx` search state (`query`, `orderId`) | A | `OrderLifecycleScreen.model.prop.test.tsx` |
| `src/shell/RemoteBoundary.tsx` error-boundary latch + Suspense | A | `RemoteBoundary.model.prop.test.tsx` |
| `src/features/floor/ExceptionRow.tsx` evidence disclosure | A | `ExceptionRow.model.prop.test.tsx` |
| `src/runtime-config.ts` | B + D | `runtime-config.prop.test.ts` (`fc.anything()` decoder, idempotence, normalisation) |
| `src/config.ts` | B | `config.prop.test.ts` |
| `src/features/context-reports/reportWindow.ts` | B | `reportWindow.prop.test.ts` (round trip, metamorphic `trailingDays(d) == trailingHours(24d)`, monotone) |
| `src/features/order-lifecycle/toTimelineSteps.ts` | B | `toTimelineSteps.prop.test.ts` (invariants, order independence, purity) |
| `src/remotes-manifest.ts` | B | `remotes-manifest.prop.test.ts` |
| `src/shell/useDocumentTitle.ts` | E | one effect writing `document.title` from a prop: no sequence of operations, no state of its own; pinned by the App route tests |
| `src/App.tsx`, the screens, the `*.config.tsx` report configs, `RouterLink`, `LiveIndicator`, `PathCard` | E | rendering around BFF data, no client state machine (the screens hold no state beyond the `useFetch` / `useFetchAllPages` hooks; `useFetch` lives in `@warehouse/ui-kit` and is tested there); Testing Library + MSW example tests |
| `src/features/context-reports/registry.ts`, `src/shell/remoteComponents.ts`, `remotes-manifest.json` | E | static data; parity pinned by `remotes-manifest.test.tsx` |

Hand mutation (each new model test failed with a shrunk command sequence, then the code was reverted):

| Mutation | Shrunk counterexample |
|---|---|
| `useFetchAllPages`: drop the request-id check on success | `overlappingPolls([fail, fail, ok], ...)` with the scheduler delivering the `ok` answer first |
| `useFetchAllPages`: drop the stale-id/aborted check on failure (a StrykerJS survivor until `overlappingPolls` released the answers one at a time) | `overlappingPolls([{fail:400}, {ok:[]}, {ok:[]}], ...)` |
| `useFetchAllPages`: `--requestId` instead of `++` (a StrykerJS survivor until `lateAnswerForOldUrl` could switch back) | `lateAnswerForOldUrl(null, late=[7], {fail}, back={fail})` |
| `useFetchAllPages`: `run` memoised with `[]` (walks the old url; a StrykerJS survivor until every request's path was checked) | `changeUrl(/api/b/items, ...)` |
| `useFetchAllPages`: the `!url` branch no longer bumps the id / aborts | `lateAnswerForOldUrl(null, late=[7], {fail})` |
| `OrderLifecycleScreen`: no `trim()` | `[type("_ "), submit(200)]` |
| `OrderLifecycleScreen`: no blank guard | `[type("ORD-..."), submit(200), type(""), submit(200)]` |
| `OrderLifecycleScreen`: no `encodeURIComponent` | `[type("%"), submit(200)]` |
| `RemoteBoundary`: card titled with a constant | `["Orders", broken]` |
| `RemoteBoundary`: error message dropped | `["Orders", loading, show(broken)]` |
| `RemoteBoundary`: a visible fallback | `["Orders", loading]` |
| `ExceptionRow`: toggle only opens | `[[], toggle, newEvidence([..]), toggle, toggle]` |
| `ExceptionRow`: button shown with no evidence | `[[]]` |
| `ExceptionRow`: count dropped from the label | `[[], newEvidence([3 lines])]` |

## Mutation check (wave 1, by hand)

StrykerJS now measures this on every PR: see `MUTATION.md`.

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

- **Nav: `/contexts<anything>` and `/reports<anything>` light up "Contexts".** `App.tsx` uses a bare
  `startsWith("/contexts")` / `startsWith("/reports")` for the Contexts item, although its own `isUnder` helper
  exists because "a bare startsWith would light up 'Inventory' for a hypothetical /inventory-audit route". Probed
  with `src/App.nav.test.tsx`: `/contextsx` and `/reportsx` (both "Page not found") mark Contexts as current. No
  such route exists today, so it is unreachable from the UI; changing it changes visible nav state, so it goes to
  the owner (`App.nav.test.tsx` does not assert those two paths).

- **Consumer contract (`src/contract/`, see `docs/docs/development/testing.md`): contract-affecting findings, behavior kept.**
  (1) `warehouse-ops-agent` declares `/daily-brief`, `/console/orders/{id}/lifecycle` and `/console/reports/{wms,wes}`
  as `GenericJSON` (no properties), so the shapes the console depends on for Floor, Order Lifecycle and both
  dashboards are not in any producer spec; they are held only by the console's own types. A ratchet test fails when
  the producer publishes a schema. (2) `inventory-storage`'s `FlowAccuracyRow` has no `required` list while the
  console types its twelve fields as present (`knownDisagreements.ts`). (3) Three console fixtures had drifted from
  the producers' specs while every test stayed green: `facility-layout` `Site` without the required `siteRole`,
  `fulfillment-execution` throughput rows without `packagesManifested`, `packagesOnTimeToCPT`, `packagesLateToCPT`,
  and `inbound-receiving`'s receiving-performance report without `dock_to_stock_target_seconds`, `dock_to_stock`,
  `advice`, `asn_timeliness` (the console reads none of them). The fixtures are completed from the spec; no production
  code changed.

- `toTimelineSteps` builds task step ids as `task-<type>-<taskId || index>`. Two tasks of one type with the same `taskId`, or one with an empty `taskId` at index `i` next to another whose id is the string `"<i>"`, yield duplicate step ids (React keys). The BFF's task ids are unique and non-empty, so this needs an upstream contract violation; the property generates ids that cannot collide that way and does not cover the collision.
- `fetchAllPages` on a 200 whose body is not JSON rejects with the `SyntaxError` from `res.json()`, not a `FetchError` (the non-page and non-OK paths are `FetchError`). `useFetchAllPages` wraps any `Error` as-is, so the screen still shows an error; only the class differs. Left unchanged and not asserted.

## Not covered, and why

- Screens and components (`FloorScreen`, `OrderLifecycleScreen`, the WMS/WES dashboards, `ContextReportScreen`, the 17 `*.config.tsx` report configs, `ContextsScreen`, `RemoteBoundary`, `RouterLink`): rendering and layout around data from the BFF, covered by the Testing Library + MSW example tests; the logic worth a property is already in the pure functions above, and snapshotting DOM from random data is not useful.
- `remotes-manifest.json` content (ports, labels) and `remoteComponents.ts`: static data; `src/remotes-manifest.test.tsx` pins manifest/`remoteComponents` parity.
- `vite.config.ts` federation wiring and `main.tsx` boot order: only observable in a browser (`verify:routes`, `verify:dashboards`).
- `formatInstant` and the other formatters live in `@warehouse/ui-kit` and carry their properties there.

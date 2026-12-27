---
id: testing
title: Testing
sidebar_label: Testing
---

# Testing

The console has no domain model, database or message broker, so its test
pyramid is short: fast unit and component tests under Vitest (with property-based
and mutation layers, see `PBT.md` and `MUTATION.md`), four layers aimed at what an
APP owes its users and its producers (accessibility, consumer contract, route and
navigation smoke, the built bundle), two Playwright smoke scripts run by hand
against a dev server, and static gates (oxlint, `tsc`, the agent-guide and repo
lints) in CI. There are no integration or BDD suites in this repo: the console
owns no state, and every service it reads is exercised in its own repo.

| Layer | Tooling | How to run | Runs in CI? |
|---|---|---|---|
| Unit + component | Vitest 5, jsdom, Testing Library, msw | `make test` / `npm test` | yes (`test`) |
| Property and model-based | fast-check, `*.prop.test.ts(x)` (`PBT.md`) | `npm run test:prop` (also inside `npm test`) | yes (`prop-fuzz`, 2000 cases per property); `fuzz-nightly.yml` daily |
| Mutation | StrykerJS + `@stryker-mutator/vitest-runner` (`stryker.config.json`, `MUTATION.md`) | `make mutation` / `npm run test:mutation` | weekly (`mutation-weekly.yml`, fails below `thresholds.break` 92) |
| Type check | `tsc -b --noEmit` | `make typecheck` / `npm run typecheck` | yes (`typecheck`) |
| Lint | oxlint (`.oxlintrc.json`) | `make lint` / `npm run lint` | yes (`lint`) |
| Production build | `tsc -b && vite build` | `make build` / `npm run build` | yes (`build`) |
| Accessibility | axe-core over every route, state and shell component (`*.a11y.test.tsx`) | `npm run test:a11y` | yes (`test`) |
| Consumer contract | the console's REST reads, fixtures and types against the producers' pinned OpenAPI specs (`src/contract/`, `contracts/`) | `npm run test:contract` | yes (`test`) |
| Pinned contracts | each pinned spec equals the producer's `develop` (`scripts/harness/pinned_contract_gate.py`) | `python3 scripts/harness/pinned_contract_gate.py` (needs `gh`) | yes (`pinned-contracts`) |
| Route and nav smoke | every nav item, route and remote renders a page (`nav.smoke.test.tsx`) | `npm run test:smoke` | yes (`test`) |
| Built bundle | chunk budgets, one copy of React, federation singletons, nothing dev-only (`scripts/check-dist.mjs`) | `npm run build && npm run check:dist` | yes (`build`) |
| Route smoke | Playwright (`scripts/verify-all-routes.cjs`) | `npm run verify:routes` | advisory (`verify-routes.yml`: weekly, dispatch, PRs touching routing; not a required check) |
| Dashboard degradation | Playwright (`scripts/verify-dashboards.cjs`) | `npm run verify:dashboards` | no |
| Agent-guide / repo config lints | Python stdlib (`scripts/harness/`) | `make guide-lint`, `make harness-test`, `python3 scripts/harness/repo_lint.py` | yes (`guide-lint`) |
| Docs site | Docusaurus | `npm ci`, `npm run typecheck`, `npm run build` in `docs/` | yes (`docs`) |

`make check` runs `lint typecheck test build` in that order; `make check-all`
is the same; `make check-fast` is `lint typecheck` (the agent Stop hook's
quick gate).

All the npm scripts need `@warehouse/ui-kit` checked out and **built** at
`../warehouse-ui-kit` (`package.json` depends on `file:../warehouse-ui-kit`),
which is also how CI lays out its workspace.

## Unit and component tests (Vitest)

`vitest.config.ts` merges the app's own `vite.config.ts` and adds:

- `environment: "jsdom"`, `globals: true`, `css: false`,
  `include: ["src/**/*.test.{ts,tsx}"]`, `setupFiles: ["./src/test/setup.ts"]`;
- `resolve.dedupe: ["react", "react-dom"]`, because the ui-kit sibling has its
  own installed React and its `useFetch` would otherwise run against a second
  React instance ("Invalid hook call");
- an alias mapping every `<name>_mfe/App` import to
  `src/test/remoteUnavailable.ts`, a stub that throws on evaluation. A
  test that renders `App` therefore sees every remote fail exactly the way an
  unreachable `remoteEntry.js` does, which is what `RemoteBoundary` must handle.

### Mocks

`src/test/mocks/server.ts` is one shared msw `setupServer()` with **no**
default handlers. `src/test/setup.ts` starts it with
`onUnhandledRequest: "error"`, resets handlers and unmounts (`cleanup()`)
after each test, and closes it at the end. A test registers the endpoints it
needs with `server.use(http.get(...))`; a screen that starts calling an
unstubbed endpoint fails the test instead of quietly rendering its error
state. Build URLs from the same constants the code uses
(`SERVICE_BASE_URL`, `BFF_BASE_URL`, `REPORTS_BASE_URL`) — under Vitest they
resolve to the developer-port fallbacks, since no `config.json` is loaded.

### What is covered (the first 13 files; the suite has grown, `npx vitest run` prints the totals)

| File | Tests | What it pins |
|---|---|---|
| `src/runtime-config.test.ts` | 15 | `validateRuntimeConfig` accepts http/https origins and rejects non-objects, missing/blank/non-string/relative origins, non-HTTP schemes, paths, credentials and queries; `loadRuntimeConfig` fetches with `no-store`, and never publishes a non-2xx or non-JSON response |
| `src/config.test.ts` | 5 | URL resolution under an `apiOrigin`, the production "missing origin" error, developer-port fallbacks |
| `src/remotes-manifest.test.tsx` | 39 | the remotes manifest (29 remotes, unique name/container/path/port/route, capacity vs planning distinct, `netfulfil_mfe` override), the derived `federationRemotes()` dev/build entry URLs, `REMOTE_COMPONENTS` parity, every manifest route rendering the "unavailable" card with its label, and verify:routes covering every `REPORT_ROUTES` slug plus an unknown slug |
| `scripts/verify-all-routes.test.cjs` (node --test) | 4 | the verify:routes list covers every manifest remote, the product-master packaging deep link, unique paths, and the 404 checks |
| `src/packaging.test.ts` | 4 | chart `image.repository` equals what `ci.yml` publishes, the Dockerfile's builder-base comment names the `FROM node:` image it uses, `.gitignore` lists `public/config.json`, `src/config.ts` no longer claims Kong lacks a reports route |
| `src/App.test.tsx` | 22 | the `/capacity/*`, `/product-master/*`, `/network-inventory/*`, `/inbound-receiving/*` routes render the "unavailable" card when the remote is down, keep "Contexts" active, and do not capture look-alike prefixes |
| `src/shell/RouterLink.test.tsx` | 5 | client-side navigation for nav items and launch tiles, the skip link, external URLs left to the browser |
| `src/features/floor/FloorScreen.test.tsx` | 8 | per-path facts, no-signal vs zero, severity ordering, collapsed evidence, backend-flag alarms, retry, last-good data kept on a failed refresh |
| `src/features/contexts/ContextsScreen.test.tsx` | 4 | the Capacity Planning, Product Master, Network Inventory and Inbound Receiving tiles |
| `src/features/order-lifecycle/toTimelineSteps.test.ts` | 9 | unavailable vs pending stages, every task of a type, sealed vs labeled, line collapsing, cancelled orders |
| `src/features/context-reports/ContextReportScreen.test.tsx` | 4 | loading, populated + freshness badge, whole-request error, freshness-only failure |
| `src/features/context-reports/facilityLayout.config.test.tsx` | 4 | loading, populated, error, empty table |
| `src/features/context-reports/fulfillmentExecution.config.test.tsx` | 4 | loading, populated, error, empty table |
| `src/features/context-reports/networkFulfillment.config.test.tsx` | 5 | calls `/reports/acknowledgement` + `/freshness` with a window longer than a day, loading, every `acknowledgementRowDTO` field rendered, error, empty table |

Not covered by unit tests: `WmsDashboardScreen`, `WesDashboardScreen`,
`ReportDashboard`, `OrderLifecycleScreen` (only its mapping function),
`NotFoundScreen`, `RemoteBoundary` in isolation, and six of the nine
context-report configs. The `App.test.tsx` "remote down" stderr output
(`Error: remote unavailable (unit test stub)` … "React will try to recreate
this component tree … RemoteErrorBoundary") is expected noise from the stub,
not a failure.

Run one file or watch mode:

```bash
npx vitest run src/features/floor/FloorScreen.test.tsx
npm run test:watch
```

## Model-based tests

`PBT.md` classifies every module, following the fleet rule
`.claude/rules/fleet/property-and-fuzz-testing.md`; its section "Model-based
coverage" names the stateful (class A) modules and their model-based tests:
`useFetchAllPages.model.prop.test.ts`, `OrderLifecycleScreen.model.prop.test.tsx`,
`RemoteBoundary.model.prop.test.tsx` and `ExceptionRow.model.prop.test.tsx` run
random command sequences against an independent model and check every result and
invariant. StrykerJS (`MUTATION.md`) measures how many small bugs these and the
example tests catch.

## Accessibility (axe)

`src/test/a11y.ts` runs axe-core (the same configuration as `warehouse-ui-kit`'s) with `color-contrast` and
`region` off: jsdom has no layout, so contrast is pinned on the design tokens in the kit and "everything in a
landmark" is asserted directly (`src/test/pageStructure.ts`: exactly one `main`, at least one heading; axe reports
`landmark-one-main` and `page-has-heading-one` as "needs review" in jsdom, so it cannot decide them).

- `src/pages.a11y.test.tsx` renders the real `App` at every route (the five nav destinations, all 21
  `/reports/<slug>`, `/no-such-screen`, three remotes while down) in each state the screen has, and runs axe on the
  whole document, page-level rules included. States are served by `src/test/states.ts`: `loading` (the request never
  settles), `error` (503 from every backend), `empty` (a well-formed answer with nothing in it) and `data`. The
  Order Lifecycle page is also driven through a search (loading, found, not found).
- `src/components.a11y.test.tsx` covers the shell's own components in every state: `ExceptionRow` (closed, open, no
  evidence), `PathCard` (alarmed, no signal), `LiveIndicator` (updating, fresh, stale), `RouterLink`, `NotFoundScreen`
  and `RemoteBoundary` (skeleton, remote down).
- Each file starts with known-bad fragments the oracle must report, so a passing run cannot mean "axe saw nothing".
- axe takes 0.2 to 1 s a case, so the file raises its timeout to 30 s and runs one axe call per test (a timed-out
  run would otherwise bleed into the next case).

## Consumer contract (pinned producer specs)

The console reads REST from 17 producers. Their OpenAPI files are pinned, byte for byte, under `contracts/<repo>/`
and registered in `contracts/pinned.json` (19 files: the reports spec of each of the 16 contexts that serve a report,
the main spec of `fulfillment-execution` and `facility-layout` for the two Contexts badges, and `warehouse-ops-agent`
for the BFF). CI job `pinned-contracts` fails when
a pin differs from the producer's `develop` (exit 2, a producer that could not be read, is not a pass). Refresh a pin
by copying the producer's file over it (`git show origin/develop:apis/<file>.yaml`), never by editing it, then fix what
`src/contract/` reports.

`src/contract/readers.contract.test.ts` (R1, R4), `reports.contract.test.tsx` (R3) and the guard in `src/test/setup.ts` (R2):

| | What it checks | What it catches |
|---|---|---|
| R1 | every URL the console calls (48: 21 reports, 21 freshness reads, 2 Contexts badges, 4 BFF reads) is a `GET` with a JSON 200 in the pinned spec; every query parameter it sends is declared, every required one is sent | a producer renaming or dropping a route or a window parameter |
| R2 | after every test, each 200 JSON body msw served for a console read is validated against the spec's response schema (`src/test/contract/fixtureGuard.ts`); a test that serves an invalid body on purpose says so with `invalidOnPurpose(reason)` and the guard then insists it is invalid | fixtures that drifted from the producer (three did, see below) |
| R3 | the producer's own example, and the same with every array emptied, renders on the screen that reads it: title, no error card, nothing logged | a producer change that stays spec-legal but that a renderer cannot take |
| R4 | the TypeScript response types (read with the compiler, `src/test/contract/tsShapes.ts`) against the response schema: no field the producer does not declare, no kind or enum mismatch, no field typed as always present or never null that the spec lets be absent or null | a field renamed or retyped upstream |

R4's known disagreements are in `src/contract/knownDisagreements.ts`, compared in both directions, so a new one fails
and a fixed one has to be deleted. Today there is one: `inventory-storage`'s `FlowAccuracyRow` lists no `required`
fields, while the console types all twelve as present.

**What cannot be held.** `warehouse-ops-agent` types all three BFF reads the console makes (`/daily-brief`,
`/console/orders/{id}/lifecycle`, `/console/reports/{wms,wes}`) as `GenericJSON`, a schema with no properties. For
those the contract fixes the path, the method and the window parameters; the response shape stays hand-written in
`src/test/fixtures.ts`, checked only by the console's own types. A ratchet test fails the day the producer publishes a
schema, so that comparison gets added then. The two tiny shapes `QueueDepth` and `Site` are compared; the `Site`
fixture lacked the required `siteRole`, and two report fixtures lacked mandatory producer fields. They are completed
from the spec (`specComplete`, `src/test/contract/complete.ts`) rather than copied into each test.

## Route and navigation smoke

`src/nav.smoke.test.tsx` reads the primary nav from the rendered shell and clicks every item: the URL changes with no
document load, the destination names itself with its level-one heading, has one `main` and is marked
`aria-current`. It also checks that every launchpad link on `/contexts` points at a route the console owns and renders
every manifest remote route (the unavailable card) and every report route.

## Console errors fail the new layers

`src/test/strictConsole.ts` (loaded by `src/test/setup.ts`) spies on `console.error` for the files named
`*.a11y.test.tsx`, `*.smoke.test.tsx` and `*.contract.test.ts(x)` and fails the test if anything was logged: a React
`act` or key warning, a swallowed render error. The older suites predate the rule and keep their behaviour. A test that
expects an error says which (`allowConsoleError(/remote unavailable \(unit test stub\)/)`); an excuse that matched
nothing is itself a failure. Unhandled promise rejections need no hook: vitest already fails the run on one.

## Built bundle

`scripts/check-dist.mjs` runs after `npm run build` (CI job `build`, `npm run check:dist`) and reads `dist/`:
`index.html` names an entry script and stylesheet that exist, and `remoteEntry*.js` is there; chunk sizes (raw and gzip) stay
inside `scripts/dist-budget.json` (named chunks, a default for the rest, the whole JS, the CSS); `react`, `react-dom`,
`react-dom/client` and `react-router-dom` are each defined in exactly one chunk (two copies of React give "Invalid hook
call"); the federation shared map declares `react`, `react-dom`, `react-router-dom` and `@warehouse/ui-kit` singletons
and the host keeps `shareStrategy: loaded-first`; no devDependency other than the build tools and no test stub string is
bundled; no source map ships. `node scripts/check-dist.mjs --report` prints the size table to pick a budget. A budget is
the measurement plus about 20%; raising one is a decision for review, not a way to get CI green.

## Mutation check of the new layers

Each layer was shown to fail on a deliberate break (the break is reverted; `PBT.md` and `MUTATION.md` cover the older
layers). A test that cannot fail proves nothing.

| Layer | Break | Failed |
|---|---|---|
| a11y | `LiveIndicator`'s button loses its text | `button-name` on `/` (empty, data) and the component case |
| a11y | `ExceptionRow` renders a `div` inside the `ul` | `list` on `/` (data) and both component cases |
| a11y | the Not-found link loses its text | `link-name` on the not-found page and component |
| smoke | a nav item points at a path no route owns | top-nav case |
| smoke | a screen calls `console.error` while it renders | both not-found route cases |
| smoke | the WMS and WES dashboards lose their `h1` | top-nav case and both dashboard routes |
| contract R1 | the report window parameter `from` is renamed `start` | all 21 report reads |
| contract R2 | a report fixture drops a required field | that report's example test |
| contract R3 | a renderer reads `rows` where the producer sends `days` | `product-master` example and empty cases |
| contract R4 | a DTO number becomes a string / a DTO reads a field the producer does not declare | R4 case (one message each) |
| contract pins | the pinned spec renames a required field / a pin no longer names its producer | R4, R2 and R3 cases / the pins case |
| flaky fix | `useFetchAllPages` reads `items: null` as an empty list | `refuses items null instead of reading it as a count` (the event-based wait still sees it) |
| dist | App chunk budget lowered; a second copy of `react`; `msw` imported by app code; `react-router-dom` not a singleton; `shareStrategy` back to `version-first`; the unit-test remote stub bundled | one named problem each |

## Timing-sensitive tests

Running `npx vitest run` ten times on a loaded machine (10 cores, load average over 200 from other jobs, which is
what a CI `consumers` job next to other work looks like) failed in 6 of 10 runs, always on the same families:

| Test | Failed | Root cause |
|---|---|---|
| `ContextsScreen.sites.test.tsx` "counts the sites on every page, following nextCursor to the last page" | 5/10 | `waitFor(() => getByRole("link", { name: /Facility/ }))`: the accessible name of all 60 launchpad links is computed on every poll and every DOM mutation (30 to 370 CPU ms a call); starved of CPU, the polling alone outlasted the 5 s test budget |
| same file, "singularises a one-site page" | 3/10 | same |
| `remotes-manifest.test.tsx` "/order-management is a shell route that falls back to the unavailable card when the remote is down" (and `App.test.tsx` "/capacity ...") | 2/10 + 1/10 | `findByText` gives up after Testing Library's default 1 s, a ceiling unrelated to the test's 5 s: a slow render of the whole app failed with "Unable to find" while the card was on its way |
| report config tests (`taskInterleaving`, `networkInventoryRebalanceRuns`, `networkInventoryStateDwell`, `inboundReceiving`) | 1/10 each | each waited for the screen TITLE (on screen from the first render, so the wait returned at once) and then read data synchronously, behind a cold `getByRole("columnheader")` (about 230 CPU ms) |

The fixes wait for the right thing and spend less CPU; none retries. Tiles are found by title
(`getByText(...).closest("a")`); header cells by `getByText(name, { selector: "th" })`; a report test waits for its
`Loading…` card to leave (`reportSettled`, `src/test/reportScreen.ts`) and for the freshness badge with `findByText`;
the three "refuses a malformed page" cases wait for msw's `response:mocked` event instead of sleeping 50 ms;
`src/test/setup.ts` sets `asyncUtilTimeout` to 4 s (below the 5 s test budget, so a real miss still reports "Unable to
find"; a wait returns as soon as its condition holds, so passing tests pay nothing); the `timeout: 15_000` band-aid on
`ContextsScreen.test.tsx` is gone because its cause is.

After the fixes, ten full runs (611 tests) with twelve busy loops on top of the same external load were all green;
CPU per test fell from 1281 ms to 137 ms for the sites case and from 545 ms to 77 ms for the launchpad tile cases. The
heaviest remaining tests are the report config renders (350 to 540 CPU ms, first render of tables and charts), which
leaves about a 9x slowdown before the 5 s budget.

## Playwright smoke scripts (manual)

Both scripts drive headless Chromium against `http://localhost:5173`, so start
`npm run dev` first (with a `public/config.json`, see
[Getting started](../overview/getting-started.md#runtime-configuration-configjson)).
Both exit `1` on any collected error.

- **`npm run verify:routes`** visits `/`, `/order-lifecycle`, `/contexts`,
  `/wms-dashboard`, `/wes-dashboard`, the remote routes `/order-management`,
  `/inventory`, `/planning`, `/fulfillment`, `/workforce`, `/facility`,
  `/process-path`, `/labor`, `/network-fulfillment`, `/capacity`,
  `/product-master`, `/network-inventory`, `/inbound-receiving`, every
  `/reports/<slug>` in `REPORT_ROUTES` (each must show its own report
  heading), the six `/reports/workforce-scheduling*` screens (each shows its
  heading and asks for a site), `/reports/no-such-context` and `/no-such-screen` (both must show
  "Page not found"). On each it asserts the expected text, that the nav still
  renders, and records page errors and failed requests. It then clicks the
  Contexts nav link and fails on a full document navigation. It needs every
  listed remote's dev server and the APIs (including each `<context>-reports`
  reader) at `apiOrigin`, unless `VERIFY_STUB_API=1`: then the browser answers
  every `apiOrigin` call with a 503 and no backend (or Kong CORS) is needed;
  the `verify-routes` workflow runs it that way against every remote's
  `develop` (list from `src/remotes-manifest.json`). Any route showing the
  remote error card ("This module is unavailable right now") fails.
  `scripts/verify-all-routes.test.cjs` fails when a manifest remote is
  missing from the list; `src/remotes-manifest.test.tsx` covers the
  `REPORT_ROUTES` and `SCHEDULING_REPORT_ROUTES` slugs.
- **`npm run verify:dashboards`** needs only the shell's dev server: it
  intercepts `**/console/reports/wms*` and `**/console/reports/wes*` and
  checks three states — all sections available (charts draw real geometry),
  one section `available: false` (only that card degrades), and a refused
  connection (one dashboard-level error). Screenshots go to `SHOT_DIR`
  (default `/tmp/warehouse-console-dashboards`).

## CI (`.github/workflows/ci.yml`)

Triggers: push and pull request on `develop` and `main`. The Node jobs check
out this repo and `IQVO/warehouse-ui-kit@develop` side by side, build the
ui-kit, then `npm ci` here.

| Job | Runs | When |
|---|---|---|
| `lint` | `npm run lint` | every push/PR |
| `guide-lint` | `guide_lint.py`, `repo_lint.py`, `test_hook.py`, `test_repo_lint.py` | every push/PR |
| `pinned-contracts` | `pinned_contract_gate.py` (every pin equals the producer's `develop`) and its own tests | every push/PR |
| `test` | `npm test` (includes the accessibility, contract and smoke layers) | every push/PR |
| `prop-fuzz` | `npm run test:prop` with `FC_RUNS=2000` | every push/PR |
| `typecheck` | `npm run typecheck` | every push/PR |
| `build` | `npm run build`, then `npm run check:dist` | every push/PR |
| `docs` | in `docs/`: `npm ci`, `npm run typecheck`, `npm run build` (Node 20) | every push/PR |
| `trivy-fs-scan` | Trivy filesystem scan, fails on fixable CRITICAL/HIGH | every push/PR |
| `helm-lint` | `ct lint --charts charts/warehouse-console` | PRs into `main` only |
| `trivy-scan` | builds the image (not pushed), SARIF upload, fails on fixable CRITICAL/HIGH | PRs into `main` only |
| `docker-publish` | builds, pushes, cosign-signs and SBOM-attests `ghcr.io/iqvo/warehouse-console` | push to `main` only |
| `release` | tags the image and git with the next `vX.Y.Z`, packages and pushes the Helm chart to `oci://ghcr.io/iqvo`, creates the GitHub release | push to `main` only, after `docker-publish` |

So on a PR into `develop`, `helm-lint`, `trivy-scan`, `docker-publish` and
`release` show as skipped by design.

Other workflows: `codeql.yml` (push/PR on `main` and `develop`),
`scorecard.yml` (push to `develop` and a schedule), `docs.yml` (builds the
site on every pull request touching `docs/**` or the workflow, build only;
on push to `main` touching `docs/**` it also uploads the Pages artifact and
deploys; the PR build runs in its own `docs-pr-<ref>` concurrency group, never
the `pages` one, under the check name `docs-site-build`), and
`ai-review.yml` (PRs into `develop` touching `internal/domain/**`,
`internal/application/**`, `apis/**` or `charts/**`; only `charts/` exists in
this repo, and it is a no-op without the `ANTHROPIC_API_KEY` secret).

## Agent harness (`scripts/harness/`)

| Script | Purpose |
|---|---|
| `guide_lint.py` | checks `.claude/skills/*/SKILL.md` frontmatter, `.claude/rules` `paths:`, that backticked paths, `make` targets and ADR numbers cited by CLAUDE.md / `.claude/**` exist, and the always-loaded context budget |
| `repo_lint.py` | configuration sensors R1–R7: workflow paths and `needs:`, Dependabot directories (no npm entry for the `file:../warehouse-ui-kit` tree), stale owners, template placeholders, Dependabot coverage, workflow script paths |
| `hook.py` / `test_hook.py` | the runtime-agnostic agent pre/post/stop hook and its unit tests |
| `test_repo_lint.py` | unit tests for `repo_lint.py` |
| `fleet_drift.py` | fails when `.claude/rules/fleet/*.md` differ from the canonical copy in IQVO/warehouse-docs (not wired into `ci.yml`) |
| `red_issue.py` | turns a failing scheduled sensor into an issue (not wired into `ci.yml`) |

When you move or rename a docs page, grep `.claude/` for its path first:
`guide-lint` fails the PR if a guide still cites the old path.

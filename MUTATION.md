# Mutation testing

> Fleet standard, section 4 (wave 2). Tool: StrykerJS with `@stryker-mutator/vitest-runner`, config in
> `stryker.config.json`. It measures whether the tests in `PBT.md` and the example tests would notice a bug: each
> mutant is a small change to `src/` (a flipped condition, an emptied string, `>` for `>=`), and a mutant that no
> test fails on "survived".

## How to run

```bash
npm run test:mutation          # incremental run against reports/stryker-incremental.json (what the PR job does)
npx stryker run --force        # every mutant again (what the weekly job does)
npx stryker run --mutate src/lib/useFetchAllPages.ts --incrementalFile reports/probe.json   # one file, own baseline
```

The HTML report lands in `reports/mutation/mutation.html` (the JSON next to it); `reports/` and `.stryker-tmp/`
are gitignored. A full run takes about 8 minutes on a laptop with 4 workers and about 18 minutes on a GitHub runner
(the first PR run, cold cache: 803 mutants, 148 of them static and ignored, same 92.82); the incremental run only
retests mutants in changed code or covered by changed tests.

`@warehouse/ui-kit` is a `file:../warehouse-ui-kit` dependency: run it from a checkout that has the kit built next
to it, exactly like `npm test`.

## What is mutated, and what is not

Mutated: every `src/**/*.ts` that is not a test, test support (`src/test/**`), a `.d.ts` or a `types.ts`, plus the
components that hold client state or shell logic: `src/App.tsx` (nav), `src/shell/RemoteBoundary.tsx`,
`src/features/order-lifecycle/OrderLifecycleScreen.tsx`, `src/features/floor/ExceptionRow.tsx` (the class A
modules of `PBT.md`).

Not mutated: `src/main.tsx` (boot order, browser-only) and the presentational `.tsx` (the 17 report
`*.config.tsx`, `ReportDashboard`, `ContextReportScreen`, `ContextReportRouteScreen`, `ContextsScreen`,
`FloorScreen`, `PathCard`, `LiveIndicator`, `RouterLink`, `NotFoundScreen`, the dashboard screens). A first full
run that included them measured 36.9% over 2442 mutants in 21 minutes: most mutants there are inline style objects
and copy, and no unit test reads CSS. That is a real gap, not an equivalence: the formatting inside the report
configs' `renderBody` (numbers, rates, dashes) is pinned only by the per-config example tests where they exist
(`*.config.test.tsx`), not measured here. Moving that formatting into `.ts` helpers would bring it under the gate.

Also not mutated: `src/contract/**` (the contract layer's known-disagreements data) and `src/test/**`. The
accessibility, contract and smoke test files (`*.a11y.test.*`, `*.smoke.test.*`, `*.contract.test.*`) are excluded
from Stryker's own vitest runs (`vitest.config.ts`, keyed on `STRYKER_MUTATOR_WORKER`): they judge the rendered
screens rather than the logic this score is taken on, and each of their ~300 cases renders the whole app, which
would multiply the time of every surviving mutant under `App.tsx`. `scripts/check-dist.mjs` is plain Node run on the
built output, not under `src/`; its bite was shown by hand (testing.md, "Built bundle").

Static mutants (module-level constants evaluated once at import, e.g. the `NAV` table, `REMOTE_COMPONENTS`,
`MAX_PAGES`) are ignored (`ignoreStatic`).

`ignoreStatic` only drops static mutants that NO test covers. The route and endpoint tables (`REPORT_ROUTES`,
config.ts's API path / dev port maps) are static AND covered, so StrykerJS ran them and every mutant survived: a
statically imported module is built before the mutant is switched on (weekly full run 2026-12-19: 52 of 98
survivors, score 86.80 under `break` 92). `src/static-tables.test.ts` re-imports those modules fresh
(`vi.resetModules()` + dynamic import) and asserts the tables against their oracle (`/api/<context repo name>`,
env.sh ports, route slug = the config's `contextId`): config.ts and registry.ts 100% (147/147), projected full
score 93.7. Do the same for any new module-level table.

## CI

| Where | What | Gate |
|---|---|---|
| `ci.yml` job `mutation`, every pull request | `npx stryker run --incremental`, restoring `reports/stryker-incremental.json` from this branch's cache, else develop's; uploads the HTML report | score below `thresholds.break` fails; 30-minute timeout |
| `mutation-weekly.yml`, Sundays 05:00 UTC and on demand | `npx stryker run --force` on develop, saves the result under the develop cache key | `thresholds.break`; a scheduled failure opens the `harness:red` issue |

No sharding: a cold full run took 17.5 minutes on one runner, inside the 30-minute budget. Shard (matrix over
`mutate` globs, one incremental cache per shard, a job summing the shard JSON reports) once it nears 25.

## Score

thresholds: high 90, low 75, **break 92** (the measured score, floored; never lower it).

Measured on 2026-12-19 (`npx stryker run --force`): 655 mutants tested, 607 killed, 1 timeout, 46 survived, 1 without
coverage: **92.82**.

| File | Score | Killed | Survived | No coverage |
|---|---|---|---|---|
| `src/config.ts`, `src/runtime-config.ts`, `src/remotes-manifest.ts` | 100 | 147 | 0 | 0 |
| `src/features/order-lifecycle/toTimelineSteps.ts` | 100 | 241 | 0 | 0 |
| `src/features/context-reports/reportWindow.ts` | 100 | 14 | 0 | 0 |
| `src/features/floor/ExceptionRow.tsx` | 100 | 18 | 0 | 0 |
| `src/shell/remoteComponents.ts`, `src/shell/useDocumentTitle.ts` | 100 | 11 | 0 | 0 |
| `src/lib/useFetchAllPages.ts` | 96.04 | 96 (+1 timeout) | 4 | 0 |
| `src/App.tsx` | 94.59 | 35 | 2 | 0 |
| `src/shell/RemoteBoundary.tsx` | 56.25 | 9 | 6 | 1 |
| `src/features/order-lifecycle/OrderLifecycleScreen.tsx` | 51.43 | 36 | 34 | 0 |

History: 36.9 with every `.tsx` mutated; 92.06 with the scope above and the first round of tests; 92.82 after the
second round (exact rejection messages in `runtime-config.test.ts`, page-shape/abort/lifecycle cases in
`useFetchAllPages.test.ts`, `toTimelineSteps.details.test.ts`, `App.nav.test.tsx`, `useDocumentTitle.test.ts`,
`remoteComponents.test.ts`, and the model-test strengthening listed in `PBT.md`).

## Pitfall that would hide every property test (fixed before the first run)

`@fast-check/vitest` names a `test.prop` "`<label> (with seed=<seed>)`". With a random seed the name differs between
Stryker's dry run and each mutant run, Stryker's per-test filter then matches nothing, and every `test.prop` is
silently skipped for every mutant. `src/test/fc.ts` fixes the seed (`STRYKER_SEED`) whenever
`STRYKER_MUTATOR_WORKER` is set (Stryker sets it in its workers), which keeps the names stable and the run
deterministic. Verified in the report: the property tests appear as killers (e.g. `toTimelineSteps.prop` "never
throws..." kills 77 mutants). The model-based tests use plain `it` + `fc.assert`, so their names never carry a
seed. Any new property must take its parameters from `fcParams()`.

## Surviving mutants

1. **Inline style literals** (presentation, not behaviour): 34 in `OrderLifecycleScreen.tsx` (every `style={{...}}`
   object and value, lines 34-111) and 5 in `RemoteBoundary.tsx` (the skeleton's and the error text's styles,
   lines 39-42, 67). No unit test asserts CSS; the screens are checked visually by `verify:routes`. Not killed on
   purpose: asserting inline style values would pin layout, not behaviour.
2. **Equivalent mutants**:
   - `src/lib/useFetchAllPages.ts:68` `if (!url) return;` -> `if (false)`: `run` is only ever called by the effect
     after its own `if (!url) return`, so the guard is unreachable with a null url.
   - `src/lib/useFetchAllPages.ts:78` `controller.signal.aborted || id !== requestId.current` -> either operand
     alone / `&&`: every place that bumps `requestId` also aborts the previous controller (a new `run`, the `!url`
     branch), and an abort only happens there or on unmount, so the two operands are always equal for a walk
     that is still mounted.
   - `src/lib/useFetchAllPages.ts:99` deps `[]` -> `["Stryker was here"]`: a constant deps array, the effect still
     runs once.
   - `src/shell/RemoteBoundary.tsx:57` initial state `{ error: null }` -> `{}`: `this.state.error` is then
     `undefined`, read only as falsy.
   - `src/App.tsx:45` `item.href === "/"` -> `false` / `""`: the Floor item then goes through `isUnder(path, "/")`,
     which is `path === "/" || path.startsWith("//")`; a path starting with `//` is not a route the router serves.
3. **No coverage**: `src/shell/RemoteBoundary.tsx:69`, the production-build branch (`"."` instead of the error
   message): vitest always runs with `import.meta.env.DEV` true.

A surviving mutant is either listed here with file:line, mutator and reason, or the test is strengthened. Never
delete defensive code to raise the score, and never lower `thresholds.break`.

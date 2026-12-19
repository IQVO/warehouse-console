/**
 * Shared knobs for the fast-check property tests (`*.prop.test.ts(x)`).
 *
 * `FC_RUNS` raises the number of generated cases without touching a test:
 * 200 by default (fast enough for `npm test` and the PR gate), 2000 in the
 * CI job `prop-fuzz`, 50000 in the nightly workflow. `FC_SEED` replays a
 * failure; fast-check prints the seed and the shrunk counterexample itself.
 */
export function fcRuns(fallback = 200): number {
  const raw = Number(process.env.FC_RUNS);
  return Number.isInteger(raw) && raw > 0 ? raw : fallback;
}

/**
 * Seed of every property under StrykerJS (`npm run test:mutation`; Stryker sets STRYKER_MUTATOR_WORKER in its
 * workers). `@fast-check/vitest` names a property test "<label> (with seed=<seed>)": with a random seed the name
 * differs between Stryker's dry run and each mutant run, Stryker's per-test filter then matches nothing and every
 * property is silently skipped, so the mutants it would kill survive. A fixed seed keeps the names stable.
 */
export const STRYKER_SEED = 20261219;

export function fcParams(): { numRuns: number; seed?: number } {
  const raw =
    process.env.FC_SEED !== undefined && process.env.FC_SEED !== ""
      ? process.env.FC_SEED
      : process.env.STRYKER_MUTATOR_WORKER === undefined
        ? undefined
        : String(STRYKER_SEED);
  const seed = Number(raw);
  return raw !== undefined && Number.isInteger(seed) ? { numRuns: fcRuns(), seed } : { numRuns: fcRuns() };
}

/** Per-test timeout: rendering/model-based properties scale with FC_RUNS. */
export const PROP_TIMEOUT_MS = 30 * 60 * 1000;

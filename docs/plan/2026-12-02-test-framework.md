# Add a test runner and the first tests

- **Status:** Shipped
- **Started:** 2026-12-02
- **Pull requests:** #11

## Purpose

Before this change the repository had no tests. The only automatic checks were the type check, the build and the lint, so a change that broke date or unit logic but still compiled reached production unnoticed. After it, `npm test` in `fitness-app/` runs a Vitest suite, every pull request runs that suite as a third check named "Tests", and the first tests pin the current behavior of the helpers that decide which calendar day a record belongs to and how weights and serving sizes convert.

## Context

- `fitness-app/package.json` had four scripts: `dev`, `build` (`tsc -b && vite build`), `lint` and `preview`. No test runner was installed and no `*.test.*` file existed.
- `.github/workflows/ci.yml` runs on every pull request into `main`, with two jobs: "Type check and build" and "Lint (no new errors)". Both use Node 20. `.github/workflows/deploy.yml` also uses Node 20.
- `fitness-app/tsconfig.app.json` type-checks everything under `src/` with only `vite/client` types. `fitness-app/tsconfig.node.json` type-checks the config files with Node types. `tsc -b` runs both.
- Records store local calendar days as `YYYY-MM-DD`. `fitness-app/src/utils/dateHelpers.ts` produces them (`localDateStr`, `today`, `daysAgo`, `getWeekDates`, and others). Using a UTC date instead has already caused wrong-day bugs (see "Conventions that cause bugs when missed" in `CLAUDE.md`).
- Weights are stored in pounds and converted at the screen edge by `fitness-app/src/utils/units.ts`.
- A Vitest "environment" decides what globals a test sees. The default, `node`, has no `window`, `localStorage` or IndexedDB.

## Plan

1. Install Vitest 4 as a dev dependency (`npm install -D vitest@^4.1.12`) and add `"test": "vitest run"` and `"test:watch": "vitest"` to `fitness-app/package.json`.
2. Add `fitness-app/vitest.config.ts`, separate from `vite.config.ts` so a test run does not load the PWA plugin. It includes `src/**/*.test.ts` and keeps the default `node` environment.
3. Add `fitness-app/vitest.global-setup.ts`, which sets `TZ=America/Los_Angeles` before Vitest starts any worker. List both config files in `fitness-app/tsconfig.node.json` so `tsc -b` type-checks them.
4. Write the first tests next to the code they test, importing `describe`, `it` and `expect` from `vitest`:
   - `src/utils/dateHelpers.test.ts`: a guard test that fails if the zone is not pinned, then local-midnight, year-end, 29 February, both daylight-saving changes, Monday week starts, durations and greetings.
   - `src/utils/units.test.ts`: pounds and kilograms both ways with their rounding, ounce and gram conversion, unit-name normalization, and the saved weight unit (with `localStorage` stubbed).
   - `src/utils/calorieAverage.test.ts`: the rolling windows, and whether today counts in a daily average.
   - `src/utils/macroTargetHistory.test.ts`: which macro targets and goal applied on a past date.
   - `src/utils/payloadHash.test.ts`: the hash that decides whether Drive sync and the backup folder skip an unchanged upload.
5. Add a third job, `test` named "Tests", to `.github/workflows/ci.yml`: Node 20, `npm ci`, `npm test`.
6. Update `CLAUDE.md` (commands, how tests are written and run, three checks) and `.claude/skills/ape-feature-work/SKILL.md` (run `npm test`, add a test when changing `src/utils/` logic).

Left out on purpose: component tests (they would need a DOM environment such as jsdom), IndexedDB tests (they would need `fake-indexeddb`), coverage reporting, and any change to non-test source files. `deploy.yml` does not run the tests: pull requests already do, and a deploy should not fail on a check the pull request passed.

## Validation

From `fitness-app/`:

- `npm ci`, then `npm test`: 5 files, 60 passed, 1 todo.
- `TZ=UTC npx vitest run` and `TZ=UTC npx vitest run --pool=threads`: the same result. This is what the pull request checks see.
- `npm run lint`: 0 errors and the same 20 warnings as `main`.
- `npm run build`: passes. Test files are type-checked by `tsc -b` and are not in the bundle (`grep -rl vitest dist` finds nothing).
- On the pull request: three checks run, including "Tests".

To check that the tests catch real bugs, not only that they pass: change one thing in a tested function and run `npm test`. It should fail. Examples: make `localDateStr` return `d.toISOString().split('T')[0]`, make `getWeekDates` start on Sunday, or change `h.date <= date` to `h.date < date` in `macroTargetHistory.ts`.

## Progress

- [x] (2026-12-02) Vitest 4.1.12 installed; `test` and `test:watch` scripts added. The lockfile gains 24 dev-only packages and changes no existing version.
- [x] (2026-12-02) `vitest.config.ts` and `vitest.global-setup.ts` added and type-checked through `tsconfig.node.json`.
- [x] (2026-12-02) Five test files written: 60 tests and 1 todo.
- [x] (2026-12-02) Mutation check: 41 deliberate breaks across the five files and the time-zone setting. The suite failed on 40; the one it missed cannot happen with real data (see Surprises).
- [x] (2026-12-02) "Tests" job added to `ci.yml`.
- [x] (2026-12-02) `CLAUDE.md` and the `ape-feature-work` skill updated.
- [x] (2026-12-02) "Tests" check green on pull request #11, alongside the build and the lint. The job ran on Node 20.20.2 and all five test files passed.

## Surprises and discoveries

- **Observed:** the comment above `getMacroTargetsForDate` and the code disagree about a date before the first tracked change. The comment says such a date gets the profile's current targets; the code returns the earliest tracked entry.
  **Evidence:** `fitness-app/src/utils/macroTargetHistory.ts`, line 9 (`: sorted[0]`) against lines 12 to 15. The test file records this as an `it.todo` instead of pinning either answer, because which one is intended is the maintainer's call.
- **Observed:** the `?? 'lbs'` fallback in `getWeightUnit` only runs when saved settings contain `"weightUnit": null`. `getDashboardConfig` merges saved settings over defaults that already set `weightUnit: 'lbs'`, so in practice the fallback never runs and no test can tell it apart from `?? 'kg'`.
  **Evidence:** `fitness-app/src/utils/dashboardConfig.ts`, the `DEFAULTS` object and `getDashboardConfig`. The mutation check changed the fallback to `'kg'` and all tests still passed.
- **Observed:** setting the zone through `test.env` in `vitest.config.ts` does not reach tests under `--pool=threads`. Setting `process.env.TZ` in a global setup file does, under both pools.
  **Evidence:** with the shell at `TZ=UTC`, `env` only: forks 60 passed, threads 12 failed. Global setup only: forks and threads 60 passed.
- **Observed:** the latest Vitest, 5.1.2, requires Node `^22.12.0 || ^24.0.0 || >=26.0.0`. Both workflows run Node 20.
  **Evidence:** the `engines` field of `vitest@5.1.2` on the npm registry. Vitest 4.1.12 declares `^20.0.0 || ^22.0.0 || >=24.0.0`.

## Decision log

- **Decision:** Vitest 4, not Vitest 5.
  **Why:** the workflows run Node 20, which Vitest 5 does not support. Vitest 4 supports Node 20 and the Vite 8 already installed.
  **Ruled out:** Vitest 5 with the workflows moved to Node 22 or later. Choosing the Node version is a separate change; once it lands, Vitest can move to 5.
  **Date, who:** 2026-12-02, Claude, for the maintainer to confirm in review.
- **Decision:** the suite always runs in `America/Los_Angeles`.
  **Why:** a bug that uses the UTC day instead of the local day cannot fail a test in UTC, and the pull request checks run in UTC. Los Angeles is behind UTC, so its evenings fall on the next UTC day, and it has daylight saving. A guard test fails if the zone is not in force, so a broken setting cannot pass silently.
  **Ruled out:** the machine's own zone (results would differ between machines and CI would catch nothing); running every test in several zones (more setup than the first tests need).
  **Date, who:** 2026-12-02, Claude, for the maintainer to confirm in review.
- **Decision:** Vitest's `node` environment, with browser globals stubbed per test.
  **Why:** the first targets are plain functions. `units.ts` reads `localStorage` and `payloadHash.ts` reads `crypto.subtle`, and `vi.stubGlobal` covers both.
  **Ruled out:** jsdom or happy-dom (an extra dependency that nothing needs yet), `fake-indexeddb` (no IndexedDB code is under test yet).
  **Date, who:** 2026-12-02, Claude, for the maintainer to confirm in review.
- **Decision:** test files sit next to their source as `<name>.test.ts` and import from `vitest` explicitly.
  **Why:** the test is found where the code is, and explicit imports need no global type setup in `tsconfig.app.json`.
  **Ruled out:** a separate `tests/` folder; Vitest's `globals: true` option.
  **Date, who:** 2026-12-02, Claude, for the maintainer to confirm in review.
- **Decision:** tests pin current behavior, including behavior that may be a bug.
  **Why:** a first suite has to pass on `main`. Where the intended behavior is unclear, an `it.todo` records the question instead.
  **Ruled out:** fixing suspected bugs in the same pull request, which would mix a behavior change into a tooling change.
  **Date, who:** 2026-12-02, Claude, for the maintainer to confirm in review.

## Outcome

`npm test` runs 60 tests over five helper modules in `fitness-app/src/utils/`, in a fixed time zone, and every pull request runs them as the "Tests" check. Open items: the maintainer to decide what `getMacroTargetsForDate` should return before the first tracked change (the `it.todo`), Vitest 5 once the workflows move past Node 20, and tests for IndexedDB code and components when a change needs them.

# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

APE (Aesthetic Physique Enthusiast) is a local-first fitness tracker PWA: workouts, nutrition, progress photos, and bring-your-own-key AI features. There is no APE backend. The app is a browser-only React SPA whose data lives in IndexedDB and localStorage, with optional sync to the user's own Google Drive.

- `fitness-app/` is the app (React 19, TypeScript 6, Vite 8, Tailwind 3, react-router 7, `idb`).
- `landing.html` and `images/` at the repo root are the marketing page.
- `FITNESS_APP_BRIEF.md` is the original build brief from when the app was called "FitOS". It is history, not a current spec. The old name survives in the `fitos-` storage prefix and the `fitos-db` database name.

## Commands

Run everything from `fitness-app/`.

```bash
npm ci             # install; needed after the lockfile changes
npm run dev        # Vite dev server
npm run build      # tsc -b && vite build (the build is the type check)
npm run lint       # eslint .
npx eslint src/path/to/File.tsx   # lint only the files you touched
npm test           # run the tests once (vitest run)
npm run test:watch # rerun the tests on every save
npx vitest run src/utils/units.test.ts   # run one test file
npm run preview    # serve the production build
```

- Tests use Vitest. A test file sits next to the code it tests as `<name>.test.ts`, and imports `describe`, `it` and `expect` from `vitest` explicitly. Tests run in Node with no DOM, `localStorage` or IndexedDB, so they cover plain logic in `src/utils/`; stub a browser global with `vi.stubGlobal` when a function reads one. So far only a few helpers there are covered. Verify everything else with lint, build, and exercising the change in a browser.
- The suite always runs in `America/Los_Angeles`, set in `fitness-app/vitest.config.ts`. A date bug that uses the UTC day instead of the local day can only fail a test in a zone that is not UTC, and the pull request checks run in UTC. Write expected dates for that zone, and freeze the clock with `vi.useFakeTimers()` and `vi.setSystemTime()`.
- `npm run lint` passes only because the errors that already existed are recorded in `fitness-app/eslint-suppressions.json` (all React-hooks v7 rules such as `set-state-in-effect`, `static-components`, and `purity`, plus `react-refresh`). A new error fails. When you fix a recorded error, run `npx eslint . --prune-suppressions` and commit the smaller file, or lint fails with "suppressions left that do not occur anymore". Never use `--suppress-all` or `--suppress-rule` to hide a new error.
- Every pull request into `main` runs `.github/workflows/ci.yml`: the build, the lint and the tests above, as three separate checks.
- Offline and install behavior only exists in the production build, so check PWA changes with `npm run build && npm run preview`, not the dev server. Test offline at `/app.html`: the service worker does not save `index.html` (see Deployment).

## Deployment

Every push to `main` is a production release: `.github/workflows/deploy.yml` builds and publishes to GitHub Pages at apenth.com.

The build writes the app page twice, as `index.html` and `app.html` (the `appHtml` plugin in `vite.config.ts`). The workflow then replaces `index.html` with the root `landing.html`. So the app is served at `/` in development and at `/app.html` in production, and the app uses `HashRouter` so its routes work at either path.

The service worker saves `app.html` for offline use and leaves `index.html` out, because on the live site that file is the landing page; saved under the app's revision, an old landing page would keep being served. The PWA `start_url` and the Workbox `navigateFallback` both point at `app.html`, and the fallback only applies to `/app.html`, so the landing page always loads from the network. `app.html` has to exist before the service worker is generated, which is why the build makes it and the workflow only checks for it; a copy made after the build is never saved for offline use.

The build also puts a Content Security Policy in the app page, as a `<meta>` tag right after the charset tag (the `contentSecurityPolicy` plugin in `vite.config.ts`; the policy itself is `src/utils/contentSecurityPolicy.ts`). It lists the only places the page may load scripts, styles and images from and the only servers it may talk to. The dev server does not get it, because hot reload runs inline scripts.

`landing.html` has no policy of its own and shares the app's origin, so any script on it could read the app's storage. Never add an outside script to it.

## Architecture

### Component tree and state

There is no state library. `App.tsx` wires it together:

`GoogleAuthProvider` → `useProfile()` → with no active profile, `ProfileSelector` (rendered outside any router) → otherwise `HashRouter` → `LocalBackupProvider` → `Layout` → page.

Pages receive the active `profile` and `onUpdateProfile` as props. A typical change runs page or component → hook in `src/hooks` → `src/db/*` or `src/utils/*` → storage, so trace the whole path instead of patching the visible component.

The bottom-nav labels differ from the route names: Home `/dashboard`, Train `/workout`, Eat `/nutrition`, Track `/progress`, More `/settings`. Commit messages and bug reports use the labels.

### Persistence has two tiers

1. **IndexedDB `fitos-db`** (`src/db/index.ts`): `workoutSessions`, `foodEntries`, `measurements`, `progressPhotos`, `checkIns`, `steps`, `water`, `programs`. Records carry `profileId` and are read through `by-profile` and `by-profile-date` indexes. `programs` is the exception: it is shared across profiles, holds both programs and standalone workouts (split on `kind`, see `utils/workoutLibrary.ts`), and its built-in entries are seeded from `src/data/programs/*.json`.
2. **localStorage**: the profile list itself (`fitos-profiles`, including macro targets and their history), the active profile, settings, and per-profile collections keyed `fitos-<collection>-<profileId>` (food history, saved meals, recipes, food notes, meal plans). Several modules under `src/db/` are localStorage-backed despite the directory name.

The key prefix is meaningful:

- `fitos-*` is user data and settings. Sync and backup sweep up every `fitos-*` key that is not on the `SKIP_SYNC` list in `utils/googleDrive.ts`, and `clearAllData` deletes them all.
- `ape-*` is device-local bookkeeping (sync hash, Drive version, backup hash). It is kept outside the `fitos-` prefix on purpose so it is never synced or backed up. The same goes for the separate IndexedDB databases `ape-sync` (`utils/syncState.ts`: the sync merge state and the sync bin) and `ape-keys` (`utils/apiKeyManager.ts`: the locked AI API key).

Pick the prefix deliberately when adding a key, and add device-only or sensitive `fitos-*` keys to the skip lists on both the gather and restore sides.

### Saves signal sync through a window event

Write functions in `src/db/*` dispatch a `window` event named `ape-data-saved`. `GoogleAuthContext` listens and uploads to Drive a few seconds later, `LocalBackupContext` writes the backup folder, and `Dashboard` refreshes. A new write path that does not dispatch the event only reaches Drive on the two-minute timer or when the app is hidden.

### Two kinds of profile

- A profile with `googleEmail` belongs to a Google account and syncs to Drive.
- A profile without it is local-only. `LocalBackupProvider` backs it up to a user-chosen folder (File System Access API) or a downloaded JSON file.

`createProfile` refuses a sixth profile.

### Drive sync

`contexts/GoogleAuthContext.tsx` holds the policy and `utils/googleDrive.ts` holds the Drive calls and serializers.

- Uploads are whole-payload. `gatherAllData` serializes the account's profiles, `hashPayload` fingerprints the result, and an unchanged payload is not uploaded. The file is `ape-sync-data.json` in Drive's `appDataFolder`. Each upload also carries `lineage`, the Drive versions it descends from.
- Before uploading, a device compares Drive's `modifiedTime` with the version it last saw. If another device uploaded since, it loads that copy first: immediately at launch, or after the user taps the "behind" banner mid-session. Loading ends in `window.location.reload()`.
- Loading merges item by item (`utils/syncMerge.ts`, written by `applySyncItems`) against the last copy this device and Drive agreed on. What only the other device changed is taken, including deletes; what only this device changed is kept; when both changed an item this device's version wins and the other goes to the 30-day sync bin (Settings → Google Account). Deletes travel only when Drive's `lineage` includes that agreed copy, and a large batch waits for the user (`held`, which also pauses uploads). Entries of an unlisted profile are never touched. `docs/plan/2026-12-02-sync-merge.md` has the rules and reasons.
- `restoreAllData` (dated snapshots and backup files) only adds or overwrites entries and never deletes them; the rules are in the comment above that function.
- A Google access token lasts an hour and can only be renewed from a popup during a user tap. That constraint is the reason for the `waiting` and `pending` statuses and the tap-to-reconnect code. Once the token lapses, changes wait on the device (`waiting`, no banner) until the last backup is 6 hours old (`utils/syncSchedule.ts`); then the status is `pending`, the banner shows, and the next tap reconnects. Sync Now and the banner reconnect at once. `docs/plan/2026-12-02-drive-reconnect-6h.md` has the reasons.
- The first upload each day also files a dated snapshot. Thirty are kept, without photos.

There are three serialized formats, each with a marker and a version: `_apeSync` (Drive), `_apeBackup` (backup files), and `_apeCoachShare` (coach mode). The first two share `gatherProfilesData`; backups are read by `restoreAllData`, and the Drive file by the merge (or `restoreAllData` for dated snapshots). `importData` in `utils/exportImport.ts` also still reads version 1 backups.

### Coach mode

A client shares a Drive folder (`APE Coach Share/Coach - <email>/`) containing `ape-coach-share.json`. The coach reads it and writes `pendingChanges` (macro targets, programs, notes); the client app accepts or rejects them. The logic is in `hooks/useCoach.ts`. Each coach gets a separate folder so one coach can never see another's data, and coaches sign in with the broader `drive` scope.

### AI and external services

- Every AI request goes through `callAI` in `utils/aiAdapter.ts`, as a direct browser-to-provider `fetch`. The provider is inferred from the key prefix by `detectProvider` (Anthropic, OpenAI, OpenRouter, Gemini), and model IDs are hardcoded in `MODELS`.
- The key is kept only on the device, one per Google account, in the IndexedDB database `ape-keys`. It is locked with a non-extractable WebCrypto key (`utils/deviceKeyLock.ts`), so the app can use the lock but no script can export it, and the unlocked key exists only in a module variable in `utils/apiKeyManager.ts`. AI features still need a Google sign-in. Sync, backups and coach shares never include it; signing out keeps it locked on the device; removing it in Settings or clearing all data erases it.
- Until December 2026 an encrypted copy was stored through a Cloudflare Worker, locked with a key derived from the account's email, so the Worker's operator could have unlocked it. Those copies were moved onto devices and deleted, and the app no longer contacts that Worker. `loadApiKey` still locks a plain-text key left in localStorage by very old versions into `ape-keys`, then erases it. Do not store keys on a server again. `docs/plan/2026-12-04-device-only-ai-keys.md` has the reasons.
- USDA food search goes through a Worker proxy (`utils/usda.ts`), and Open Food Facts is called directly.
- Coach invitations go through another Worker (`utils/coachInvites.ts`), which keeps the coach's name and both email addresses until 30 days after the latest invitation or answer for that address.
- `PRIVACY.md`, `fitness-app/src/pages/Privacy.tsx` and `landing.html` describe both Workers. Update them when either Worker changes what it receives or keeps.
- The Worker source is not in this repo. It lives in the gitignored `cloudflare (donotupload to github)/` folder.

## Conventions that cause bugs when missed

- **Dates are local calendar days.** Logged records store `YYYY-MM-DD` strings in the user's local time. Use `today()` and `localDateStr()` from `utils/dateHelpers.ts`. `new Date().toISOString().split('T')[0]` is a UTC date, so it can be a day off from the user's calendar, and it has already caused wrong-day bugs. Many call sites still use it; do not copy them. Weeks start on Monday.
- **Weights are stored in pounds.** Convert at the UI edge with `utils/units.ts` or `useWeightUnit`.
- **Colors come from the theme.** Tailwind colors such as `bg-surface` and `text-text-primary` map to CSS variables that `data-theme` on `<html>` switches (`utils/themes.ts`, `src/index.css`). There are eight themes, including light ones, so use the semantic classes instead of hex values.
- **TypeScript settings.** `verbatimModuleSyntax` requires `import type` for types, and `erasableSyntaxOnly` rules out enums and constructor parameter properties. A leading underscore marks a deliberately unused binding.
- **Editing a program must not rewrite history.** `saveProgram` and `deleteProgram` call `freezeSessionHistory` first so past sessions keep their exercise names; keep that order.
- **The live app blocks servers the security policy does not list.** A new outside service, script or image host must be added to `src/utils/contentSecurityPolicy.ts`. Without that it works in `npm run dev` but fails on the live site. `contentSecurityPolicy.test.ts` fails when the code uses an https address the policy does not allow, but it cannot see addresses a library calls on its own, such as Google's sign-in script. Check with `npm run build && npm run preview`. Never add `'unsafe-inline'` or `'unsafe-eval'` to `script-src`.
- **Commit messages** use a `fix:`, `feat:`, or `refactor:` prefix followed by the user-visible behavior in plain words. The body says what the user saw and what changed.

## Data safety

User data here is irreplaceable and there is no server copy to fall back on. Two project skills in `.claude/skills/` hold the working rules. Claude Code loads them on its own; use them when the work matches.

- `ape-feature-work` for any change under `fitness-app/src`.
- `ape-data-safety`, with its `references/data-map.md`, before touching profiles, IndexedDB, localStorage keys, backup or import, Drive sync, coach sharing, delete flows, or API-key handling.

The rules that matter most:

- A new persisted field or store needs a decision for every lifecycle path: types, CRUD, profile filtering, backup export and import, Drive gather and restore, coach share, clear-profile, and clear-all.
- IndexedDB upgrades are additive and guarded by existence checks. Bump the version in `openDB` and never drop a store or field without a migration the user approved.
- Old backups and sync payloads must stay readable. Tolerate missing fields, and bump a format version only when its meaning changes.
- API keys, OAuth tokens, and device state never go into sync, backups, coach shares, logs, or commits.
- Test with at least two profiles; profile-owned records are always filtered by `profileId`.
- `MF exports/` (gitignored) contains real personal exports. Never read it into fixtures or reproduce its contents.
- Stop and ask before a destructive migration, a lossy conflict policy, a change to the privacy model, or a compatibility break.

## Exec plans

A large change gets a written plan in `docs/plan/`, kept current while the work happens and shipped in the same pull request. `docs/plan/README.md` has the rules and `docs/plan/TEMPLATE.md` the skeleton.

- Write one when a change spans more than one session or pull request, changes stored data or a serialized format, or restructures how something works. A fix that fits in one commit does not need one.
- Before changing an area, look in `docs/plan/` for a plan that covers it. Past plans hold the reasons and the options that were ruled out.
- Update Progress, Surprises and discoveries, and the Decision log as you work, in the same commits as the code.

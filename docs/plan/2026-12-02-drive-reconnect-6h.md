# Reconnect to Google Drive at most every 6 hours

- **Status:** Shipped
- **Started:** 2026-12-02
- **Pull requests:** #7

## Purpose

A user signed in with Google saw Google's sign-in window flash open and shut on most saves, roughly once for every hour of use. After this change the window appears at most about once every 6 hours: on the first tap once the last Drive backup is 6 hours old, or whenever the user taps Sync Now or the sync banner. In between, changes stay saved on the device and reach Drive later.

## Context

- `fitness-app/src/utils/googleAuth.ts` gets Google access tokens through Google Identity Services (GIS), Google's browser sign-in library. A token lasts one hour. GIS has no silent background renewal: every new token comes from `requestAccessToken`, which opens a popup, and browsers only allow popups during a user tap (Chrome's "transient activation", about 5 seconds after a tap). When access was already granted the popup closes on its own. That brief open-and-close is the flash.
- `fitness-app/src/contexts/GoogleAuthContext.tsx` holds the sync policy. `pushToCloud` uploads the whole payload when it changed. Without a token it sets the status to `pending`. Before this change, two tap handlers then called `tryAutoReconnect` (which calls `silentRefresh`, the popup): the `ape-data-saved` listener on the tap that saved an entry, and a document click listener on the next tap while `pending`. In practice every save more than an hour after the last reconnect flashed the popup.
- `fitness-app/src/components/layout/SyncBanner.tsx` shows a warning banner for `pending`, `error` and `behind`. `fitness-app/src/pages/Settings.tsx` shows the sync status, the last sync time and Sync Now.
- `fitos-last-synced` (localStorage, device-only, skipped by sync) holds the time of the last upload or load from Drive. It is written by `markSynced`.

Constraints:

- APE has no backend that touches user data. Holding a Google refresh token on a server (a Cloudflare Worker) would make renewal fully silent, and the maintainer ruled that out on 2026-10-20: Drive backup belongs to the user's own sign-in.
- A long-lived refresh token in the browser would need Google's OAuth client secret shipped in public code, which breaks Google's OAuth policy and risks the client being suspended.

## Plan

1. Add `fitness-app/src/utils/syncSchedule.ts` with `RECONNECT_AFTER_MS` (6 hours), `nextReconnectAt(lastSynced)` and `backupOverdue(lastSynced)`. An unreadable `fitos-last-synced`, or one in the future, counts as overdue, so a backup can't be put off forever by a clock change.
2. In `GoogleAuthContext.tsx`, add a `waiting` status: changes are held, the token has lapsed, and the backup isn't overdue. `pushToCloud` (and the `TOKEN_EXPIRED` path) sets `waiting` or `pending` through `waitingStatus()`.
3. Gate both automatic reconnects on `backupOverdue`: the save listener reconnects only when overdue, and the click listener now also runs during `waiting` but acts only once the backup is overdue at the moment of the tap. That way the first tap after the 6 hours pass reconnects without waiting for the 2-minute timer to notice.
4. Re-check the status when the app becomes visible again (the visibility listener used to act only on hide), so a wait that turned overdue in the background shows the banner straight away.
5. Leave Sync Now, the banner tap, and every other user-started Drive action (`requireAccessToken`) reconnecting immediately.
6. Settings: show `waiting` as "Backs up after <time>" with a neutral cloud icon, and rewrite the explanation under Sync Now. The banner stays hidden for `waiting`.
7. Update the Drive sync section of `CLAUDE.md`.

Left out: any change to how a loaded Drive copy merges with local data (see Data safety), and any change to coach-mode tokens (`ensureCoachToken`), which only run from coach actions.

## Data safety

- **What is stored or changed:** nothing new is stored and no format changes. `fitos-last-synced` is read in more places; `waiting` is in-memory UI state only.
- **Lifecycle paths:** unchanged. Gather, restore, backup, coach share, clear-profile and clear-all are not touched.
- **Existing data:** unaffected. Devices pick up the schedule on their next launch.
- **What gets riskier:** changes now sit only on the device for longer: until the first tap 6 hours after the last backup. An entry logged late in the evening can reach Drive the next morning. The device copy is still there (APE asks for persistent storage), but if the browser's site data is cleared before the next backup, those hours are lost.
- **Two devices:** when a device loads Drive's copy (`restoreAllData` with `account`), logged entries are only added or overwritten by id, so nothing logged on either device is lost. But the per-profile localStorage collections (food library, saved meals, recipes, food notes, meal plans) and settings are replaced wholesale by Drive's copy. So if both devices change those within the same wait, the device that loads second loses its own edits to them. This already happened before within the one-hour token window; the longer wait makes it more likely for someone who uses APE on two devices the same day.
- **Undo:** revert the pull request. No data migration is involved, so nothing is lost by reverting.

## Validation

From `fitness-app/`: `npm run build` and `npm run lint` pass (lint: 0 errors).

Headless Chrome against `npm run dev`, with a fake GIS (a token request counts as a popup only within 5 seconds of a real tap; otherwise it is blocked, as Chrome would) and a fake Drive, synthetic profile only:

- Last backup 2 hours ago, token lapsed: no banner. Saving water on Home and tapping elsewhere opens no popup and uploads nothing. Settings reads "Backs up after <time>". Sync Now opens one popup and uploads.
- Last backup 7 hours ago: the banner shows after launch, and the first tap opens one popup and uploads. `fitos-last-synced` moves to now, the banner goes, and a later save uploads with no popup.
- Last backup 12 seconds short of 6 hours: a tap opens nothing. A tap after the 6 hours pass opens one popup and uploads, before the 2-minute timer runs.
- Token still open: a save uploads within seconds with no popup.
- Overdue, and the first tap is a save: one popup, and the entry is in Drive's copy.

The same script run against the previous `GoogleAuthContext.tsx` fails the 2-hour case (one popup and an upload on the save), so it does detect the old flash.

On a phone: sign in, log something, and wait over an hour with the app closed. Reopen it and log: no Google window. Settings shows "Backs up after …". Tap Sync Now: the window flashes once and the status reads Synced.

## Progress

- [x] (2026-12-02) `utils/syncSchedule.ts`, `waiting` status, gated reconnects, visibility re-check
- [x] (2026-12-02) Settings label and explanation, `CLAUDE.md`
- [x] (2026-12-02) Build, lint, headless checks (21 pass; the old code fails the 2-hour case)
- [x] (2026-12-02) Maintainer decision on the two-device question below (fix it separately), merged as #7
- [ ] Check on the maintainer's phone after release

## Surprises and discoveries

- **Observed:** headless Playwright reports `navigator.userActivation.isActive` as true while the page loads, so a fake GIS that trusted it counted two popups at launch. Those came from `loadApiKey` asking for a token while the page loaded (`apiKeyManager.ts` `resolveAuth` → `silentRefresh`). A real browser blocks that request because no tap happened.
  **Evidence:** call stacks logged by the fake GIS at about 300–500 ms after load, before any click. The harness now tracks trusted taps instead.
- **Observed:** `restoreAllData` replaces the per-profile localStorage collections wholesale rather than merging them, which is what makes the longer wait riskier for two-device use (see Data safety).
  **Evidence:** `fitness-app/src/utils/googleDrive.ts`, `restoreItem` and the `profileExtras` loop in `restoreAllData`.

## Decision log

- **Decision:** wait until the last backup is 6 hours old, then reconnect on the next tap. Sync Now and the banner stay immediate.
  **Why:** the maintainer chose 6 hours: about one or two flashes a day instead of one per hour of use.
  **Ruled out:** a server-held refresh token (maintainer ruled it out 2026-10-20, privacy model); a refresh token in the browser (needs the client secret in public code); GIS `prompt: 'none'` (Google's docs describe no popup-free token request, and community reports say it still opens one); reconnecting only at app launch (a session left open all day would never back up).
  **Date, who:** 2026-12-02, maintainer.
- **Decision:** measure the 6 hours from the last successful backup (`fitos-last-synced`), not from the last popup.
  **Why:** it already exists, is device-only, and is what Settings shows as "Last".
  **Ruled out:** a new timestamp key, which would need its own lifecycle decisions for no visible difference.
  **Date, who:** 2026-12-02, Claude.
- **Decision:** ship the 6-hour wait as is and fix the two-device loss separately.
  **Why:** the loss predates this change, and the fix (an item-by-item merge) is a larger change of its own.
  **Follow-up:** `docs/plan/2026-12-02-sync-merge.md`.
  **Date, who:** 2026-12-02, maintainer.

## Outcome

Shipped in #7 on 2026-12-02. Google's window now appears at most about once every 6 hours of use instead of on most saves, and Sync Now and the banner still back up at once. The phone check after release is still open. The two-device overwrite described under Data safety was not changed here; `docs/plan/2026-12-02-sync-merge.md` replaces the load with an item-by-item merge.

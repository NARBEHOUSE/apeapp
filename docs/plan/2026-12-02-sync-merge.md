# Merge Drive's copy item by item instead of overwriting

- **Status:** Shipped; follow-up in review
- **Started:** 2026-12-02
- **Pull requests:** #8, and a follow-up for the own-upload fix below

## Purpose

Someone who uses APE on two devices (say a phone and a computer) could lose work when one device loaded the other's upload. Deletes came back, edits to older entries were undone, and food-library, saved-meal, recipe, meal-plan, food-note and settings changes were overwritten. After this change a device that loads Drive's copy merges it one item at a time:

- what only the other device changed is taken;
- what only this device changed is kept;
- when both changed the same item, this device's version is kept and the other goes to a 30-day "sync bin" the user can restore from in Settings.

Deletes travel between devices. A large batch of deletes asks the user first.

## Context

- `fitness-app/src/contexts/GoogleAuthContext.tsx` holds the sync policy. `pushToCloud` uploads the whole payload (`gatherAllData`) to `ape-sync-data.json` in Drive's `appDataFolder` when its hash changed. Before uploading, it compares Drive's `modifiedTime` with the version this device last saw (`ape-drive-version`). If another device uploaded since, this device loads that copy first (`loadFromDrive`): at launch automatically, mid-session after a tap on the "behind" banner.
- Before this change `loadFromDrive` called `restoreAllData` in `fitness-app/src/utils/googleDrive.ts`. That function only adds or overwrites logged records (it never deletes) and replaces the per-profile localStorage collections and the settings wholesale. So:
  - a delete made on one device came back once the other device uploaded;
  - an edit made here to an older entry was overwritten by the other device's unedited copy;
  - collection and settings edits made here were replaced.
- A Google access token lasts an hour, and since PR #7 changes can wait on a device for up to 6 hours (`docs/plan/2026-12-02-drive-reconnect-6h.md`). The longer wait made these losses more likely for two-device users.
- Terms used below:
  - **item**: one profile, one setting, one entry in a collection (food-library food, saved meal, recipe, meal plan, food note), or one logged record (workout, food entry, measurement, photo, check-in, steps, water, custom program).
  - **base**: the fingerprints of every item in the last copy this device and Drive agreed on.
  - **lineage**: the list of Drive versions an upload descends from.

Constraints:

- No server may hold or relay user data (maintainer, 2026-10-20 and 2026-12-02). Everything happens on the devices and in the user's own Drive.
- Drive files written by older APE versions, and devices still running them, must keep working.
- Stop-and-ask rule: deleting user data on sync is a conflict policy. The maintainer approved this one on 2026-12-02 (deletes travel, with a prompt for big batches and a 30-day bin).

## Plan

1. `fitness-app/src/utils/syncMerge.ts` (new, pure). Cuts a payload into items. Fingerprints each with a key-sorted JSON plus a 53-bit hash. `chooseBase` picks which remembered copy to compare against. `mergeSync` applies the rules:
   - changed only there: take theirs, including deletes, when allowed;
   - changed only here: keep;
   - changed on both: keep this device's version and bin the other. An edit beats a delete. Two devices using the same food-library food only combine the use count and last-used time.
   - With no base (first sign-in, or the first load after updating), Drive's version wins where both have an item, nothing is deleted, and profiles follow the old keep/skip rules.
   - Entries of a profile that isn't listed after the merge are left untouched, so deleting a profile on one device never deletes its entries on another.
2. `fitness-app/src/utils/syncState.ts` (new). A device-only IndexedDB database, `ape-sync`, outside `fitos-db`. It holds:
   - the merge state: the `confirmed` base, the `pending` base for this device's own latest upload, and the `seen` version with its lineage;
   - removals held for the user;
   - the sync bin (30 days, at most 1000 entries).
3. `googleDrive.ts`:
   - `isSyncedSettingKey` (the existing skip rules, hoisted so gather and merge share them);
   - `applySyncItems`, which writes a merge result: the profile list, settings, collections rewritten in stored order, and records put or deleted one by one;
   - `restoreAllData` loses its unused `account` mode.
4. `GoogleAuthContext.tsx`:
   - Uploads add a `lineage` field (up to 500 earlier versions) and record the upload as `pending`. A pending upload that Drive still holds at the next upload becomes `confirmed`.
   - `loadFromDrive` merges instead of restoring. Deletes are applied only when the base is in Drive's lineage. More than 25 deletes, or at least 5 that are over a tenth of one kind of item, are held instead. While removals are held, uploads pause.
   - After a load, the device notes whether it now matches Drive, so it doesn't upload the same copy back.
   - Sign-out forgets the merge state.
   - New context values: `heldRemovals`, `resolveHeldRemovals`, `listSyncBin`, `restoreFromSyncBin`.
5. `fitness-app/src/components/layout/SyncBanner.tsx`: a "Your other device removed N …" banner with Keep them / Remove them. The "behind" text now says changes here are kept (it used to claim "Nothing on this device is lost", which was untrue).
6. `fitness-app/src/pages/Settings.tsx`: the `held` status label, and a "Removed or replaced by sync" list with Restore.
7. `fitness-app/src/utils/exportImport.ts`: `clearAllData` deletes the `ape-sync` database.

Left out:

- Per-device copies in Drive (each device writes its own file and every device merges all of them). It would make simultaneous saves impossible to lose, but it changes the Drive layout and is a much larger change. See the Decision log.
- Field-level merging inside one record (two devices editing different sets of the same workout still keep this device's whole version and bin the other).
- Coach mode, backup files and dated snapshots: unchanged.

## Data safety

- **What is stored or changed:**
  - The Drive sync file gains an optional top-level `lineage: string[]` (Drive `modifiedTime` values, newest first, at most 500). It is not part of the hash that decides whether to upload. Format version stays 2: older APE ignores unknown fields.
  - New device-only IndexedDB database `ape-sync`, version 1. Store `kv` holds `state` (`{account, confirmed, pending, seen}`; a base is `{version, prints: {itemKey: fingerprint}}`) and `held` (`{account, at, items: [{key, value}]}`). Store `bin` (keyPath `id`, index `by-at`) holds `{id, account, at, reason: 'removed' | 'replaced', key, value}`.
- **Lifecycle paths:**
  - Types: local to the two new modules.
  - Profile filtering: items carry their profile id, and entries of profiles not listed after a merge are skipped.
  - Backup export and import: unchanged. `ape-sync` is never gathered.
  - Drive gather: unchanged apart from `lineage` on upload.
  - Drive restore: replaced by the merge for the sync file. Snapshots still use `fillMissingOnly`.
  - Coach share: unchanged.
  - Clear-profile: unchanged locally. Its deletes now travel to other devices (and prompt there if large).
  - Clear-all: deletes `ape-sync`.
  - Sign-out: clears `state` and `held`. The bin stays, since its contents are this account's data that is still on the device anyway, and it expires after 30 days.
- **Existing data:** a device updating to this version has no base. Its first load uses the old rules (Drive wins, nothing deleted), except that collections are now merged per entry instead of replaced wholesale, so this device's own library foods, meals and notes are kept. Drive files without `lineage` (from older APE) never cause deletes.
- **What a user could lose:**
  - When both devices change the same item, this device's version wins and the other is in the bin for 30 days.
  - A delete made on one device removes the item on the other device (into its bin). More than 25 at once, or a large share of one kind, asks first.
- **Undo:** revert the pull request. Older code ignores `lineage` and the `ape-sync` database, so nothing breaks. The bin then becomes unreachable until clear-all; nothing else is lost.

## Validation

From `fitness-app/`: `npm run build` passes. `npm run lint` shows 0 errors (20 warnings, all from before).

A direct check of `syncMerge.ts` under Node (`node --experimental-strip-types`): 37 cases pass. These include a control case showing that, without the lineage guard, a near-simultaneous save would have deleted the overwritten device's new entry.

Headless Chrome against `npm run dev`, with two devices (A and B) and a third (C) on one fake Drive, an open fake Google token, and synthetic profiles only. 40 checks pass:

- Levelling both devices onto an old-format Drive file uploads nothing. No Google token appears in an uploaded file.
- **S1, a delete travels:** A deletes an entry. B loses it, nothing else changes, and B's bin holds it. When B uploads later, it doesn't come back on A.
- **S2, edits kept:** A edits an older entry and a food-library serving, then loads B's newer upload from the banner. A keeps both edits and gets B's new entry, and then so does B.
- **S3, near-simultaneous saves:** A uploads over B's upload without seeing it. When B loads A's upload, B keeps its own new entry and gets A's, and Drive ends up with both.
- **S4, old-format upload:** a Drive file without `lineage` that lacks an entry doesn't remove it, and its edits are taken.
- **S5, deleting a profile:** profile 2 deleted on A is unlisted on B, while its entries and saved meals stay in B's storage.
- **S6, mass delete:** 30 deletes from A make B ask first. B's uploads wait meanwhile. "Keep them" puts them back on Drive and on A. A second round with "Remove them" removes them and bins all 30.
- **Bin:** B's Settings list shows the removed entry, and Restore brings it back on B and on Drive.
- **First sync:** fresh device C keeps its own entry and library food, gets Drive's, and uploads its own.

On real devices: sign in on phone and computer. Delete an entry on the phone and wait for "Synced". Open the computer: the entry is gone, and Settings → Google Account → "Removed or replaced by sync" lists it with Restore.

## Progress

- [x] (2026-12-02) `syncMerge.ts`, `syncState.ts`, `applySyncItems`
- [x] (2026-12-02) Merge in `loadFromDrive`, lineage and pending on upload, held removals, sign-out and clear-all
- [x] (2026-12-02) Banner, Settings status and bin list
- [x] (2026-12-02) Build, lint, Node merge checks (37), two-device browser checks (40)
- [x] (2026-12-02) Merged as #8 and released
- [x] (2026-12-04) Follow-up: a device recognizes its own upload when Drive's reply was lost (see Surprises)
- [ ] Check on the maintainer's phone and computer after release

## Surprises and discoveries

- **Observed:** with the old code, both kinds of loss reproduced in a two-device run. A delete came back after the other device uploaded, and an edit to an older entry plus a food-library serving change were undone after tapping the "Newer changes" banner, whose text said "Nothing on this device is lost".
  **Evidence:** the same headless two-device setup run against the released sync code (PR #7), before this change.
- **Observed:** comparing against this device's own last upload is not safe on its own. If another device uploaded at almost the same moment without seeing it, that upload lacks this device's newest entries, and they would read as deleted.
  **Evidence:** the control case in the Node check. Uploads therefore carry `lineage`, and deletes only travel when the base is in it.
- **Observed:** after a load, a device used to compare its next upload against its own previous upload, not against what Drive now holds. A device keeping held items could then skip uploading them, and a device that already matched Drive could upload an identical copy back.
  **Evidence:** reasoning about `SYNC_HASH_KEY`; `noteDriveMatch` now sets or clears it after each load.

- **Observed:** after the release, the maintainer kept seeing a sync banner on one device with no other device in use. A device that loses Drive's reply to an upload (the app is closed or loses its connection mid-upload, which is easy on a phone right after logging something) never records the version it wrote. Its next check then takes its own upload for another device's: mid-session it shows "Newer changes from your other device", and at launch it downloads and merges its own upload and reloads. This predates the merge; the old restore had the same trigger.
  **Evidence:** a one-device headless run where the fake Drive stores an upload and drops the reply. On the released code (1d20aae) the next save showed the banner and did not upload, and reopening downloaded the device's own file. With the follow-up, 7 of 7 checks pass and the two-device run still passes 40 of 40.
  **Fix:** before each upload the device writes down the SHA-256 of the exact file content (`ownUpload` in the `ape-sync` state). `findSyncFile` also asks Drive for `sha256Checksum`. When Drive's file matches it, the device records the version a successful reply would have. Matching on content is safe whoever wrote the file. If Drive doesn't report a checksum, nothing changes.

## Decision log

- **Decision:** keep one Drive file and merge item by item against a remembered base, with a lineage guard, a prompt for large deletes and a 30-day bin.
  **Why:** fixes the losses users can hit today with a contained change to load and upload, and no change to the Drive layout. The maintainer chose this "simple fix".
  **Ruled out:**
  - Per-device copies in Drive. Safer against simultaneous saves, but a new Drive layout plus a migration; deferred.
  - A Worker or server that holds changes: ruled out by the privacy model.
  - Newest-timestamp-wins: most records have no reliable edit time, and device clocks differ.
  **Date, who:** 2026-12-02, maintainer.
- **Decision:** when both devices changed the same item, the loading device's version wins and the other goes to the bin.
  **Why:** simple and predictable, and nothing is lost for 30 days.
  **Ruled out:** asking for every conflict (too many prompts for small edits) and merging fields inside a record (unclear meaning for workouts and sets).
  **Date, who:** 2026-12-02, Claude.
- **Decision:** hold deletes above 25 items, or 5 or more that are over a tenth of one kind of item.
  **Why:** normal day-to-day deletes go through quietly. A cleared profile, a wiped list or a bug elsewhere asks first.
  **Date, who:** 2026-12-02, Claude.
- **Decision:** the sync bin survives sign-out and is deleted by clear-all.
  **Why:** signing out and back in is a common "fix sync" step and shouldn't throw away the safety net, and the binned data is already on the device.
  **Date, who:** 2026-12-02, Claude.

## Outcome

Shipped in #8 on 2026-12-02. Loading Drive's copy now merges item by item, deletes travel with a prompt for large batches, and the sync bin keeps what sync removed or replaced. The follow-up stops a device from taking its own upload for another device's after a lost reply. Still open: checking on the maintainer's phone and computer.

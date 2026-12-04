# AI keys stay on the device

- **Status:** Shipped
- **Started:** 2026-12-04
- **Pull requests:** #15, #16

## Purpose

A person's AI API key is kept only on the device where they add it, locked so that a copy of the site's storage does not reveal it, and NARBE LLC no longer holds anyone's key. Before this change an encrypted copy sat on NARBE's key server, locked with a key made from the account's email, so whoever ran the server could have unlocked every key, while the privacy policy said keys never left the device. Friends and community members use the app with keys that bill their own provider accounts, so holding those keys is a liability NARBE does not need.

## Context

- `fitness-app/src/utils/apiKeyManager.ts` holds the key. Every AI feature reads it with `getApiKey()`. Before this change `saveApiKey` encrypted the key with AES-GCM under a PBKDF2 key derived from the Google email, and stored the result through a Cloudflare Worker (`https://ape-app-apikeys.narbehousellc.workers.dev`, source in the gitignored `cloudflare (donotupload to github)/apikeys-worker/worker.js`). The Worker keeps `key:<email>` → `{ encrypted, salt, iv, provider }` in Cloudflare KV. Because the email is both the KV key and the password, anyone with access to the KV store could decrypt every key.
- To read the key without a Google popup on every load, the client trades a Google access token for a 7-day "session" token from the Worker and keeps it in localStorage (`ape-worker-session`). Anything that can read localStorage therefore had the session token and the email, which is all it takes to fetch and unlock the server copy. So the Worker gave no protection against the usual localStorage risks (a malicious script in the page, a bad browser extension, someone with the unlocked device) and added a second copy on a server.
- Very old versions kept the key in plain text in localStorage (`ape-user-api-key`, `fitos-claude-key`).
- `fitness-app/src/contexts/GoogleAuthContext.tsx` calls `loadApiKey(email, silentAccessToken)` when the signed-in user changes; the getter never opens a popup. If loading fails, Settings shows a Reconnect button that calls it again with an interactive sign-in.
- Constraints: Google tokens last an hour and can only be renewed from a popup during a tap; the maintainer does not want credentials held on a server; `PRIVACY.md`, `fitness-app/src/pages/Privacy.tsx` and `landing.html` must describe what the app does.

## Plan

1. `fitness-app/src/utils/deviceKeyLock.ts`: `lockKey` / `unlockKey`. The lock is an AES-GCM key generated with `extractable: false`, which IndexedDB can store as is: the app can use it, no script can export it. Tests in `deviceKeyLock.test.ts`.
2. `apiKeyManager.ts`: a device-only IndexedDB database `ape-keys` with one store `kv`: `key:<account>` (the locked key, provider, date) and `server:<account>` (what is left to do on the key server: absent = not checked, `drop` = delete the server copy without bringing it here, `done` = nothing left). `<account>` is the email, trimmed and lower-cased.
   - `loadApiKey`: device copy → unlock, no network. If the server state is not `done`, delete the server copy in the background. With no device copy: `done` → no key; `drop` → delete the server copy in the background, no key; absent → the one-time move.
   - The move: GET the server copy (or, on 404, take a plain-text legacy key), write the device copy first, erase the legacy keys, then DELETE the server copy and mark `done`. A failed DELETE leaves the state absent, so the next load retries it. A failed GET throws, so Settings offers Reconnect.
   - `saveApiKey(key, email)` and `deleteApiKey(email)` work on the device only. If the server has not been cleared yet they set `drop`, so an older server copy is deleted rather than brought back over the user's change.
   - `deleteKeyDatabase()` for clear-all.
3. `Settings.tsx`: new call signatures, a line under the key field ("Kept only on this device, locked, and never synced or backed up. Add it on each device you use."), and the Reconnect message now says the app couldn't reach the old key server to look for a saved key (it shows for people who never saved one too, so it must not claim a key is there).
4. `exportImport.ts` `clearAllData` deletes `ape-keys`.
5. Privacy texts, `CLAUDE.md` and the data map describe the new storage. The privacy texts also disclose the USDA relay and the coach-invite service, which the "no backend servers" sentences did not, and that Cloudflare may keep request records for a few days.

Left out: changing the Worker itself, wiping the keys still stored in its KV store, and removing the move code. Those come after people have moved their keys, in the order given in Outcome, and the Cloudflare part needs the maintainer's login.

## Data safety

- **What is stored or changed:** new IndexedDB database `ape-keys`, store `kv`, values `{ lock: CryptoKey, iv: Uint8Array, data: ArrayBuffer, provider, savedAt }` and `'drop' | 'done'` markers. The Worker copy is deleted after the move. `ape-worker-session` is dropped after the move.
- **Lifecycle paths:** types and CRUD in `apiKeyManager.ts`. Profile filtering: the key belongs to a Google account, as before, not to a profile. Backup export and import, Drive gather and restore, coach share: never included; they only read `fitos-db` and `fitos-*` keys. Clear-profile: untouched. Clear-all: deletes `ape-keys`. Sign-out: clears the key from memory and keeps the locked copy for the next sign-in to that account.
- **Existing data:** each account's server copy moves to the first device that opens the app signed in, and is deleted from the server. Other devices of the same account then find nothing on the server and the person adds their key there. Plain-text legacy keys move too and are erased.
- **Undo:** reverting this change makes devices look for keys on the Worker again, where moved keys are gone, so people re-enter their keys. Device copies in `ape-keys` would sit unused.

## Validation

- From `fitness-app/`: `npm run lint` (no new errors), `npm test` (includes `deviceKeyLock.test.ts`), `npm run build`.
- Headless browser run against `npm run dev`, with a fake key server holding copies in the old format (synthetic keys and emails), calling the real module and the real app:
  - move off the server: key loads, server copy deleted, device copy locked and not exportable, session dropped;
  - later loads with the key server unreachable: key loads, no request made;
  - no copy of the key in localStorage or readable in the device record;
  - sign-out and sign-in again: key back without network;
  - remove, save, legacy plain-text key, no key anywhere (checked once only);
  - key server down during the move (error, Reconnect works), DELETE failing after the move (next load finishes it);
  - key replaced or removed before the move: the old server copy is deleted and never restored;
  - another account on the same device gets nothing; clear-all deletes `ape-keys`;
  - full app, signed-in user whose key is on the server: the key moves by itself, Settings shows it with the new note, a reload makes no key-server request, and neither the Drive upload nor a backup file contains the key.
- By hand after release: open the app signed in on one device, check Settings → API Keys shows the key, use an AI feature; on a second device, paste the key once.

## Progress

- [x] (2026-12-04) Lock module and tests.
- [x] (2026-12-04) Device store, move, save, remove, clear-all.
- [x] (2026-12-04) Settings wording, privacy texts, `CLAUDE.md`, data map.
- [x] (2026-12-04) Lint, tests, build, headless run: all passed.
- [x] (2026-12-04) Privacy texts and the landing page also cover coach invitations, Cloudflare's request records and the coach Drive scope.
- [x] (2026-12-04) Maintainer reviewed and merged #15; it is live.
- [x] (2026-12-04) Cleanup step 1: the only key on the server was the maintainer's, and it moved to their phone. The KV store now holds no `key:` entries.
- [x] (2026-12-04) Cleanup step 2, in #16: the move, the Worker session code and the Reconnect message are removed. On load, devices delete the leftover session pass (`ape-worker-session`) and `server:` markers. A plain-text key from a very old version is still locked into `ape-keys`, without the network.
- [x] (2026-12-04) Cleanup step 3: once #16 was live, the `ape-app-apikeys` Worker and its KV namespace were deleted, with the maintainer's OK. The KV held only one sign-out counter, and no other Worker used it.

## Surprises and discoveries

- **Observed:** the server copy could be unlocked by whoever runs the Worker.
  **Evidence:** before this change, `deriveAesKey(userId, salt)` in `fitness-app/src/utils/apiKeyManager.ts` used the email as the PBKDF2 password, and `worker.js` stores the salt and IV next to the ciphertext under `key:${userId}`.
- **Observed:** the privacy texts said APE has no backend servers, but food search goes through NARBE's USDA relay.
  **Evidence:** `fitness-app/src/utils/usda.ts` line 1, `PROXY_URL`; `PRIVACY.md` "Overview" before this change.
- **Observed:** sign-out and "Delete all data" left the server copy in place; only removing the key in Settings deleted it.
  **Evidence:** before this change, `clearKeyFromMemory` said so in its comment, and `deleteApiKey` had one caller, `Settings.tsx`.
- **Observed:** the privacy texts did not mention the coach-invite service, which keeps the coach's name and both email addresses on Cloudflare until 30 days after the latest invitation to that address or answer from it.
  **Evidence:** `WORKER_URL` in `fitness-app/src/utils/coachInvites.ts`; the Worker (source in the gitignored Cloudflare folder) rewrites each invited address's list with a 30-day `expirationTtl` on every invitation and answer.
- **Observed:** `PRIVACY.md` listed only `drive.appdata` and `drive.file`, but coach mode asks for full `drive` access. The in-app policy already said so.
  **Evidence:** `COACH_SCOPES` in `fitness-app/src/utils/googleAuth.ts`.
- **Observed:** the USDA relay still allows only the old `https://narbehouse.github.io` origin, so browsers block every USDA food search and barcode lookup on apenth.com.
  **Evidence:** the relay answers with `Access-Control-Allow-Origin: https://narbehouse.github.io`, and a headless search on apenth.com fails with "Failed to fetch". Fixed in the Worker on 2026-12-04 with the maintainer's OK: it now allows apenth.com too, and a headless search from apenth.com works.

## Decision log

- **Decision:** keep keys only on each device, locked with a non-extractable browser key.
  **Why:** removes NARBE's copy and the liability with it, makes the privacy policy true, and is at least as strong on the device as the Worker setup was.
  **Ruled out:** keeping the server copy but storing the unlocking key in each person's Google Drive (more work, and a new device needs a Google connection before AI works); changing only the wording (the policy would have to say NARBE could read keys).
  **Date, who:** 2026-12-04, maintainer.
- **Decision:** signing out keeps the locked key on the device.
  **Why:** providers show a key only once; erasing it on sign-out would make people create new keys after an ordinary sign-out. Removing it in Settings or clearing all data erases it.
  **Ruled out:** erasing on sign-out.
  **Date, who:** 2026-12-04, Claude for the maintainer.
- **Decision:** delete the server copy right after the move, without bumping the Worker's session epoch.
  **Why:** the copy is no longer needed once it is on the device. Bumping the epoch would end other devices' sessions and make them show Reconnect just to learn the server is empty.
  **Ruled out:** leaving the copy for other devices to fetch (keeps NARBE holding keys).
  **Date, who:** 2026-12-04, Claude for the maintainer.
- **Decision:** remove the move code on the day #15 shipped.
  **Why:** the KV store held one key, the maintainer's, and it has moved, so nobody can lose a key; the maintainer's other devices take the key pasted once.
  **Ruled out:** waiting weeks for moves that nobody else needs.
  **Date, who:** 2026-12-04, Claude for the maintainer, following the cleanup order the maintainer agreed to.
- **Decision:** keep locking a plain-text key left by a very old version into `ape-keys` on load.
  **Why:** such a key sits readable in localStorage on a device that never ran the move. Locking it needs no server and keeps the person's key.
  **Ruled out:** erasing it (the person loses the key) and leaving it (it stays readable).
  **Date, who:** 2026-12-04, Claude for the maintainer.

## Outcome

#15 shipped on 2026-12-04, and the only stored key moved the same day. The cleanup below was finished the same day, in this order:

1. Wait until the people who had a key on the server have opened the updated app signed in; each move deletes that person's server copy. The KV store's entry list shows who is left (`key:<email>` entries are keys; `epoch:<email>` entries are only sign-out counters).
2. Remove the move code from `fitness-app/src/utils/apiKeyManager.ts` (the Worker session code, `moveFromServer`, `clearServerCopy` and the `server:` markers) and the Reconnect message in `Settings.tsx`, in a pull request of its own. Anyone whose key was still on the server pastes it again.
3. Only after that ships, delete the `ape-app-apikeys` Worker and its KV namespace in the Cloudflare dashboard.

Deleting the Worker before step 2 would break devices that have not moved yet: Cloudflare's error page for a deleted Worker has no CORS headers, so the browser cannot read it, the move fails, and Settings keeps showing Reconnect. Wiping only the KV entries never breaks the app, because the Worker then answers 404 and the app records that nothing is left; anyone whose key was still there pastes it again.

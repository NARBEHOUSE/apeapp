// The user's AI API key.
//
// The key is kept only on this device: locked (utils/deviceKeyLock.ts) in its
// own IndexedDB database `ape-keys`, outside `fitos-db`, so sync, backups and
// coach shares never see it. One entry per Google account. While the app runs,
// the unlocked key lives only in the `_key` variable below.
//
// Until 2026-12 the key was kept on NARBE's key server (a Cloudflare Worker),
// locked with a key made from the account's email, so whoever ran the server
// could have unlocked it. Each device now moves that copy here once and deletes
// it from the server (see "Moving off the key server" below). The Worker code
// above that section is only used for that move.
//
// Signing out keeps the locked key on the device for the next sign-in to the
// same account; removing it in Settings or clearing all data erases it.

import { openDB, deleteDB, type DBSchema, type IDBPDatabase } from 'idb';
import { lockKey, unlockKey, type LockedKey } from './deviceKeyLock';

const WORKER_BASE = 'https://ape-app-apikeys.narbehousellc.workers.dev';

export type AIProvider = 'anthropic' | 'openai' | 'openrouter' | 'gemini' | 'unknown';

// Unlocked key, only in memory — never written to any storage as plain text.
let _key = '';

// --- Worker session tokens (the one-time move only) ---------------------------
// A 7-day, app-scoped credential the client trades a live Google access
// token for once, so reloading the page doesn't require a fresh Google
// handshake just to read the encrypted key. Safe to cache in localStorage:
// it grants no access outside this key store and is narrower in scope than
// the Google OAuth token it's exchanged for. Signing out calls
// revokeSession() below, which kills it server-side immediately (via the
// Worker's per-user epoch check) rather than leaving it valid until the TTL
// naturally expires — see cloudflare (donotupload to github)/apikeys-worker/worker.js.
//
// It's a *sliding* window, not a hard 7-day wall: every time it's used with
// less than SESSION_RENEW_MARGIN_MS left, resolveAuth silently renews it for
// another 7 days (see maybeRenewSession). So as long as the app gets opened
// at least once within any 7-day span, this never expires in practice — the
// wall is only ever hit after 7 straight days of not using the app at all.

const SESSION_KEY = 'ape-worker-session';

interface StoredSession {
  token: string;
  email: string;
  expiresAt: number;
}

function loadStoredSession(userId: string): StoredSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSession;
    if (parsed.email !== userId || !parsed.token || Date.now() >= parsed.expiresAt) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function storeSession(session: StoredSession) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // localStorage unavailable — session just won't survive reload
  }
}

function clearStoredSession() {
  localStorage.removeItem(SESSION_KEY);
}

// Call on sign-out. Tells the Worker to invalidate every session token it has
// ever minted for this user (bumping its epoch — see worker.js), so a token
// that already leaked stops working immediately instead of staying valid for
// the rest of its TTL. Best-effort: local state is cleared either way.
export async function revokeSession(userId: string): Promise<void> {
  const cached = loadStoredSession(userId);
  clearStoredSession();
  if (!cached) return;
  try {
    await fetch(`${WORKER_BASE}/session`, {
      method: 'DELETE',
      headers: { 'X-User-ID': userId, Authorization: `Bearer ${cached.token}` },
    });
  } catch {
    // Worker unreachable — local session is already gone regardless
  }
}

// Set whenever mintSession fails, so a failure that's otherwise silently
// swallowed (see resolveAuth's fallback) is still visible somewhere.
let _lastSessionError: string | null = null;

export function getLastSessionError(): string | null {
  return _lastSessionError;
}

// Mints a session token from a live Google access token. Returns null (rather
// than throwing) if the Worker doesn't support /session yet, so callers can
// fall back to using the Google token directly.
async function mintSession(userId: string, googleAccessToken: string): Promise<StoredSession | null> {
  let res: Response;
  try {
    res = await fetch(`${WORKER_BASE}/session`, {
      method: 'POST',
      headers: { 'X-User-ID': userId, Authorization: `Bearer ${googleAccessToken}` },
    });
  } catch (err) {
    _lastSessionError = `Network error minting session: ${err instanceof Error ? err.message : String(err)}`;
    return null;
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    _lastSessionError = `Session mint failed: HTTP ${res.status} ${body}`.trim();
    return null;
  }
  _lastSessionError = null;
  const { sessionToken, expiresAt } = (await res.json()) as { sessionToken: string; expiresAt: number };
  const session: StoredSession = { token: sessionToken, email: userId, expiresAt };
  storeSession(session);
  return session;
}

// Renew once less than this much time remains on the cached session — keeps
// the window sliding forward on active use instead of hard-expiring on a
// fixed schedule.
const SESSION_RENEW_MARGIN_MS = 6 * 24 * 60 * 60 * 1000;

// Best-effort, fire-and-forget: extends the session using the session token
// itself (no Google contact needed). Silent no-op on failure — the still-
// valid cached token keeps working until its original expiry regardless.
function maybeRenewSession(userId: string, session: StoredSession) {
  if (session.expiresAt - Date.now() > SESSION_RENEW_MARGIN_MS) return;
  fetch(`${WORKER_BASE}/session`, {
    method: 'POST',
    headers: { 'X-User-ID': userId, Authorization: `Bearer ${session.token}` },
  })
    .then((res) => (res.ok ? (res.json() as Promise<{ sessionToken: string; expiresAt: number }>) : null))
    .then((data) => {
      if (data) storeSession({ token: data.sessionToken, email: userId, expiresAt: data.expiresAt });
    })
    .catch(() => {
      // Worker unreachable or rejected the renewal — old token is untouched and still valid until it expires
    });
}

// Bearer token for a /keys call: prefer a cached app session (no Google
// contact needed at all) and only fetch a Google token — lazily, via the
// caller-supplied getter — when there's no valid session cached yet.
async function resolveAuth(userId: string, getGoogleToken: () => Promise<string>): Promise<string> {
  const cached = loadStoredSession(userId);
  if (cached) {
    maybeRenewSession(userId, cached);
    return cached.token;
  }

  const googleToken = await getGoogleToken();
  const session = await mintSession(userId, googleToken);
  return session ? session.token : googleToken;
}

async function workerFetch(
  path: string,
  userId: string,
  getGoogleToken: () => Promise<string>,
  init: RequestInit,
): Promise<Response> {
  const withAuth = (bearer: string): RequestInit => ({
    ...init,
    headers: { ...init.headers, 'X-User-ID': userId, Authorization: `Bearer ${bearer}` },
  });

  let bearer = await resolveAuth(userId, getGoogleToken);
  let res = await fetch(`${WORKER_BASE}${path}`, withAuth(bearer));

  if (res.status === 401 || res.status === 403) {
    // Cached session was rejected (expired/revoked) — drop it, re-auth with
    // Google once, and retry.
    clearStoredSession();
    const googleToken = await getGoogleToken();
    const session = await mintSession(userId, googleToken);
    bearer = session ? session.token : googleToken;
    res = await fetch(`${WORKER_BASE}${path}`, withAuth(bearer));
  }

  return res;
}

export function getApiKey(): string {
  return _key;
}

export function detectProvider(key: string): AIProvider {
  const k = key.trim();
  if (k.startsWith('sk-ant-')) return 'anthropic';
  if (k.startsWith('sk-or-')) return 'openrouter';
  if (k.startsWith('AIza')) return 'gemini';
  if (k.startsWith('sk-')) return 'openai';
  return 'unknown';
}

// --- Device key store ---------------------------------------------------------
// Database `ape-keys`, store `kv`:
//   `key:<account>`    the locked key (LockedKey plus provider and date)
//   `server:<account>` what is left to do on the old key server for that account:
//                      absent = not checked yet; 'drop' = delete the copy there
//                      without bringing it here (this device has removed or
//                      replaced the key since); 'done' = nothing left there.

const KEY_DB = 'ape-keys';

interface StoredKey extends LockedKey {
  provider: AIProvider;
  savedAt: string;
}

type ServerState = 'drop' | 'done';

interface KeyDB extends DBSchema {
  kv: { key: string; value: StoredKey | ServerState };
}

let keyDbPromise: Promise<IDBPDatabase<KeyDB>> | null = null;

function getKeyDB(): Promise<IDBPDatabase<KeyDB>> {
  if (!keyDbPromise) {
    keyDbPromise = openDB<KeyDB>(KEY_DB, 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      },
      blocking() {
        // Another tab is deleting the database (clear all data): let it.
        keyDbPromise?.then((db) => db.close());
        keyDbPromise = null;
      },
    });
    keyDbPromise.catch(() => { keyDbPromise = null; });
  }
  return keyDbPromise;
}

const account = (userId: string) => userId.trim().toLowerCase();

async function readDeviceKey(userId: string): Promise<StoredKey | undefined> {
  const value = await (await getKeyDB()).get('kv', `key:${account(userId)}`);
  return value && typeof value === 'object' ? value : undefined;
}

async function writeDeviceKey(userId: string, key: string): Promise<void> {
  const stored: StoredKey = { ...(await lockKey(key)), provider: detectProvider(key), savedAt: new Date().toISOString() };
  await (await getKeyDB()).put('kv', stored, `key:${account(userId)}`);
}

async function removeDeviceKey(userId: string): Promise<void> {
  await (await getKeyDB()).delete('kv', `key:${account(userId)}`);
}

async function getServerState(userId: string): Promise<ServerState | undefined> {
  const value = await (await getKeyDB()).get('kv', `server:${account(userId)}`);
  return value === 'drop' || value === 'done' ? value : undefined;
}

async function setServerState(userId: string, state: ServerState): Promise<void> {
  await (await getKeyDB()).put('kv', state, `server:${account(userId)}`);
}

/** Deletes the whole key database (clear all data). */
export async function deleteKeyDatabase(): Promise<void> {
  if (keyDbPromise) {
    try {
      (await keyDbPromise).close();
    } catch { /* never opened */ }
    keyDbPromise = null;
  }
  await deleteDB(KEY_DB);
  _key = '';
  clearLegacyKeys();
  clearStoredSession();
}

// Where very old versions kept the key in plain text.
function clearLegacyKeys() {
  localStorage.removeItem('ape-user-api-key');
  localStorage.removeItem('fitos-claude-key');
}

// --- Moving off the key server -------------------------------------------------

interface ServerCopy {
  provider: AIProvider;
  encrypted: string;
  salt: string;
  iv: string;
}

function fromB64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

// The server copy was locked with a key made from the account's email.
async function unlockServerCopy(userId: string, copy: ServerCopy): Promise<string> {
  const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(userId), 'PBKDF2', false, ['deriveKey']);
  const aesKey = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: fromB64(copy.salt), iterations: 100_000, hash: 'SHA-256' },
    raw,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(copy.iv) }, aesKey, fromB64(copy.encrypted));
  return new TextDecoder().decode(plain);
}

/** Deletes this account's copy on the key server, then records that nothing is left there. */
async function clearServerCopy(userId: string, getGoogleToken: () => Promise<string>): Promise<void> {
  const res = await workerFetch('/keys', userId, getGoogleToken, { method: 'DELETE' });
  if (!res.ok && res.status !== 404) throw new Error(`Worker error ${res.status}`);
  await setServerState(userId, 'done');
  // This device has no more use for its key-server session.
  clearStoredSession();
}

/**
 * Brings this account's key from the key server (or from the plain-text spot
 * very old versions used) onto this device, then deletes the server copy.
 * The device copy is written before anything is deleted.
 */
async function moveFromServer(userId: string, getGoogleToken: () => Promise<string>): Promise<boolean> {
  const res = await workerFetch('/keys', userId, getGoogleToken, { method: 'GET' });
  let key: string;
  if (res.status === 404) {
    key = (localStorage.getItem('ape-user-api-key') || localStorage.getItem('fitos-claude-key') || '').trim();
  } else if (!res.ok) {
    throw new Error(`Worker error ${res.status}`);
  } else {
    key = (await unlockServerCopy(userId, (await res.json()) as ServerCopy)).trim();
  }
  if (key) await writeDeviceKey(userId, key);
  clearLegacyKeys();
  _key = key;
  if (res.status === 404) {
    await setServerState(userId, 'done');
    clearStoredSession();
  } else {
    // If this fails the key is safe here already; the next load retries.
    await clearServerCopy(userId, getGoogleToken).catch((err) => {
      console.warn('Could not delete the key server copy yet:', err);
    });
  }
  return !!key;
}

// --- Public API ----------------------------------------------------------------

/**
 * Loads the signed-in account's key into memory. Reads the device copy; only
 * contacts the key server while that account still has something there.
 * getGoogleToken is called lazily, only when there is no cached Worker session
 * (see resolveAuth). Throws only when the one-time move could not reach the
 * server, so the UI can offer a Reconnect button.
 */
export async function loadApiKey(userId: string, getGoogleToken: () => Promise<string>): Promise<boolean> {
  const stored = await readDeviceKey(userId);
  const server = await getServerState(userId);
  if (stored) {
    _key = await unlockKey(stored);
    if (server !== 'done') {
      clearServerCopy(userId, getGoogleToken).catch((err) => {
        console.warn('Could not delete the key server copy yet:', err);
      });
    }
    return true;
  }
  _key = '';
  if (server === 'done') return false;
  if (server === 'drop') {
    clearServerCopy(userId, getGoogleToken).catch((err) => {
      console.warn('Could not delete the key server copy yet:', err);
    });
    return false;
  }
  return moveFromServer(userId, getGoogleToken);
}

/** Saves the key on this device only. An empty key removes it. */
export async function saveApiKey(apiKey: string, userId: string): Promise<void> {
  const key = apiKey.trim();
  if (!key) return deleteApiKey(userId);
  await writeDeviceKey(userId, key);
  // Whatever the key server still holds is older: delete it, never bring it back.
  if ((await getServerState(userId)) !== 'done') await setServerState(userId, 'drop');
  _key = key;
  clearLegacyKeys();
}

/** Removes the key from this device. Any copy left on the key server is deleted on the next load. */
export async function deleteApiKey(userId: string): Promise<void> {
  await removeDeviceKey(userId);
  if ((await getServerState(userId)) !== 'done') await setServerState(userId, 'drop');
  _key = '';
  clearLegacyKeys();
}

// Call on sign-out: wipes the in-memory key and the cached Worker session. The
// locked device copy stays for the next sign-in to the same account.
export function clearKeyFromMemory(): void {
  clearStoredSession();
  _key = '';
}

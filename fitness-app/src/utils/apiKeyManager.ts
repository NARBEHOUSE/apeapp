// The user's AI API key.
//
// The key is kept only on this device: locked (utils/deviceKeyLock.ts) in its
// own IndexedDB database `ape-keys`, outside `fitos-db`, so sync, backups and
// coach shares never see it. One entry per Google account. While the app runs,
// the unlocked key lives only in the `_key` variable below.
//
// Signing out keeps the locked key on the device for the next sign-in to the
// same account; removing it in Settings or clearing all data erases it.
//
// Until 2026-12 the key was kept on NARBE's key server (a Cloudflare Worker),
// locked with a key made from the account's email. Those copies were moved onto
// devices and deleted, and the app no longer contacts that server. Do not store
// keys on a server again: a server copy is a liability for NARBE, the privacy
// policy promises keys stay on the device, and the device lock is at least as
// strong as the server setup was.

import { openDB, deleteDB, type DBSchema, type IDBPDatabase } from 'idb';
import { lockKey, unlockKey, type LockedKey } from './deviceKeyLock';

export type AIProvider = 'anthropic' | 'openai' | 'openrouter' | 'gemini' | 'unknown';

// Unlocked key, only in memory — never written to any storage as plain text.
let _key = '';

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
// Database `ape-keys`, store `kv`: `key:<account>` holds the locked key
// (LockedKey plus provider and date). `<account>` is the email, trimmed and
// lower-cased.

const KEY_DB = 'ape-keys';

interface StoredKey extends LockedKey {
  provider: AIProvider;
  savedAt: string;
}

interface KeyDB extends DBSchema {
  // Versions from December 2026 also kept 'drop' or 'done' strings under
  // `server:<account>` while moving keys off the key server; forgetKeyServer()
  // deletes them.
  kv: { key: string; value: StoredKey | string };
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

// Where very old versions kept the key in plain text.
const LEGACY_KEYS = ['ape-user-api-key', 'fitos-claude-key'];

function readLegacyKey(): string {
  for (const name of LEGACY_KEYS) {
    const value = (localStorage.getItem(name) || '').trim();
    if (value) return value;
  }
  return '';
}

function clearLegacyKeys() {
  for (const name of LEGACY_KEYS) localStorage.removeItem(name);
}

// What the old key server left on devices: its session pass in localStorage
// and the `server:<account>` markers in `ape-keys`.
const OLD_SESSION_KEY = 'ape-worker-session';

async function forgetKeyServer(): Promise<void> {
  localStorage.removeItem(OLD_SESSION_KEY);
  // Every entry whose name starts with "server:" (";" is the character after ":").
  await (await getKeyDB()).delete('kv', IDBKeyRange.bound('server:', 'server;', false, true));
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
  localStorage.removeItem(OLD_SESSION_KEY);
}

// --- Public API ----------------------------------------------------------------

/**
 * Loads the signed-in account's key from this device into memory. Never uses
 * the network. A plain-text key left by a very old version is locked into the
 * device store for this account, then erased.
 */
export async function loadApiKey(userId: string): Promise<boolean> {
  forgetKeyServer().catch((err) => console.warn('Could not clear old key-server data:', err));
  const stored = await readDeviceKey(userId);
  if (stored) {
    _key = await unlockKey(stored);
    return true;
  }
  const legacy = readLegacyKey();
  if (legacy) {
    await writeDeviceKey(userId, legacy);
    clearLegacyKeys();
  }
  _key = legacy;
  return !!legacy;
}

/** Saves the key on this device only. An empty key removes it. */
export async function saveApiKey(apiKey: string, userId: string): Promise<void> {
  const key = apiKey.trim();
  if (!key) return deleteApiKey(userId);
  await writeDeviceKey(userId, key);
  _key = key;
  clearLegacyKeys();
}

/** Removes the key from this device. */
export async function deleteApiKey(userId: string): Promise<void> {
  await removeDeviceKey(userId);
  _key = '';
  clearLegacyKeys();
}

// Call on sign-out: wipes the in-memory key. The locked device copy stays for
// the next sign-in to the same account.
export function clearKeyFromMemory(): void {
  _key = '';
  localStorage.removeItem(OLD_SESSION_KEY);
}

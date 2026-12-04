// Device-only bookkeeping for the item-by-item Drive merge (utils/syncMerge.ts).
//
// Kept in its own IndexedDB database, `ape-sync`, outside `fitos-db`: nothing
// here is user data to back up or sync, so gather, backup and coach share never
// see it. clearAllData deletes the whole database; signing out forgets the merge
// state but keeps the bin (the entries in it are still on this device anyway).
//
// - state: the last copy this device and Drive agreed on (`confirmed`), this
//   device's own latest upload until another device or a later upload confirms
//   it (`pending`), and the Drive version this device last saw with the versions
//   it descends from (`seen`, which the next upload extends).
// - held: removals from another device waiting for the user to confirm them.
// - bin: what sync removed here, or the losing version of a conflict, for 30 days.

import { openDB, deleteDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { ItemKey, Prints, SyncBase } from './syncMerge';

const DB_NAME = 'ape-sync';
const BIN_DAYS = 30;
const BIN_MAX = 1000;
/** How many earlier Drive versions an upload lists as its ancestors. */
export const LINEAGE_KEPT = 500;

export interface SyncState {
  account: string;
  confirmed: SyncBase | null;
  pending: SyncBase | null;
  seen: { version: string; lineage: string[] } | null;
  /**
   * This device's latest upload, written down before it is sent: the SHA-256 of
   * the exact file content, plus what a successful reply would have recorded.
   * If the reply never arrives (the app was closed mid-upload), the next check
   * spots the file by its checksum as this device's own and records it then,
   * instead of taking it for another device's upload. Missing in older state.
   */
  ownUpload?: {
    sha256: string;
    hash: string | null;
    prints: Prints;
    lineage: string[];
    profileIds: string[];
  } | null;
}

export interface HeldRemovals {
  account: string;
  at: string;
  items: { key: ItemKey; value: unknown }[];
}

export interface BinEntry {
  id: string;
  account: string;
  at: string;
  /** removed: another device removed it. replaced: it lost to another version. */
  reason: 'removed' | 'replaced';
  key: ItemKey;
  value: unknown;
}

interface SyncDB extends DBSchema {
  kv: { key: string; value: SyncState | HeldRemovals };
  bin: { key: string; value: BinEntry; indexes: { 'by-at': string } };
}

let dbPromise: Promise<IDBPDatabase<SyncDB>> | null = null;

function getSyncDB(): Promise<IDBPDatabase<SyncDB>> {
  if (!dbPromise) {
    dbPromise = openDB<SyncDB>(DB_NAME, 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('bin')) {
          db.createObjectStore('bin', { keyPath: 'id' }).createIndex('by-at', 'at');
        }
      },
      blocking() {
        // Another tab is deleting the database (clear all data): let it.
        dbPromise?.then((db) => db.close());
        dbPromise = null;
      },
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

function emptyState(account: string): SyncState {
  return { account, confirmed: null, pending: null, seen: null };
}

/** This account's merge state, or an empty one (also for another account's). */
export async function loadSyncState(account: string): Promise<SyncState> {
  const stored = (await (await getSyncDB()).get('kv', 'state')) as SyncState | undefined;
  return stored && stored.account === account ? stored : emptyState(account);
}

export async function saveSyncState(state: SyncState): Promise<void> {
  await (await getSyncDB()).put('kv', state, 'state');
}

export async function getHeldRemovals(account: string): Promise<HeldRemovals | null> {
  const held = (await (await getSyncDB()).get('kv', 'held')) as HeldRemovals | undefined;
  return held && held.account === account && held.items.length > 0 ? held : null;
}

export async function setHeldRemovals(held: HeldRemovals | null): Promise<void> {
  const db = await getSyncDB();
  if (held) await db.put('kv', held, 'held');
  else await db.delete('kv', 'held');
}

/** Forgets the merge state and any held removals (sign-out). The bin stays. */
export async function clearSyncState(): Promise<void> {
  const db = await getSyncDB();
  await db.delete('kv', 'state');
  await db.delete('kv', 'held');
}

export async function addToBin(
  account: string,
  entries: { key: ItemKey; value: unknown; reason: BinEntry['reason'] }[],
): Promise<void> {
  const db = await getSyncDB();
  const at = new Date().toISOString();
  const tx = db.transaction('bin', 'readwrite');
  for (const e of entries) {
    if (e.value === undefined) continue;
    await tx.store.put({ id: crypto.randomUUID(), account, at, reason: e.reason, key: e.key, value: e.value });
  }
  await tx.done;
  await pruneBin();
}

async function pruneBin(): Promise<void> {
  const db = await getSyncDB();
  const cutoff = new Date(Date.now() - BIN_DAYS * 86_400_000).toISOString();
  const tx = db.transaction('bin', 'readwrite');
  const index = tx.store.index('by-at');
  for (let cursor = await index.openCursor(IDBKeyRange.upperBound(cutoff, true)); cursor; cursor = await cursor.continue()) {
    await cursor.delete();
  }
  const count = await tx.store.count();
  if (count > BIN_MAX) {
    let extra = count - BIN_MAX;
    for (let cursor = await index.openCursor(); cursor && extra > 0; cursor = await cursor.continue(), extra--) {
      await cursor.delete();
    }
  }
  await tx.done;
}

/** This account's bin, newest first. */
export async function listBin(account: string): Promise<BinEntry[]> {
  await pruneBin();
  const all = await (await getSyncDB()).getAllFromIndex('bin', 'by-at');
  return all.filter((e) => e.account === account).reverse();
}

export async function getBinEntry(id: string): Promise<BinEntry | undefined> {
  return (await getSyncDB()).get('bin', id);
}

export async function removeFromBin(id: string): Promise<void> {
  await (await getSyncDB()).delete('bin', id);
}

/** Deletes the whole database (clear all data). */
export async function deleteSyncDatabase(): Promise<void> {
  if (dbPromise) {
    try {
      (await dbPromise).close();
    } catch { /* never opened */ }
    dbPromise = null;
  }
  await deleteDB(DB_NAME);
}

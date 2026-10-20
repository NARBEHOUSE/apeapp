import { openDB } from 'idb';
import type { PermissionedDirectoryHandle, WindowWithDirectoryPicker } from './fileSystemAccess';

// Automatic backup files for local-only profiles, written into a folder the user
// picks once. Files on disk survive "Clear browsing data", unlike everything the
// browser keeps for the site. That includes the folder handle stored below, so
// after a wipe the user picks the folder again and restores from the newest file.

const HANDLE_DB = 'ape-local-backup';
const HANDLE_KEY = 'folder';
const FILE_PATTERN = /^ape-backup-\d{4}-\d{2}-\d{2}\.json$/;
const FILES_KEPT = 30;

export function canBackUpToFolder(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

function handleDB() {
  return openDB(HANDLE_DB, 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('handles')) db.createObjectStore('handles');
    },
  });
}

export async function getBackupFolder(): Promise<PermissionedDirectoryHandle | null> {
  const db = await handleDB();
  return ((await db.get('handles', HANDLE_KEY)) as PermissionedDirectoryHandle | undefined) ?? null;
}

// Must run from a tap: it opens the browser's folder picker.
export async function chooseBackupFolder(): Promise<PermissionedDirectoryHandle> {
  const folder = await (window as unknown as WindowWithDirectoryPicker).showDirectoryPicker({ id: 'ape-backup', mode: 'readwrite' });
  const db = await handleDB();
  await db.put('handles', folder, HANDLE_KEY);
  return folder;
}

export async function forgetBackupFolder(): Promise<void> {
  const db = await handleDB();
  await db.delete('handles', HANDLE_KEY);
}

// Browsers re-ask for folder access in new sessions until the user picks "allow
// on every visit", so `request` (which needs a tap) is the reconnect path.
export async function hasFolderPermission(folder: PermissionedDirectoryHandle, request = false): Promise<boolean> {
  if ((await folder.queryPermission({ mode: 'readwrite' })) === 'granted') return true;
  if (!request) return false;
  return (await folder.requestPermission({ mode: 'readwrite' })) === 'granted';
}

// Writes today's dated backup (replacing an earlier one from today) and keeps the
// newest FILES_KEPT, so a bad day never overwrites the days before it.
export async function writeBackupFile(folder: FileSystemDirectoryHandle, content: string, date: string): Promise<void> {
  const file = await folder.getFileHandle(`ape-backup-${date}.json`, { create: true });
  const writable = await file.createWritable();
  await writable.write(new Blob([content], { type: 'application/json' }));
  await writable.close();

  const names: string[] = [];
  for await (const [name, entry] of folder.entries()) {
    if (entry.kind === 'file' && FILE_PATTERN.test(name)) names.push(name);
  }
  for (const old of names.sort().reverse().slice(FILES_KEPT)) {
    await folder.removeEntry(old);
  }
}

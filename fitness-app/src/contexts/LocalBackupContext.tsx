import { useState, useEffect, useCallback, useRef } from 'react';
import type { ReactNode } from 'react';
import type { Profile } from '../types';
import { LocalBackupContext, type FolderStatus } from './useLocalBackup';
import { buildBackup, backupHasEntries, exportAllData, downloadJSON } from '../utils/exportImport';
import {
  canBackUpToFolder,
  getBackupFolder,
  chooseBackupFolder,
  forgetBackupFolder,
  hasFolderPermission,
  writeBackupFile,
} from '../utils/localBackup';
import { isPickerAbort, type PermissionedDirectoryHandle } from '../utils/fileSystemAccess';
import { hashPayload } from '../utils/payloadHash';
import { getLastBackupDate, markBackupDone } from '../utils/backupReminder';
import { today } from '../utils/dateHelpers';

// Fingerprint of the last backup written to the folder. Outside the fitos- prefix
// so it never ends up inside a backup itself.
const FOLDER_HASH_KEY = 'ape-local-backup-hash';

const isLocalProfile = (p: Profile) => !p.googleEmail;

export function LocalBackupProvider({ profile, children }: { profile: Profile; children: ReactNode }) {
  const enabled = !profile.googleEmail;
  const folderSupported = canBackUpToFolder();
  const [folder, setFolder] = useState<PermissionedDirectoryHandle | null>(null);
  const [folderStatus, setFolderStatus] = useState<FolderStatus>('off');
  const [lastBackup, setLastBackup] = useState<string | null>(() => getLastBackupDate());
  const writingRef = useRef(false);

  const noteBackupDone = useCallback(() => {
    markBackupDone();
    setLastBackup(getLastBackupDate());
  }, []);

  // Writes the local profiles' data to the folder when it changed since the last
  // write. `force` writes regardless (a newly chosen folder).
  const writeToFolder = useCallback(async (target: PermissionedDirectoryHandle, force = false) => {
    if (writingRef.current) return;
    writingRef.current = true;
    try {
      if (!(await hasFolderPermission(target))) {
        setFolderStatus('needs-permission');
        return;
      }
      const backup = await buildBackup(isLocalProfile);
      // An emptied app (say, right after a browser wipe) must not overwrite
      // today's good file with nothing.
      if (!backupHasEntries(backup)) {
        setFolderStatus('ok');
        return;
      }
      const hash = await hashPayload(backup, 'exportedAt');
      if (!force && hash && hash === localStorage.getItem(FOLDER_HASH_KEY)) {
        setFolderStatus('ok');
        return;
      }
      await writeBackupFile(target, JSON.stringify(backup), today());
      if (hash) localStorage.setItem(FOLDER_HASH_KEY, hash);
      noteBackupDone();
      setFolderStatus('ok');
    } catch (err) {
      console.error('Local backup failed:', err);
      setFolderStatus('error');
    } finally {
      writingRef.current = false;
    }
  }, [noteBackupDone]);

  useEffect(() => {
    if (!enabled || !folderSupported) return;
    let cancelled = false;
    getBackupFolder()
      .then(async (saved) => {
        if (cancelled) return;
        setFolder(saved);
        if (saved) await writeToFolder(saved);
      })
      .catch((err) => console.error('Could not load backup folder:', err));
    return () => { cancelled = true; };
  }, [enabled, folderSupported, writeToFolder]);

  // Back up a few seconds after each logged entry, every 5 minutes, and when the
  // app is put away. Unchanged data writes nothing.
  useEffect(() => {
    if (!enabled || !folder) return;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const onSaved = () => {
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => writeToFolder(folder), 5_000);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') writeToFolder(folder);
    };
    const timer = setInterval(() => writeToFolder(folder), 5 * 60_000);
    window.addEventListener('ape-data-saved', onSaved);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (debounce) clearTimeout(debounce);
      clearInterval(timer);
      window.removeEventListener('ape-data-saved', onSaved);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, folder, writeToFolder]);

  const chooseFolder = useCallback(async () => {
    try {
      const picked = await chooseBackupFolder();
      localStorage.removeItem(FOLDER_HASH_KEY);
      setFolder(picked);
      await writeToFolder(picked, true);
    } catch (err) {
      if (isPickerAbort(err)) return;
      console.error('Could not choose backup folder:', err);
      setFolderStatus('error');
    }
  }, [writeToFolder]);

  const reconnectFolder = useCallback(async () => {
    if (!folder) return;
    if (await hasFolderPermission(folder, true)) await writeToFolder(folder);
    else setFolderStatus('needs-permission');
  }, [folder, writeToFolder]);

  const stopFolderBackup = useCallback(async () => {
    await forgetBackupFolder();
    localStorage.removeItem(FOLDER_HASH_KEY);
    setFolder(null);
    setFolderStatus('off');
  }, []);

  // A backup file through the browser's save or download flow, for browsers
  // without folder access (Android) or anyone who wants a copy now.
  const downloadBackup = useCallback(async () => {
    const saved = await downloadJSON(await exportAllData(isLocalProfile), `ape-backup-${today()}.json`);
    if (saved) noteBackupDone();
  }, [noteBackupDone]);

  return (
    <LocalBackupContext.Provider
      value={{
        enabled,
        folderSupported,
        folderName: folder?.name ?? null,
        folderStatus,
        lastBackup,
        chooseFolder,
        reconnectFolder,
        stopFolderBackup,
        downloadBackup,
      }}
    >
      {children}
    </LocalBackupContext.Provider>
  );
}

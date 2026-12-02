import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import type { ReactNode } from 'react';
import {
  signInWithGoogle,
  fetchGoogleUser,
  getStoredUser,
  storeUser,
  clearStoredUser,
  getAccessToken,
  requireAccessToken,
  silentAccessToken,
  silentRefresh,
  invalidateAccessToken,
  type GoogleUser,
} from '../utils/googleAuth';
import {
  findSyncFile,
  uploadSyncData,
  downloadSyncData,
  gatherAllData,
  restoreAllData,
  deleteAllAppData,
  listSyncSnapshots,
  saveSyncSnapshot,
  type SyncSnapshot,
} from '../utils/googleDrive';
import { loadApiKey, clearKeyFromMemory, revokeSession } from '../utils/apiKeyManager';
import { today } from '../utils/dateHelpers';
import { hashPayload } from '../utils/payloadHash';
import { backupOverdue } from '../utils/syncSchedule';

// 'waiting': this device has changes Drive doesn't, Google's hourly token has
// lapsed, and the last backup is recent enough that they wait (utils/syncSchedule.ts)
// instead of flashing Google's popup now. 'pending': the same, but the backup is
// overdue, so the next tap reconnects (see the tap-to-reconnect effects below).
// 'behind': another device uploaded since this one last synced, so this one must
// load that first.
type SyncStatus = 'idle' | 'syncing' | 'synced' | 'waiting' | 'pending' | 'behind' | 'error';

// Changes this device holds that are waiting on a lapsed Google token.
function waitingStatus(): SyncStatus {
  return backupOverdue(localStorage.getItem('fitos-last-synced')) ? 'pending' : 'waiting';
}

function isBackupOverdue(): boolean {
  return backupOverdue(localStorage.getItem('fitos-last-synced'));
}

// Fingerprint of the last payload Drive accepted from this device. Outside the
// fitos- prefix so it's never itself part of the synced settings.
const SYNC_HASH_KEY = 'ape-drive-sync-hash';
// Local date of the last dated snapshot this device filed (see saveSyncSnapshot).
const SNAPSHOT_DATE_KEY = 'ape-drive-snapshot-date';
// Drive's modifiedTime for the copy this device last uploaded or loaded, and the
// profile ids that copy held. Together they tell a device when another one has
// uploaded since, and which of its profiles are new here versus gone from Drive.
const DRIVE_VERSION_KEY = 'ape-drive-version';
const KNOWN_PROFILES_KEY = 'ape-drive-profiles';

function driveChangedSince(remote: { modifiedTime: string }): boolean {
  const seen = localStorage.getItem(DRIVE_VERSION_KEY);
  if (seen) return remote.modifiedTime !== seen;
  // Last synced before versions were tracked (or never): fall back to times.
  const lastSynced = localStorage.getItem('fitos-last-synced');
  return !lastSynced || new Date(remote.modifiedTime).getTime() > new Date(lastSynced).getTime();
}

function rememberDriveState(modifiedTime: string | undefined, profiles: { id: string }[] | undefined) {
  if (modifiedTime) localStorage.setItem(DRIVE_VERSION_KEY, modifiedTime);
  localStorage.setItem(KNOWN_PROFILES_KEY, JSON.stringify((profiles || []).map((p) => p.id)));
}

// This account's profiles added on this device since it last saw Drive's list.
// Loading Drive's copy keeps them, since Drive hasn't received them yet. With no
// remembered list (fresh sign-in, or a wiped device) nothing counts as new, so an
// old profile from before a fresh start is never brought back.
function unsyncedProfileIds(email: string): string[] {
  const raw = localStorage.getItem(KNOWN_PROFILES_KEY);
  if (!raw) return [];
  const known = new Set(JSON.parse(raw) as string[]);
  const profiles = JSON.parse(localStorage.getItem('fitos-profiles') || '[]') as { id: string; googleEmail?: string }[];
  return profiles.filter((p) => p.googleEmail === email && !known.has(p.id)).map((p) => p.id);
}

// Profiles this device had seen in Drive but no longer lists: deleted here and
// not uploaded yet, so loading Drive's copy mustn't bring them back.
function deletedHereProfileIds(): string[] {
  const raw = localStorage.getItem(KNOWN_PROFILES_KEY);
  if (!raw) return [];
  const listed = new Set((JSON.parse(localStorage.getItem('fitos-profiles') || '[]') as { id: string }[]).map((p) => p.id));
  return (JSON.parse(raw) as string[]).filter((id) => !listed.has(id));
}

interface GoogleAuthContextType {
  user: GoogleUser | null;
  isSignedIn: boolean;
  isLoading: boolean;
  keyLoaded: boolean;
  keyLoadError: boolean;
  reconnectApiKey: () => Promise<boolean>;
  signIn: () => Promise<boolean>;
  signOut: () => void;
  deleteCloudDataAndSignOut: () => Promise<void>;
  syncStatus: SyncStatus;
  lastSynced: string | null;
  syncNow: () => Promise<void>;
  listSnapshots: () => Promise<SyncSnapshot[]>;
  restoreSnapshot: (snapshotId: string) => Promise<void>;
}

const GoogleAuthContext = createContext<GoogleAuthContextType>({
  user: null,
  isSignedIn: false,
  isLoading: false,
  keyLoaded: false,
  keyLoadError: false,
  reconnectApiKey: async () => false,
  signIn: async () => false,
  signOut: () => {},
  deleteCloudDataAndSignOut: async () => {},
  syncStatus: 'idle',
  lastSynced: null,
  syncNow: async () => {},
  listSnapshots: async () => [],
  restoreSnapshot: async () => {},
});

export function useGoogleAuth() {
  return useContext(GoogleAuthContext);
}

export function GoogleAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<GoogleUser | null>(() => getStoredUser());
  const [isLoading, setIsLoading] = useState(false);
  const [keyLoaded, setKeyLoaded] = useState(false);
  const [keyLoadError, setKeyLoadError] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [lastSynced, setLastSynced] = useState<string | null>(
    () => localStorage.getItem('fitos-last-synced'),
  );
  const syncTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pushingRef = useRef(false);
  const autoReconnectTriedRef = useRef(false);
  const reconnectingRef = useRef(false);
  const deletingRef = useRef(false);

  // Load the user's API key from the Worker whenever the signed-in user changes.
  // On sign-out (user === null) the in-memory key is wiped immediately.
  // loadApiKey only calls the token getter if there's no cached app session yet
  // (see apiKeyManager.ts) — so on a normal reload this never even reaches
  // Google. The getter itself is silent-only: an interactive Google popup
  // triggered from this background effect (not a click) gets blocked by
  // browsers anyway, so on failure we just flag it and let the UI offer a
  // real reconnect button.
  useEffect(() => {
    if (!user) {
      clearKeyFromMemory();
      setKeyLoaded(false);
      setKeyLoadError(false);
      return;
    }
    setKeyLoaded(false);
    setKeyLoadError(false);
    loadApiKey(user.email, silentAccessToken)
      .then(() => setKeyLoaded(true))
      .catch(() => {
        setKeyLoaded(true);
        setKeyLoadError(true);
      });
  }, [user?.email]); // eslint-disable-line react-hooks/exhaustive-deps

  // Retries the key load with an interactive Google prompt. Must be called from a
  // real click handler so the resulting popup isn't blocked.
  const reconnectApiKey = useCallback(async (): Promise<boolean> => {
    if (!user) return false;
    try {
      await loadApiKey(user.email, signInWithGoogle);
      setKeyLoaded(true);
      setKeyLoadError(false);
      return true;
    } catch (err) {
      console.error('Failed to reconnect for API key reload:', err);
      return false;
    }
  }, [user]);

  const markSynced = useCallback(() => {
    const now = new Date().toISOString();
    setLastSynced(now);
    localStorage.setItem('fitos-last-synced', now);
    setSyncStatus('synced');
    autoReconnectTriedRef.current = false;
  }, []);

  // Loads Drive's copy into this device, then reloads so every screen shows it.
  // Drive decides which of this account's profiles exist, except for changes made
  // here and not uploaded yet (profiles added or deleted on this device); entries
  // are only ever added, never removed.
  const loadFromDrive = useCallback(async (
    token: string,
    remote: { id: string; modifiedTime: string },
    email: string,
  ): Promise<boolean> => {
    const data = JSON.parse(await downloadSyncData(token, remote.id));
    if (!data._apeSync) return false;
    await restoreAllData(data, {
      account: { email, keepProfileIds: unsyncedProfileIds(email), skipProfileIds: deletedHereProfileIds() },
    });
    rememberDriveState(remote.modifiedTime, data.profiles);
    markSynced();
    window.location.reload();
    return true;
  }, [markSynced]);

  // Uploads this device's data when it differs from what Drive last accepted.
  // `force` uploads even when nothing changed (Sync Now). `autoPull` (at launch)
  // loads another device's newer upload straight away instead of asking first.
  const pushToCloud = useCallback(async (force = false, autoPull = false) => {
    if (!user || pushingRef.current || deletingRef.current) return;
    pushingRef.current = true;
    try {
      const data = await gatherAllData(user.email) as { profiles: { id: string }[] };
      const hash = await hashPayload(data, 'syncedAt');
      const unchanged = !force && hash !== null && hash === localStorage.getItem(SYNC_HASH_KEY);
      if (unchanged && !autoPull) {
        setSyncStatus('synced');
        return;
      }

      const token = getAccessToken();
      if (!token) {
        // Google's access token lasts an hour and can't be renewed in the
        // background, so flag the waiting changes instead of skipping them.
        setSyncStatus(unchanged ? 'synced' : waitingStatus());
        return;
      }

      setSyncStatus('syncing');
      const remote = await findSyncFile(token);
      if (remote && driveChangedSince(remote)) {
        // Another device uploaded since this one last synced. Uploading now would
        // overwrite its changes (or bring back what it deleted), so load them
        // first: right away at launch, otherwise when the user taps the banner
        // so the page doesn't reload under them.
        if (autoPull) {
          if (await loadFromDrive(token, remote, user.email)) return;
        } else {
          setSyncStatus('behind');
          return;
        }
      } else if (!remote && !force && localStorage.getItem(DRIVE_VERSION_KEY)) {
        // Drive's copy was deleted (Delete Account on another device). Don't
        // quietly re-create it from this device's old data; Sync Now still can.
        setSyncStatus('error');
        return;
      }
      if (unchanged) {
        setSyncStatus('synced');
        return;
      }

      const uploaded = await uploadSyncData(token, JSON.stringify(data), remote?.id);
      if (hash) localStorage.setItem(SYNC_HASH_KEY, hash);
      rememberDriveState(uploaded.modifiedTime ?? (await findSyncFile(token))?.modifiedTime, data.profiles);
      markSynced();

      const date = today();
      if (localStorage.getItem(SNAPSHOT_DATE_KEY) !== date) {
        try {
          await saveSyncSnapshot(token, data, date);
          localStorage.setItem(SNAPSHOT_DATE_KEY, date);
        } catch (err) {
          // The sync itself landed; the snapshot just retries on the next upload.
          console.error('Daily snapshot failed:', err);
        }
      }
    } catch (err) {
      console.error('Sync push failed:', err);
      if (err instanceof Error && err.message === 'TOKEN_EXPIRED') {
        invalidateAccessToken();
        setSyncStatus(waitingStatus());
      } else {
        setSyncStatus('error');
      }
    } finally {
      pushingRef.current = false;
    }
  }, [markSynced, user, loadFromDrive]);

  const signIn = useCallback(async (): Promise<boolean> => {
    setIsLoading(true);
    try {
      const token = await signInWithGoogle();
      const googleUser = await fetchGoogleUser(token);
      storeUser(googleUser);
      setUser(googleUser);

      setSyncStatus('syncing');
      const existing = await findSyncFile(token);

      if (existing) {
        // Signing in starts from Drive's copy. Sign-out forgot which profiles
        // this device had seen in Drive, so any of this account's profiles here
        // that Drive lacks are old (deleted, or from before a fresh start) and
        // aren't brought back. Reloads the page once loaded.
        if (await loadFromDrive(token, existing, googleUser.email)) return true;
        markSynced();
      } else {
        // No sync file on Drive — new account, user will create a profile
        setSyncStatus('synced');
      }
      return true;
    } catch (err) {
      console.error('Google sign-in failed:', err);
      setSyncStatus('error');
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [markSynced, loadFromDrive]);

  const signOut = useCallback(() => {
    // Best-effort, not awaited — local sign-out shouldn't wait on the network.
    // Kills the stored API-key session server-side immediately (see
    // revokeSession) rather than leaving it valid until it naturally expires.
    if (user) revokeSession(user.email).catch(() => {});
    clearStoredUser();
    for (const key of [SYNC_HASH_KEY, SNAPSHOT_DATE_KEY, DRIVE_VERSION_KEY, KNOWN_PROFILES_KEY]) {
      localStorage.removeItem(key);
    }
    autoReconnectTriedRef.current = false;
    setUser(null);
    setSyncStatus('idle');
    setLastSynced(null);
    if (syncTimerRef.current) {
      clearInterval(syncTimerRef.current);
      syncTimerRef.current = null;
    }
  }, [user]);

  // Throws, leaving the user signed in, if Drive couldn't be cleared: signing out
  // with Drive data left behind means the next sign-in quietly restores all of it.
  const deleteCloudDataAndSignOut = useCallback(async () => {
    // Keep background uploads from re-creating the sync file mid-delete.
    deletingRef.current = true;
    try {
      const token = await requireAccessToken();
      for (let waited = 0; pushingRef.current && waited < 30_000; waited += 200) {
        await new Promise((r) => setTimeout(r, 200));
      }
      await deleteAllAppData(token);
    } catch (err) {
      console.error('Failed to delete cloud data:', err);
      deletingRef.current = false;
      throw err;
    }
    signOut();
    deletingRef.current = false;
  }, [signOut]);

  const pullFromCloud = useCallback(async (): Promise<boolean> => {
    const token = getAccessToken();
    if (!token || !user) return false;
    const remote = await findSyncFile(token);
    if (!remote || !driveChangedSince(remote)) return false;
    return loadFromDrive(token, remote, user.email);
  }, [user, loadFromDrive]);

  const manualSync = useCallback(async () => {
    if (!user) return;
    setSyncStatus('syncing');
    try {
      await requireAccessToken();
      // Pull first — if Drive has newer data, restore and reload
      const pulled = await pullFromCloud();
      if (pulled) return; // reload in progress
    } catch (err) {
      console.error('Manual sync failed:', err);
      setSyncStatus('error');
      return;
    }
    // Local is newer — push to Drive
    await pushToCloud(true);
  }, [user, pullFromCloud, pushToCloud]);

  // Check shortly after launch, so a backup left waiting last session surfaces
  // and another device's newer upload loads right away, then every 2 minutes.
  // Unchanged data costs no upload.
  useEffect(() => {
    if (!user) return;
    const startupCheck = setTimeout(() => pushToCloud(false, true), 3_000);
    syncTimerRef.current = setInterval(() => {
      pushToCloud();
    }, 120_000);
    return () => {
      clearTimeout(startupCheck);
      if (syncTimerRef.current) clearInterval(syncTimerRef.current);
    };
  }, [user, pushToCloud]);

  // A new Google token only comes through a popup, and browsers allow popups only
  // during a tap; access was already granted, so the popup closes on its own. Only
  // call this from a tap. Tried once per wait so a dismissed popup doesn't keep
  // returning (the sync banner stays as the manual retry). Returns whether it ran.
  const tryAutoReconnect = useCallback((): boolean => {
    if (autoReconnectTriedRef.current || reconnectingRef.current) return false;
    autoReconnectTriedRef.current = true;
    reconnectingRef.current = true;
    // Overlapping token requests clobber each other's callbacks in googleAuth, so
    // allow one at a time, released even if Google never answers.
    const release = setTimeout(() => { reconnectingRef.current = false; }, 60_000);
    silentRefresh()
      .then(() => pushToCloud())
      .catch(() => {})
      .finally(() => {
        clearTimeout(release);
        reconnectingRef.current = false;
      });
    return true;
  }, [pushToCloud]);

  // Upload a few seconds after each logged entry instead of waiting for the timer.
  // A save comes from a tap, so if Google's token has lapsed and the last backup
  // is overdue, reconnect right then. Within the wait (utils/syncSchedule.ts) the
  // entry stays on this device until a later tap, so Google's popup doesn't flash
  // on every save.
  useEffect(() => {
    if (!user) return;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const handle = () => {
      if (!getAccessToken() && navigator.userActivation?.isActive && isBackupOverdue() && tryAutoReconnect()) return;
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => pushToCloud(), 3_000);
    };
    window.addEventListener('ape-data-saved', handle);
    return () => {
      if (debounce) clearTimeout(debounce);
      window.removeEventListener('ape-data-saved', handle);
    };
  }, [user, pushToCloud, tryAutoReconnect]);

  // Changes can also wait on a lapsed token without a save event behind them
  // (settings, food library), and a wait turns overdue while the app sits open or
  // in the background. So while any are waiting, the first tap once the backup is
  // overdue reconnects: usually the first tap after opening the app.
  useEffect(() => {
    if (!user || (syncStatus !== 'pending' && syncStatus !== 'waiting') || autoReconnectTriedRef.current) return;
    const handle = (e: MouseEvent) => {
      // Sync controls start their own reconnect; two at once would race.
      if (e.target instanceof Element && e.target.closest('[data-sync-action]')) return;
      if (!isBackupOverdue()) return;
      document.removeEventListener('click', handle, true);
      tryAutoReconnect();
    };
    document.addEventListener('click', handle, true);
    return () => document.removeEventListener('click', handle, true);
  }, [user, syncStatus, tryAutoReconnect]);

  const listSnapshots = useCallback(async () => listSyncSnapshots(await requireAccessToken()), []);

  // Brings back whatever a dated snapshot holds that this device lacks; the next
  // upload then carries the merged result to Drive.
  const restoreSnapshot = useCallback(async (snapshotId: string) => {
    const token = await requireAccessToken();
    const data = JSON.parse(await downloadSyncData(token, snapshotId));
    if (!data._apeSync) throw new Error('Not an APE backup');
    await restoreAllData(data, { fillMissingOnly: true });
    window.location.reload();
  }, []);

  // Leaving the app uploads what an open token allows. Coming back re-checks the
  // status at once, since a wait may have turned overdue in the background.
  useEffect(() => {
    if (!user) return;
    const handle = () => {
      pushToCloud();
    };
    document.addEventListener('visibilitychange', handle);
    return () => document.removeEventListener('visibilitychange', handle);
  }, [user, pushToCloud]);

  return (
    <GoogleAuthContext.Provider
      value={{
        user,
        isSignedIn: !!user,
        isLoading,
        keyLoaded,
        keyLoadError,
        reconnectApiKey,
        signIn,
        signOut,
        deleteCloudDataAndSignOut,
        syncStatus,
        lastSynced,
        syncNow: manualSync,
        listSnapshots,
        restoreSnapshot,
      }}
    >
      {children}
    </GoogleAuthContext.Provider>
  );
}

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

// 'pending': this device has changes Drive doesn't, and uploading them is waiting
// on a Google reconnect (see the tap-to-reconnect effect below).
type SyncStatus = 'idle' | 'syncing' | 'synced' | 'pending' | 'error';

// Fingerprint of the last payload Drive accepted from this device. Outside the
// fitos- prefix so it's never itself part of the synced settings.
const SYNC_HASH_KEY = 'ape-drive-sync-hash';
// Local date of the last dated snapshot this device filed (see saveSyncSnapshot).
const SNAPSHOT_DATE_KEY = 'ape-drive-snapshot-date';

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
  const syncFileIdRef = useRef<string | null>(null);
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

  // Uploads this device's data when it differs from what Drive last accepted.
  // `force` uploads even when nothing changed (Sync Now).
  const pushToCloud = useCallback(async (force = false) => {
    if (!user || pushingRef.current || deletingRef.current) return;
    pushingRef.current = true;
    try {
      const data = await gatherAllData(user.email);
      const hash = await hashPayload(data, 'syncedAt');
      if (!force && hash && hash === localStorage.getItem(SYNC_HASH_KEY)) {
        setSyncStatus('synced');
        return;
      }

      const token = getAccessToken();
      if (!token) {
        // Google's access token lasts an hour and can't be renewed in the
        // background, so flag the waiting changes instead of skipping them.
        setSyncStatus('pending');
        return;
      }

      setSyncStatus('syncing');
      if (!syncFileIdRef.current) {
        const existing = await findSyncFile(token);
        syncFileIdRef.current = existing?.id || null;
      }
      // Never overwrite Drive from a device that hasn't taken in Drive's copy
      // since signing in (say the restore at sign-in failed): Drive may hold
      // records this device lacks. Sync Now reconciles by restoring first.
      if (syncFileIdRef.current && !localStorage.getItem('fitos-last-synced')) {
        setSyncStatus('error');
        return;
      }

      syncFileIdRef.current = await uploadSyncData(
        token,
        JSON.stringify(data),
        syncFileIdRef.current || undefined,
      );
      if (hash) localStorage.setItem(SYNC_HASH_KEY, hash);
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
        setSyncStatus('pending');
      } else {
        setSyncStatus('error');
      }
    } finally {
      pushingRef.current = false;
    }
  }, [markSynced, user]);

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
        syncFileIdRef.current = existing.id;
        const content = await downloadSyncData(token, existing.id);
        const data = JSON.parse(content);
        if (data._apeSync) {
          await restoreAllData(data);
          // This device now holds everything Drive had. Without marking that, the
          // next Sync Now sees Drive as newer and restores the same copy again.
          markSynced();
          window.location.reload();
          return true;
        }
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
  }, [markSynced]);

  const signOut = useCallback(() => {
    // Best-effort, not awaited — local sign-out shouldn't wait on the network.
    // Kills the stored API-key session server-side immediately (see
    // revokeSession) rather than leaving it valid until it naturally expires.
    if (user) revokeSession(user.email).catch(() => {});
    clearStoredUser();
    localStorage.removeItem(SYNC_HASH_KEY);
    localStorage.removeItem(SNAPSHOT_DATE_KEY);
    autoReconnectTriedRef.current = false;
    setUser(null);
    setSyncStatus('idle');
    setLastSynced(null);
    syncFileIdRef.current = null;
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
    if (!syncFileIdRef.current) {
      const existing = await findSyncFile(token);
      syncFileIdRef.current = existing?.id || null;
    }
    if (!syncFileIdRef.current) return false;
    const content = await downloadSyncData(token, syncFileIdRef.current);
    const driveData = JSON.parse(content);
    if (!driveData._apeSync) return false;
    const driveSyncedAt = driveData.syncedAt ? new Date(driveData.syncedAt).getTime() : 0;
    const localLastSynced = localStorage.getItem('fitos-last-synced');
    const localTime = localLastSynced ? new Date(localLastSynced).getTime() : 0;
    if (driveSyncedAt > localTime) {
      await restoreAllData(driveData);
      markSynced();
      window.location.reload();
      return true;
    }
    return false;
  }, [user, markSynced]);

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
  // right away, then every 2 minutes. Unchanged data costs no upload.
  useEffect(() => {
    if (!user) return;
    const startupCheck = setTimeout(() => pushToCloud(), 3_000);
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
  // A save comes from a tap, so if Google's token has lapsed, reconnect right then:
  // the entry reaches Drive now, not on a later tap that never comes if the app
  // gets closed.
  useEffect(() => {
    if (!user) return;
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const handle = () => {
      if (!getAccessToken() && navigator.userActivation?.isActive && tryAutoReconnect()) return;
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
  // (settings, food library), so while any are pending the next tap reconnects.
  useEffect(() => {
    if (!user || syncStatus !== 'pending' || autoReconnectTriedRef.current) return;
    const handle = (e: MouseEvent) => {
      // Sync controls start their own reconnect; two at once would race.
      if (e.target instanceof Element && e.target.closest('[data-sync-action]')) return;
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

  useEffect(() => {
    if (!user) return;
    const handle = () => {
      if (document.visibilityState === 'hidden') {
        pushToCloud();
      }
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

import { getDB } from '../db';
import { collectionEntries, itemKey, parseItemKey, type Collection, type ItemKey, type RecordStore } from './syncMerge';

const SYNC_FILE_NAME = 'ape-sync-data.json';

interface DriveFile {
  id: string;
  name: string;
  modifiedTime: string;
  /** Drive's SHA-256 of the file content (lowercase hex), when Drive has computed it. */
  sha256Checksum?: string;
}

async function driveRequest(token: string, url: string, options?: RequestInit) {
  const res = await fetch(url, {
    ...options,
    headers: { Authorization: `Bearer ${token}`, ...options?.headers },
  });
  if (res.status === 401) throw new Error('TOKEN_EXPIRED');
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Drive API error ${res.status}: ${body}`);
  }
  return res;
}

export async function findSyncFile(token: string): Promise<DriveFile | null> {
  const res = await driveRequest(
    token,
    `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=name='${SYNC_FILE_NAME}'&fields=files(id,name,modifiedTime,sha256Checksum)&orderBy=modifiedTime desc&pageSize=1`,
  );
  const data = await res.json();
  return data.files?.[0] || null;
}

// Resolves to the uploaded file's id and, when Drive reports it, its new
// modifiedTime (what other devices compare against to spot this upload).
export async function uploadSyncData(
  token: string,
  content: string,
  existingFileId?: string,
  fileName = SYNC_FILE_NAME,
): Promise<{ id: string; modifiedTime?: string }> {
  if (existingFileId) {
    const initRes = await driveRequest(
      token,
      `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=resumable&fields=id,modifiedTime`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Upload-Content-Type': 'application/json',
          'X-Upload-Content-Length': String(new Blob([content]).size),
        },
        body: '{}',
      },
    );
    const uploadUrl = initRes.headers.get('Location')!;
    const uploadRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: content,
    });
    if (!uploadRes.ok) throw new Error('Upload failed');
    return uploadRes.json();
  }

  const initRes = await driveRequest(
    token,
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,modifiedTime',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Upload-Content-Type': 'application/json',
        'X-Upload-Content-Length': String(new Blob([content]).size),
      },
      body: JSON.stringify({ name: fileName, parents: ['appDataFolder'] }),
    },
  );
  const uploadUrl = initRes.headers.get('Location')!;
  const uploadRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: content,
  });
  if (!uploadRes.ok) throw new Error('Upload failed');
  return uploadRes.json();
}

// --- Daily snapshots (appDataFolder) ---
// The sync file only ever holds the latest state, so one bad upload would leave
// Drive with no good copy. The first upload each day also files a dated snapshot,
// keeping a month of history. Progress photos are left out to keep each one small
// (the sync file still carries them).

const SNAPSHOT_PREFIX = 'ape-sync-snapshot-';
const SNAPSHOTS_KEPT = 30;

export interface SyncSnapshot {
  id: string;
  date: string;
}

export async function listSyncSnapshots(token: string): Promise<SyncSnapshot[]> {
  const q = encodeURIComponent(`name contains '${SNAPSHOT_PREFIX}'`);
  const res = await driveRequest(
    token,
    `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,name)&orderBy=name desc&pageSize=100`,
  );
  const data = await res.json();
  return (data.files || []).map((f: { id: string; name: string }) => ({
    id: f.id,
    date: f.name.slice(SNAPSHOT_PREFIX.length, SNAPSHOT_PREFIX.length + 10),
  }));
}

export async function saveSyncSnapshot(token: string, data: object, date: string): Promise<void> {
  const snapshot: Record<string, unknown> = { ...data };
  delete snapshot.progressPhotos;
  await uploadSyncData(token, JSON.stringify(snapshot), undefined, `${SNAPSHOT_PREFIX}${date}.json`);
  try {
    const snapshots = await listSyncSnapshots(token);
    for (const old of snapshots.slice(SNAPSHOTS_KEPT)) {
      await deleteSyncFile(token, old.id);
    }
  } catch (err) {
    // Today's snapshot is saved; pruning just catches up next time.
    console.error('Snapshot pruning failed:', err);
  }
}

export async function deleteSyncFile(token: string, fileId: string): Promise<void> {
  await driveRequest(token, `https://www.googleapis.com/drive/v3/files/${fileId}`, { method: 'DELETE' });
}

export async function deleteAllAppData(token: string): Promise<void> {
  // Delete appDataFolder files (sync data and snapshots), re-listing until none
  // are left: anything that survives would be restored by the next sign-in.
  for (let round = 0; ; round++) {
    const res = await driveRequest(
      token,
      'https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&fields=files(id)&pageSize=100',
    );
    const files: { id: string }[] = (await res.json()).files || [];
    if (files.length === 0) break;
    if (round >= 5) throw new Error('Google Drive data could not be fully deleted');
    for (const file of files) {
      await deleteSyncFile(token, file.id);
    }
  }

  // Delete the APE App root folder
  try {
    const folderRes = await driveRequest(
      token,
      `https://www.googleapis.com/drive/v3/files?q=name='${APE_ROOT_FOLDER}' and mimeType='application/vnd.google-apps.folder' and 'root' in parents and trashed=false&fields=files(id)&pageSize=5`,
    );
    const folderData = await folderRes.json();
    for (const folder of folderData.files || []) {
      await driveRequest(token, `https://www.googleapis.com/drive/v3/files/${folder.id}`, { method: 'DELETE' });
    }
  } catch { /* folder may not exist */ }

  // Delete the isolated coach share folder
  try {
    const shareRes = await driveRequest(
      token,
      `https://www.googleapis.com/drive/v3/files?q=name='${COACH_SHARE_FOLDER}' and mimeType='application/vnd.google-apps.folder' and 'root' in parents and trashed=false&fields=files(id)&pageSize=5`,
    );
    const shareData = await shareRes.json();
    for (const folder of shareData.files || []) {
      await driveRequest(token, `https://www.googleapis.com/drive/v3/files/${folder.id}`, { method: 'DELETE' });
    }
  } catch { /* folder may not exist */ }

  cachedRootFolderId = null;
  cachedShareFolderId = null;
}

export async function downloadSyncData(token: string, fileId: string): Promise<string> {
  const res = await driveRequest(
    token,
    `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
  );
  return res.text();
}

// --- APE App root folder in Drive ---

const APE_ROOT_FOLDER = 'APE App';
const COACH_FILE_NAME = 'ape-coach-share.json';
const COACH_PHOTO_SUBFOLDER = 'Progress Photos';

let cachedRootFolderId: string | null = null;

export async function getOrCreateRootFolder(token: string): Promise<string> {
  if (cachedRootFolderId) return cachedRootFolderId;

  // Check if it exists
  const res = await driveRequest(
    token,
    `https://www.googleapis.com/drive/v3/files?q=name='${APE_ROOT_FOLDER}' and mimeType='application/vnd.google-apps.folder' and 'root' in parents and trashed=false&fields=files(id)&pageSize=1`,
  );
  const data = await res.json();
  if (data.files?.[0]) {
    cachedRootFolderId = data.files[0].id;
    return cachedRootFolderId!;
  }

  // Create it
  const createRes = await driveRequest(token, 'https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: APE_ROOT_FOLDER, mimeType: 'application/vnd.google-apps.folder' }),
  });
  const folder = await createRes.json();
  cachedRootFolderId = folder.id;
  return folder.id;
}

// --- Coach sharing (isolated folder approach) ---

const COACH_SHARE_FOLDER = 'APE Coach Share';
let cachedShareFolderId: string | null = null;

export async function getOrCreateCoachShareFolder(token: string): Promise<string> {
  if (cachedShareFolderId) return cachedShareFolderId;

  const res = await driveRequest(
    token,
    `https://www.googleapis.com/drive/v3/files?q=name='${COACH_SHARE_FOLDER}' and mimeType='application/vnd.google-apps.folder' and 'root' in parents and trashed=false&fields=files(id)&pageSize=1`,
  );
  const data = await res.json();
  if (data.files?.[0]) {
    cachedShareFolderId = data.files[0].id;
    return cachedShareFolderId!;
  }

  const createRes = await driveRequest(token, 'https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: COACH_SHARE_FOLDER, mimeType: 'application/vnd.google-apps.folder' }),
  });
  const folder = await createRes.json();
  cachedShareFolderId = folder.id;
  return folder.id;
}

// Each coach gets their own subfolder under the root share folder so that
// two different coaches for the same client never end up pointed at the same
// Drive file/folder (which would leak one coach's data to the other, and would
// make removing one coach relationship also remove the other since they'd
// share a fileId).
export async function getOrCreateCoachFolder(token: string, coachEmail: string): Promise<string> {
  const rootId = await getOrCreateCoachShareFolder(token);
  const folderName = `Coach - ${coachEmail.toLowerCase().replace(/'/g, "\\'")}`;

  const res = await driveRequest(
    token,
    `https://www.googleapis.com/drive/v3/files?q=name='${folderName}' and '${rootId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false&fields=files(id)&pageSize=1`,
  );
  const data = await res.json();
  if (data.files?.[0]) return data.files[0].id;

  const createRes = await driveRequest(token, 'https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: folderName, mimeType: 'application/vnd.google-apps.folder', parents: [rootId] }),
  });
  const folder = await createRes.json();
  return folder.id;
}

export async function createCoachShareFile(
  token: string,
  content: string,
  coachEmail: string,
): Promise<{ fileId: string; folderId: string }> {
  const folderId = await getOrCreateCoachFolder(token, coachEmail);

  // Check for existing files — never create duplicates
  const existingRes = await driveRequest(token,
    `https://www.googleapis.com/drive/v3/files?q=name='${COACH_FILE_NAME}' and '${folderId}' in parents and trashed=false&fields=files(id,modifiedTime)&orderBy=modifiedTime desc&pageSize=10`
  );
  const existingData = await existingRes.json();
  const existingFiles: { id: string; modifiedTime: string }[] = existingData.files || [];

  let fileId: string;
  if (existingFiles.length > 0) {
    // Reuse the most recently modified file
    fileId = existingFiles[0].id;
    await writeSharedFile(token, fileId, content);
    // Delete any stale duplicates
    for (const f of existingFiles.slice(1)) {
      try { await deleteFile(token, f.id); } catch { /* best-effort */ }
    }
  } else {
    // No existing file — create one
    const metadata = { name: COACH_FILE_NAME, mimeType: 'application/json', parents: [folderId] };
    const boundary = 'ape_coach_boundary';
    const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${content}\r\n--${boundary}--`;
    const res = await driveRequest(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
    const file = await res.json();
    fileId = file.id;
  }

  // Share the FOLDER with the coach — triggers Google email notification
  // If already shared, the permissions API returns an error we can safely ignore
  try {
    const permRes = await fetch(`https://www.googleapis.com/drive/v3/files/${folderId}/permissions?sendNotificationEmail=${existingFiles.length === 0}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'writer', type: 'user', emailAddress: coachEmail }),
    });
    if (!permRes.ok) {
      const errBody = await permRes.text().catch(() => '');
      // "already shared" errors (400/409) are not fatal — the coach still has access
      const alreadyShared = permRes.status === 400 && (errBody.includes('sharee') || errBody.includes('already')) || permRes.status === 409;
      if (!alreadyShared) {
        console.error('Permission grant failed:', permRes.status, errBody);
        throw new Error(`Failed to share with ${coachEmail}: ${permRes.status}. Make sure the email is a valid Google account.`);
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('Failed to share')) throw err;
    console.error('Permission grant error:', err);
    throw new Error(`Failed to share with ${coachEmail}. Check the email address.`, { cause: err });
  }

  return { fileId, folderId };
}

export async function readSharedFile(token: string, fileId: string): Promise<string> {
  const res = await driveRequest(token, `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`);
  return res.text();
}

export async function writeSharedFile(token: string, fileId: string, content: string): Promise<void> {
  await driveRequest(token, `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: content,
  });
}



export async function deleteFile(token: string, fileId: string): Promise<void> {
  await driveRequest(token, `https://www.googleapis.com/drive/v3/files/${fileId}`, { method: 'DELETE' });
}

// Immediately revokes a specific user's share permission on a file/folder.
// Must be called before deleteFile — trashing a file does NOT revoke active share permissions.
export async function revokeSharePermission(token: string, fileId: string, email: string): Promise<void> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}/permissions?fields=permissions(id,emailAddress)`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) return;
  const data = await res.json();
  const perm = (data.permissions as { id: string; emailAddress?: string }[] || [])
    .find((p) => p.emailAddress?.toLowerCase() === email.toLowerCase());
  if (!perm) return;
  await fetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}/permissions/${perm.id}`,
    { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
  );
}

// --- Coach photo folder (inside each coach's isolated share folder) ---
// No module-level cache here: each coach relationship has its own parentFolderId,
// so caching a single folder id would leak one coach's photo folder onto another's.

export async function createPhotoFolder(token: string, parentFolderId?: string): Promise<string> {
  const parentId = parentFolderId || await getOrCreateCoachShareFolder(token);

  const searchRes = await driveRequest(
    token,
    `https://www.googleapis.com/drive/v3/files?q=name='${COACH_PHOTO_SUBFOLDER}' and '${parentId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false&fields=files(id)&pageSize=1`,
  );
  const searchData = await searchRes.json();
  if (searchData.files?.[0]) {
    return searchData.files[0].id;
  }

  const res = await driveRequest(token, 'https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: COACH_PHOTO_SUBFOLDER, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] }),
  });
  const folder = await res.json();
  return folder.id;
}

export async function findSharedClientFolders(token: string): Promise<{ folderId: string; ownerEmail: string; ownerName: string }[]> {
  try {
    const res = await driveRequest(token,
      `https://www.googleapis.com/drive/v3/files?q=name='${COACH_SHARE_FOLDER}' and mimeType='application/vnd.google-apps.folder' and sharedWithMe=true and trashed=false&fields=files(id,owners)&pageSize=50`
    );
    const data = await res.json();
    return (data.files || []).map((f: { id: string; owners?: { emailAddress?: string; displayName?: string }[] }) => ({
      folderId: f.id,
      ownerEmail: f.owners?.[0]?.emailAddress || '',
      ownerName: f.owners?.[0]?.displayName || '',
    }));
  } catch {
    return [];
  }
}

export async function getFileParentFolder(token: string, fileId: string): Promise<string | null> {
  try {
    const res = await driveRequest(token, `https://www.googleapis.com/drive/v3/files/${fileId}?fields=parents`);
    const data = await res.json();
    return (data.parents as string[])?.[0] || null;
  } catch {
    return null;
  }
}

export async function findDataFileInFolder(token: string, folderId: string): Promise<string | null> {
  try {
    // Sort by modifiedTime desc so we always read the most recently updated file
    // (guards against stale duplicates the client hasn't cleaned up yet)
    const res = await driveRequest(token,
      `https://www.googleapis.com/drive/v3/files?q=name='${COACH_FILE_NAME}' and '${folderId}' in parents and trashed=false&fields=files(id)&orderBy=modifiedTime desc&pageSize=1`
    );
    const data = await res.json();
    return data.files?.[0]?.id || null;
  } catch {
    return null;
  }
}

export async function fetchDriveImage(token: string, fileId: string): Promise<string> {
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Photo fetch failed: ${res.status}`);
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function uploadPhotoToFolder(
  token: string,
  folderId: string,
  _photoId: string,
  imageData: string,
  fileName: string,
): Promise<string> {
  const compressed = await compressBase64Image(imageData, 600, 0.7);

  // Convert data URL to binary
  const b64 = compressed.split(',')[1] || '';
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const blob = new Blob([bytes], { type: 'image/jpeg' });

  const metadata = JSON.stringify({ name: fileName, parents: [folderId] });
  const boundary = 'ape_photo_upload';

  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    metadata,
    `\r\n--${boundary}\r\nContent-Type: image/jpeg\r\n\r\n`,
    blob,
    `\r\n--${boundary}--`,
  ]);

  const res = await driveRequest(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webContentLink', {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  const file = await res.json();
  return file.id;
}

function compressBase64Image(dataUrl: string, maxWidth: number, quality: number): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let w = img.width;
      let h = img.height;
      if (w > maxWidth) { h = Math.round((h * maxWidth) / w); w = maxWidth; }
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(dataUrl); return; }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl.startsWith('data:') ? dataUrl : `data:image/jpeg;base64,${dataUrl}`;
  });
}

async function compressPhotosForSync(
  photos: { imageData: string; [key: string]: unknown }[],
): Promise<unknown[]> {
  return Promise.all(
    photos.map(async (photo) => {
      try {
        const compressed = await compressBase64Image(photo.imageData, 400, 0.6);
        return { ...photo, imageData: compressed };
      } catch {
        return photo;
      }
    }),
  );
}

export async function gatherCoachData(profileId?: string): Promise<object> {
  const db = await getDB();
  const [allWorkouts, allFood, allMeasurements, allPhotos, allPrograms, allCheckIns, allSteps, allWater] = await Promise.all([
    db.getAll('workoutSessions'),
    db.getAll('foodEntries'),
    db.getAll('measurements'),
    db.getAll('progressPhotos'),
    db.getAll('programs'),
    db.getAll('checkIns'),
    db.getAll('steps'),
    db.getAll('water'),
  ]);

  const profiles = JSON.parse(localStorage.getItem('fitos-profiles') || '[]');
  // Use the explicitly passed profileId, then the active profile, then the first profile
  const activeProfileId = localStorage.getItem('fitos-active-profile');
  const profile = profileId
    ? profiles.find((p: { id: string }) => p.id === profileId)
    : (profiles.find((p: { id: string }) => p.id === activeProfileId) || profiles[0]);
  const pid = profile?.id;

  const filter = <T extends { profileId: string }>(arr: T[]) => pid ? arr.filter((x) => x.profileId === pid) : arr;

  return {
    _apeCoachShare: true,
    version: 3,
    updatedAt: new Date().toISOString(),
    profile: profile || {},
    workoutSessions: filter(allWorkouts as { profileId: string }[]),
    foodEntries: filter(allFood as { profileId: string }[]),
    measurements: filter(allMeasurements as { profileId: string }[]),
    checkIns: filter(allCheckIns as { profileId: string }[]),
    steps: filter(allSteps as { profileId: string }[]),
    water: filter(allWater as { profileId: string }[]),
    progressPhotos: await compressPhotosForSync(
      (filter(allPhotos as { profileId: string }[]) as unknown) as { imageData: string; [key: string]: unknown }[]
    ),
    programs: allPrograms,
    pendingChanges: null,
    clientResponse: null,
  };
}

// --- Sync (appDataFolder) ---

// In-progress state that only makes sense on the device that created it. An open
// workout (with its typed-in sets) or a running rest timer, restored on another
// device, points at things that device may not have.
const DEVICE_ONLY_KEYS = ['fitos-active-workout', 'fitos-active-workout-inputs', 'fitos-rest-timer'];

const SENSITIVE_KEYS = ['fitos-usda-key', 'fitos-claude-key', 'fitos-claude-enabled'];

// fitos-* keys that are never synced as settings: the profile list (synced on its
// own), device-specific state, and API keys.
const SKIP_SYNC = new Set([
  'fitos-profiles',          // synced separately
  'fitos-active-profile',    // device-specific
  'fitos-google-user',       // device-specific auth cache
  'fitos-last-synced',       // device-specific
  'fitos-last-backup',       // device-specific (when this device last saved a backup file)
  ...DEVICE_ONLY_KEYS,
  ...SENSITIVE_KEYS,
]);

// Per-profile collections, stored as `<prefix><profileId>` and synced through
// profileExtras rather than settings.
const COLLECTION_PREFIXES: Record<Collection, string> = {
  foodHistory: 'fitos-food-history-',
  savedMeals: 'fitos-saved-meals-',
  recipes: 'fitos-recipes-',
  foodNotes: 'fitos-food-notes-',
  mealPlans: 'fitos-meal-plans-',
};

/** Whether a localStorage key travels in a sync payload's settings. */
export function isSyncedSettingKey(key: string): boolean {
  return key.startsWith('fitos-')
    && !SKIP_SYNC.has(key)
    && !Object.values(COLLECTION_PREFIXES).some((prefix) => key.startsWith(prefix));
}

export async function gatherAllData(googleEmail?: string): Promise<object> {
  const allProfiles = JSON.parse(localStorage.getItem('fitos-profiles') || '[]') as { id: string; googleEmail?: string }[];
  const profiles = googleEmail
    ? allProfiles.filter((p) => p.googleEmail === googleEmail)
    : allProfiles;
  return {
    _apeSync: true,
    version: 2,
    syncedAt: new Date().toISOString(),
    ...(await gatherProfilesData(profiles)),
  };
}

// Everything that belongs to `profiles`, in the shape restoreAllData reads back.
// Shared by Drive sync and backup files.
export async function gatherProfilesData(profiles: { id: string }[]): Promise<Record<string, unknown>> {
  const db = await getDB();
  const profileIds = new Set(profiles.map((p) => p.id));

  const [allWorkouts, allFood, allMeasurements, allPhotos, allPrograms, allCheckIns, allSteps, allWater] = await Promise.all([
    db.getAll('workoutSessions'),
    db.getAll('foodEntries'),
    db.getAll('measurements'),
    db.getAll('progressPhotos'),
    db.getAll('programs'),
    db.getAll('checkIns'),
    db.getAll('steps'),
    db.getAll('water'),
  ]);

  const workoutSessions = allWorkouts.filter((w: { profileId: string }) => profileIds.has(w.profileId));
  const foodEntries = allFood.filter((f: { profileId: string }) => profileIds.has(f.profileId));
  const measurements = allMeasurements.filter((m: { profileId: string }) => profileIds.has(m.profileId));
  const progressPhotos = allPhotos.filter((p: { profileId: string }) => profileIds.has(p.profileId));
  const checkIns = allCheckIns.filter((c: { profileId: string }) => profileIds.has(c.profileId));
  const steps = allSteps.filter((s: { profileId: string }) => profileIds.has(s.profileId));
  const waterEntries = allWater.filter((w: { profileId: string }) => profileIds.has(w.profileId));

  // Sync all fitos-* localStorage keys except sensitive/device-specific ones.
  // Sorted because localStorage doesn't promise a key order, and an unchanged device
  // must serialize identically for GoogleAuthContext to tell it has nothing new.
  const settingKeys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && isSyncedSettingKey(key)) settingKeys.push(key);
  }
  const settings: Record<string, string | null> = {};
  for (const key of settingKeys.sort()) {
    settings[key] = localStorage.getItem(key);
  }

  const profileExtras: Record<string, Record<string, string | null>> = {};
  for (const p of profiles) {
    profileExtras[p.id] = {
      foodHistory: localStorage.getItem(`fitos-food-history-${p.id}`),
      savedMeals: localStorage.getItem(`fitos-saved-meals-${p.id}`),
      recipes: localStorage.getItem(`fitos-recipes-${p.id}`),
      foodNotes: localStorage.getItem(`fitos-food-notes-${p.id}`),
      mealPlans: localStorage.getItem(`fitos-meal-plans-${p.id}`),
    };
  }

  return {
    profiles,
    settings,
    profileExtras,
    workoutSessions,
    foodEntries,
    measurements,
    progressPhotos,
    checkIns,
    steps,
    water: waterEntries,
    programs: allPrograms.filter((p) => !p.isBuiltIn),
  };
}

// Reads a dated Drive snapshot or a backup file into this device. (Loading the
// Drive sync file itself merges item by item instead: see applySyncItems and
// utils/syncMerge.ts.)
// - `fillMissingOnly` (a dated snapshot) brings back only what this device lacks
//   (entries, profiles, settings), so it can't roll back later changes.
// - without it (a backup file): its profiles join the ones here, and its
//   entries, settings and collections are added or overwrite what's here.
export async function restoreAllData(
  data: Record<string, unknown>,
  options: { fillMissingOnly?: boolean } = {},
): Promise<void> {
  const db = await getDB();
  const fillMissingOnly = options.fillMissingOnly ?? false;
  const restoreItem = (key: string, value: string) => {
    if (fillMissingOnly && localStorage.getItem(key) !== null) return;
    localStorage.setItem(key, value);
  };

  if (data.profiles && Array.isArray(data.profiles)) {
    const existingProfiles = JSON.parse(localStorage.getItem('fitos-profiles') || '[]') as { id: string }[];
    const driveProfiles = data.profiles as { id: string }[];
    const driveIds = new Set(driveProfiles.map((p) => p.id));
    let merged: { id: string }[];
    if (fillMissingOnly) {
      const existingIds = new Set(existingProfiles.map((p) => p.id));
      merged = [...existingProfiles, ...driveProfiles.filter((p) => !existingIds.has(p.id))];
    } else {
      merged = [...existingProfiles.filter((p) => !driveIds.has(p.id)), ...driveProfiles];
    }
    localStorage.setItem('fitos-profiles', JSON.stringify(merged));
  }

  if (data.settings && typeof data.settings === 'object') {
    const s = data.settings as Record<string, string | null>;
    for (const [key, val] of Object.entries(s)) {
      // Device-only keys are skipped too: older payloads still carry them.
      if (val != null && !SENSITIVE_KEYS.includes(key) && !DEVICE_ONLY_KEYS.includes(key)) restoreItem(key, val);
    }
  }

  if (data.profileExtras && typeof data.profileExtras === 'object') {
    for (const [profileId, extras] of Object.entries(data.profileExtras as Record<string, Record<string, string | null>>)) {
      if (extras.foodHistory) restoreItem(`fitos-food-history-${profileId}`, extras.foodHistory);
      if (extras.savedMeals) restoreItem(`fitos-saved-meals-${profileId}`, extras.savedMeals);
      if (extras.recipes) restoreItem(`fitos-recipes-${profileId}`, extras.recipes);
      if (extras.foodNotes) restoreItem(`fitos-food-notes-${profileId}`, extras.foodNotes);
      if (extras.mealPlans) restoreItem(`fitos-meal-plans-${profileId}`, extras.mealPlans);
    }
  }

  const stores = ['workoutSessions', 'foodEntries', 'measurements', 'progressPhotos', 'checkIns', 'steps', 'water', 'programs'] as const;
  for (const store of stores) {
    const items = data[store];
    if (Array.isArray(items)) {
      const existingKeys = fillMissingOnly ? new Set(await db.getAllKeys(store)) : null;
      for (const item of items) {
        if (existingKeys?.has(item.id)) continue;
        await db.put(store, item);
      }
    }
  }
}

// Writes the outcome of an item-by-item merge (utils/syncMerge.ts) to this
// device: `puts` are written, `removals` removed. Profiles are added, replaced
// or unlisted in the profile list (unlisting leaves their entries in the
// database); collections are rewritten in their stored order with new entries
// at the end; logged records are put or deleted one by one.
export async function applySyncItems(puts: Map<ItemKey, unknown>, removals: Iterable<ItemKey>): Promise<void> {
  const removed = new Set(removals);
  const changed = [...new Set([...puts.keys(), ...removed])];
  if (changed.length === 0) return;
  const refs = changed.map((key) => ({ key, ref: parseItemKey(key) }));

  const profileChanges = refs.filter(({ ref }) => ref.kind === 'prof');
  if (profileChanges.length > 0) {
    const list = JSON.parse(localStorage.getItem('fitos-profiles') || '[]') as { id: string }[];
    const listed = new Set(list.map((p) => p.id));
    const next = list
      .filter((p) => !removed.has(itemKey('prof', '', '', p.id)))
      .map((p) => {
        const key = itemKey('prof', '', '', p.id);
        return puts.has(key) ? puts.get(key) as { id: string } : p;
      });
    for (const { key, ref } of profileChanges) {
      if (puts.has(key) && !listed.has(ref.id)) next.push(puts.get(key) as { id: string });
    }
    localStorage.setItem('fitos-profiles', JSON.stringify(next));
  }

  for (const { key, ref } of refs) {
    if (ref.kind !== 'set' || !isSyncedSettingKey(ref.id)) continue;
    if (removed.has(key)) localStorage.removeItem(ref.id);
    else localStorage.setItem(ref.id, String(puts.get(key)));
  }

  const collections = new Map<string, { collection: Collection; profileId: string }>();
  for (const { ref } of refs) {
    if (ref.kind === 'col' && ref.scope in COLLECTION_PREFIXES) {
      collections.set(`${ref.scope}\u001f${ref.profileId}`, { collection: ref.scope as Collection, profileId: ref.profileId });
    }
  }
  for (const { collection, profileId } of collections.values()) {
    const storageKey = `${COLLECTION_PREFIXES[collection]}${profileId}`;
    // Unreadable text here can't be merged into; the merge already took the
    // other device's entries for it.
    const entries = collectionEntries(collection, localStorage.getItem(storageKey)) ?? [];
    const out: [string, unknown][] = [];
    const kept = new Set<string>();
    for (const [id, value] of entries) {
      const key = itemKey('col', collection, profileId, id);
      kept.add(key);
      if (removed.has(key)) continue;
      out.push([id, puts.has(key) ? puts.get(key) : value]);
    }
    for (const { key, ref } of refs) {
      if (ref.kind === 'col' && ref.scope === collection && ref.profileId === profileId && puts.has(key) && !kept.has(key)) {
        out.push([ref.id, puts.get(key)]);
      }
    }
    localStorage.setItem(
      storageKey,
      JSON.stringify(collection === 'foodNotes' ? Object.fromEntries(out) : out.map(([, value]) => value)),
    );
  }

  const db = await getDB();
  for (const { key, ref } of refs) {
    if (ref.kind !== 'rec') continue;
    const store = ref.scope as RecordStore;
    if (removed.has(key)) await db.delete(store, ref.id);
    else await db.put(store, puts.get(key) as never);
  }
}

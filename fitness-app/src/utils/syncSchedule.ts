// When a lapsed Google connection is worth renewing for a Drive backup.
//
// Google's access token lasts an hour and a new one only comes through a popup
// during a tap (see utils/googleAuth.ts). Renewing on every save after that hour
// flashed the popup several times a day, so changes now wait on this device
// until the last backup is this old, and the next tap after that reconnects.
// Sync Now and the sync banner still reconnect straight away.
export const RECONNECT_AFTER_MS = 6 * 60 * 60 * 1000;

/** When the next automatic reconnect is due, or null when it's due now. */
export function nextReconnectAt(lastSynced: string | null, now = Date.now()): number | null {
  if (!lastSynced) return null;
  const last = Date.parse(lastSynced);
  // An unreadable time, or one in the future (the clock moved back), counts as
  // overdue so a backup can never be put off indefinitely.
  if (!Number.isFinite(last) || last > now) return null;
  const due = last + RECONNECT_AFTER_MS;
  return due > now ? due : null;
}

/** True when changes waiting on a lapsed Google connection should reconnect on the next tap. */
export function backupOverdue(lastSynced: string | null, now = Date.now()): boolean {
  return nextReconnectAt(lastSynced, now) === null;
}

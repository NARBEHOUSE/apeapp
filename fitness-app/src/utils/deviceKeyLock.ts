// Locks an AI API key for storage on this device only (see apiKeyManager.ts).
//
// The lock is an AES-GCM key the browser creates as non-extractable: the app
// can ask the browser to lock and unlock with it, but no script can export the
// lock itself. So the stored record is scrambled bytes plus a lock nobody can
// copy out, and a dump of the site's storage does not reveal the key.
//
// Limits, stated plainly: a script already running inside the app could ask
// the browser to unlock, exactly as the app does, and someone with the
// device's files and forensic tools could dig the lock out of the browser's
// storage. Keeping outside scripts out of the app is what guards the first.

export interface LockedKey {
  /** Non-extractable AES-GCM key; IndexedDB stores it as is. */
  lock: CryptoKey;
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
}

export async function lockKey(plain: string): Promise<LockedKey> {
  const lock = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, lock, new TextEncoder().encode(plain));
  return { lock, iv, data };
}

export async function unlockKey(locked: LockedKey): Promise<string> {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: locked.iv }, locked.lock, locked.data);
  return new TextDecoder().decode(plain);
}

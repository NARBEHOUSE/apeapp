// SHA-256 of a backup payload minus its timestamp field, so two snapshots of
// unchanged data compare equal and nothing gets rewritten needlessly. Null where
// crypto.subtle is unavailable (plain-HTTP LAN testing), which callers treat as
// "changed".
export async function hashPayload(data: object, timestampKey: string): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null;
  const rest: Record<string, unknown> = { ...data };
  delete rest[timestampKey];
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(rest)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Item-by-item merge of Drive's copy into this device's data.
//
// A sync payload (gatherAllData, or the file in Drive) is cut into items: one per
// profile, setting, food-library food, saved meal, recipe, meal plan, food note,
// and logged record. Each item gets a fingerprint. A device remembers the
// fingerprints of the last copy it and Drive agreed on (the "base"), so when it
// loads another device's upload it can tell, item by item, which side changed:
//
// - changed only on the other device: take the other device's version, or remove
//   the item if the other device removed it;
// - changed only here: keep this device's version (the next upload carries it);
// - changed on both: keep this device's version and put the other one in the
//   sync bin, except that an edit beats a removal.
//
// Removals only travel when the other device's upload descends from this
// device's base (see chooseBase). With no base yet (first sign-in, or the first
// load after updating) nothing is removed and Drive's version wins where both
// have an item, which is how loading worked before.
//
// Nothing in here touches storage; googleDrive.ts reads and writes, and
// GoogleAuthContext.tsx decides when.

export type ItemKey = string;
export type Prints = Record<ItemKey, string>;

const SEP = '\u001f';

export const RECORD_STORES = ['workoutSessions', 'foodEntries', 'measurements', 'progressPhotos', 'checkIns', 'steps', 'water', 'programs'] as const;
export type RecordStore = typeof RECORD_STORES[number];

export const COLLECTIONS = ['foodHistory', 'savedMeals', 'recipes', 'foodNotes', 'mealPlans'] as const;
export type Collection = typeof COLLECTIONS[number];

type Kind = 'prof' | 'set' | 'col' | 'rec';

export interface ItemRef {
  kind: Kind;
  /** The record store or collection name; empty for profiles and settings. */
  scope: string;
  /** The owning profile; empty for profiles, settings and programs. */
  profileId: string;
  id: string;
}

export function itemKey(kind: Kind, scope: string, profileId: string, id: string): ItemKey {
  return [kind, scope, profileId, id].join(SEP);
}

export function parseItemKey(key: ItemKey): ItemRef {
  const [kind, scope = '', profileId = '', ...rest] = key.split(SEP);
  return { kind: kind as Kind, scope, profileId, id: rest.join(SEP) };
}

// --- Fingerprints ---

/** JSON.stringify with object keys sorted, so equal data always prints the same. */
export function stableStringify(value: unknown): string {
  if (value !== null && typeof value === 'object' && typeof (value as { toJSON?: unknown }).toJSON === 'function') {
    return stableStringify((value as { toJSON: () => unknown }).toJSON());
  }
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) {
    return `[${value.map((v) => (v === undefined || typeof v === 'function' ? 'null' : stableStringify(v))).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined && typeof obj[k] !== 'function').sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

// cyrb53: a fast 53-bit string hash. Only compares versions of one item, so a
// cryptographic hash isn't needed.
function cyrb53(str: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export function fingerprint(value: unknown): string {
  const text = stableStringify(value);
  return `${text.length.toString(36)}.${cyrb53(text)}`;
}

// --- Cutting a payload into items ---

/**
 * The entries of one stored collection, keyed the way the merge compares them,
 * in stored order. Null when the stored text can't be read as that collection.
 */
export function collectionEntries(collection: Collection, raw: string | null | undefined): [string, unknown][] | null {
  if (raw == null || raw === '') return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (collection === 'foodNotes') {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return Object.entries(parsed as Record<string, unknown>);
  }
  if (!Array.isArray(parsed)) return null;
  const seen = new Map<string, number>();
  return parsed.map((entry, index) => {
    const e = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    // The food library is keyed by name (saveFoodToHistory dedupes on it); the
    // rest carry ids. Anything unexpected still gets a stable-enough key.
    let key = collection === 'foodHistory'
      ? (typeof e.name === 'string' ? e.name.trim().toLowerCase() : `\u0000${index}`)
      : (typeof e.id === 'string' && e.id ? e.id : `\u0000${index}`);
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    if (n > 0) key = `${key}\u0000${n}`;
    return [key, entry];
  });
}

export interface Itemized {
  items: Map<ItemKey, unknown>;
  /** `${collection}${SEP}${profileId}` of collections that couldn't be read. */
  unreadable: Set<string>;
}

function unreadableId(collection: string, profileId: string): string {
  return `${collection}${SEP}${profileId}`;
}

/** Cuts a sync payload into items. `isSyncedSetting` filters the settings. */
export function itemizePayload(payload: Record<string, unknown>, isSyncedSetting: (key: string) => boolean): Itemized {
  const items = new Map<ItemKey, unknown>();
  const unreadable = new Set<string>();

  if (Array.isArray(payload.profiles)) {
    for (const p of payload.profiles as { id?: unknown }[]) {
      if (p && typeof p.id === 'string') items.set(itemKey('prof', '', '', p.id), p);
    }
  }

  if (payload.settings && typeof payload.settings === 'object') {
    for (const [key, value] of Object.entries(payload.settings as Record<string, unknown>)) {
      if (typeof value === 'string' && isSyncedSetting(key)) items.set(itemKey('set', '', '', key), value);
    }
  }

  if (payload.profileExtras && typeof payload.profileExtras === 'object') {
    for (const [pid, extras] of Object.entries(payload.profileExtras as Record<string, Record<string, unknown>>)) {
      if (!extras || typeof extras !== 'object') continue;
      for (const collection of COLLECTIONS) {
        const raw = extras[collection];
        const entries = collectionEntries(collection, typeof raw === 'string' ? raw : null);
        if (!entries) {
          unreadable.add(unreadableId(collection, pid));
          continue;
        }
        for (const [id, value] of entries) items.set(itemKey('col', collection, pid, id), value);
      }
    }
  }

  for (const store of RECORD_STORES) {
    const records = payload[store];
    if (!Array.isArray(records)) continue;
    for (const r of records as { id?: unknown; profileId?: unknown; isBuiltIn?: unknown }[]) {
      if (!r || (typeof r.id !== 'string' && typeof r.id !== 'number')) continue;
      if (store === 'programs' && r.isBuiltIn) continue;
      const pid = store === 'programs' ? '' : String(r.profileId ?? '');
      items.set(itemKey('rec', store, pid, String(r.id)), r);
    }
  }

  return { items, unreadable };
}

export function printsOf(itemized: Itemized): Prints {
  const prints: Prints = {};
  for (const [key, value] of itemized.items) prints[key] = fingerprint(value);
  return prints;
}

// --- Choosing the base ---

export interface SyncBase {
  version: string;
  prints: Prints;
}

/**
 * Which remembered copy to compare against. `lineage` is the list of Drive
 * versions the loaded upload descends from (newest first), or null for an upload
 * from an older APE that didn't record one. Removals travel only when the base is
 * in that list: otherwise the upload may simply predate items this device added
 * (two devices saving at nearly the same moment), and removing those would lose
 * them.
 */
export function chooseBase(
  confirmed: SyncBase | null,
  pending: SyncBase | null,
  lineage: string[] | null,
): { base: Prints | null; allowRemovals: boolean } {
  const ancestors = new Set(lineage ?? []);
  if (pending && ancestors.has(pending.version)) return { base: pending.prints, allowRemovals: true };
  if (confirmed && ancestors.has(confirmed.version)) return { base: confirmed.prints, allowRemovals: true };
  const fallback = confirmed ?? pending;
  return { base: fallback ? fallback.prints : null, allowRemovals: false };
}

// --- The merge ---

export interface MergeInput {
  local: Itemized;
  remote: Itemized;
  /** Null on a first load: nothing agreed yet, so Drive's version wins. */
  base: Prints | null;
  allowRemovals: boolean;
  /**
   * First load only (no base): this account's profiles added here since this
   * device last saw Drive (kept even though Drive lacks them), and profiles
   * deleted here (not brought back). Profiles here that Drive lacks otherwise go.
   */
  firstLoadProfiles?: { keep: Set<string>; skip: Set<string> };
}

export interface MergeResult {
  /** Values to write on this device. */
  puts: Map<ItemKey, unknown>;
  /** Items to remove from this device, with the value being removed. */
  removals: Map<ItemKey, unknown>;
  /** Versions that lost a conflict and belong in the sync bin. */
  replaced: { key: ItemKey; value: unknown }[];
  /** This account's profiles after the merge. */
  profileIds: Set<string>;
}

// The food library's use count and last-used time change whenever a food is
// logged, so two devices using the same food isn't a real conflict: keep the
// higher count and later time, and only bin the other version if something else
// differs.
function resolveConflict(key: ItemKey, preferred: unknown, other: unknown): { value: unknown; lost?: unknown } {
  const ref = parseItemKey(key);
  if (ref.kind === 'col' && ref.scope === 'foodHistory' && preferred && other && typeof preferred === 'object' && typeof other === 'object') {
    const p = preferred as Record<string, unknown>;
    const o = other as Record<string, unknown>;
    const strip = (f: Record<string, unknown>) => ({ ...f, frequency: undefined, lastUsed: undefined });
    const frequency = Math.max(Number(p.frequency) || 0, Number(o.frequency) || 0);
    const lastUsed = [p.lastUsed, o.lastUsed].filter((t): t is string => typeof t === 'string').sort().pop() ?? p.lastUsed;
    const value = { ...p, frequency, lastUsed };
    return stableStringify(strip(p)) === stableStringify(strip(o)) ? { value } : { value, lost: other };
  }
  return { value: preferred, lost: other };
}

export function mergeSync(input: MergeInput): MergeResult {
  const { local, remote, base, allowRemovals } = input;
  const puts = new Map<ItemKey, unknown>();
  const removals = new Map<ItemKey, unknown>();
  const replaced: { key: ItemKey; value: unknown }[] = [];

  const localPrints = new Map<ItemKey, string>();
  const remotePrints = new Map<ItemKey, string>();
  for (const [k, v] of local.items) localPrints.set(k, fingerprint(v));
  for (const [k, v] of remote.items) remotePrints.set(k, fingerprint(v));

  const keys = new Set<ItemKey>([...local.items.keys(), ...remote.items.keys(), ...(base ? Object.keys(base) : [])]);

  const decide = (key: ItemKey) => {
    const lp = localPrints.get(key);
    const rp = remotePrints.get(key);
    if (lp === rp) return;
    const l = local.items.get(key);
    const r = remote.items.get(key);
    const ref = parseItemKey(key);
    const localUnreadable = ref.kind === 'col' && local.unreadable.has(unreadableId(ref.scope, ref.profileId));
    const remoteUnreadable = ref.kind === 'col' && remote.unreadable.has(unreadableId(ref.scope, ref.profileId));

    const take = (value: unknown) => {
      if (fingerprint(value) !== lp) puts.set(key, value);
    };

    if (!base) {
      // First load: Drive's version wins, nothing is removed except profiles
      // (see firstLoadProfiles).
      if (ref.kind === 'prof' && input.firstLoadProfiles) {
        const { keep, skip } = input.firstLoadProfiles;
        if (rp === undefined) {
          if (!keep.has(ref.id)) removals.set(key, l);
          return;
        }
        if (lp === undefined && skip.has(ref.id)) return;
      }
      if (rp === undefined) return;
      if (lp === undefined) {
        take(r);
        return;
      }
      const { value, lost } = resolveConflict(key, r, l);
      take(value);
      if (lost !== undefined) replaced.push({ key, value: lost });
      return;
    }

    const bp = base[key];
    if (lp === bp || (localUnreadable && rp !== undefined)) {
      // Unchanged here (or unreadable here): the other device's version stands.
      if (rp !== undefined) take(r);
      else if (allowRemovals && !remoteUnreadable) removals.set(key, l);
      return;
    }
    if (rp === bp) return; // changed only here
    // Changed on both sides. An edit beats a removal.
    if (lp === undefined) {
      take(r);
      return;
    }
    if (rp === undefined) return;
    const { value, lost } = resolveConflict(key, l, r);
    take(value);
    if (lost !== undefined) replaced.push({ key, value: lost });
  };

  // Profiles first: their outcome decides which entries take part.
  const profileKeys = [...keys].filter((k) => parseItemKey(k).kind === 'prof');
  for (const key of profileKeys) decide(key);
  const profileIds = new Set<string>();
  for (const key of profileKeys) {
    const present = puts.has(key) || (local.items.has(key) && !removals.has(key));
    if (present) profileIds.add(parseItemKey(key).id);
  }

  for (const key of keys) {
    const ref = parseItemKey(key);
    if (ref.kind === 'prof') continue;
    // Entries of a profile that isn't listed after the merge are left alone:
    // deleting a profile only unlists it, and its entries must never be removed
    // as a side effect on another device.
    if (ref.profileId && !profileIds.has(ref.profileId)) continue;
    decide(key);
  }

  return { puts, removals, replaced, profileIds };
}

/**
 * Whether removals from the other device are many enough to ask first: more
 * than 25 items, or at least 5 that are over a tenth of one kind of item here.
 */
export function removalsNeedConfirming(removalKeys: ItemKey[], local: Itemized): boolean {
  if (removalKeys.length > 25) return true;
  const group = (k: ItemKey) => {
    const ref = parseItemKey(k);
    return `${ref.kind}:${ref.scope}`;
  };
  const totals = new Map<string, number>();
  for (const k of local.items.keys()) totals.set(group(k), (totals.get(group(k)) ?? 0) + 1);
  const removed = new Map<string, number>();
  for (const k of removalKeys) removed.set(group(k), (removed.get(group(k)) ?? 0) + 1);
  for (const [g, n] of removed) {
    if (n >= 5 && n > 0.1 * (totals.get(g) ?? 0)) return true;
  }
  return false;
}

// --- Words for people ---

const NOUNS: Record<string, [string, string]> = {
  'rec:workoutSessions': ['workout', 'workouts'],
  'rec:foodEntries': ['food entry', 'food entries'],
  'rec:measurements': ['measurement', 'measurements'],
  'rec:progressPhotos': ['progress photo', 'progress photos'],
  'rec:checkIns': ['check-in', 'check-ins'],
  'rec:steps': ['step entry', 'step entries'],
  'rec:water': ['water entry', 'water entries'],
  'rec:programs': ['program or workout', 'programs and workouts'],
  'col:foodHistory': ['food library item', 'food library items'],
  'col:savedMeals': ['saved meal', 'saved meals'],
  'col:recipes': ['recipe', 'recipes'],
  'col:foodNotes': ['food note', 'food notes'],
  'col:mealPlans': ['meal plan', 'meal plans'],
  'set:': ['setting', 'settings'],
  'prof:': ['profile', 'profiles'],
};

function noun(ref: ItemRef, count: number): string {
  const pair = NOUNS[`${ref.kind}:${ref.scope}`] ?? ['item', 'items'];
  return count === 1 ? pair[0] : pair[1];
}

/** "12 food entries and 2 workouts" */
export function summarizeItems(keys: ItemKey[]): string {
  const counts = new Map<string, { ref: ItemRef; n: number }>();
  for (const k of keys) {
    const ref = parseItemKey(k);
    const g = `${ref.kind}:${ref.scope}`;
    const c = counts.get(g);
    if (c) c.n++;
    else counts.set(g, { ref, n: 1 });
  }
  const parts = [...counts.values()].sort((a, b) => b.n - a.n).map(({ ref, n }) => `${n} ${noun(ref, n)}`);
  if (parts.length <= 1) return parts[0] ?? '0 items';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** A short description of one item, for the sync bin list. */
export function describeItem(key: ItemKey, value: unknown): string {
  const ref = parseItemKey(key);
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const name = typeof v.name === 'string' && v.name ? v.name : '';
  const date = typeof v.date === 'string' ? v.date : '';
  const what = noun(ref, 1);
  const label = what.charAt(0).toUpperCase() + what.slice(1);
  switch (ref.kind) {
    case 'set':
      return `${label}: ${ref.id.replace(/^fitos-/, '')}`;
    case 'col':
      if (ref.scope === 'foodNotes') return `${label} for ${ref.id}`;
      return name ? `${label}: ${name}` : label;
    default: {
      const detail = name
        || (ref.scope === 'water' && v.amount != null ? `${v.amount} ${typeof v.unit === 'string' ? v.unit : ''}`.trim() : '')
        || (ref.scope === 'steps' && v.steps != null ? `${v.steps} steps` : '');
      return [label + (detail ? `: ${detail}` : ''), date].filter(Boolean).join(', ');
    }
  }
}

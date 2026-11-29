// The setlist: the songs of a gig in playing order, each with the preset to play it on and
// the way its chords were shown when it was added.

export type SetlistEntry = {
  songId: string;
  /** a built-in or saved preset; null leaves the sound as it is */
  presetId: string | null;
  /** how the song's chords are shown: transposed, as 1·4·5, in an easy key */
  transpose: number;
  three: boolean;
  easy: boolean;
};

export function addEntry(list: SetlistEntry[], entry: SetlistEntry): SetlistEntry[] {
  return [...list, entry];
}

export function removeEntry(list: SetlistEntry[], index: number): SetlistEntry[] {
  return list.filter((_, i) => i !== index);
}

/** Move an entry one place up (-1) or down (+1); out-of-range moves leave the list alone. */
export function moveEntry(list: SetlistEntry[], index: number, by: -1 | 1): SetlistEntry[] {
  const to = index + by;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

export function updateEntry(list: SetlistEntry[], index: number, change: Partial<SetlistEntry>): SetlistEntry[] {
  return list.map((e, i) => (i === index ? { ...e, ...change } : e));
}

/**
 * Where an entry ends up after the list changes, so the song being played stays the current
 * one when entries around it are moved or removed. Returns null if it is no longer there.
 */
export function followEntry(before: SetlistEntry[], after: SetlistEntry[], index: number | null): number | null {
  if (index === null || !before[index]) return null;
  const at = after.indexOf(before[index]);
  return at === -1 ? null : at;
}

/** The search part of the keys page address that opens an entry's song. */
export function entryParams(e: SetlistEntry): Record<string, string> {
  return {
    song: e.songId,
    ...(e.transpose !== 0 && { t: String(e.transpose) }),
    ...(e.three && { three: '1' }),
    ...(e.easy && { easy: '1' }),
  };
}

const STORE = 'kumzitz-keys-setlist';

export function loadSetlist(): SetlistEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? '[]') as Partial<SetlistEntry>[];
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((e) => (e && typeof e.songId === 'string' ? [{
      songId: e.songId,
      presetId: typeof e.presetId === 'string' ? e.presetId : null,
      transpose: typeof e.transpose === 'number' ? e.transpose : 0,
      three: e.three === true,
      easy: e.easy === true,
    }] : []));
  } catch {
    return [];
  }
}

export function saveSetlist(list: SetlistEntry[]) {
  try {
    localStorage.setItem(STORE, JSON.stringify(list));
  } catch { /* storage blocked */ }
}

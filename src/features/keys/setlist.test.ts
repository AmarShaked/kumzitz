import { describe, it, expect } from 'vitest';
import { addEntry, entryParams, followEntry, moveEntry, removeEntry, updateEntry, type SetlistEntry } from './setlist';
import { TARGETS, assign, isPress, targetsOf, unassign, SUSTAIN_CC } from './midiMap';

const entry = (songId: string, presetId: string | null = null): SetlistEntry =>
  ({ songId, presetId, transpose: 0, three: false, easy: false });

describe('setlist', () => {
  const list = [entry('a', 'pop'), entry('b', 'jazz'), entry('c')];

  it('adds to the end and removes by place', () => {
    expect(addEntry(list, entry('d')).map((e) => e.songId)).toEqual(['a', 'b', 'c', 'd']);
    expect(removeEntry(list, 1).map((e) => e.songId)).toEqual(['a', 'c']);
  });
  it('moves an entry up or down, and ignores moves off the ends', () => {
    expect(moveEntry(list, 0, 1).map((e) => e.songId)).toEqual(['b', 'a', 'c']);
    expect(moveEntry(list, 2, -1).map((e) => e.songId)).toEqual(['a', 'c', 'b']);
    expect(moveEntry(list, 0, -1)).toBe(list);
    expect(moveEntry(list, 2, 1)).toBe(list);
  });
  it('changes the preset of one entry only', () => {
    const next = updateEntry(list, 2, { presetId: 'rock' });
    expect(next.map((e) => e.presetId)).toEqual(['pop', 'jazz', 'rock']);
  });
  it('keeps following the current song when the list changes around it', () => {
    expect(followEntry(list, moveEntry(list, 1, -1), 1)).toBe(0);
    expect(followEntry(list, removeEntry(list, 0), 2)).toBe(1);
    expect(followEntry(list, removeEntry(list, 1), 1)).toBeNull();
    expect(followEntry(list, list, null)).toBeNull();
  });
  it('builds the address of a song, leaving out what is at its default', () => {
    expect(entryParams(entry('a'))).toEqual({ song: 'a' });
    expect(entryParams({ ...entry('a'), transpose: -2, three: true, easy: true })).toEqual({ song: 'a', t: '-2', three: '1', easy: '1' });
  });
});

describe('controller mapping', () => {
  it('has unique target ids', () => {
    expect(new Set(TARGETS.map((t) => t.id)).size).toBe(TARGETS.length);
  });
  it('gives a control to one target at a time', () => {
    let map = assign({}, 'master', 7);
    map = assign(map, 'reverb', 91);
    expect(map).toEqual({ master: 7, reverb: 91 });
    map = assign(map, 'reverb', 7); // the master fader's control is taken over
    expect(map).toEqual({ reverb: 7 });
    expect(targetsOf(map, 7).map((t) => t.id)).toEqual(['reverb']);
    expect(targetsOf(map, 91)).toEqual([]);
  });
  it('never maps the sustain pedal', () => {
    expect(assign({ master: 7 }, 'reverb', SUSTAIN_CC)).toEqual({ master: 7 });
  });
  it('clears one target', () => {
    expect(unassign({ master: 7, reverb: 91 }, 'master')).toEqual({ reverb: 91 });
  });
  it('fires a button once on the way down, not while held or on release', () => {
    expect(isPress(undefined, 127)).toBe(true);
    expect(isPress(0, 127)).toBe(true);
    expect(isPress(127, 127)).toBe(false);
    expect(isPress(127, 0)).toBe(false);
  });
});

// Keys player logic: turn chord names into notes to sound, and work out which chords to offer.
import { getPianoNotes } from '../features/chords/piano-data';
import { keyOf, toTriad, type SongKey } from './simplify';

const PC: Record<string, number> = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, Fb: 4, 'E#': 5, F: 5, 'F#': 6, Gb: 6,
  G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11, 'B#': 0,
};

const BASS_LOW = 36; // C2: the left hand
const UPPER_LOW = 55; // G3: the right hand sits in the octave from here

/** Pitch class (0–11) of a chord's root, or null when it isn't a chord name. */
export function chordRoot(chord: string): number | null {
  const m = chord.match(/^([A-G][b#]?)/);
  return m && PC[m[1]] !== undefined ? PC[m[1]] : null;
}

/** Pitch classes of a chord, root first. Unknown extensions fall back to the plain triad. */
export function chordPitchClasses(chord: string): number[] | null {
  const exact = getPianoNotes(chord);
  if (exact) return [...new Set(exact.map((n) => n % 12))];
  const t = toTriad(chord);
  if (!t) return null;
  return [t.root, (t.root + (t.q === 'min' ? 3 : 4)) % 12, (t.root + 7) % 12];
}

/**
 * MIDI notes for playing a chord with two hands: one bass note (the slash bass if there is
 * one) and the chord in the octave above G3. Keeping every chord inside the same octave
 * picks the inversion for us, so moving between chords moves the hand as little as possible.
 *
 * `key` is the key that triggered the chord (one-finger play): the whole voicing moves up or
 * down by octaves with it, so pressing higher on the keyboard sounds higher.
 */
export function chordVoicing(chord: string, key?: number): number[] | null {
  const pcs = chordPitchClasses(chord);
  if (!pcs) return null;
  const shift = key === undefined ? 0 : voicingShift(key);
  const slash = chord.split('/')[1];
  const bassPc = (slash !== undefined ? chordRoot(slash) : null) ?? pcs[0];
  const upper = pcs.map((pc) => UPPER_LOW + ((pc - UPPER_LOW) % 12 + 12) % 12);
  return [BASS_LOW + bassPc, ...upper.sort((a, b) => a - b)].map((n) => n + shift);
}

/**
 * Octaves to move a one-finger chord by. The octave from C3 is home (the voicing as written);
 * each octave away moves the chord one octave, down to one below and up to two above, which
 * keeps the bass out of the mud and the top off the end of the keyboard.
 */
export function voicingShift(key: number): number {
  return Math.max(-1, Math.min(2, Math.floor((key - 48) / 12))) * 12;
}

/** The six everyday chords of a key, in scale order. */
export function diatonicChords(key: SongKey): string[] {
  const degrees: [number, 'major' | 'minor'][] = key.mode === 'major'
    ? [[0, 'major'], [2, 'minor'], [4, 'minor'], [5, 'major'], [7, 'major'], [9, 'minor']]
    : [[0, 'minor'], [3, 'major'], [5, 'minor'], [7, 'minor'], [8, 'major'], [10, 'major']];
  return degrees.map(([deg, mode]) => keyOf((key.tonic + deg) % 12, mode).name);
}

/** Chords in the order they first appear, each once. */
export function uniqueChords(chords: string[]): string[] {
  return [...new Set(chords)].filter((c) => chordRoot(c) !== null);
}

/** One-finger play: the offered chord built on the key that was pressed, if there is one. */
export function oneFingerChord(midi: number, chords: string[]): string | null {
  const pc = ((midi % 12) + 12) % 12;
  return chords.find((c) => chordRoot(c) === pc) ?? null;
}

/** Computer keyboard as a piano: the home row is white keys from C, the row above is black. */
export const QWERTY_SEMITONES: Record<string, number> = {
  KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7,
  KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14,
};

export const clampMidi = (n: number) => Math.max(0, Math.min(127, n));

/** Order to roll a chord in: bass, up through the chord, and back down (without repeating the ends). */
export function arpOrder(notes: number[]): number[] {
  const up = [...notes].sort((a, b) => a - b);
  return up.length < 3 ? up : [...up, ...up.slice(1, -1).reverse()];
}

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** 60 → "C4" */
export const noteName = (midi: number) => `${SHARP_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;

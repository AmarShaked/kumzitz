// Key finder: from the pitches someone sang, find which key they sang the song in.
// The song's own key and mode are known, so only 12 answers are possible: the song's
// scale moved up 0–11 semitones.
import { keyOf, type SongKey } from './simplify';

/** Frequency → fractional MIDI note number (A4 = 440 Hz = 69). */
export function freqToMidi(freq: number): number {
  return 69 + 12 * Math.log2(freq / 440);
}

/** How far the singer sits from concert pitch, in semitones (−0.5…0.5): the circular
 *  mean of each pitch's distance from its nearest semitone. */
export function tuningOffset(midis: number[]): number {
  if (!midis.length) return 0;
  let x = 0;
  let y = 0;
  for (const m of midis) {
    const a = 2 * Math.PI * (m - Math.floor(m));
    x += Math.cos(a);
    y += Math.sin(a);
  }
  return Math.atan2(y, x) / (2 * Math.PI);
}

/** Time spent on each of the 12 pitch classes (one count per frame), after removing
 *  the singer's tuning offset. */
export function pitchHistogram(midis: number[]): number[] {
  const offset = tuningOffset(midis);
  const h = new Array<number>(12).fill(0);
  for (const m of midis) h[((Math.round(m - offset) % 12) + 12) % 12]++;
  return h;
}

// Krumhansl–Kessler key profiles: how strongly each scale degree belongs to a key
const PROFILE = {
  major: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
  minor: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
};

function correlation(a: number[], b: number[]): number {
  const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
  const ma = mean(a);
  const mb = mean(b);
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : 0;
}

/** Frames of singing needed before guessing (the hook samples 20 frames a second). */
export const MIN_FRAMES = 60;
const MIN_NOTES = 4; // distinct pitch classes, each at least 3% of the singing
const MIN_MARGIN = 0.05; // the best key must beat the runner-up by this much

export type SungKey = {
  key: SongKey;
  /** Semitones from the song's key to the sung key, the shorter way round (−6…+5). */
  shift: number;
  /** How far the best key stands out from the runner-up (0…2). */
  confidence: number;
};

/** The key the song was sung in, or null when there is too little to go on. */
export function findSungKey(midis: number[], songKey: SongKey, minFrames = MIN_FRAMES): SungKey | null {
  if (midis.length < minFrames) return null;
  const h = pitchHistogram(midis);
  if (h.filter((n) => n >= midis.length * 0.03).length < MIN_NOTES) return null;

  const profile = PROFILE[songKey.mode];
  const scores = Array.from({ length: 12 }, (_, tonic) =>
    correlation(h, profile.map((_, pc) => profile[(pc - tonic + 12) % 12])));
  const best = scores.indexOf(Math.max(...scores));
  const runnerUp = Math.max(...scores.filter((_, i) => i !== best));
  const confidence = scores[best] - runnerUp;
  if (confidence < MIN_MARGIN) return null;

  return {
    key: keyOf(best, songKey.mode),
    shift: ((best - songKey.tonic + 18) % 12) - 6,
    confidence,
  };
}

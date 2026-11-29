import { describe, it, expect } from 'vitest';
import { freqToMidi, tuningOffset, pitchHistogram, findSungKey } from './key-finder';
import { parseKey } from './simplify';

// each melody note held for 8 frames (longer notes: more frames)
const sing = (notes: number[], up = 0, detune = 0) =>
  notes.flatMap((n) => Array.from({ length: 8 }, (_, i) => n + up + detune + (i % 2 ? 0.04 : -0.04)));

// "Twinkle"-like tune in C major, ending with a rise through the leading tone
const MAJOR = [60, 60, 67, 67, 69, 69, 67, 67, 65, 65, 64, 64, 62, 62, 60, 60, 67, 69, 71, 72, 72];
// A natural-minor tune resting on A
const MINOR = [69, 69, 72, 76, 76, 74, 72, 71, 69, 69, 67, 65, 64, 64, 69, 71, 72, 71, 69, 69];

const C = parseKey('C')!;
const Am = parseKey('Am')!;

describe('freqToMidi', () => {
  it('maps A4 to 69 and middle C to 60', () => {
    expect(freqToMidi(440)).toBeCloseTo(69);
    expect(freqToMidi(261.63)).toBeCloseTo(60, 1);
  });
});

describe('tuningOffset', () => {
  it('measures how far the singer sits from concert pitch', () => {
    expect(tuningOffset(sing(MAJOR, 0, 0.4))).toBeCloseTo(0.4, 1);
    expect(tuningOffset(sing(MAJOR, 0, -0.3))).toBeCloseTo(-0.3, 1);
    expect(tuningOffset([])).toBe(0);
  });
});

describe('pitchHistogram', () => {
  it('weighs notes by how long they were held, ignoring octaves', () => {
    const h = pitchHistogram([...sing([60, 72]), ...sing([67])]);
    expect(h[0]).toBe(16);
    expect(h[7]).toBe(8);
  });
});

describe('findSungKey', () => {
  it('keeps the key when the song is sung as written', () => {
    const r = findSungKey(sing(MAJOR), C);
    expect(r?.shift).toBe(0);
    expect(r?.key.name).toBe('C');
  });
  it('finds a higher key', () => {
    const r = findSungKey(sing(MAJOR, 2), C);
    expect(r?.shift).toBe(2);
    expect(r?.key.name).toBe('D');
  });
  it('moves the shorter way round', () => {
    expect(findSungKey(sing(MAJOR, 7), C)?.shift).toBe(-5);
    expect(findSungKey(sing(MAJOR, -12 + 6), C)?.shift).toBe(-6);
  });
  it('is measured from the song key, not from C', () => {
    expect(findSungKey(sing(MAJOR, 2), parseKey('G')!)?.shift).toBe(-5); // sung in D, song in G
  });
  it('works for a singer who is not at concert pitch', () => {
    expect(findSungKey(sing(MAJOR, 2, 0.4), C)?.key.name).toBe('D');
    expect(findSungKey(sing(MAJOR, 2, -0.4), C)?.key.name).toBe('D');
  });
  it('matches a minor song with the minor scale', () => {
    const r = findSungKey(sing(MINOR, 5), Am);
    expect(r?.shift).toBe(5);
    expect(r?.key.name).toBe('Dm');
    expect(findSungKey(sing(MINOR), Am)?.shift).toBe(0);
  });
  it('gives up on too little singing', () => {
    expect(findSungKey([], C)).toBeNull();
    expect(findSungKey(sing([60, 67, 60, 67, 60, 67, 60, 67, 60, 67]), C)).toBeNull(); // two notes
    expect(findSungKey(sing(MAJOR).slice(0, 20), C)).toBeNull(); // a second of sound
  });
});

import { describe, it, expect } from 'vitest';
import { chordRoot, chordPitchClasses, chordVoicing, diatonicChords, uniqueChords, oneFingerChord, arpOrder, noteName } from './keys';
import { parseKey } from './simplify';

describe('chordRoot', () => {
  it('reads sharps and flats', () => {
    expect(chordRoot('C')).toBe(0);
    expect(chordRoot('F#m7')).toBe(6);
    expect(chordRoot('Bb/D')).toBe(10);
    expect(chordRoot('xyz')).toBeNull();
  });
});

describe('chordPitchClasses', () => {
  it('knows sevenths', () => {
    expect(chordPitchClasses('G7')).toEqual([7, 11, 2, 5]);
  });
  it('falls back to the triad for extensions it does not know', () => {
    expect(chordPitchClasses('Am11')).toEqual([9, 0, 4]);
  });
  it('returns null for something that is not a chord', () => {
    expect(chordPitchClasses('N.C.')).toBeNull();
  });
});

describe('chordVoicing', () => {
  it('puts the root in the bass and the chord in one octave above G3', () => {
    expect(chordVoicing('C')).toEqual([36, 55, 60, 64]);
    expect(chordVoicing('Am')).toEqual([45, 57, 60, 64]);
  });
  it('moves the hand as little as possible between chords', () => {
    const upper = (c: string) => chordVoicing(c)!.slice(1);
    expect(upper('F')).toEqual([57, 60, 65]);
    expect(upper('G')).toEqual([55, 59, 62]);
    for (const c of ['C', 'F', 'G', 'Am', 'Dm', 'Em', 'Bb', 'F#m', 'Ebmaj7']) {
      for (const n of upper(c)) {
        expect(n).toBeGreaterThanOrEqual(55);
        expect(n).toBeLessThan(67);
      }
    }
  });
  it('uses the slash note as the bass', () => {
    expect(chordVoicing('C/E')![0]).toBe(40);
    expect(chordVoicing('D/F#')![0]).toBe(42);
  });
  it('returns null for something that is not a chord', () => {
    expect(chordVoicing('')).toBeNull();
  });
  it('follows the octave of the key that triggered it', () => {
    expect(chordVoicing('C', 48)).toEqual([36, 55, 60, 64]); // C3: home
    expect(chordVoicing('C', 59)).toEqual([36, 55, 60, 64]);
    expect(chordVoicing('C', 60)).toEqual([48, 67, 72, 76]); // C4: an octave up
    expect(chordVoicing('C', 72)).toEqual([60, 79, 84, 88]); // C5: two up
    expect(chordVoicing('C', 36)).toEqual([24, 43, 48, 52]); // C2: one down
  });
  it('stops moving at the ends of the keyboard', () => {
    expect(chordVoicing('C', 96)).toEqual(chordVoicing('C', 72));
    expect(chordVoicing('C', 21)).toEqual(chordVoicing('C', 36));
  });
});

describe('diatonicChords', () => {
  it('major key', () => {
    expect(diatonicChords(parseKey('C')!)).toEqual(['C', 'Dm', 'Em', 'F', 'G', 'Am']);
    expect(diatonicChords(parseKey('F')!)).toEqual(['F', 'Gm', 'Am', 'Bb', 'C', 'Dm']);
  });
  it('minor key', () => {
    expect(diatonicChords(parseKey('Am')!)).toEqual(['Am', 'C', 'Dm', 'Em', 'F', 'G']);
    expect(diatonicChords(parseKey('Dm')!)).toEqual(['Dm', 'F', 'Gm', 'Am', 'Bb', 'C']);
  });
});

describe('uniqueChords', () => {
  it('keeps first-appearance order and drops non-chords', () => {
    expect(uniqueChords(['Am', 'F', 'Am', 'N.C.', 'G', 'F'])).toEqual(['Am', 'F', 'G']);
  });
});

describe('oneFingerChord', () => {
  const chords = ['C', 'Dm', 'Em', 'F', 'G', 'Am'];
  it('finds the chord built on the pressed key, in any octave', () => {
    expect(oneFingerChord(60, chords)).toBe('C');
    expect(oneFingerChord(45, chords)).toBe('Am');
    expect(oneFingerChord(74, chords)).toBe('Dm');
  });
  it('returns null for a key with no chord on it', () => {
    expect(oneFingerChord(61, chords)).toBeNull();
  });
});

describe('arpOrder', () => {
  it('rolls up from the bass and back down without repeating the ends', () => {
    expect(arpOrder([36, 55, 60, 64])).toEqual([36, 55, 60, 64, 60, 55]);
    expect(arpOrder([60, 48, 64])).toEqual([48, 60, 64, 60]);
  });
  it('leaves one or two notes as they are', () => {
    expect(arpOrder([60])).toEqual([60]);
    expect(arpOrder([64, 60])).toEqual([60, 64]);
  });
});

describe('noteName', () => {
  it('names middle C and its neighbours', () => {
    expect(noteName(60)).toBe('C4');
    expect(noteName(58)).toBe('A#3');
  });
});

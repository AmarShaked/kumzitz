import { describe, it, expect } from 'vitest';
import { FACTORY_PRESETS, MAX_LAYERS, RANGE_HIGH, RANGE_LOW, applySnapshot, newLayer, sanitizeSetup, takeSnapshot } from './presets';
import { getElectricPianoNames, getSoundfontNames } from 'smplr';
import { INSTRUMENTS, hasInstrument } from './instruments';

describe('instrument catalog', () => {
  it('has unique ids', () => {
    expect(new Set(INSTRUMENTS.map((i) => i.id)).size).toBe(INSTRUMENTS.length);
  });
  it('only names sounds the sample library really has', () => {
    const soundfonts = new Set(getSoundfontNames());
    const epianos = new Set<string>(getElectricPianoNames());
    for (const { id, source } of INSTRUMENTS) {
      if (source.type === 'soundfont') expect(soundfonts.has(source.name), id).toBe(true);
      if (source.type === 'epiano') expect(epianos.has(source.name), id).toBe(true);
    }
  });
});

describe('factory presets', () => {
  it('have unique ids and only use instruments that exist', () => {
    expect(new Set(FACTORY_PRESETS.map((p) => p.id)).size).toBe(FACTORY_PRESETS.length);
    for (const p of FACTORY_PRESETS) {
      expect(p.setup.layers.length).toBeGreaterThan(0);
      for (const l of p.setup.layers) expect(hasInstrument(l.instrument)).toBe(true);
    }
  });
  it('survive a round trip through storage unchanged', () => {
    for (const p of FACTORY_PRESETS) expect(sanitizeSetup(JSON.parse(JSON.stringify(p.setup)))).toEqual(p.setup);
  });
});

describe('newLayer', () => {
  it('gives each layer its own id and colour, even for the same instrument', () => {
    const a = newLayer('grand', []);
    const b = newLayer('grand', [a]);
    const c = newLayer('grand', [a, b]);
    expect([a.uid, b.uid, c.uid]).toEqual(['grand', 'grand-2', 'grand-3']);
    expect(new Set([a.color, b.color, c.color]).size).toBe(3);
  });
  it('covers the whole keyboard by default', () => {
    expect(newLayer('strings', [])).toMatchObject({ low: RANGE_LOW, high: RANGE_HIGH, on: true });
  });
});

describe('sanitizeSetup', () => {
  it('drops unknown instruments and repairs bad numbers', () => {
    const s = sanitizeSetup({
      layers: [
        { instrument: 'no-such-thing' },
        { instrument: 'grand', volume: 7, octave: 9, low: 70, high: 40 },
      ],
      bpm: 9999,
    })!;
    expect(s.layers).toHaveLength(1);
    expect(s.layers[0]).toMatchObject({ instrument: 'grand', volume: 1, octave: 2, low: 70, high: 70 });
    expect(s.bpm).toBe(200);
    expect(s.layers[0].mode).toBe('normal');
  });
  it('turns the old global chord and arpeggio switches into layer modes', () => {
    const s = sanitizeSetup({
      layers: [{ instrument: 'warm-pad', high: 59 }, { instrument: 'grand', low: 60 }],
      oneFinger: true, chordRange: { low: 21, high: 59 },
      arp: { on: true, bpm: 90 }, arpRange: { low: 21, high: 40 }, arpVolume: 0.5, chordVolume: 0.7,
    })!;
    expect(s.layers.map((l) => l.mode)).toEqual(['arp', 'normal']);
    expect(s.layers.map((l) => l.chordLevel)).toEqual([0.5, 0.7]);
    expect(s.bpm).toBe(90);
    const chordOnly = sanitizeSetup({ layers: [{ instrument: 'grand' }], oneFinger: true, arp: { on: false, bpm: 100 } })!;
    expect(chordOnly.layers[0].mode).toBe('chord');
  });
  it('rejects a setup with nothing playable', () => {
    expect(sanitizeSetup(null)).toBeNull();
    expect(sanitizeSetup({ layers: [{ instrument: 'nope' }] })).toBeNull();
  });
  it('keeps at most the allowed number of layers', () => {
    const layers = Array.from({ length: 20 }, () => ({ instrument: 'grand' }));
    expect(sanitizeSetup({ layers })!.layers).toHaveLength(MAX_LAYERS);
  });
});

describe('snapshots', () => {
  const piano = newLayer('grand', []);
  const pad = newLayer('warm-pad', [piano], { volume: 0.5 });

  it('remember and restore what changes without loading a sound', () => {
    const verse = takeSnapshot('בית', [piano, { ...pad, on: false }]);
    const now = [{ ...piano, volume: 0.3, mode: 'arp' as const }, { ...pad, volume: 0.9 }];
    const back = applySnapshot(now, verse);
    expect(back[0]).toMatchObject({ volume: 0.8, mode: 'normal' });
    expect(back[1]).toMatchObject({ on: false, volume: 0.5 });
  });
  it('leave the instrument and the key range alone', () => {
    const snap = takeSnapshot('x', [piano]);
    const moved = { ...piano, instrument: 'wurli', low: 60 };
    expect(applySnapshot([moved], snap)[0]).toMatchObject({ instrument: 'wurli', low: 60 });
  });
  it('leave a layer added after the snapshot was taken as it is', () => {
    const snap = takeSnapshot('x', [piano]);
    expect(applySnapshot([piano, pad], snap)[1]).toEqual(pad);
  });
  it('come built in for presets with more than one sound: quiet and full', () => {
    const pop = FACTORY_PRESETS.find((p) => p.id === 'pop')!.setup;
    expect(pop.snapshots.map((s) => s.name)).toEqual(['שקט', 'מלא']);
    expect(applySnapshot(pop.layers, pop.snapshots[0]).map((l) => l.on)).toEqual([true, false]);
    expect(applySnapshot(pop.layers, pop.snapshots[1]).map((l) => l.on)).toEqual([true, true]);
  });
  it('follow their layers through storage, and drop layers that no longer exist', () => {
    const s = sanitizeSetup({
      layers: [{ uid: 'old-a', instrument: 'grand' }, { uid: 'old-b', instrument: 'nope' }],
      snapshots: [{ name: 'בית', layers: { 'old-a': { on: false, volume: 0.4 }, 'old-b': { on: true } } }],
    })!;
    expect(s.snapshots).toEqual([{ name: 'בית', layers: { grand: { on: false, volume: 0.4, mode: 'normal', chordLevel: 1, sustain: false, octave: 0 } } }]);
  });
});

describe('layer sound', () => {
  it('starts from the instrument\'s own envelope: pads swell, pianos speak at once', () => {
    expect(newLayer('warm-pad', [])).toMatchObject({ attack: 0.5, release: 1.4, reverb: 1, tone: 1, pan: 0 });
    expect(newLayer('grand', [])).toMatchObject({ attack: 0, release: 0.6 });
    expect(newLayer('strings', [])).toMatchObject({ attack: 0, release: 0.9 });
  });
  it('fills in the sound of layers saved before it existed, and repairs bad values', () => {
    const s = sanitizeSetup({ layers: [{ instrument: 'warm-pad' }, { instrument: 'grand', pan: 9, attack: -1, release: 99, tone: 0.4 }] })!;
    expect(s.layers[0]).toMatchObject({ attack: 0.5, release: 1.4, reverb: 1 });
    expect(s.layers[1]).toMatchObject({ pan: 1, attack: 0, release: 4, tone: 0.4 });
  });
});

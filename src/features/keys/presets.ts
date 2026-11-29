// A preset is the whole playing setup: the stack of layers, each with its key range and what
// it does with chords, plus the arpeggio tempo.
import type { Layer, LayerMode } from './engine';
import { defaultEnvelope, hasInstrument } from './instruments';

export const RANGE_LOW = 21; // A0
export const RANGE_HIGH = 108; // C8
export const MAX_LAYERS = 8;
export const MAX_ATTACK = 3;
export const MIN_RELEASE = 0.05;
export const MAX_RELEASE = 4;

export type Range = { low: number; high: number };
/** The part of a layer a snapshot remembers: everything that changes without loading a sound. */
export type LayerState = Pick<Layer, 'on' | 'volume' | 'mode' | 'chordLevel' | 'sustain' | 'octave'>;
/** A named state of the stack for one part of a song (verse, chorus…), by layer uid. */
export type Snapshot = { name: string; layers: Record<string, LayerState> };
export const MAX_SNAPSHOTS = 8;
export const SNAPSHOT_NAMES = ['פתיחה', 'בית', 'פזמון', 'גשר', 'סיום'];

export function takeSnapshot(name: string, layers: Layer[]): Snapshot {
  return {
    name,
    layers: Object.fromEntries(layers.map(({ uid, on, volume, mode, chordLevel, sustain, octave }) => [uid, { on, volume, mode, chordLevel, sustain, octave }])),
  };
}

/** Put the stack in a snapshot's state. Layers the snapshot doesn't know are left as they are. */
export function applySnapshot(layers: Layer[], snapshot: Snapshot): Layer[] {
  return layers.map((l) => (snapshot.layers[l.uid] ? { ...l, ...snapshot.layers[l.uid] } : l));
}

export type Setup = {
  layers: Layer[];
  /** states of this stack for the parts of a song */
  snapshots: Snapshot[];
  /** arpeggio tempo: the roll moves in eighth notes at this many beats a minute */
  bpm: number;
  reverb: number;
};
export type Preset = { id: string; name: string; setup: Setup; builtIn?: boolean };

export const LAYER_COLORS = ['#f5a524', '#22c55e', '#3b82f6', '#a855f7', '#f472b6', '#2dd4bf', '#facc15', '#f87171'];
const FULL: Range = { low: RANGE_LOW, high: RANGE_HIGH };

/** A new layer. The colour is the first one the stack isn't using yet. */
export function newLayer(instrument: string, existing: Layer[], change: Partial<Layer> = {}): Layer {
  const used = new Set(existing.map((l) => l.color));
  const taken = new Set(existing.map((l) => l.uid));
  let uid = instrument;
  for (let n = 2; taken.has(uid); n++) uid = `${instrument}-${n}`;
  return {
    uid, instrument,
    color: LAYER_COLORS.find((c) => !used.has(c)) ?? LAYER_COLORS[existing.length % LAYER_COLORS.length],
    on: true, mode: 'normal', chordLevel: 1, sustain: false, volume: 0.8, octave: 0, ...FULL,
    reverb: 1, tone: 1, pan: 0, ...defaultEnvelope(instrument), ...change,
  };
}

type Spec = [instrument: string, change?: Partial<Layer>];
function setup(specs: Spec[], rest: Partial<Setup> = {}): Setup {
  const layers: Layer[] = [];
  for (const [instrument, change] of specs) layers.push(newLayer(instrument, layers, change));
  // Every preset with more than one sound comes with two states: the first sound alone for
  // the quiet parts, and everything for the full ones.
  const snapshots = layers.length < 2 ? [] : [
    takeSnapshot('שקט', layers.map((l, i) => ({ ...l, on: i === 0 }))),
    takeSnapshot('מלא', layers),
  ];
  return { layers, snapshots, bpm: 100, reverb: 0.3, ...rest };
}

const B3 = 59;
const C4 = 60;

/** Built-in presets, one per musical style: the sounds a keyboard player reaches for in it. */
export const FACTORY_PRESETS: Preset[] = ([
  ['pop', 'פופ', setup([['grand', { volume: 0.85 }], ['warm-pad', { volume: 0.45 }]])],
  ['ballad', 'בלדה', setup([['grand', { volume: 0.85 }], ['slow-strings', { volume: 0.5 }]], { reverb: 0.4 })],
  ['rock', 'רוק', setup([['bright-piano', { volume: 0.85 }], ['rock-organ', { volume: 0.5 }]], { reverb: 0.2 })],
  ['jazz', 'ג׳אז', setup([
    ['acoustic-bass', { volume: 0.9, high: 47 }],
    ['rhodes', { volume: 0.85, low: 48 }],
  ], { reverb: 0.2 })],
  ['soul', 'סול', setup([['wurli', { volume: 0.85 }], ['drawbar-organ', { volume: 0.35 }]], { reverb: 0.25 })],
  ['gospel', 'גוספל', setup([['grand', { volume: 0.8 }], ['drawbar-organ', { volume: 0.55 }], ['choir', { volume: 0.35 }]], { reverb: 0.4 })],
  ['classical', 'קלאסי', setup([
    ['grand', { volume: 0.85 }],
    ['strings', { volume: 0.45 }],
    ['cello', { volume: 0.4, high: B3 }],
  ], { reverb: 0.45 })],
  ['israeli', 'ישראלי', setup([['grand', { volume: 0.8 }], ['accordion', { volume: 0.45 }]])],
  ['hasidic', 'חסידי', setup([
    ['grand', { volume: 0.8 }],
    ['strings', { volume: 0.4 }],
    ['clarinet', { volume: 0.5, low: C4 }],
  ])],
  ['folk', 'פולק', setup([['steel-guitar', { volume: 0.85 }], ['grand', { volume: 0.55 }]], { reverb: 0.25 })],
  ['latin', 'לטיני', setup([['nylon-guitar', { volume: 0.85 }], ['marimba', { volume: 0.5 }]], { reverb: 0.2 })],
  ['eighties', 'שנות ה־80', setup([
    ['fm-piano', { volume: 0.85 }],
    ['synth-strings', { volume: 0.45 }],
    ['bright-pad', { volume: 0.3 }],
  ], { reverb: 0.4 })],
  ['ambient', 'אמביינט', setup([
    ['warm-pad', { volume: 0.7, sustain: true }],
    ['shimmer-pad', { volume: 0.4, sustain: true }],
    ['grand', { volume: 0.6 }],
  ], { reverb: 0.55 })],
  ['electronic', 'אלקטרוני', setup([
    ['fm-piano', { volume: 0.8, mode: 'arp' }],
    ['bright-pad', { volume: 0.45, mode: 'chord' }],
  ], { bpm: 120, reverb: 0.35 })],
] as [string, string, Setup][]).map(([id, name, s]) => ({ id, name, setup: s, builtIn: true }));

export const DEFAULT_PRESET = FACTORY_PRESETS[0];

const clamp = (n: unknown, lo: number, hi: number, fallback: number) =>
  (typeof n === 'number' && Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback);

function range(r: Partial<Range> | undefined): Range {
  const low = clamp(r?.low, RANGE_LOW, RANGE_HIGH, RANGE_LOW);
  return { low, high: Math.max(low, clamp(r?.high, RANGE_LOW, RANGE_HIGH, RANGE_HIGH)) };
}

export const MODES: LayerMode[] = ['normal', 'chord', 'arp'];
type Legacy = { chordVolume?: number; arpVolume?: number; oneFinger?: boolean; chordRange?: Partial<Range>; arpRange?: Partial<Range>; arp?: { on?: boolean; bpm?: number } };

/** Make anything read back from storage safe to play: known instruments, sane numbers. */
export function sanitizeSetup(raw: unknown): Setup | null {
  const s = raw as (Partial<Setup> & Legacy) | null;
  if (!s || !Array.isArray(s.layers)) return null;
  // Setups saved when one-finger chords and the arpeggio were global switches with their own
  // key ranges: a layer inside the old range takes the mode the switch was giving it.
  const legacyMode = (l: Partial<Layer>): LayerMode => {
    const touches = (r?: Partial<Range>) => (l.low ?? RANGE_LOW) <= (r?.high ?? RANGE_HIGH) && (l.high ?? RANGE_HIGH) >= (r?.low ?? RANGE_LOW);
    if (!s.oneFinger || !touches(s.chordRange)) return 'normal';
    return s.arp?.on && touches(s.arpRange) ? 'arp' : 'chord';
  };
  const layers: Layer[] = [];
  /** uids are rebuilt here, so snapshots follow their layers through this map */
  const uidOf = new Map<string, string>();
  for (const l of s.layers.slice(0, MAX_LAYERS) as Partial<Layer>[]) {
    if (!l || typeof l.instrument !== 'string' || !hasInstrument(l.instrument)) continue;
    const mode = MODES.includes(l.mode as LayerMode) ? (l.mode as LayerMode) : legacyMode(l);
    layers.push(newLayer(l.instrument, layers, {
      ...(typeof l.color === 'string' ? { color: l.color } : {}),
      on: l.on !== false,
      mode,
      // the chord and arpeggio volumes used to be two global sliders
      chordLevel: clamp(l.chordLevel ?? (mode === 'arp' ? s.arpVolume : s.chordVolume), 0.1, 1, 1),
      sustain: l.sustain === true,
      volume: clamp(l.volume, 0, 1, 0.8),
      octave: Math.round(clamp(l.octave, -2, 2, 0)),
      ...range(l),
      reverb: clamp(l.reverb, 0, 1, 1),
      tone: clamp(l.tone, 0, 1, 1),
      pan: clamp(l.pan, -1, 1, 0),
      attack: clamp(l.attack, 0, MAX_ATTACK, defaultEnvelope(l.instrument).attack),
      release: clamp(l.release, MIN_RELEASE, MAX_RELEASE, defaultEnvelope(l.instrument).release),
    }));
    if (typeof l.uid === 'string') uidOf.set(l.uid, layers[layers.length - 1].uid);
  }
  if (!layers.length) return null;
  const snapshots: Snapshot[] = (Array.isArray(s.snapshots) ? s.snapshots : []).slice(0, MAX_SNAPSHOTS).flatMap((snap) => {
    if (!snap || typeof snap.name !== 'string' || !snap.layers || typeof snap.layers !== 'object') return [];
    const states: Record<string, LayerState> = {};
    for (const [uid, st] of Object.entries(snap.layers as Record<string, Partial<LayerState>>)) {
      const now = uidOf.get(uid);
      if (!now || !st) continue;
      states[now] = {
        on: st.on !== false,
        volume: clamp(st.volume, 0, 1, 0.8),
        mode: MODES.includes(st.mode as LayerMode) ? (st.mode as LayerMode) : 'normal',
        chordLevel: clamp(st.chordLevel, 0.1, 1, 1),
        sustain: st.sustain === true,
        octave: Math.round(clamp(st.octave, -2, 2, 0)),
      };
    }
    return [{ name: snap.name.slice(0, 20), layers: states }];
  });
  return {
    layers,
    snapshots,
    bpm: clamp(s.bpm ?? s.arp?.bpm, 50, 200, 100),
    reverb: clamp(s.reverb, 0, 1, 0.3),
  };
}

const PRESETS_STORE = 'kumzitz-keys-presets';

export function loadUserPresets(): Preset[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PRESETS_STORE) ?? '[]') as Partial<Preset>[];
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((p) => {
      const s = sanitizeSetup(p?.setup);
      return s && typeof p.id === 'string' && typeof p.name === 'string' ? [{ id: p.id, name: p.name, setup: s }] : [];
    });
  } catch {
    return [];
  }
}

export function saveUserPresets(presets: Preset[]) {
  try {
    localStorage.setItem(PRESETS_STORE, JSON.stringify(presets));
  } catch { /* storage blocked */ }
}

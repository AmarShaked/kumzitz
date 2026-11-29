// Controller mapping: which knob, fader or button on the MIDI keyboard (a control-change
// number) moves which thing on screen.
import { MAX_LAYERS } from './presets';

/** A `level` follows a fader or knob; a `button` fires once each time the control is pressed. */
export type TargetKind = 'level' | 'button';
export type Target = { id: string; name: string; group: string; kind: TargetKind };

const MIX = 'עוצמות';
const LAYERS = 'שכבות';
const PLAY = 'נגינה';
const MOVE = 'מעבר בין שירים ופריסטים';

export const TARGETS: Target[] = [
  { id: 'master', name: 'עוצמה ראשית', group: MIX, kind: 'level' },
  { id: 'reverb', name: 'הדהוד', group: MIX, kind: 'level' },
  ...Array.from({ length: MAX_LAYERS }, (_, i): Target => ({ id: `layer-volume-${i}`, name: `עוצמת שכבה ${i + 1}`, group: LAYERS, kind: 'level' })),
  ...Array.from({ length: MAX_LAYERS }, (_, i): Target => ({ id: `layer-chord-level-${i}`, name: `עוצמת אקורד/ארפג׳יו בשכבה ${i + 1}`, group: LAYERS, kind: 'level' })),
  ...Array.from({ length: MAX_LAYERS }, (_, i): Target => ({ id: `layer-on-${i}`, name: `הפעלה/כיבוי שכבה ${i + 1}`, group: LAYERS, kind: 'button' })),
  ...Array.from({ length: MAX_LAYERS }, (_, i): Target => ({ id: `layer-mode-${i}`, name: `מצב Midi לשכבה ${i + 1} (רגיל / אקורד / ארפג׳יו)`, group: LAYERS, kind: 'button' })),
  { id: 'drone', name: 'פד רקע', group: PLAY, kind: 'button' },
  { id: 'transpose-up', name: 'טרנספוזיציה +', group: PLAY, kind: 'button' },
  { id: 'transpose-down', name: 'טרנספוזיציה −', group: PLAY, kind: 'button' },
  { id: 'panic', name: 'השתק הכול', group: PLAY, kind: 'button' },
  { id: 'snapshot-next', name: 'הסנאפשוט הבא', group: MOVE, kind: 'button' },
  { id: 'snapshot-prev', name: 'הסנאפשוט הקודם', group: MOVE, kind: 'button' },
  { id: 'song-next', name: 'השיר הבא', group: MOVE, kind: 'button' },
  { id: 'song-prev', name: 'השיר הקודם', group: MOVE, kind: 'button' },
  { id: 'preset-next', name: 'הפריסט הבא', group: MOVE, kind: 'button' },
  { id: 'preset-prev', name: 'הפריסט הקודם', group: MOVE, kind: 'button' },
];

export const TARGET_GROUPS = [...new Set(TARGETS.map((t) => t.group))]
  .map((group) => ({ group, items: TARGETS.filter((t) => t.group === group) }));

/** target id → control-change number */
export type MidiMap = Record<string, number>;

/** The sustain pedal has its own job and can't be mapped to anything else. */
export const SUSTAIN_CC = 64;

/** Give a control to a target. A control moves one thing only, so it leaves any other target. */
export function assign(map: MidiMap, targetId: string, cc: number): MidiMap {
  if (cc === SUSTAIN_CC) return map;
  const next: MidiMap = {};
  for (const [id, n] of Object.entries(map)) if (n !== cc && id !== targetId) next[id] = n;
  next[targetId] = cc;
  return next;
}

export function unassign(map: MidiMap, targetId: string): MidiMap {
  const { [targetId]: _gone, ...rest } = map;
  return rest;
}

/** The targets a control is mapped to (at most one, as `assign` keeps it). */
export function targetsOf(map: MidiMap, cc: number): Target[] {
  return TARGETS.filter((t) => map[t.id] === cc);
}

/** A button fires when its control crosses the middle going up, not while it is held or let go. */
export const isPress = (previous: number | undefined, value: number) => value >= 64 && (previous ?? 0) < 64;

const STORE = 'kumzitz-keys-midi-map';
const KNOWN = new Set(TARGETS.map((t) => t.id));

export function loadMidiMap(): MidiMap {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, unknown>;
    const map: MidiMap = {};
    for (const [id, cc] of Object.entries(raw ?? {})) {
      if (KNOWN.has(id) && typeof cc === 'number' && cc >= 0 && cc <= 127 && cc !== SUSTAIN_CC) map[id] = cc;
    }
    return map;
  } catch {
    return {};
  }
}

export function saveMidiMap(map: MidiMap) {
  try {
    localStorage.setItem(STORE, JSON.stringify(map));
  } catch { /* storage blocked */ }
}

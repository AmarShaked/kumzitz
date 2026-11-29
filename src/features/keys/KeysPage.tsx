import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, AudioLines, BellOff, Plus, Power, Save, SlidersHorizontal, Usb, X } from 'lucide-react';
import { useSong, useSongList } from '../songs/hooks/useSongs';
import SongRenderer from '../../components/SongRenderer';
import { parseChordPro } from '../../lib/chordpro';
import { buildChordMapper, detectKey, keyOf, parseKey } from '../../lib/simplify';
import { transposeChord } from '../../lib/transpose';
import { chordVoicing, diatonicChords, oneFingerChord, uniqueChords, QWERTY_SEMITONES } from '../../lib/keys';
import { KeysEngine, type Layer, type LayerMode } from './engine';
import { INSTRUMENT_GROUPS, instrumentOf } from './instruments';
import {
  DEFAULT_PRESET, FACTORY_PRESETS, MAX_ATTACK, MAX_LAYERS, MAX_RELEASE, MIN_RELEASE, MAX_SNAPSHOTS, MODES, SNAPSHOT_NAMES, applySnapshot, takeSnapshot,
  loadUserPresets, newLayer, sanitizeSetup, saveUserPresets, type Preset, type Setup,
} from './presets';
import { useMidi } from './useMidi';
import Keyboard from './Keyboard';
import KeyRanges, { type Lane } from './KeyRanges';
import { ACCENT, Fader, PANEL, RAISED, Slot } from './controls';
import MidiMapPanel from './MidiMapPanel';
import SetlistBar from './SetlistBar';
import { assign, isPress, loadMidiMap, saveMidiMap, targetsOf, unassign, type MidiMap } from './midiMap';
import { addEntry, entryParams, followEntry, loadSetlist, moveEntry, removeEntry, saveSetlist, updateEntry, type SetlistEntry } from './setlist';

type Saved = { setup: Setup; presetId: string | null; master: number; key: string };
const STORE = 'kumzitz-keys-v2';

function loadSaved(): Saved {
  const fallback: Saved = { setup: DEFAULT_PRESET.setup, presetId: DEFAULT_PRESET.id, master: 0.8, key: 'C' };
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Partial<Saved> | null;
    const setup = sanitizeSetup(raw?.setup);
    if (raw && setup) {
      return {
        setup,
        presetId: typeof raw.presetId === 'string' ? raw.presetId : null,
        master: typeof raw.master === 'number' ? raw.master : fallback.master,
        key: typeof raw.key === 'string' ? raw.key : fallback.key,
      };
    }
  } catch { /* storage blocked or old shape */ }
  return fallback;
}

const ltr = (text: string) => `⁦${text}⁩`;

const MODE_NAMES: Record<LayerMode, string> = { normal: 'רגיל', chord: 'אקורד קל', arp: 'ארפג׳יו' };
const MODE_SHORT: Record<LayerMode, string> = { normal: 'רגיל', chord: 'אקורד', arp: 'ארפג׳יו' };
const nextMode = (m: LayerMode) => MODES[(MODES.indexOf(m) + 1) % MODES.length];
const TONICS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const STEP = `h-7 w-7 rounded-md text-base font-bold leading-none ${RAISED} disabled:opacity-30`;

const seconds = (s: number) => (s < 0.01 ? 'מיידי' : `${s.toFixed(s < 1 ? 2 : 1)} שנ׳`);

/** One knob of a layer's sound: its name, its value in words, and a fader. */
function Param({ label, text, value, onChange, color, min = 0, max = 1 }: {
  label: string; text: string; value: number; onChange: (v: number) => void; color: string; min?: number; max?: number;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-[10px] leading-none text-slate-400">{label}</span>
        <span className="text-[11px] tabular-nums text-slate-300">{text}</span>
      </div>
      <Fader horizontal value={value} min={min} max={max} onChange={onChange} color={color} label={label} className="!h-6" />
    </div>
  );
}

/** Choose a sound, for a new layer or to swap the sound of an existing one. */
function InstrumentPicker({ current, onPick, onClose }: { current?: string; onPick: (id: string) => void; onClose: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-label="בחירת כלי" onClick={(e) => e.stopPropagation()}
        className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-[#182033] p-4 text-slate-100 shadow-2xl ring-1 ring-white/10">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-bold">{current ? 'החלפת כלי' : 'הוספת שכבה'}</h2>
          <button type="button" onClick={onClose} aria-label="סגירה" className="rounded-full p-1.5 text-zinc-400 hover:bg-white/10 hover:text-zinc-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-4">
          {INSTRUMENT_GROUPS.map(({ group, items }) => (
            <div key={group}>
              <h3 className="mb-1.5 text-xs font-medium text-zinc-500">{group}</h3>
              <div className="flex flex-wrap gap-1.5">
                {items.map((inst) => (
                  <button key={inst.id} type="button" onClick={() => onPick(inst.id)}
                    className={`rounded-lg px-3 py-2 text-sm font-medium ${
                      inst.id === current ? 'bg-[#a8c5f0] text-[#0e1422]' : 'bg-[#27324a] text-slate-200 hover:bg-[#31405e]'
                    }`}>
                    {inst.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function KeysPage() {
  const [params, setParams] = useSearchParams();
  const songId = params.get('song') ?? '';
  // how the song page was showing the song: transposed, as 1·4·5, in an easy key
  const songTranspose = Number(params.get('t')) || 0;
  const three = params.get('three') === '1';
  const easy = params.get('easy') === '1';
  const { data: song } = useSong(songId);
  const { data: songList } = useSongList();
  const [fontSize, setFontSize] = useState(18);

  const [saved] = useState(loadSaved);
  const [setup, setSetup] = useState<Setup>(saved.setup);
  const [presetId, setPresetId] = useState<string | null>(saved.presetId);
  const [userPresets, setUserPresets] = useState<Preset[]>(loadUserPresets);
  const [master, setMaster] = useState(saved.master);
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [transpose, setTranspose] = useState(0);
  const [drone, setDrone] = useState(false);
  const [awake, setAwake] = useState(false);
  const [activeChord, setActiveChord] = useState<string | null>(null);
  const [held, setHeld] = useState<Record<string, number[]>>({});
  /** which layer the instrument picker is choosing for: a layer's uid, 'new', or closed */
  const [picking, setPicking] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [sideTab, setSideTab] = useState<'setlist' | 'presets'>('setlist');
  /** the snapshot the stack was last put in */
  const [snapIndex, setSnapIndex] = useState<number | null>(null);
  const [namingSnap, setNamingSnap] = useState<string | null>(null);
  /** the layer whose sound settings (reverb, tone, envelope…) are open in its channel strip */
  const [soundOpen, setSoundOpen] = useState<string | null>(null);
  /** the layer whose Midi settings are open in its channel strip */
  const [midiOpen, setMidiOpen] = useState<string | null>(null);
  const [midiMap, setMidiMap] = useState<MidiMap>(loadMidiMap);
  const [mapOpen, setMapOpen] = useState(false);
  /** the action waiting for a knob or button to be moved, while teaching the controller */
  const [learning, setLearning] = useState<string | null>(null);
  const lastControl = useRef<Record<number, number>>({});
  const [setlist, setSetlist] = useState<SetlistEntry[]>(loadSetlist);
  /** the setlist entry being played, when the open song was reached through the setlist */
  const [setIndex, setSetIndex] = useState<number | null>(null);
  const [editingSetlist, setEditingSetlist] = useState(false);

  const { layers, snapshots, bpm, reverb } = setup;

  const [engine] = useState(() => new KeysEngine(saved.setup.layers));
  const status = useSyncExternalStore(engine.subscribe, engine.getStatus);
  useEffect(() => () => engine.dispose(), [engine]);

  // the song's chords, shown the way the song page was showing them (a keyboard plays in the
  // easy key itself, so the mapping is always the piano one)
  const mapper = useMemo(() => {
    if (!song) return null;
    const all = parseChordPro(song.content).flatMap((l) => l.segments.map((s) => s.chord).filter(Boolean)) as string[];
    return { all, ...buildChordMapper(all, { transpose: songTranspose, three, easy, instrument: 'piano', songKey: song.originalKey }) };
  }, [song, songTranspose, three, easy]);
  const songChords = useMemo(() => (mapper ? uniqueChords(mapper.all.map(mapper.map)) : []), [mapper]);

  const songKey = useMemo(
    () => (songChords.length ? detectKey(songChords)?.name : undefined) ?? (song ? parseKey(song.originalKey ?? '')?.name : undefined),
    [songChords, song],
  );
  const keyName = pickedKey ?? songKey ?? saved.key;
  const key = useMemo(() => parseKey(keyName) ?? parseKey('C')!, [keyName]);
  const fromSong = songChords.length > 0 && pickedKey === null;
  const chords = useMemo(() => (fromSong ? songChords : diatonicChords(key)), [fromSong, songChords, key]);

  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify({ setup, presetId, master, key: keyName } satisfies Saved));
    } catch { /* storage blocked */ }
  }, [setup, presetId, master, keyName]);

  useEffect(() => { engine.setLayers(layers); }, [engine, layers]);
  useEffect(() => { engine.transpose = transpose; }, [engine, transpose]);
  useEffect(() => { engine.setMaster(master); }, [engine, master]);
  useEffect(() => { engine.setReverb(reverb); }, [engine, reverb]);
  useEffect(() => {
    if (awake) engine.setDrone(drone ? key.tonic + transpose : null);
  }, [engine, awake, drone, key.tonic, transpose]);

  // any hand edit means the setup is no longer the preset it started from
  const edit = (change: Partial<Setup>) => {
    setSetup((s) => ({ ...s, ...change }));
    setPresetId(null);
  };
  const editLayer = (uid: string, change: Partial<Layer>) =>
    edit({ layers: layers.map((l) => (l.uid === uid ? { ...l, ...change } : l)) });

  // dragging a bar in the range editor
  const setRange = (id: string, low: number, high: number) => {
    editLayer(id, { low, high });
  };

  const pickInstrument = (instrument: string) => {
    if (picking === 'new') edit({ layers: [...layers, newLayer(instrument, layers)] });
    else if (picking) editLayer(picking, { instrument });
    setPicking(null);
  };

  const choosePreset = (p: Preset) => {
    engine.panic();
    setHeld({});
    setSetup(p.setup);
    setPresetId(p.id);
    setSnapIndex(null);
  };

  // --- snapshots: states of this stack for the parts of a song ---

  // Moving to a snapshot only changes levels and switches, so nothing reloads and held notes
  // are not cut. It is not an edit: the preset stays the preset.
  const goSnapshot = (index: number) => {
    const snap = snapshots[index];
    if (!snap) return;
    setSetup((s) => ({ ...s, layers: applySnapshot(s.layers, snap) }));
    setSnapIndex(index);
  };

  const addSnapshot = () => {
    const name = namingSnap?.trim();
    if (!name || snapshots.length >= MAX_SNAPSHOTS) return;
    edit({ snapshots: [...snapshots, takeSnapshot(name, layers)] });
    setSnapIndex(snapshots.length);
    setNamingSnap(null);
  };

  /** overwrite the current snapshot with the way the stack is now */
  const updateSnapshot = () => {
    if (snapIndex === null || !snapshots[snapIndex]) return;
    edit({ snapshots: snapshots.map((sn, i) => (i === snapIndex ? takeSnapshot(sn.name, layers) : sn)) });
  };

  const removeSnapshot = (index: number) => {
    edit({ snapshots: snapshots.filter((_, i) => i !== index) });
    setSnapIndex(snapIndex === index ? null : snapIndex !== null && snapIndex > index ? snapIndex - 1 : snapIndex);
  };

  const allPresets = useMemo(() => [...FACTORY_PRESETS, ...userPresets], [userPresets]);

  const changeSetlist = (next: SetlistEntry[]) => {
    setSetIndex(followEntry(setlist, next, setIndex));
    setSetlist(next);
    saveSetlist(next);
  };

  // open a setlist song: its chords, shown the way they were when it was added, on its preset
  const goEntry = (index: number) => {
    const entry = setlist[index];
    if (!entry) return;
    setPickedKey(null);
    setParams(entryParams(entry));
    setSetIndex(index);
    const preset = allPresets.find((p) => p.id === entry.presetId);
    if (preset && preset.id !== presetId) choosePreset(preset);
  };

  const addToSetlist = () => {
    if (!songId) return;
    const next = addEntry(setlist, { songId, presetId, transpose: songTranspose, three, easy });
    setSetlist(next);
    saveSetlist(next);
    setSetIndex(next.length - 1);
  };

  // --- the keyboard's own knobs, faders and buttons ---

  const changeLayerAt = (index: number, change: (l: Layer) => Partial<Layer>) => {
    setSetup((s) => (s.layers[index] ? { ...s, layers: s.layers.map((l, i) => (i === index ? { ...l, ...change(l) } : l)) } : s));
    setPresetId(null);
  };

  const stepPreset = (by: number) => {
    const at = allPresets.findIndex((p) => p.id === presetId);
    choosePreset(allPresets[(at + by + allPresets.length) % allPresets.length]);
  };

  const moveLevel = (id: string, v: number) => {
    const layer = /^layer-volume-(\d+)$/.exec(id);
    const chordLevel = /^layer-chord-level-(\d+)$/.exec(id);
    if (layer) changeLayerAt(Number(layer[1]), () => ({ volume: v }));
    else if (chordLevel) changeLayerAt(Number(chordLevel[1]), () => ({ chordLevel: 0.1 + 0.9 * v }));
    else if (id === 'master') setMaster(v);
    else if (id === 'reverb') edit({ reverb: v });
  };

  const pushButton = (id: string) => {
    const layer = /^layer-on-(\d+)$/.exec(id);
    const mode = /^layer-mode-(\d+)$/.exec(id);
    if (layer) changeLayerAt(Number(layer[1]), (l) => ({ on: !l.on }));
    else if (mode) changeLayerAt(Number(mode[1]), (l) => ({ mode: nextMode(l.mode) }));
    else if (id === 'drone') setDrone((d) => !d);
    else if (id === 'transpose-up') setTranspose((t) => Math.min(11, t + 1));
    else if (id === 'transpose-down') setTranspose((t) => Math.max(-11, t - 1));
    else if (id === 'panic') { engine.panic(); setHeld({}); }
    else if (id === 'snapshot-next') goSnapshot(Math.min(snapshots.length - 1, (snapIndex ?? -1) + 1));
    else if (id === 'snapshot-prev') goSnapshot(Math.max(0, (snapIndex ?? snapshots.length) - 1));
    else if (id === 'song-next') goEntry(Math.min(setlist.length - 1, (setIndex ?? -1) + 1));
    else if (id === 'song-prev') goEntry(Math.max(0, (setIndex ?? setlist.length) - 1));
    else if (id === 'preset-next') stepPreset(1);
    else if (id === 'preset-prev') stepPreset(-1);
  };

  const onControl = (cc: number, value: number) => {
    const previous = lastControl.current[cc];
    lastControl.current[cc] = value;
    if (learning) {
      // teaching: the first control that moves takes the waiting action
      const next = assign(midiMap, learning, cc);
      if (next === midiMap) return;
      setMidiMap(next);
      saveMidiMap(next);
      setLearning(null);
      return;
    }
    for (const target of targetsOf(midiMap, cc)) {
      if (target.kind === 'level') moveLevel(target.id, value / 127);
      else if (isPress(previous, value)) pushButton(target.id);
    }
  };

  // program-change buttons pick a setlist song by its number, or a preset when there is no setlist
  const onProgram = (program: number) => {
    if (setlist.length) goEntry(program);
    else if (allPresets[program]) choosePreset(allPresets[program]);
  };

  const savePreset = () => {
    const name = naming?.trim();
    if (!name) return;
    const existing = userPresets.find((p) => p.name === name);
    const preset: Preset = { id: existing?.id ?? `user-${Date.now()}`, name, setup };
    const next = existing ? userPresets.map((p) => (p.id === existing.id ? preset : p)) : [...userPresets, preset];
    setUserPresets(next);
    saveUserPresets(next);
    setPresetId(preset.id);
    setNaming(null);
  };

  const deletePreset = (p: Preset) => {
    if (!confirm(`למחוק את הפריסט "${p.name}"?`)) return;
    const next = userPresets.filter((x) => x.id !== p.id);
    setUserPresets(next);
    saveUserPresets(next);
    if (presetId === p.id) setPresetId(null);
  };

  const release = useCallback((id: string) => {
    engine.release(id);
    setHeld((h) => {
      if (!(id in h)) return h;
      const { [id]: _gone, ...rest } = h;
      return rest;
    });
  }, [engine]);

  // a chord from the computer keyboard's number keys: every layer plays it, arpeggio layers roll it
  const pressChord = useCallback((id: string, chord: string, velocity = 85) => {
    const notes = chordVoicing(chord);
    if (!notes) return;
    setActiveChord(chord);
    engine.play(id, { chord: notes, velocity, stepMs: 30000 / bpm });
    setHeld((h) => ({ ...h, [id]: notes }));
  }, [engine, bpm]);

  // A key on the piano, the screen or the computer keyboard. If a layer under it is set to
  // chords or arpeggio, and the key has one of the offered chords on it, that layer gets the
  // chord (in the key's octave) while normal layers play just the note.
  const pressKey = useCallback((id: string, midi: number, velocity = 90) => {
    const wantsChord = layers.some((l) => l.on && l.mode !== 'normal' && midi >= l.low && midi <= l.high);
    const chord = wantsChord ? oneFingerChord(midi, chords) : null;
    const notes = chord ? chordVoicing(chord, midi) : null;
    if (chord) setActiveChord(chord);
    engine.play(id, { note: midi, chord: notes, key: midi, velocity, stepMs: 30000 / bpm });
    setHeld((h) => ({ ...h, [id]: notes ?? [midi] }));
  }, [engine, layers, chords, bpm]);

  const midi = useMidi({
    onNoteOn: (note, velocity) => pressKey(`midi:${note}`, note, velocity),
    onNoteOff: (note) => release(`midi:${note}`),
    onPedal: (down) => engine.setPedal(down),
    onControl,
    onProgram,
  });

  // computer keyboard: 1–9 play the chords, the home row plays notes
  const live = useRef({ chords, pressChord, pressKey, release });
  useEffect(() => { live.current = { chords, pressChord, pressKey, release }; });
  useEffect(() => {
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)
      && (e.target as HTMLInputElement).type !== 'range';
    const down = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e)) return;
      const digit = /^Digit([1-9])$/.exec(e.code);
      if (digit) {
        const chord = live.current.chords[Number(digit[1]) - 1];
        if (chord) live.current.pressChord(`kb:${e.code}`, chord, 85);
      } else if (e.code in QWERTY_SEMITONES) {
        live.current.pressKey(`kb:${e.code}`, 60 + QWERTY_SEMITONES[e.code]);
      } else return;
      e.preventDefault();
    };
    const up = (e: KeyboardEvent) => live.current.release(`kb:${e.code}`);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  const heldSet = useMemo(() => new Set(Object.values(held).flat()), [held]);
  const guide = useMemo(() => new Set(activeChord ? chordVoicing(activeChord) ?? [] : []), [activeChord]);
  const lanes: Lane[] = [
    ...layers.map((l) => ({ id: l.uid, name: instrumentOf(l.instrument).name, color: l.color, low: l.low, high: l.high, dim: !l.on })),
  ];
  const heardKey = transpose === 0 ? key.name : transposeChord(key.name, transpose);

  const start = () => { engine.wake(); setAwake(true); };

  const presetRow = (p: Preset) => (
    <li key={p.id} className={`flex items-center ${presetId === p.id ? 'bg-[#232d45]' : ''}`}>
      <button type="button" onClick={() => choosePreset(p)} aria-pressed={presetId === p.id}
        className={`min-w-0 flex-1 truncate px-3 py-2 text-start text-sm hover:bg-white/5 ${presetId === p.id ? 'font-bold text-white' : 'text-slate-300'}`}>
        {p.name}
      </button>
      {!p.builtIn && (
        <button type="button" onClick={() => deletePreset(p)} aria-label={`מחיקת הפריסט ${p.name}`} className="me-2 rounded-md p-1 text-slate-500 hover:bg-white/10 hover:text-slate-100">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </li>
  );

  const box = `flex h-12 items-center gap-2 rounded-lg px-3 ${PANEL}`;
  const caption = 'text-[10px] leading-none text-slate-400';

  return (
    <div className="min-h-[calc(100vh-57px)] bg-[#0e1422] text-slate-100 print:hidden">
      <div className="mx-auto max-w-[1800px] space-y-3 p-3 sm:p-4">
        {/* top bar: what key, how fast, panic, master */}
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="flex items-center gap-2 pe-2 text-base font-medium tracking-wide"><AudioLines className="h-5 w-5" /> קלידים</h1>

          <label className={`${box} flex-col justify-center gap-1`}>
            <span className={caption}>מנגנים ב־</span>
            <select value={key.name} onChange={(e) => setPickedKey(e.target.value)} dir="ltr" aria-label="סולם"
              className="bg-transparent text-sm font-bold text-slate-100 focus:outline-none">
              {[...TONICS.map((t) => keyOf(TONICS.indexOf(t), 'major').name), ...TONICS.map((t) => keyOf(TONICS.indexOf(t), 'minor').name)]
                .map((k) => <option key={k} value={k} className="text-black">{k}</option>)}
            </select>
          </label>
          <div className={box}>
            <button type="button" aria-label="חצי טון למטה" className={STEP} onClick={() => setTranspose((t) => Math.max(-11, t - 1))}>−</button>
            <div className="flex w-12 flex-col items-center gap-1">
              <span className={caption}>נשמע ב־</span>
              <span className="text-sm font-bold" dir="ltr">{heardKey}</span>
            </div>
            <button type="button" aria-label="חצי טון למעלה" className={STEP} onClick={() => setTranspose((t) => Math.min(11, t + 1))}>+</button>
            {transpose !== 0 && <span className="text-xs tabular-nums text-[#a8c5f0]" dir="ltr">{transpose > 0 ? `+${transpose}` : transpose}</span>}
          </div>
          <div className={box}>
            <button type="button" aria-label="לאט יותר" className={STEP} onClick={() => edit({ bpm: Math.max(50, bpm - 5) })}>−</button>
            <div className="flex w-12 flex-col items-center gap-1" dir="ltr">
              <span className={caption}>BPM</span>
              <span className="text-sm font-bold tabular-nums">{bpm}</span>
            </div>
            <button type="button" aria-label="מהר יותר" className={STEP} onClick={() => edit({ bpm: Math.min(200, bpm + 5) })}>+</button>
          </div>

          <select value={songId} aria-label="בחירת שיר"
            onChange={(e) => { setPickedKey(null); setSetIndex(null); setParams(e.target.value ? { song: e.target.value } : {}); }}
            className={`h-12 max-w-[60vw] rounded-lg px-3 text-sm text-slate-100 sm:max-w-xs ${PANEL}`}>
            <option value="" className="text-black">בלי שיר</option>
            {songList?.items.map((s) => (
              <option key={s.id} value={s.id} className="text-black">{s.title}{s.artist ? ` · ${s.artist}` : ''}</option>
            ))}
          </select>

          <span className="ms-auto" />
          <span className={`flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs ${midi.inputs.length ? 'bg-emerald-500/15 text-emerald-300' : 'bg-[#182033] text-slate-400'}`}>
            <Usb className="h-3.5 w-3.5" />
            {!midi.supported ? 'הדפדפן לא תומך ב־MIDI (נסו Chrome)'
              : midi.denied ? 'הגישה ל־MIDI נחסמה'
              : midi.inputs.length ? ltr(midi.inputs.join(', '))
              : 'חברו מקלדת MIDI'}
          </span>
          <button type="button" onClick={() => setMapOpen(true)} className={`flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs text-slate-200 ${RAISED}`}>
            <SlidersHorizontal className="h-3.5 w-3.5" /> מיפוי בקרים
            {Object.keys(midiMap).length > 0 && <span className="text-emerald-300">{Object.keys(midiMap).length}</span>}
          </button>
          <button type="button" onClick={() => { engine.panic(); setHeld({}); }} className={`flex h-12 items-center gap-2 rounded-lg px-4 text-sm font-medium ${RAISED}`}>
            <BellOff className="h-4 w-4" /> השתק הכול
          </button>
          <div className={`${box} gap-3`}>
            <div className="flex flex-col items-center gap-1">
              <span className={caption}>ראשי</span>
              <span className="text-sm font-bold tabular-nums" dir="ltr">{Math.round(master * 100)}%</span>
            </div>
            <Fader horizontal value={master} onChange={setMaster} color={ACCENT} label="עוצמה כללית" className="w-36" />
          </div>
        </div>

        <div className="grid items-start gap-3 lg:grid-cols-[250px_minmax(0,1fr)]">
          {/* side column: the setlist and the pad that sits under everything */}
          <div className="space-y-3">
            <div className={`${PANEL} grid grid-cols-2 gap-1 p-1 text-sm`} role="tablist">
              {([['setlist', 'סט־ליסט'], ['presets', 'פריסטים']] as const).map(([tab, label]) => (
                <button key={tab} type="button" role="tab" aria-selected={sideTab === tab} onClick={() => setSideTab(tab)}
                  className={`rounded-lg py-1.5 ${sideTab === tab ? 'bg-[#a8c5f0] font-bold text-[#0e1422]' : 'text-slate-300 hover:bg-white/5'}`}>
                  {label}
                </button>
              ))}
            </div>
            {sideTab === 'presets' && (
              <div className={`${PANEL} flex flex-col overflow-hidden`}>
                <ul className="max-h-72 overflow-y-auto [scrollbar-color:#3b4763_transparent] [scrollbar-width:thin]">
                  {userPresets.length > 0 && <li className="px-3 pb-1 pt-2.5 text-[10px] text-slate-500">הפריסטים שלי</li>}
                  {userPresets.map(presetRow)}
                  <li className="px-3 pb-1 pt-2.5 text-[10px] text-slate-500">לפי סגנון</li>
                  {FACTORY_PRESETS.map(presetRow)}
                </ul>
                <div className="border-t border-white/5 p-2">
                  {naming === null ? (
                    <button type="button" onClick={() => setNaming('')}
                      className={`flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-sm text-slate-200 ${RAISED}`}>
                      <Save className="h-4 w-4" /> שמירה כפריסט
                    </button>
                  ) : (
                    <form onSubmit={(e) => { e.preventDefault(); savePreset(); }} className="flex items-center gap-1.5">
                      <input autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} placeholder="שם הפריסט" maxLength={30}
                        onKeyDown={(e) => { if (e.key === 'Escape') setNaming(null); }}
                        className="min-w-0 flex-1 rounded-lg bg-[#27324a] px-2.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-[#a8c5f0]" />
                      <button type="submit" disabled={!naming.trim()} className="rounded-lg bg-[#a8c5f0] px-2.5 py-2 text-sm font-medium text-[#0e1422] disabled:opacity-40">שמירה</button>
                      <button type="button" onClick={() => setNaming(null)} aria-label="ביטול" className={`rounded-lg p-2 text-slate-300 ${RAISED}`}><X className="h-4 w-4" /></button>
                    </form>
                  )}
                </div>
              </div>
            )}
            {sideTab === 'setlist' && <SetlistBar list={setlist} current={setIndex} songs={songList?.items ?? []} presets={allPresets}
              editing={editingSetlist} canAdd={!!song}
              onGo={goEntry} onAdd={addToSetlist} onEditing={setEditingSetlist}
              onRemove={(i) => changeSetlist(removeEntry(setlist, i))}
              onMove={(i, by) => changeSetlist(moveEntry(setlist, i, by))}
              onPreset={(i, id) => { const next = updateEntry(setlist, i, { presetId: id }); setSetlist(next); saveSetlist(next); }} />}

            <div className={`${PANEL} space-y-2.5 p-2.5`}>
              <Slot on={drone} color={ACCENT} label="פד רקע" name={`פד חם ב־${ltr(heardKey)}`} onToggle={() => setDrone(!drone)} ariaLabel="פד רקע" />
              <div className="grid grid-cols-4 gap-1.5" dir="ltr">
                {TONICS.map((name, pc) => (
                  <button key={name} type="button" aria-pressed={key.tonic === pc} aria-label={`סולם ${name}`}
                    onClick={() => setPickedKey(keyOf(pc, key.mode).name)}
                    className={`h-10 rounded-lg text-sm font-medium ${key.tonic === pc ? 'bg-[#a8c5f0] text-[#0e1422]' : `${RAISED} text-slate-300`}`}>
                    {name}
                  </button>
                ))}
              </div>
              <div className="flex gap-1.5 text-xs">
                {(['major', 'minor'] as const).map((mode) => (
                  <button key={mode} type="button" aria-pressed={key.mode === mode} onClick={() => setPickedKey(keyOf(key.tonic, mode).name)}
                    className={`flex-1 rounded-lg py-1.5 ${key.mode === mode ? 'bg-[#a8c5f0] font-bold text-[#0e1422]' : `${RAISED} text-slate-300`}`}>
                    {mode === 'major' ? 'מז׳ור' : 'מינור'}
                  </button>
                ))}
              </div>
              {songChords.length > 0 && pickedKey !== null && (
                <button type="button" onClick={() => setPickedKey(null)} className="w-full rounded-lg py-1.5 text-xs text-[#a8c5f0] underline hover:bg-white/5">
                  חזרה לסולם ולאקורדים של השיר
                </button>
              )}
              <div className="flex items-center gap-3 px-1 pt-1">
                <div className="flex flex-col gap-1">
                  <span className={caption}>הדהוד</span>
                  <span className="text-sm font-bold tabular-nums" dir="ltr">{Math.round(reverb * 100)}%</span>
                </div>
                <Fader horizontal value={reverb} onChange={(v) => edit({ reverb: v })} color={ACCENT} label="הדהוד" className="flex-1" />
              </div>
            </div>
          </div>

          {/* main area: the song, the channel strips, presets and chords */}
          <div className="min-w-0 space-y-3">
            <div className={`grid items-start gap-3 ${song ? 'xl:grid-cols-[minmax(0,1fr)_auto]' : ''}`}>
              {song && mapper && (
                <div className={`dark ${PANEL} min-w-0 text-foreground`}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-white/5 px-4 py-2.5">
                    <h2 className="text-base font-bold">{song.title}</h2>
                    {song.artist && <span className="text-sm text-slate-400">{song.artist}</span>}
                    {(three || easy || songTranspose !== 0) && (
                      <span className="rounded-md bg-chord/20 px-2 py-0.5 text-xs font-bold text-chord">
                        {[three && ltr('1·4·5'), easy && 'קל לנגינה', songTranspose !== 0 && ltr(`${songTranspose > 0 ? '+' : ''}${songTranspose}`)].filter(Boolean).join(' · ')}
                      </span>
                    )}
                    <Link to={`/song/${song.id}`} className="flex items-center gap-1 text-xs text-slate-400 hover:text-slate-100">
                      <ArrowRight className="h-3.5 w-3.5" /> לדף השיר
                    </Link>
                    <span className="ms-auto flex items-center gap-1.5 text-xs text-slate-400">
                      <button type="button" aria-label="הקטנת הטקסט" className={STEP} onClick={() => setFontSize((s) => Math.max(12, s - 2))}>−</button>
                      <span className="w-6 text-center tabular-nums">{fontSize}</span>
                      <button type="button" aria-label="הגדלת הטקסט" className={STEP} onClick={() => setFontSize((s) => Math.min(36, s + 2))}>+</button>
                    </span>
                  </div>
                  <div className="max-h-[45vh] overflow-y-auto p-4 sm:p-5 xl:max-h-[420px]">
                    <SongRenderer content={song.content} mapChord={mapper.map} fontSize={fontSize} onChordHover={(chord) => setActiveChord(chord)} />
                  </div>
                </div>
              )}

              {/* channel strips: one per layer */}
              <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-color:#3b4763_transparent] [scrollbar-width:thin]" dir="ltr">
                {layers.map((layer) => {
                  const st = status[layer.uid];
                  const name = instrumentOf(layer.instrument).name;
                  const { color } = layer;
                  return (
                    <div key={layer.uid} className={`${PANEL} flex w-[168px] shrink-0 flex-col`} dir="rtl">
                      <div className="flex items-center gap-1 px-2.5 pt-2">
                        <button type="button" onClick={() => setPicking(layer.uid)} aria-label={`החלפת כלי: ${name}`}
                          className="min-w-0 flex-1 truncate py-1 text-start text-sm font-medium hover:text-[#a8c5f0]">
                          {name}
                        </button>
                        <button type="button" onClick={() => setSoundOpen(soundOpen === layer.uid ? null : layer.uid)}
                          aria-expanded={soundOpen === layer.uid} aria-label={`הגדרות צליל: ${name}`} title="הגדרות צליל"
                          className={`rounded p-1 ${soundOpen === layer.uid ? 'bg-white/10' : 'hover:bg-white/10'}`} style={{ color }}>
                          <SlidersHorizontal className="h-4 w-4" />
                        </button>
                        {layers.length > 1 && (
                          <button type="button" onClick={() => edit({ layers: layers.filter((l) => l.uid !== layer.uid) })}
                            aria-label={`הסרת ${name}`} className="rounded p-0.5 text-slate-500 hover:bg-white/10 hover:text-slate-100">
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="mx-2.5 mt-1 h-0.5 rounded-full bg-black/40">
                        <div className="h-full rounded-full transition-all" style={{ width: layer.on ? `${layer.volume * 100}%` : 0, background: color }} />
                      </div>
                      {soundOpen === layer.uid && (
                        <div className="mx-2.5 mt-2 space-y-1.5 rounded-lg bg-[#1f2940] p-2">
                          <Param label="הדהוד" text={`${Math.round(layer.reverb * 100)}%`} value={layer.reverb} color={color}
                            onChange={(v) => editLayer(layer.uid, { reverb: v })} />
                          <Param label="בהירות" text={`${Math.round(layer.tone * 100)}%`} value={layer.tone} color={color}
                            onChange={(v) => editLayer(layer.uid, { tone: v })} />
                          <Param label="פאן" text={Math.abs(layer.pan) < 0.03 ? 'מרכז' : `${Math.round(Math.abs(layer.pan) * 100)}% ${layer.pan < 0 ? 'שמאל' : 'ימין'}`}
                            value={layer.pan} min={-1} max={1} color={color}
                            onChange={(v) => editLayer(layer.uid, { pan: Math.abs(v) < 0.06 ? 0 : v })} />
                          <Param label="כניסה (Attack)" text={seconds(layer.attack)} value={layer.attack} max={MAX_ATTACK} color={color}
                            onChange={(v) => editLayer(layer.uid, { attack: v })} />
                          <Param label="שחרור (Release)" text={seconds(layer.release)} value={layer.release} min={MIN_RELEASE} max={MAX_RELEASE} color={color}
                            onChange={(v) => editLayer(layer.uid, { release: v })} />
                        </div>
                      )}
                      <div className="space-y-1.5 p-2.5">
                        <Slot on={layer.on} color={color} label="שכבה" name={layer.on ? 'פועלת' : 'כבויה'}
                          onToggle={() => editLayer(layer.uid, { on: !layer.on })} ariaLabel={name} />
                        <Slot on={layer.mode !== 'normal'} color={color} label="Midi" name={MODE_NAMES[layer.mode]}
                          onToggle={() => editLayer(layer.uid, { mode: layer.mode === 'normal' ? 'chord' : 'normal' })} ariaLabel={`Midi: ${name}`}
                          open={midiOpen === layer.uid} onOpen={() => setMidiOpen(midiOpen === layer.uid ? null : layer.uid)} />
                        {midiOpen === layer.uid && (
                          <div className="space-y-2 rounded-lg bg-[#1f2940] p-2">
                            <div className="grid grid-cols-3 gap-1">
                              {MODES.map((m) => (
                                <button key={m} type="button" aria-pressed={layer.mode === m} onClick={() => editLayer(layer.uid, { mode: m })}
                                  className={`rounded-md py-1.5 text-[11px] font-medium ${layer.mode === m ? 'text-[#0e1422]' : 'bg-[#27324a] text-slate-300 hover:bg-[#31405e]'}`}
                                  style={layer.mode === m ? { background: color } : undefined}>
                                  {MODE_SHORT[m]}
                                </button>
                              ))}
                            </div>
                            <div className={layer.mode === 'normal' ? 'opacity-40' : ''}>
                              <div className="flex items-baseline justify-between">
                                <span className={caption}>עוצמת {layer.mode === 'arp' ? 'הארפג׳יו' : 'האקורד'}</span>
                                <span className="text-[11px] tabular-nums text-slate-300" dir="ltr">{Math.round(layer.chordLevel * 100)}%</span>
                              </div>
                              <Fader horizontal min={0.1} value={layer.chordLevel} onChange={(v) => editLayer(layer.uid, { chordLevel: v })}
                                color={color} label={`עוצמת אקורד: ${name}`} />
                            </div>
                          </div>
                        )}
                        <Slot on={layer.sustain} color={color} label="סוסטיין" name="אוטומטי"
                          onToggle={() => editLayer(layer.uid, { sustain: !layer.sustain })} ariaLabel={`סוסטיין אוטומטי: ${name}`} />
                        <div className="flex h-11 items-center justify-between rounded-lg bg-[#27324a] px-2">
                          <button type="button" aria-label="אוקטבה למטה" className="h-7 w-7 rounded-md bg-[#1f2940] font-bold hover:bg-[#31405e] disabled:opacity-30"
                            disabled={layer.octave <= -2} onClick={() => editLayer(layer.uid, { octave: layer.octave - 1 })}>−</button>
                          <div className="flex flex-col items-center leading-tight">
                            <span className={caption}>אוקטבה</span>
                            <span className="text-[13px] font-medium tabular-nums" dir="ltr">{layer.octave > 0 ? `+${layer.octave}` : layer.octave}</span>
                          </div>
                          <button type="button" aria-label="אוקטבה למעלה" className="h-7 w-7 rounded-md bg-[#1f2940] font-bold hover:bg-[#31405e] disabled:opacity-30"
                            disabled={layer.octave >= 2} onClick={() => editLayer(layer.uid, { octave: layer.octave + 1 })}>+</button>
                        </div>
                      </div>
                      <div className={`flex flex-col items-center gap-2 rounded-b-xl px-2.5 pb-3 pt-4 transition-opacity ${layer.on ? '' : 'opacity-40'}`}
                        style={{ background: `linear-gradient(to top, ${color}22, transparent 70%)` }}>
                        <Fader value={layer.volume} onChange={(v) => editLayer(layer.uid, { volume: v })} color={color} label={`${name} עוצמה`} className="h-36" />
                        <span className="h-4 text-[11px] tabular-nums text-slate-400">
                          {layer.on && st?.state === 'loading' ? `טוען ${Math.round(st.progress * 100)}%`
                            : layer.on && st?.state === 'error' ? 'שגיאת טעינה'
                            : ltr(`${Math.round(layer.volume * 100)}%`)}
                        </span>
                      </div>
                    </div>
                  );
                })}
                {layers.length < MAX_LAYERS && (
                  <button type="button" onClick={() => setPicking('new')} dir="rtl"
                    className="flex w-[88px] shrink-0 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-600 p-2 text-xs text-slate-400 hover:bg-white/5 hover:text-slate-100">
                    <Plus className="h-6 w-6" />
                    הוספת שכבה
                  </button>
                )}
              </div>
            </div>

            {/* snapshots: the stack's states for the parts of the song */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-color:#3b4763_transparent] [scrollbar-width:thin]">
              {snapshots.map((snap, i) => (
                <span key={i} className={`flex shrink-0 items-center rounded-lg text-sm font-medium transition-colors ${
                  snapIndex === i ? 'bg-[#a8c5f0] text-[#0e1422]' : `${RAISED} text-slate-200`
                }`}>
                  <button type="button" onClick={() => goSnapshot(i)} aria-pressed={snapIndex === i} className={`min-w-24 py-2.5 ${snapIndex === i ? 'ps-4 pe-1' : 'px-4'}`}>
                    {snap.name}
                  </button>
                  {snapIndex === i && (
                    <button type="button" onClick={() => removeSnapshot(i)} aria-label={`מחיקת הסנאפשוט ${snap.name}`} className="me-1.5 rounded-full p-1 opacity-50 hover:bg-black/20 hover:opacity-100">
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </span>
              ))}
              {snapshots.length === 0 && namingSnap === null && (
                <span className="text-xs text-slate-500">סנאפשוטים: מצבים שמורים של השכבות לחלקי השיר (בית, פזמון…), שעוברים ביניהם בלי לקטוע את הצליל.</span>
              )}
              {namingSnap !== null ? (
                <form onSubmit={(e) => { e.preventDefault(); addSnapshot(); }} className="flex shrink-0 items-center gap-1.5">
                  <input autoFocus value={namingSnap} onChange={(e) => setNamingSnap(e.target.value)} placeholder="שם הסנאפשוט" maxLength={20}
                    onKeyDown={(e) => { if (e.key === 'Escape') setNamingSnap(null); }}
                    className="w-32 rounded-lg bg-[#27324a] px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-[#a8c5f0]" />
                  <button type="submit" disabled={!namingSnap.trim()} className="rounded-lg bg-[#a8c5f0] px-3 py-2.5 text-sm font-medium text-[#0e1422] disabled:opacity-40">הוספה</button>
                  <button type="button" onClick={() => setNamingSnap(null)} className={`rounded-lg px-3 py-2.5 text-sm text-slate-300 ${RAISED}`}>ביטול</button>
                </form>
              ) : snapshots.length < MAX_SNAPSHOTS && (
                <button type="button" aria-label="הוספת סנאפשוט" title="שמירת המצב הנוכחי של השכבות כסנאפשוט"
                  onClick={() => setNamingSnap(SNAPSHOT_NAMES.find((n) => !snapshots.some((sn) => sn.name === n)) ?? '')}
                  className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2.5 text-sm text-slate-200 ${RAISED}`}>
                  <Plus className="h-4 w-4" /> סנאפשוט
                </button>
              )}
              {snapIndex !== null && snapshots[snapIndex] && (
                <button type="button" onClick={updateSnapshot} title="שמירת המצב הנוכחי לתוך הסנאפשוט הנבחר"
                  className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2.5 text-sm text-slate-200 ${RAISED}`}>
                  <Save className="h-4 w-4" /> עדכון "{snapshots[snapIndex].name}"
                </button>
              )}
            </div>

          </div>
        </div>

        {/* the keyboard, with each layer's range lying on top of the keys it plays */}
        <div className={`${PANEL} p-2.5`}>
          <div className="overflow-x-auto [scrollbar-color:#3b4763_transparent] [scrollbar-width:thin]">
            <div className="min-w-[960px]">
              <KeyRanges lanes={lanes} onChange={setRange} />
              <Keyboard held={heldSet} guide={guide}
                onPress={(n) => pressKey(`scr:${n}`, n)} onRelease={(n) => release(`scr:${n}`)} />
            </div>
          </div>
        </div>
      </div>

      {mapOpen && (
        <MidiMapPanel map={midiMap} learning={learning} connected={midi.inputs.length > 0}
          onLearn={setLearning}
          onClear={(id) => { const next = unassign(midiMap, id); setMidiMap(next); saveMidiMap(next); }}
          onClose={() => { setMapOpen(false); setLearning(null); }} />
      )}

      {picking && (
        <InstrumentPicker
          current={picking === 'new' ? undefined : layers.find((l) => l.uid === picking)?.instrument}
          onPick={pickInstrument} onClose={() => setPicking(null)} />
      )}

      {!awake && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0e1422]/80 backdrop-blur-sm">
          <button type="button" onClick={start}
            className="flex flex-col items-center gap-3 rounded-3xl bg-[#a8c5f0] px-10 py-8 text-[#0e1422] shadow-2xl hover:bg-[#bdd4f5]">
            <Power className="h-10 w-10" />
            <span className="text-xl font-bold">הפעלת הקלידים</span>
            <span className="text-sm opacity-70">טוען את הצלילים ומחבר את המקלדת</span>
          </button>
        </div>
      )}
    </div>
  );
}

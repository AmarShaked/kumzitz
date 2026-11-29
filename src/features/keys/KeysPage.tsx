import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Power, Usb, Volume2 } from 'lucide-react';
import { useSong } from '../songs/hooks/useSongs';
import { parseChordPro } from '../../lib/chordpro';
import { detectKey, parseKey, KEY_NAMES } from '../../lib/simplify';
import { transposeChord } from '../../lib/transpose';
import { chordVoicing, diatonicChords, oneFingerChord, uniqueChords, QWERTY_SEMITONES } from '../../lib/keys';
import { KeysEngine, LAYER_IDS, type LayerId, type LayerSettings } from './engine';
import { useMidi } from './useMidi';
import Keyboard from './Keyboard';

const LAYERS: Record<LayerId, { name: string; color: string }> = {
  piano: { name: 'פסנתר כנף', color: '#f5b84a' },
  epiano: { name: 'פסנתר חשמלי', color: '#4fd1c5' },
  strings: { name: 'כלי קשת', color: '#f472b6' },
  pad: { name: 'פד חם', color: '#8b7cf6' },
};

type Mix = Record<LayerId, LayerSettings>;
type Patch = { id: string; name: string; levels: Partial<Record<LayerId, number>> };

const PATCHES: Patch[] = [
  { id: 'grand', name: 'פסנתר', levels: { piano: 0.9 } },
  { id: 'grand-pad', name: 'פסנתר + פד', levels: { piano: 0.85, pad: 0.5 } },
  { id: 'grand-strings', name: 'פסנתר + קשת', levels: { piano: 0.85, strings: 0.5 } },
  { id: 'wurli-pad', name: 'חשמלי + פד', levels: { epiano: 0.85, pad: 0.45 } },
  { id: 'ambient', name: 'פד + קשת', levels: { pad: 0.7, strings: 0.5 } },
  { id: 'full', name: 'הכול', levels: { piano: 0.8, epiano: 0.4, strings: 0.4, pad: 0.45 } },
];

const mixOf = (patch: Patch, prev?: Mix): Mix =>
  Object.fromEntries(LAYER_IDS.map((id) => [id, {
    on: patch.levels[id] !== undefined,
    volume: patch.levels[id] ?? prev?.[id].volume ?? 0.6,
    octave: prev?.[id].octave ?? 0,
  }])) as Mix;

type Saved = { mix: Mix; patch: string | null; master: number; reverb: number; oneFinger: boolean; key: string };
const STORE = 'kumzitz-keys';

function loadSaved(): Saved {
  const fallback: Saved = { mix: mixOf(PATCHES[1]), patch: PATCHES[1].id, master: 0.8, reverb: 0.3, oneFinger: false, key: 'C' };
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Partial<Saved> | null;
    if (raw?.mix && LAYER_IDS.every((id) => raw.mix![id])) return { ...fallback, ...raw } as Saved;
  } catch { /* storage blocked or old shape */ }
  return fallback;
}

const ltr = (text: string) => `⁦${text}⁩`;

function Fader({ value, onChange, color, label }: { value: number; onChange: (v: number) => void; color: string; label: string }) {
  return (
    <input
      type="range" min={0} max={1} step={0.01} value={value} aria-label={label}
      onChange={(e) => onChange(Number(e.target.value))}
      className="h-28 sm:h-36 w-6 cursor-pointer [writing-mode:vertical-lr] [direction:rtl]"
      style={{ accentColor: color }}
    />
  );
}

export default function KeysPage() {
  const [params] = useSearchParams();
  const songId = params.get('song') ?? '';
  const chordsParam = params.get('chords');
  const { data: song } = useSong(songId);

  const [saved] = useState(loadSaved);
  const [mix, setMix] = useState<Mix>(saved.mix);
  const [patch, setPatch] = useState<string | null>(saved.patch);
  const [master, setMaster] = useState(saved.master);
  const [reverb, setReverb] = useState(saved.reverb);
  const [oneFinger, setOneFinger] = useState(saved.oneFinger);
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [transpose, setTranspose] = useState(0);
  const [drone, setDrone] = useState(false);
  const [awake, setAwake] = useState(false);
  const [activeChord, setActiveChord] = useState<string | null>(null);
  const [held, setHeld] = useState<Record<string, number[]>>({});

  const [engine] = useState(() => new KeysEngine(saved.mix));
  const status = useSyncExternalStore(engine.subscribe, engine.getStatus);
  useEffect(() => () => engine.dispose(), [engine]);

  // the song's chords, as the song page was showing them
  const songChords = useMemo(() => {
    if (chordsParam) return uniqueChords(chordsParam.split(','));
    if (!song) return [];
    const all = parseChordPro(song.content).flatMap((l) => l.segments.map((s) => s.chord).filter(Boolean)) as string[];
    return uniqueChords(all);
  }, [chordsParam, song]);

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
      localStorage.setItem(STORE, JSON.stringify({ mix, patch, master, reverb, oneFinger, key: keyName } satisfies Saved));
    } catch { /* storage blocked */ }
  }, [mix, patch, master, reverb, oneFinger, keyName]);

  useEffect(() => { engine.transpose = transpose; }, [engine, transpose]);
  useEffect(() => { engine.setMaster(master); }, [engine, master]);
  useEffect(() => { engine.setReverb(reverb); }, [engine, reverb]);
  useEffect(() => {
    if (awake) engine.setDrone(drone ? key.tonic + transpose : null);
  }, [engine, awake, drone, key.tonic, transpose]);

  const updateLayer = (id: LayerId, change: Partial<LayerSettings>) => {
    const next = { ...mix[id], ...change };
    engine.setLayer(id, next);
    setMix({ ...mix, [id]: next });
    setPatch(null);
  };

  const choosePatch = (p: Patch) => {
    const next = mixOf(p, mix);
    LAYER_IDS.forEach((id) => engine.setLayer(id, next[id]));
    setMix(next);
    setPatch(p.id);
  };

  const press = useCallback((id: string, notes: number[], velocity = 90) => {
    engine.press(id, notes, velocity);
    setHeld((h) => ({ ...h, [id]: notes }));
  }, [engine]);

  const release = useCallback((id: string) => {
    engine.release(id);
    setHeld((h) => {
      if (!(id in h)) return h;
      const { [id]: _gone, ...rest } = h;
      return rest;
    });
  }, [engine]);

  const pressChord = useCallback((id: string, chord: string, velocity = 85) => {
    const notes = chordVoicing(chord);
    if (!notes) return;
    setActiveChord(chord);
    press(id, notes, velocity);
  }, [press]);

  // a key on the piano, the screen or the computer keyboard
  const pressKey = useCallback((id: string, midi: number, velocity = 90) => {
    const chord = oneFinger ? oneFingerChord(midi, chords) : null;
    if (chord) pressChord(id, chord, velocity);
    else press(id, [midi], velocity);
  }, [oneFinger, chords, pressChord, press]);

  const midi = useMidi({
    onNoteOn: (note, velocity) => pressKey(`midi:${note}`, note, velocity),
    onNoteOff: (note) => release(`midi:${note}`),
    onPedal: (down) => engine.setPedal(down),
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
        if (chord) live.current.pressChord(`kb:${e.code}`, chord);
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
  const heardKey = transpose === 0 ? key.name : transposeChord(key.name, transpose);

  const start = () => { engine.wake(); setAwake(true); };

  return (
    <div className="bg-[#0d0e12] text-zinc-100 min-h-[calc(100vh-57px)] print:hidden">
      <div className="mx-auto max-w-6xl p-3 sm:p-5 space-y-4">
        {/* top bar */}
        <div className="flex items-center gap-3 flex-wrap">
          {song ? (
            <Link to={`/song/${song.id}`} className="flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-100">
              <ArrowRight className="h-4 w-4" /> {song.title}
            </Link>
          ) : (
            <h1 className="text-lg font-bold">קלידים</h1>
          )}
          <span className={`ms-auto flex items-center gap-1.5 rounded-full px-3 py-1 text-xs ${
            midi.inputs.length ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/5 text-zinc-400'
          }`}>
            <Usb className="h-3.5 w-3.5" />
            {!midi.supported ? 'הדפדפן לא תומך ב־MIDI (נסו Chrome)'
              : midi.denied ? 'הגישה ל־MIDI נחסמה'
              : midi.inputs.length ? ltr(midi.inputs.join(', '))
              : 'חברו מקלדת MIDI'}
          </span>
          <button type="button" onClick={() => { engine.panic(); setHeld({}); }}
            className="rounded-full bg-white/5 px-3 py-1 text-xs text-zinc-300 hover:bg-white/10">
            השתק הכול
          </button>
        </div>

        {/* patches */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {PATCHES.map((p) => (
            <button key={p.id} type="button" onClick={() => choosePatch(p)} aria-pressed={patch === p.id}
              className={`shrink-0 rounded-xl px-4 py-3 text-sm font-medium transition-colors ${
                patch === p.id ? 'bg-amber-400 text-black' : 'bg-white/5 text-zinc-300 hover:bg-white/10'
              }`}>
              {p.name}
            </button>
          ))}
        </div>

        <div className="grid gap-4 lg:grid-cols-[auto_1fr]">
          {/* layers */}
          <div className="flex gap-2 overflow-x-auto rounded-2xl bg-white/[0.04] p-3" dir="ltr">
            {LAYER_IDS.map((id) => {
              const layer = mix[id];
              const st = status[id];
              const { name, color } = LAYERS[id];
              return (
                <div key={id} className={`flex w-[84px] shrink-0 flex-col items-center gap-2 rounded-xl p-2 transition-opacity ${layer.on ? 'bg-white/[0.06]' : 'opacity-50'}`}>
                  <button type="button" onClick={() => updateLayer(id, { on: !layer.on })} aria-pressed={layer.on} aria-label={name}
                    className="flex h-8 w-8 items-center justify-center rounded-full transition-colors"
                    style={{ background: layer.on ? color : 'rgba(255,255,255,0.08)', color: layer.on ? '#000' : '#aaa' }}>
                    <Power className="h-4 w-4" />
                  </button>
                  <Fader value={layer.volume} onChange={(v) => updateLayer(id, { volume: v })} color={color} label={`${name} עוצמה`} />
                  <div className="flex items-center gap-1 text-xs text-zinc-400">
                    <button type="button" aria-label="אוקטבה למטה" className="h-6 w-6 rounded bg-white/5 hover:bg-white/10 disabled:opacity-30"
                      disabled={layer.octave <= -2} onClick={() => updateLayer(id, { octave: layer.octave - 1 })}>−</button>
                    <span className="w-5 text-center tabular-nums">{layer.octave > 0 ? `+${layer.octave}` : layer.octave}</span>
                    <button type="button" aria-label="אוקטבה למעלה" className="h-6 w-6 rounded bg-white/5 hover:bg-white/10 disabled:opacity-30"
                      disabled={layer.octave >= 2} onClick={() => updateLayer(id, { octave: layer.octave + 1 })}>+</button>
                  </div>
                  <span className="text-center text-[11px] font-medium leading-tight" dir="rtl" style={{ color: layer.on ? color : undefined }}>{name}</span>
                  <span className="h-3 text-[10px] text-zinc-500" dir="rtl">
                    {layer.on && st.state === 'loading' && `טוען ${Math.round(st.progress * 100)}%`}
                    {layer.on && st.state === 'error' && 'שגיאת טעינה'}
                  </span>
                </div>
              );
            })}
            <div className="flex w-[84px] shrink-0 flex-col items-center gap-2 rounded-xl border-s border-white/10 p-2 ps-3">
              <span className="flex h-8 items-center text-zinc-400"><Volume2 className="h-4 w-4" /></span>
              <div className="flex gap-1">
                <Fader value={master} onChange={setMaster} color="#e4e4e7" label="עוצמה כללית" />
                <Fader value={reverb} onChange={setReverb} color="#60a5fa" label="הדהוד" />
              </div>
              <div className="flex w-full justify-around text-[10px] text-zinc-400" dir="rtl">
                <span>הדהוד</span><span>ראשי</span>
              </div>
            </div>
          </div>

          {/* key, transpose, chords */}
          <div className="space-y-3 rounded-2xl bg-white/[0.04] p-3 sm:p-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <label className="flex items-center gap-2">
                <span className="text-zinc-400">סולם</span>
                <select value={key.name} onChange={(e) => setPickedKey(e.target.value)} dir="ltr"
                  className="rounded-lg bg-white/10 px-2 py-1.5 font-bold text-zinc-100">
                  {KEY_NAMES.map((k) => <option key={k} value={k} className="text-black">{k}</option>)}
                </select>
              </label>
              {songChords.length > 0 && pickedKey !== null && (
                <button type="button" onClick={() => setPickedKey(null)} className="text-xs text-amber-300 underline">
                  חזרה לאקורדים של השיר
                </button>
              )}
              <div className="flex items-center gap-2">
                <span className="text-zinc-400">טרנספוזיציה</span>
                <button type="button" aria-label="חצי טון למטה" className="h-8 w-8 rounded-lg bg-white/10 text-lg font-bold hover:bg-white/20"
                  onClick={() => setTranspose((t) => Math.max(-11, t - 1))}>−</button>
                <span className="w-7 text-center font-bold tabular-nums" dir="ltr">{transpose > 0 ? `+${transpose}` : transpose}</span>
                <button type="button" aria-label="חצי טון למעלה" className="h-8 w-8 rounded-lg bg-white/10 text-lg font-bold hover:bg-white/20"
                  onClick={() => setTranspose((t) => Math.min(11, t + 1))}>+</button>
              </div>
              {transpose !== 0 && (
                <span className="rounded-md bg-amber-400/15 px-2 py-1 text-xs text-amber-300">
                  מנגנים ב־{ltr(key.name)} · נשמע ב־{ltr(heardKey)}
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={oneFinger} onClick={() => setOneFinger(!oneFinger)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium ${oneFinger ? 'bg-amber-400 text-black' : 'bg-white/10 text-zinc-300 hover:bg-white/20'}`}>
                אקורד באצבע אחת
              </button>
              <button type="button" aria-pressed={drone} onClick={() => setDrone(!drone)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium ${drone ? 'bg-violet-400 text-black' : 'bg-white/10 text-zinc-300 hover:bg-white/20'}`}>
                פד רקע ב־{ltr(heardKey)}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6" dir="ltr">
              {chords.map((chord, i) => {
                const id = `pad:${chord}`;
                const down = id in held;
                return (
                  <button key={chord} type="button"
                    onPointerDown={(e) => { e.preventDefault(); pressChord(id, chord); }}
                    onPointerUp={() => release(id)} onPointerLeave={() => release(id)} onPointerCancel={() => release(id)}
                    className={`relative select-none touch-none rounded-xl py-4 text-xl font-bold transition-colors duration-75 ${
                      down ? 'bg-amber-400 text-black' : activeChord === chord ? 'bg-white/15 text-amber-300 ring-1 ring-amber-400/60' : 'bg-white/[0.07] text-zinc-100 hover:bg-white/15'
                    }`}>
                    {i < 9 && <span className="absolute left-2 top-1 text-[10px] font-normal opacity-50">{i + 1}</span>}
                    {chord}
                  </button>
                );
              })}
            </div>
            <p className="text-xs leading-relaxed text-zinc-500">
              {oneFinger
                ? 'לחצו על תו אחד בפסנתר וכל האקורד יתנגן. הנקודות מראות אילו קלידים מרכיבים אותו.'
                : 'לחצו על אקורד כדי לשמוע אותו ולראות אותו על הקלידים, ואז נגנו אותו בעצמכם.'}
              {' '}במקלדת המחשב: {ltr('1–9')} לאקורדים, {ltr('A S D F G H J K')} לתווים.
            </p>
          </div>
        </div>

        {/* keyboard */}
        <div className="rounded-2xl bg-white/[0.04] p-2 pt-3">
          <Keyboard held={heldSet} guide={guide}
            onPress={(n) => pressKey(`scr:${n}`, n)} onRelease={(n) => release(`scr:${n}`)} />
        </div>
      </div>

      {!awake && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <button type="button" onClick={start}
            className="flex flex-col items-center gap-3 rounded-3xl bg-amber-400 px-10 py-8 text-black shadow-2xl hover:bg-amber-300">
            <Power className="h-10 w-10" />
            <span className="text-xl font-bold">הפעלת הקלידים</span>
            <span className="text-sm opacity-70">טוען את הצלילים ומחבר את המקלדת</span>
          </button>
        </div>
      )}
    </div>
  );
}

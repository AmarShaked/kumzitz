// The sounds a layer can play. Sampled ones come from smplr's public sample sets;
// pads are synthesized so they can hold forever.

export type PadShape = { waves: OscillatorType[]; detune: number; cutoff: number; octave: number; level: number };

export type Source =
  | { type: 'grand' }
  | { type: 'epiano'; name: 'CP80' | 'PianetT' | 'WurlitzerEP200' | 'TX81Z' }
  /** `held`: the sample is a sustained sound that must be re-bowed to keep ringing */
  | { type: 'soundfont'; name: string; held?: boolean }
  | { type: 'pad'; shape: PadShape };

export type InstrumentDef = { id: string; name: string; group: string; source: Source };

const sf = (id: string, name: string, group: string, sfName: string, held = false): InstrumentDef =>
  ({ id, name, group, source: { type: 'soundfont', name: sfName, held } });

const PIANOS = 'פסנתרים';
const EPIANOS = 'פסנתרים חשמליים';
const STRINGS = 'קשת ומקהלה';
const ORGANS = 'אורגן ומפוחית';
const PADS = 'פדים';
const PLUCKED = 'גיטרה, נבל ובס';
const BELLS = 'פעמונים';
const WINDS = 'נשיפה';

export const INSTRUMENTS: InstrumentDef[] = [
  { id: 'grand', name: 'פסנתר כנף', group: PIANOS, source: { type: 'grand' } },
  sf('bright-piano', 'פסנתר בהיר', PIANOS, 'bright_acoustic_piano'),
  sf('honkytonk', 'פסנתר הונקי־טונק', PIANOS, 'honkytonk_piano'),
  sf('harpsichord', 'צ׳מבלו', PIANOS, 'harpsichord'),

  { id: 'wurli', name: 'וורליצר', group: EPIANOS, source: { type: 'epiano', name: 'WurlitzerEP200' } },
  { id: 'cp80', name: 'כנף חשמלי CP80', group: EPIANOS, source: { type: 'epiano', name: 'CP80' } },
  { id: 'pianet', name: 'פיאנט', group: EPIANOS, source: { type: 'epiano', name: 'PianetT' } },
  { id: 'fm-piano', name: 'פסנתר FM', group: EPIANOS, source: { type: 'epiano', name: 'TX81Z' } },
  sf('rhodes', 'רודס', EPIANOS, 'electric_piano_1'),
  sf('clavinet', 'קלאבינט', EPIANOS, 'clavinet'),

  sf('strings', 'כלי קשת', STRINGS, 'string_ensemble_1', true),
  sf('slow-strings', 'קשת רכה', STRINGS, 'string_ensemble_2', true),
  sf('synth-strings', 'קשת סינתטית', STRINGS, 'synth_strings_1', true),
  sf('cello', 'צ׳לו', STRINGS, 'cello', true),
  sf('violin', 'כינור', STRINGS, 'violin', true),
  sf('pizzicato', 'פיציקטו', STRINGS, 'pizzicato_strings'),
  sf('choir', 'מקהלה', STRINGS, 'choir_aahs', true),
  sf('voices', 'קולות אוּ', STRINGS, 'voice_oohs', true),

  sf('church-organ', 'עוגב', ORGANS, 'church_organ', true),
  sf('drawbar-organ', 'אורגן המונד', ORGANS, 'drawbar_organ', true),
  sf('rock-organ', 'אורגן רוק', ORGANS, 'rock_organ', true),
  sf('accordion', 'אקורדיון', ORGANS, 'accordion', true),
  sf('harmonica', 'מפוחית', ORGANS, 'harmonica', true),

  { id: 'warm-pad', name: 'פד חם', group: PADS, source: { type: 'pad', shape: { waves: ['sawtooth', 'sawtooth', 'triangle'], detune: 8, cutoff: 2400, octave: 0, level: 0.09 } } },
  { id: 'bright-pad', name: 'פד בהיר', group: PADS, source: { type: 'pad', shape: { waves: ['sawtooth', 'sawtooth', 'sawtooth'], detune: 14, cutoff: 6000, octave: 0, level: 0.06 } } },
  { id: 'shimmer-pad', name: 'פד נוצץ', group: PADS, source: { type: 'pad', shape: { waves: ['triangle', 'sawtooth', 'triangle'], detune: 10, cutoff: 5000, octave: 1, level: 0.06 } } },
  { id: 'soft-pad', name: 'פד רך', group: PADS, source: { type: 'pad', shape: { waves: ['sine', 'triangle', 'sine'], detune: 5, cutoff: 1800, octave: 0, level: 0.14 } } },
  sf('halo-pad', 'פד הילה', PADS, 'pad_7_halo', true),
  sf('choir-pad', 'פד מקהלה', PADS, 'pad_4_choir', true),

  sf('nylon-guitar', 'גיטרה קלאסית', PLUCKED, 'acoustic_guitar_nylon'),
  sf('steel-guitar', 'גיטרה אקוסטית', PLUCKED, 'acoustic_guitar_steel'),
  sf('clean-guitar', 'גיטרה חשמלית נקייה', PLUCKED, 'electric_guitar_clean'),
  sf('harp', 'נבל', PLUCKED, 'orchestral_harp'),
  sf('acoustic-bass', 'קונטרבס', PLUCKED, 'acoustic_bass'),
  sf('electric-bass', 'בס חשמלי', PLUCKED, 'electric_bass_finger'),
  sf('fretless-bass', 'בס פרטלס', PLUCKED, 'fretless_bass'),

  sf('vibraphone', 'ויברפון', BELLS, 'vibraphone'),
  sf('marimba', 'מרימבה', BELLS, 'marimba'),
  sf('celesta', 'צ׳לסטה', BELLS, 'celesta'),
  sf('music-box', 'תיבת נגינה', BELLS, 'music_box'),
  sf('glockenspiel', 'גלוקנשפיל', BELLS, 'glockenspiel'),
  sf('tubular-bells', 'פעמוני צינור', BELLS, 'tubular_bells'),

  sf('flute', 'חליל', WINDS, 'flute', true),
  sf('clarinet', 'קלרינט', WINDS, 'clarinet', true),
  sf('trumpet', 'חצוצרה', WINDS, 'trumpet', true),
  sf('french-horn', 'קרן יער', WINDS, 'french_horn', true),
  sf('brass', 'כלי נשיפה ממתכת', WINDS, 'brass_section', true),
  sf('sax', 'סקסופון טנור', WINDS, 'tenor_sax', true),
];

const BY_ID = new Map(INSTRUMENTS.map((i) => [i.id, i]));
export const instrumentOf = (id: string): InstrumentDef => BY_ID.get(id) ?? INSTRUMENTS[0];
export const hasInstrument = (id: string) => BY_ID.has(id);

/** Instruments grouped for the picker, in catalog order. */
export const INSTRUMENT_GROUPS: { group: string; items: InstrumentDef[] }[] = [...new Set(INSTRUMENTS.map((i) => i.group))]
  .map((group) => ({ group, items: INSTRUMENTS.filter((i) => i.group === group) }));

/** How a sound starts out: how fast it swells in and fades, before anyone touches the knobs. */
export function defaultEnvelope(id: string): { attack: number; release: number } {
  const { source } = instrumentOf(id);
  if (source.type === 'pad') return { attack: 0.5, release: 1.4 };
  if (source.type === 'grand') return { attack: 0, release: 0.6 };
  if (source.type === 'soundfont' && source.held) return { attack: 0, release: 0.9 };
  return { attack: 0, release: 0.3 };
}

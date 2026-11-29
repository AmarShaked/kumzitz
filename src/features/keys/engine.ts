// Sound engine for the keys player: any number of layers (sampled through smplr, or a
// synthesized pad), each with its own fader and key range, mixed into a shared reverb.
import { SplendidGrandPiano, ElectricPiano, Soundfont, CacheStorage } from 'smplr';
import { arpOrder, clampMidi } from '../../lib/keys';
import { instrumentOf, type PadShape, type Source } from './instruments';

export type LayerMode = 'normal' | 'chord' | 'arp';

/** One sound in the stack. `low`–`high` is the range of keys (MIDI notes, inclusive) that play it. */
export type Layer = {
  uid: string;
  instrument: string;
  color: string;
  on: boolean;
  /** what the layer does with a key that has a chord on it: play the note, the chord, or roll it */
  mode: LayerMode;
  /** how loud the layer plays chords and arpeggios, as a share of how hard the key was hit */
  chordLevel: number;
  /** auto sustain: released notes keep ringing until the next key goes down on this layer */
  sustain: boolean;
  volume: number;
  octave: number;
  low: number;
  high: number;
  /** how much of the layer goes to the reverb, 0–1 */
  reverb: number;
  /** brightness: 1 is the sound as it is, lower closes a low-pass filter over it */
  tone: number;
  /** stereo position, -1 (left) to 1 (right) */
  pan: number;
  /** seconds a note takes to swell in */
  attack: number;
  /** seconds a note takes to fade after the key is let go */
  release: number;
};

/** The times that shape a note. */
type Envelope = { attack: number; release: number };
/** Cutoff of a layer's tone filter: 1 is wide open, 0 is a muffled 250 Hz. */
const toneHz = (tone: number) => 250 * 80 ** Math.max(0, Math.min(1, tone));
export type LayerStatus = { state: 'idle' | 'loading' | 'ready' | 'error'; progress: number };
export type EngineStatus = Record<string, LayerStatus>;

type Stop = () => void;
/** `pluck` asks for a quick attack and release, for arpeggios. */
type Voice = {
  start(note: number, velocity: number, pluck: boolean, env: Envelope): Stop;
  /** true when the voice shapes each note's attack itself; otherwise the layer swells as a whole */
  ownAttack: boolean;
  stopAll(): void;
  dispose(): void;
};

const IDLE: LayerStatus = { state: 'idle', progress: 0 };

/** Synth pad: detuned oscillators through a low-pass, with a slow swell. */
function padVoice(ctx: AudioContext, out: AudioNode, shape: PadShape): Voice {
  const live = new Set<Stop>();
  return {
    ownAttack: true,
    start(note, velocity, pluck, env) {
      const freq = 440 * 2 ** ((note + shape.octave * 12 - 69) / 12);
      const now = ctx.currentTime;
      const amp = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = Math.min(shape.cutoff, 500 + freq * 2.5);
      filter.Q.value = 0.4;
      const spread = [-shape.detune, shape.detune, 0];
      const oscs = shape.waves.map((type, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = type;
        osc.frequency.value = freq;
        osc.detune.value = spread[i % spread.length];
        g.gain.value = i === 2 ? 0.7 : 0.5;
        osc.connect(g).connect(filter);
        osc.start(now);
        return osc;
      });
      filter.connect(amp).connect(out);
      amp.gain.setValueAtTime(0, now);
      amp.gain.linearRampToValueAtTime(shape.level * (0.15 + 0.85 * velocity / 127), now + (pluck ? 0.03 : Math.max(0.005, env.attack)));
      let stopped = false;
      const stop = () => {
        if (stopped) return;
        stopped = true;
        live.delete(stop);
        const t = ctx.currentTime;
        const fade = pluck ? Math.min(0.5, env.release) : env.release;
        amp.gain.cancelScheduledValues(t);
        amp.gain.setValueAtTime(amp.gain.value, t);
        amp.gain.linearRampToValueAtTime(0, t + fade);
        oscs.forEach((o) => o.stop(t + fade + 0.1));
        setTimeout(() => amp.disconnect(), (fade + 0.3) * 1000);
      };
      live.add(stop);
      return stop;
    },
    stopAll() { [...live].forEach((s) => s()); },
    dispose() { [...live].forEach((s) => s()); },
  };
}

type Sampled = {
  start(e: { note: number; velocity: number; stopId: string; ampRelease?: number }): (time?: number) => void;
  stop(): void;
  dispose(): void;
  ready: Promise<unknown>;
};
// smplr stops notes by id, which defaults to the pitch: give every note its own, so releasing
// one key never cuts the same pitch held by another key or chord pad.
let noteCount = 0;
const nextId = () => `n${noteCount++}`;

function sampledVoice(inst: Sampled): Voice {
  return {
    ownAttack: false,
    start(note, velocity, _pluck, env) {
      const stop = inst.start({ note, velocity, stopId: nextId(), ampRelease: env.release });
      return () => stop();
    },
    stopAll() { inst.stop(); },
    dispose() { inst.dispose(); },
  };
}

/**
 * Sustained soundfont samples last about three seconds and have no loop points, so a held
 * note is re-bowed every two seconds: the new note swells in while the old one fades under it.
 */
function bowedVoice(inst: Sampled, every = 2100): Voice {
  const live = new Set<Stop>();
  const stopAll = () => {
    [...live].forEach((s) => s());
    inst.stop();
  };
  return {
    ownAttack: false,
    start(note, velocity, _pluck, env) {
      // the release is also the cross-fade between bows, so it stays shorter than the bowing
      const fade = Math.max(0.3, Math.min(1.8, env.release));
      const bow = () => inst.start({ note, velocity, stopId: nextId(), ampRelease: fade });
      let current = bow();
      const timer = setInterval(() => {
        const old = current;
        current = bow();
        old();
      }, every);
      const stop = () => {
        if (!live.delete(stop)) return;
        clearInterval(timer);
        current();
      };
      live.add(stop);
      return stop;
    },
    stopAll,
    dispose() {
      stopAll();
      inst.dispose();
    },
  };
}

/** A hall-like impulse response made from decaying noise. */
function impulse(ctx: AudioContext, seconds = 3.2): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  }
  return buf;
}

const DRONE_SHAPE: PadShape = { waves: ['sawtooth', 'sawtooth', 'triangle'], detune: 8, cutoff: 2400, octave: 0, level: 0.07 };

/** What the engine keeps per layer once the audio is running. */
/** A chord being rolled. `sounded` is false until its first note has played. */
type Roll = { order: number[]; velocity: number; uids: string[]; sounding: Sounding[]; sounded: boolean };
/** The beat every arpeggio shares. `step` is the place in the pattern; `idle` counts empty beats. */
type Clock = { timer: ReturnType<typeof setInterval>; stepMs: number; step: number; idle: number; lastTick: number };
/** A chord pressed within this share of a step after the beat still plays on that beat. */
const ARP_LATE = 0.4;
/** How many empty beats the clock survives, so lifting a finger between chords keeps the flow. */
const ARP_IDLE_STEPS = 2;

/** One key or chord pad going down. `velocity` is 1–127; `stepMs` is the arpeggio's step. */
export type PlayOptions = { note?: number; chord?: number[] | null; key?: number; velocity: number; stepMs: number };

/** A layer's own loudness for chords and arpeggios, applied to how hard the key was hit. */
const chordVelocity = (layer: Layer, velocity: number) => Math.max(1, Math.round(velocity * layer.chordLevel));

/** A note that is sounding, and the layer it is on. */
type Sounding = { uid: string; stop: Stop };
type Slot = {
  /** voice → swell → gain (the fader) → tone → pan → master, and from pan → send → the reverb */
  swell: GainNode;
  gain: GainNode;
  tone: BiquadFilterNode;
  pan: StereoPannerNode;
  send: GainNode;
  instrument: string;
  voice: Voice | null;
  /** notes sounding on the layer, and when the last of them was let go */
  active: number;
  lastStop: number;
};

export class KeysEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private wet!: GainNode;
  private reverbIn!: AudioNode;
  private droneGain!: GainNode;
  private layers: Layer[];
  private slots = new Map<string, Slot>();
  private status: EngineStatus = {};
  private listeners = new Set<() => void>();
  private droneVoice: Voice | null = null;
  private droneStops: Stop[] = [];
  private held = new Map<string, Sounding[]>();
  /** notes kept ringing by auto sustain, per layer */
  private latched = new Map<string, Stop[]>();
  /** how many keys or pads are down on each layer */
  private keysDown = new Map<string, number>();
  private sustained: Stop[] = [];
  /** chords being rolled right now, by the key or pad holding them */
  private arps = new Map<string, Roll>();
  private clock: Clock | null = null;
  private pedal = false;
  private masterVolume = 0.8;
  private reverb = 0.3;
  transpose = 0;

  constructor(layers: Layer[]) {
    this.layers = layers;
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  getStatus = () => this.status;

  private setStatus(uid: string, s: LayerStatus | null) {
    const next = { ...this.status };
    if (s) next[uid] = s;
    else delete next[uid];
    this.status = next;
    this.listeners.forEach((fn) => fn());
  }

  /** Create the audio graph. Must be called from a user gesture the first time. */
  private audio(): AudioContext {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return this.ctx;
    }
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.ratio.value = 8;
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.masterVolume;
    this.master.connect(limiter);
    const convolver = ctx.createConvolver();
    convolver.buffer = impulse(ctx);
    this.wet = ctx.createGain();
    this.wet.gain.value = this.reverb;
    // each layer sends its own share to the reverb; the return joins the master, so the
    // master fader carries the reverb with it
    this.reverbIn = convolver;
    convolver.connect(this.wet).connect(this.master);
    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0.7;
    this.droneGain.connect(this.master);
    this.droneGain.connect(this.reverbIn);
    this.sync();
    return ctx;
  }

  /** Wake the audio (call on the first tap or key press) and start loading the layers in use. */
  wake() { this.audio(); }

  /** Replace the whole stack: new layers are built, changed ones updated, missing ones torn down. */
  setLayers(layers: Layer[]) {
    this.layers = layers;
    this.sync();
  }

  /** Bring the audio graph in line with `this.layers`. */
  private sync() {
    const ctx = this.ctx;
    if (!ctx) return;
    const wanted = new Map(this.layers.map((l) => [l.uid, l]));
    for (const [uid, slot] of this.slots) {
      const layer = wanted.get(uid);
      if (layer && layer.instrument === slot.instrument) continue;
      // removed, or switched to another sound: tear the old one down
      slot.voice?.dispose();
      for (const node of [slot.swell, slot.gain, slot.tone, slot.pan, slot.send]) node.disconnect();
      this.slots.delete(uid);
      this.latched.delete(uid);
      this.setStatus(uid, null);
    }
    for (const layer of this.layers) {
      let slot = this.slots.get(layer.uid);
      if (!slot) {
        const swell = ctx.createGain();
        const gain = ctx.createGain();
        const tone = ctx.createBiquadFilter();
        const pan = ctx.createStereoPanner();
        const send = ctx.createGain();
        gain.gain.value = layer.volume;
        tone.type = 'lowpass';
        tone.Q.value = 0.5;
        tone.frequency.value = toneHz(layer.tone);
        pan.pan.value = layer.pan;
        send.gain.value = layer.reverb;
        swell.connect(gain).connect(tone).connect(pan).connect(this.master);
        pan.connect(send).connect(this.reverbIn);
        slot = { swell, gain, tone, pan, send, instrument: layer.instrument, voice: null, active: 0, lastStop: -Infinity };
        this.slots.set(layer.uid, slot);
        this.setStatus(layer.uid, IDLE);
      }
      slot.gain.gain.setTargetAtTime(layer.volume, ctx.currentTime, 0.02);
      slot.tone.frequency.setTargetAtTime(toneHz(layer.tone), ctx.currentTime, 0.02);
      slot.pan.pan.setTargetAtTime(layer.pan, ctx.currentTime, 0.02);
      slot.send.gain.setTargetAtTime(layer.reverb, ctx.currentTime, 0.02);
      if (!layer.on || !layer.sustain) this.unlatch(layer.uid);
      // A layer that is switched off takes no new notes, but what it is already playing rings
      // on until the keys are let go: moving between snapshots never cuts a held chord.
      if (layer.on) this.load(layer.uid, slot);
    }
  }

  private load(uid: string, slot: Slot) {
    const ctx = this.ctx;
    if (!ctx || this.status[uid]?.state !== 'idle') return;
    const source: Source = instrumentOf(slot.instrument).source;
    if (source.type === 'pad') {
      slot.voice = padVoice(ctx, slot.swell, source.shape);
      this.setStatus(uid, { state: 'ready', progress: 1 });
      return;
    }
    this.setStatus(uid, { state: 'loading', progress: 0 });
    // a layer can be removed while its samples are still arriving
    const current = () => this.slots.get(uid) === slot;
    const common = {
      destination: slot.swell,
      storage: 'caches' in window ? CacheStorage() : undefined,
      onLoadProgress: ({ loaded, total }: { loaded: number; total: number }) => {
        if (current() && this.status[uid]?.state === 'loading') this.setStatus(uid, { state: 'loading', progress: total ? loaded / total : 0 });
      },
    };
    try {
      const inst: Sampled = source.type === 'grand' ? SplendidGrandPiano(ctx, common)
        : source.type === 'epiano' ? ElectricPiano(ctx, { ...common, instrument: source.name })
        : Soundfont(ctx, { ...common, instrument: source.name });
      // playable as soon as the first samples arrive
      slot.voice = source.type === 'soundfont' && source.held ? bowedVoice(inst) : sampledVoice(inst);
      inst.ready.then(
        () => { if (current()) this.setStatus(uid, { state: 'ready', progress: 1 }); },
        () => { if (current()) this.setStatus(uid, { state: 'error', progress: 0 }); },
      );
    } catch {
      this.setStatus(uid, { state: 'error', progress: 0 });
    }
  }

  setMaster(v: number) {
    this.masterVolume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  setReverb(v: number) {
    this.reverb = v;
    if (this.ctx) this.wet.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  /** Let go of the notes a layer's auto sustain is holding. */
  private unlatch(uid: string) {
    this.latched.get(uid)?.forEach((s) => s());
    this.latched.delete(uid);
  }

  /**
   * Start notes on one layer. A `fresh` start is a new key going down (not the next step of an
   * arpeggio): on a layer with auto sustain it replaces whatever the layer was still holding,
   * unless other keys are down on it, in which case it joins them.
   */
  private startOn(layer: Layer, notes: number[], velocity: number, pluck: boolean, fresh: boolean): Sounding[] {
    const slot = this.slots.get(layer.uid);
    const voice = slot?.voice;
    const ctx = this.ctx;
    if (!layer.on || !slot || !voice || !ctx) return [];
    if (fresh) {
      const down = this.keysDown.get(layer.uid) ?? 0;
      if (down === 0) this.unlatch(layer.uid);
      this.keysDown.set(layer.uid, down + 1);
    }
    // Sampled sounds can't shape each note's attack, so the layer swells as a whole: when it
    // has gone quiet, the next notes fade in together. Notes joining a sounding chord come
    // straight in, as a swell there would duck the notes already ringing.
    const now = ctx.currentTime;
    if (!voice.ownAttack && !pluck && layer.attack > 0.01 && slot.active === 0 && now - slot.lastStop > layer.release) {
      slot.swell.gain.cancelScheduledValues(now);
      slot.swell.gain.setValueAtTime(0, now);
      slot.swell.gain.linearRampToValueAtTime(1, now + layer.attack);
    } else if (layer.attack <= 0.01) {
      slot.swell.gain.cancelScheduledValues(now);
      slot.swell.gain.setValueAtTime(1, now);
    }
    const env: Envelope = { attack: layer.attack, release: layer.release };
    return notes.map((n) => {
      const stopVoice = voice.start(clampMidi(n + this.transpose + layer.octave * 12), velocity, pluck, env);
      slot.active++;
      let stopped = false;
      const stop = () => {
        if (stopped) return;
        stopped = true;
        slot.active--;
        slot.lastStop = ctx.currentTime;
        stopVoice();
      };
      return { uid: layer.uid, stop };
    });
  }

  /**
   * A key or chord pad goes down. `id` names it, so it can be released.
   *
   * `key` is the key that was pressed: only layers whose range holds it sound; leave it out
   * (a chord pad) to reach every layer. When the key has a `chord` on it, each layer does its
   * own thing with it: a normal layer plays just the `note`, a chord layer plays the whole
   * chord, an arpeggio layer rolls it. With no `note` (a chord pad) normal layers play the
   * chord too.
   *
   * All arpeggios share one clock, and the clock outlives the chord: changing chords (even
   * with a short gap while the finger moves) keeps both the beat and the place in the
   * up-and-down pattern, so the roll flows on through the change instead of starting over.
   */
  play(id: string, o: PlayOptions) {
    this.audio();
    this.release(id, true);
    const held: Sounding[] = [];
    const rolling: string[] = [];
    for (const layer of this.layers) {
      if (!layer.on || (o.key !== undefined && (o.key < layer.low || o.key > layer.high))) continue;
      const mode = o.chord ? layer.mode : 'normal';
      if (mode === 'arp') rolling.push(layer.uid);
      else if (o.chord && mode === 'chord') held.push(...this.startOn(layer, o.chord, chordVelocity(layer, o.velocity), false, true));
      else if (o.chord && o.note === undefined) held.push(...this.startOn(layer, o.chord, o.velocity, false, true));
      else if (o.note !== undefined) held.push(...this.startOn(layer, [o.note], o.velocity, false, true));
    }
    this.held.set(id, held);
    if (!o.chord || !rolling.length) return;

    const roll: Roll = { order: arpOrder(o.chord), velocity: o.velocity, uids: rolling, sounding: [], sounded: false };
    this.arps.set(id, roll);
    const clock = this.clock;
    if (clock && clock.stepMs === o.stepMs) {
      // A chord that lands just after a beat plays that beat now; one that lands late waits
      // for the next beat. Either way it stays on the grid.
      if (performance.now() - clock.lastTick < o.stepMs * ARP_LATE) this.sound(roll, clock.step);
      return;
    }
    if (clock) clearInterval(clock.timer);
    this.clock = { stepMs: o.stepMs, step: 0, idle: 0, lastTick: performance.now(), timer: setInterval(() => this.tick(), o.stepMs) };
    this.sound(roll, 0);
  }

  /** Play one step of a roll on its layers, letting go of its previous note. */
  private sound(roll: Roll, step: number) {
    if (this.pedal) this.sustained.push(...roll.sounding.map((p) => p.stop));
    else roll.sounding.forEach((p) => p.stop());
    const note = [roll.order[step % roll.order.length]];
    roll.sounding = this.layers
      .filter((l) => roll.uids.includes(l.uid))
      .flatMap((l) => this.startOn(l, note, chordVelocity(l, roll.velocity), true, !roll.sounded));
    roll.sounded = true;
  }

  private tick() {
    const clock = this.clock;
    if (!clock) return;
    clock.step++;
    clock.lastTick = performance.now();
    if (this.arps.size === 0) {
      // nothing held: keep the beat for a moment in case the next chord is on its way
      if (++clock.idle > ARP_IDLE_STEPS) this.stopClock();
      return;
    }
    clock.idle = 0;
    this.arps.forEach((roll) => this.sound(roll, clock.step));
  }

  private stopClock() {
    if (this.clock) clearInterval(this.clock.timer);
    this.clock = null;
  }

  /**
   * Let a key or pad go. Notes on a layer with auto sustain keep ringing until the next key
   * goes down on that layer; the rest stop, or wait for the pedal. `immediate` cuts everything.
   */
  release(id: string, immediate = false) {
    const roll = this.arps.get(id);
    this.arps.delete(id);
    const held = this.held.get(id) ?? [];
    this.held.delete(id);
    const rolled = roll?.sounded ? roll.uids : [];
    for (const uid of new Set([...held.map((s) => s.uid), ...rolled])) {
      this.keysDown.set(uid, Math.max(0, (this.keysDown.get(uid) ?? 1) - 1));
    }
    for (const { uid, stop } of [...held, ...(roll?.sounding ?? [])]) {
      const layer = this.layers.find((l) => l.uid === uid);
      if (immediate || !layer) stop();
      else if (layer.sustain && layer.on) this.latched.set(uid, [...(this.latched.get(uid) ?? []), stop]);
      else if (this.pedal) this.sustained.push(stop);
      else stop();
    }
  }

  setPedal(down: boolean) {
    this.pedal = down;
    if (!down) {
      this.sustained.forEach((s) => s());
      this.sustained = [];
    }
  }

  /** Hold a root-and-fifth drone under everything, or stop it with null. */
  setDrone(tonic: number | null) {
    this.droneStops.forEach((s) => s());
    this.droneStops = [];
    if (tonic === null) return;
    const ctx = this.audio();
    this.droneVoice ??= padVoice(ctx, this.droneGain, DRONE_SHAPE);
    const root = 36 + (((tonic % 12) + 12) % 12);
    this.droneStops = [root, root + 7, root + 12, root + 19].map((n) => this.droneVoice!.start(n, 70, false, { attack: 0.5, release: 1.4 }));
  }

  panic() {
    this.stopClock();
    this.arps.forEach((roll) => roll.sounding.forEach((p) => p.stop()));
    this.arps.clear();
    this.held.forEach((sounding) => sounding.forEach((s) => s.stop()));
    this.held.clear();
    this.latched.forEach((stops) => stops.forEach((s) => s()));
    this.latched.clear();
    this.keysDown.clear();
    this.setPedal(false);
    this.slots.forEach((slot) => slot.voice?.stopAll());
  }

  dispose() {
    this.panic();
    this.setDrone(null);
    this.slots.forEach((slot) => slot.voice?.dispose());
    this.slots.clear();
    void this.ctx?.close();
    this.ctx = null;
    this.droneVoice = null;
    this.status = {};
    this.listeners.forEach((fn) => fn());
  }
}

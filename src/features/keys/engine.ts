// Sound engine for the keys player: sampled layers (smplr) plus a synthesized pad,
// mixed through per-layer faders into a shared reverb.
import { SplendidGrandPiano, ElectricPiano, Soundfont, CacheStorage } from 'smplr';
import { clampMidi } from '../../lib/keys';

export type LayerId = 'piano' | 'epiano' | 'strings' | 'pad';
export const LAYER_IDS: LayerId[] = ['piano', 'epiano', 'strings', 'pad'];

export type LayerSettings = { on: boolean; volume: number; octave: number };
export type LayerStatus = { state: 'idle' | 'loading' | 'ready' | 'error'; progress: number };
export type EngineStatus = Record<LayerId, LayerStatus>;

type Stop = () => void;
type Voice = { start(note: number, velocity: number): Stop; stopAll(): void };

const IDLE: LayerStatus = { state: 'idle', progress: 0 };

/** Warm pad: two detuned saws and a soft sub through a low-pass, with a slow swell. */
function padVoice(ctx: AudioContext, out: AudioNode, level = 0.09): Voice {
  const live = new Set<Stop>();
  return {
    start(note, velocity) {
      const freq = 440 * 2 ** ((note - 69) / 12);
      const now = ctx.currentTime;
      const amp = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = Math.min(2400, 500 + freq * 2.5);
      filter.Q.value = 0.4;
      const oscs = [
        { type: 'sawtooth' as const, detune: -8, gain: 0.5 },
        { type: 'sawtooth' as const, detune: 8, gain: 0.5 },
        { type: 'triangle' as const, detune: 0, gain: 0.7 },
      ].map((o) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = o.type;
        osc.frequency.value = freq;
        osc.detune.value = o.detune;
        g.gain.value = o.gain;
        osc.connect(g).connect(filter);
        osc.start(now);
        return osc;
      });
      filter.connect(amp).connect(out);
      amp.gain.setValueAtTime(0, now);
      amp.gain.linearRampToValueAtTime(level * (0.4 + 0.6 * velocity / 127), now + 0.5);
      let stopped = false;
      const stop = () => {
        if (stopped) return;
        stopped = true;
        live.delete(stop);
        const t = ctx.currentTime;
        amp.gain.cancelScheduledValues(t);
        amp.gain.setValueAtTime(amp.gain.value, t);
        amp.gain.linearRampToValueAtTime(0, t + 1.4);
        oscs.forEach((o) => o.stop(t + 1.5));
        setTimeout(() => amp.disconnect(), 1700);
      };
      live.add(stop);
      return stop;
    },
    stopAll() { [...live].forEach((s) => s()); },
  };
}

/** Wrap a smplr instrument as a Voice. */
type Sampled = {
  start(e: { note: number; velocity: number; stopId: string; ampRelease?: number }): (time?: number) => void;
  stop(): void;
};
// smplr stops notes by id, which defaults to the pitch: give every note its own, so releasing
// one key never cuts the same pitch held by another key or chord pad.
let noteCount = 0;
const nextId = () => `n${noteCount++}`;
function sampledVoice(inst: Sampled): Voice {
  return {
    start(note, velocity) {
      const stop = inst.start({ note, velocity, stopId: nextId() });
      return () => stop();
    },
    stopAll() { inst.stop(); },
  };
}

/**
 * The string samples last about three seconds and have no loop points, so a held note is
 * re-bowed every two seconds: the new note swells in while the old one fades out under it.
 */
function bowedVoice(inst: Sampled, every = 2100, fade = 0.9): Voice {
  const live = new Set<Stop>();
  return {
    start(note, velocity) {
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
    stopAll() {
      [...live].forEach((s) => s());
      inst.stop();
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

export class KeysEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private wet!: GainNode;
  private droneGain!: GainNode;
  private gains = {} as Record<LayerId, GainNode>;
  private voices: Partial<Record<LayerId, Voice>> = {};
  private droneVoice: Voice | null = null;
  private droneStops: Stop[] = [];
  private layers: Record<LayerId, LayerSettings>;
  private status: EngineStatus = { piano: IDLE, epiano: IDLE, strings: IDLE, pad: IDLE };
  private listeners = new Set<() => void>();
  private held = new Map<string, Stop[]>();
  private sustained: Stop[] = [];
  private pedal = false;
  private masterVolume = 0.8;
  private reverb = 0.3;
  transpose = 0;

  constructor(layers: Record<LayerId, LayerSettings>) {
    this.layers = structuredClone(layers);
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  getStatus = () => this.status;

  private setStatus(id: LayerId, s: LayerStatus) {
    this.status = { ...this.status, [id]: s };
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
    this.master.connect(convolver).connect(this.wet).connect(limiter);
    for (const id of LAYER_IDS) {
      const g = ctx.createGain();
      g.gain.value = this.layers[id].volume;
      g.connect(this.master);
      this.gains[id] = g;
    }
    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0.7;
    this.droneGain.connect(this.master);
    for (const id of LAYER_IDS) if (this.layers[id].on) this.load(id);
    return ctx;
  }

  /** Wake the audio (call on the first tap or key press) and start loading the layers in use. */
  wake() { this.audio(); }

  private load(id: LayerId) {
    if (!this.ctx || this.status[id].state !== 'idle') return;
    const ctx = this.ctx;
    const destination = this.gains[id];
    if (id === 'pad') {
      this.voices.pad = padVoice(ctx, destination);
      this.setStatus(id, { state: 'ready', progress: 1 });
      return;
    }
    this.setStatus(id, { state: 'loading', progress: 0 });
    const common = {
      destination,
      storage: 'caches' in window ? CacheStorage() : undefined,
      onLoadProgress: ({ loaded, total }: { loaded: number; total: number }) => {
        if (this.status[id].state === 'loading') this.setStatus(id, { state: 'loading', progress: total ? loaded / total : 0 });
      },
    };
    try {
      const inst = id === 'piano' ? SplendidGrandPiano(ctx, { ...common, decayTime: 0.6 })
        : id === 'epiano' ? ElectricPiano(ctx, { ...common, instrument: 'WurlitzerEP200' })
        : Soundfont(ctx, { ...common, instrument: 'string_ensemble_1' });
      // playable as soon as the first samples arrive
      this.voices[id] = id === 'strings' ? bowedVoice(inst) : sampledVoice(inst);
      inst.ready.then(
        () => this.setStatus(id, { state: 'ready', progress: 1 }),
        () => this.setStatus(id, { state: 'error', progress: 0 }),
      );
    } catch {
      this.setStatus(id, { state: 'error', progress: 0 });
    }
  }

  setLayer(id: LayerId, s: LayerSettings) {
    const was = this.layers[id];
    this.layers[id] = { ...s };
    if (!this.ctx) return;
    this.gains[id].gain.setTargetAtTime(s.volume, this.ctx.currentTime, 0.02);
    if (s.on) this.load(id);
    if (was.on && !s.on) this.voices[id]?.stopAll();
  }

  setMaster(v: number) {
    this.masterVolume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  setReverb(v: number) {
    this.reverb = v;
    if (this.ctx) this.wet.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
  }

  /** Sound notes on every layer that is on. `id` names the key or pad, so it can be released. */
  press(id: string, notes: number[], velocity = 90) {
    this.audio();
    this.release(id, true);
    const stops: Stop[] = [];
    for (const layer of LAYER_IDS) {
      const s = this.layers[layer];
      const voice = this.voices[layer];
      if (!s.on || !voice) continue;
      for (const n of notes) stops.push(voice.start(clampMidi(n + this.transpose + s.octave * 12), velocity));
    }
    this.held.set(id, stops);
  }

  release(id: string, immediate = false) {
    const stops = this.held.get(id);
    if (!stops) return;
    this.held.delete(id);
    if (this.pedal && !immediate) this.sustained.push(...stops);
    else stops.forEach((s) => s());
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
    this.droneVoice ??= padVoice(ctx, this.droneGain, 0.07);
    const root = 36 + (((tonic % 12) + 12) % 12);
    this.droneStops = [root, root + 7, root + 12, root + 19].map((n) => this.droneVoice!.start(n, 70));
  }

  panic() {
    this.held.forEach((stops) => stops.forEach((s) => s()));
    this.held.clear();
    this.setPedal(false);
    for (const id of LAYER_IDS) this.voices[id]?.stopAll();
  }

  dispose() {
    this.panic();
    this.setDrone(null);
    void this.ctx?.close();
    this.ctx = null;
    this.voices = {};
    this.droneVoice = null;
    this.status = { piano: IDLE, epiano: IDLE, strings: IDLE, pad: IDLE };
    this.listeners.forEach((fn) => fn());
  }
}

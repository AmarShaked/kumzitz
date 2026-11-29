import { useEffect, useRef, useState, useCallback } from 'react';
import { YIN } from 'pitchfinder';
import { freqToMidi } from '../../lib/key-finder';

const FRAME_MS = 50; // 20 pitch readings a second
const TARGET_FRAMES = 200; // stop by itself after 10 seconds of actual singing…
const MAX_MS = 30_000; // …or 30 seconds in all
const SILENCE_RMS = 0.01;

/** Listens to someone singing and hands back the pitches heard (fractional MIDI
 *  numbers, one per 50 ms of singing) when it stops. */
export function useKeyFinder(onDone: (midis: number[]) => void) {
  const [isListening, setIsListening] = useState(false);
  const [progress, setProgress] = useState(0); // 0…1 of the singing it wants
  const [error, setError] = useState<string | null>(null);

  const audioContextRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const midisRef = useRef<number[]>([]);
  const onDoneRef = useRef(onDone);
  useEffect(() => { onDoneRef.current = onDone; });

  const release = useCallback(() => {
    clearInterval(timerRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    audioContextRef.current?.close().catch(() => {});
    audioContextRef.current = null;
    streamRef.current = null;
  }, []);

  /** Stop listening and report what was heard. */
  const stop = useCallback(() => {
    if (!audioContextRef.current) return;
    release();
    setIsListening(false);
    onDoneRef.current(midisRef.current);
  }, [release]);

  const start = useCallback(async () => {
    if (audioContextRef.current) return;
    setError(null);
    setProgress(0);
    midisRef.current = [];
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      ctx.createMediaStreamSource(stream).connect(analyser);
      audioContextRef.current = ctx;
      streamRef.current = stream;
      setIsListening(true);

      const detectPitch = YIN({ sampleRate: ctx.sampleRate });
      const buffer = new Float32Array(analyser.fftSize);
      const startedAt = Date.now();

      timerRef.current = setInterval(() => {
        analyser.getFloatTimeDomainData(buffer);
        let rms = 0;
        for (let i = 0; i < buffer.length; i++) rms += buffer[i] * buffer[i];
        rms = Math.sqrt(rms / buffer.length);

        if (rms >= SILENCE_RMS) {
          const freq = detectPitch(buffer);
          if (freq && freq > 70 && freq < 1000) {
            midisRef.current.push(freqToMidi(freq));
            setProgress(Math.min(1, midisRef.current.length / TARGET_FRAMES));
          }
        }
        if (midisRef.current.length >= TARGET_FRAMES || Date.now() - startedAt >= MAX_MS) stop();
      }, FRAME_MS);
    } catch {
      release();
      setIsListening(false);
      setError('לא ניתן לגשת למיקרופון');
    }
  }, [release, stop]);

  // leaving the page lets go of the microphone
  useEffect(() => release, [release]);

  return { isListening, progress, error, start, stop };
}

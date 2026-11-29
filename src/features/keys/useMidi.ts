import { useEffect, useRef, useState } from 'react';

type Handlers = {
  onNoteOn: (note: number, velocity: number) => void;
  onNoteOff: (note: number) => void;
  onPedal: (down: boolean) => void;
  /** any other knob, fader or button: control-change number and value 0–127 */
  onControl?: (cc: number, value: number) => void;
  /** a program-change button: 0–127 */
  onProgram?: (program: number) => void;
};

export type MidiState = { supported: boolean; denied: boolean; inputs: string[] };

/** Listen to every connected MIDI keyboard (notes and the sustain pedal). */
export function useMidi(handlers: Handlers): MidiState {
  const ref = useRef(handlers);
  ref.current = handlers;
  const supported = typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
  const [denied, setDenied] = useState(false);
  const [inputs, setInputs] = useState<string[]>([]);

  useEffect(() => {
    if (!supported) return;
    let access: MIDIAccess | null = null;
    let cancelled = false;

    const onMessage = (e: MIDIMessageEvent) => {
      const data = e.data;
      if (!data || data.length < 2) return;
      const type = data[0] & 0xf0;
      if (type === 0xc0) return ref.current.onProgram?.(data[1]);
      if (data.length < 3) return;
      if (type === 0x90 && data[2] > 0) ref.current.onNoteOn(data[1], data[2]);
      else if (type === 0x80 || type === 0x90) ref.current.onNoteOff(data[1]);
      else if (type === 0xb0 && data[1] === 64) ref.current.onPedal(data[2] >= 64);
      else if (type === 0xb0 && data[1] < 120) ref.current.onControl?.(data[1], data[2]);
    };

    const attach = () => {
      if (!access) return;
      const names: string[] = [];
      access.inputs.forEach((input) => {
        input.onmidimessage = onMessage;
        if (input.state === 'connected') names.push(input.name ?? 'MIDI');
      });
      setInputs(names);
    };

    navigator.requestMIDIAccess().then(
      (a) => {
        if (cancelled) return;
        access = a;
        attach();
        a.onstatechange = attach;
      },
      () => setDenied(true),
    );

    return () => {
      cancelled = true;
      if (access) {
        access.onstatechange = null;
        access.inputs.forEach((input) => { input.onmidimessage = null; });
      }
    };
  }, [supported]);

  return { supported, denied, inputs };
}

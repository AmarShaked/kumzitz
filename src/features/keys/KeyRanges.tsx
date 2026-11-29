import { useRef } from 'react';
import { noteName } from '../../lib/keys';
import { RANGE_LOW, RANGE_HIGH } from './presets';
import { keyAt, keySpan } from './Keyboard';

export type Lane = { id: string; name: string; color: string; low: number; high: number; dim?: boolean };

type KeyRangesProps = {
  lanes: Lane[];
  onChange: (id: string, low: number, high: number) => void;
};

type Drag = { id: string; mode: 'low' | 'high' | 'move'; grab: number; low: number; high: number };

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/**
 * Layer key ranges: one coloured bar per layer, lying right above the keyboard and lined up
 * with its keys. Drag a bar's ends to stretch it, its middle to move it, and double-click it
 * to cover the whole keyboard again.
 */
export default function KeyRanges({ lanes, onChange }: KeyRangesProps) {
  const drag = useRef<Drag | null>(null);

  // the key under the pointer, measured against the lane the bar sits in
  const keyUnder = (e: React.PointerEvent, lane: Element) => {
    const rect = lane.getBoundingClientRect();
    return keyAt(clamp((e.clientX - rect.left) / rect.width, 0, 0.9999));
  };

  const begin = (lane: Lane, mode: Drag['mode']) => (e: React.PointerEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const track = e.currentTarget.closest('[data-lane]')!;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: lane.id, mode, grab: keyUnder(e, track), low: lane.low, high: lane.high };
  };

  const move = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const key = keyUnder(e, e.currentTarget.closest('[data-lane]')!);
    if (d.mode === 'low') onChange(d.id, Math.min(key, d.high), d.high);
    else if (d.mode === 'high') onChange(d.id, d.low, Math.max(key, d.low));
    else {
      const shift = clamp(key - d.grab, RANGE_LOW - d.low, RANGE_HIGH - d.high);
      onChange(d.id, d.low + shift, d.high + shift);
    }
  };

  const end = () => { drag.current = null; };

  return (
    <div className="select-none space-y-[3px] pb-1.5" dir="ltr">
      {lanes.map((lane) => {
        const left = keySpan(lane.low).left;
        const high = keySpan(lane.high);
        return (
          <div key={lane.id} data-lane className="relative h-[18px]">
            <div
              role="slider" tabIndex={0}
              aria-label={`${lane.name}: ${noteName(lane.low)}–${noteName(lane.high)}`}
              aria-valuemin={RANGE_LOW} aria-valuemax={RANGE_HIGH} aria-valuenow={lane.low}
              aria-valuetext={`${noteName(lane.low)}–${noteName(lane.high)}`}
              onPointerDown={begin(lane, 'move')} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
              onDoubleClick={() => onChange(lane.id, RANGE_LOW, RANGE_HIGH)}
              className={`absolute inset-y-0 flex cursor-grab touch-none items-center justify-between overflow-hidden rounded-[4px] text-[10px] font-bold leading-none text-[#0e1422] active:cursor-grabbing ${lane.dim ? 'opacity-30' : ''}`}
              style={{ left: `${left * 100}%`, width: `${(high.left + high.width - left) * 100}%`, background: lane.color }}
            >
              <span data-edge="low" onPointerDown={begin(lane, 'low')} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
                className="h-full w-2.5 shrink-0 cursor-ew-resize touch-none bg-black/25" />
              <span className="pointer-events-none flex min-w-0 flex-1 items-center justify-between gap-2 px-1.5">
                <span className="truncate" dir="rtl">{lane.name}</span>
                <span className="shrink-0 font-medium opacity-70">{noteName(lane.low)}–{noteName(lane.high)}</span>
              </span>
              <span data-edge="high" onPointerDown={begin(lane, 'high')} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
                className="h-full w-2.5 shrink-0 cursor-ew-resize touch-none bg-black/25" />
            </div>
          </div>
        );
      })}
    </div>
  );
}

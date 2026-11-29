import { RANGE_HIGH, RANGE_LOW } from './presets';

const IS_BLACK = [false, true, false, true, false, false, true, false, true, false, true, false];
const NAMES = ['C', '', 'D', '', 'E', 'F', '', 'G', '', 'A', '', 'B'];

const NOTES = Array.from({ length: RANGE_HIGH - RANGE_LOW + 1 }, (_, i) => RANGE_LOW + i);
const WHITES = NOTES.filter((n) => !IS_BLACK[n % 12]);
const BLACKS = NOTES.filter((n) => IS_BLACK[n % 12]);
const W = 1 / WHITES.length;
const whitesBelow = (n: number) => WHITES.filter((x) => x < n).length;

/** Where a key sits across the keyboard, as shares (0–1) of its width. */
export function keySpan(n: number): { left: number; width: number } {
  return IS_BLACK[n % 12]
    ? { left: (whitesBelow(n) - 0.3) * W, width: 0.6 * W }
    : { left: whitesBelow(n) * W, width: W };
}

/** The key under a point `at` (0–1) across the keyboard: a black key where one covers it. */
export function keyAt(at: number): number {
  const white = WHITES[Math.max(0, Math.min(WHITES.length - 1, Math.floor(at / W)))];
  for (const n of [white - 1, white + 1]) {
    if (n < RANGE_LOW || n > RANGE_HIGH || !IS_BLACK[n % 12]) continue;
    const { left, width } = keySpan(n);
    if (at >= left && at < left + width) return n;
  }
  return white;
}

type KeyboardProps = {
  /** notes sounding right now */
  held: Set<number>;
  /** notes of the chord to show as a guide */
  guide: Set<number>;
  onPress: (midi: number) => void;
  onRelease: (midi: number) => void;
};

/** The full 88-key keyboard, playable. Lit keys are sounding; dots show where the chord is. */
export default function Keyboard({ held, guide, onPress, onRelease }: KeyboardProps) {
  const handlers = (n: number) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      (e.target as Element).releasePointerCapture?.(e.pointerId);
      onPress(n);
    },
    onPointerEnter: (e: React.PointerEvent) => { if (e.buttons === 1) onPress(n); },
    onPointerUp: () => onRelease(n),
    onPointerLeave: () => onRelease(n),
    onPointerCancel: () => onRelease(n),
  });

  return (
    <div className="relative h-28 select-none touch-none overflow-hidden rounded-b-md sm:h-36" dir="ltr">
      {WHITES.map((n) => {
        const { left, width } = keySpan(n);
        return (
          <button key={n} type="button" aria-label={`key ${n}`} {...handlers(n)}
            className={`absolute bottom-0 top-0 flex flex-col items-center justify-end gap-0.5 rounded-b-[3px] border-x border-[#0e1422]/60 pb-1 transition-colors duration-75 ${
              held.has(n) ? 'bg-[#a8c5f0]' : 'bg-slate-50'
            }`}
            style={{ left: `${left * 100}%`, width: `${width * 100}%` }}>
            {guide.has(n) && <span className="h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-amber-700/30" />}
            <span className="text-[9px] font-medium leading-none text-slate-400">
              {n % 12 === 0 ? `C${Math.floor(n / 12) - 1}` : guide.has(n) ? NAMES[n % 12] : ''}
            </span>
          </button>
        );
      })}
      {BLACKS.map((n) => {
        const { left, width } = keySpan(n);
        return (
          <button key={n} type="button" aria-label={`key ${n}`} {...handlers(n)}
            className={`absolute top-0 z-10 flex h-[62%] items-end justify-center rounded-b-[3px] pb-1 transition-colors duration-75 ${
              held.has(n) ? 'bg-[#6f9be0]' : 'bg-[#101624]'
            }`}
            style={{ left: `${left * 100}%`, width: `${width * 100}%` }}>
            {guide.has(n) && <span className="h-2 w-2 rounded-full bg-amber-400" />}
          </button>
        );
      })}
    </div>
  );
}

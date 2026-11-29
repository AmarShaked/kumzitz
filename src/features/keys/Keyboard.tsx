const IS_BLACK = [false, true, false, true, false, false, true, false, true, false, true, false];
const NAMES = ['C', '', 'D', '', 'E', 'F', '', 'G', '', 'A', '', 'B'];

type KeyboardProps = {
  low?: number;
  high?: number;
  /** notes sounding right now */
  held: Set<number>;
  /** notes of the chord to show as a guide */
  guide: Set<number>;
  onPress: (midi: number) => void;
  onRelease: (midi: number) => void;
};

/** A playable piano keyboard. Lit keys are sounding; dots show where the chord is. */
export default function Keyboard({ low = 36, high = 84, held, guide, onPress, onRelease }: KeyboardProps) {
  const notes = Array.from({ length: high - low + 1 }, (_, i) => low + i);
  const whites = notes.filter((n) => !IS_BLACK[n % 12]);
  const w = 100 / whites.length;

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
    <div className="overflow-x-auto" dir="ltr">
      <div className="relative h-36 sm:h-44 min-w-[720px] select-none touch-none rounded-b-lg overflow-hidden">
        {whites.map((n, i) => (
          <button
            key={n}
            type="button"
            aria-label={`key ${n}`}
            {...handlers(n)}
            className={`absolute top-0 bottom-0 border-x border-black/40 rounded-b-md flex flex-col items-center justify-end pb-1.5 gap-1 transition-colors duration-75 ${
              held.has(n) ? 'bg-amber-300' : 'bg-zinc-100'
            }`}
            style={{ left: `${i * w}%`, width: `${w}%` }}
          >
            {guide.has(n) && <span className="h-3 w-3 rounded-full bg-amber-500 ring-2 ring-amber-700/40" />}
            <span className="text-[10px] font-medium text-zinc-400">
              {n % 12 === 0 ? `C${Math.floor(n / 12) - 1}` : guide.has(n) ? NAMES[n % 12] : ''}
            </span>
          </button>
        ))}
        {notes.filter((n) => IS_BLACK[n % 12]).map((n) => {
          const whitesBefore = whites.filter((x) => x < n).length;
          return (
            <button
              key={n}
              type="button"
              aria-label={`key ${n}`}
              {...handlers(n)}
              className={`absolute top-0 h-[60%] rounded-b-md flex items-end justify-center pb-1.5 z-10 transition-colors duration-75 ${
                held.has(n) ? 'bg-amber-500' : 'bg-zinc-900'
              }`}
              style={{ left: `${whitesBefore * w - w * 0.3}%`, width: `${w * 0.6}%` }}
            >
              {guide.has(n) && <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

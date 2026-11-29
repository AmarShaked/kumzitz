// The look of the console: dark navy panels, raised slate controls, one colour per layer.
import { useRef } from 'react';
import { Power } from 'lucide-react';

export const ACCENT = '#a8c5f0';
export const PANEL = 'rounded-xl bg-[#182033] ring-1 ring-white/[0.04]';
export const RAISED = 'bg-[#27324a] hover:bg-[#31405e]';

type FaderProps = {
  value: number;
  onChange: (v: number) => void;
  color: string;
  label: string;
  min?: number;
  max?: number;
  /** a vertical channel fader by default; `horizontal` lays it on its side */
  horizontal?: boolean;
  className?: string;
};

/** A mixer fader: a thin track that fills with the layer's colour, and a wide cap to grab. */
export function Fader({ value, onChange, color, label, min = 0, max = 1, horizontal = false, className = '' }: FaderProps) {
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const share = Math.max(0, Math.min(1, (value - min) / (max - min)));

  const fromPointer = (e: React.PointerEvent) => {
    const rect = track.current!.getBoundingClientRect();
    const at = horizontal ? (e.clientX - rect.left) / rect.width : 1 - (e.clientY - rect.top) / rect.height;
    onChange(min + Math.max(0, Math.min(1, at)) * (max - min));
  };
  const nudge = (by: number) => onChange(Math.max(min, Math.min(max, value + by * (max - min))));

  return (
    <div
      ref={track} role="slider" tabIndex={0} dir="ltr"
      aria-label={label} aria-orientation={horizontal ? 'horizontal' : 'vertical'}
      aria-valuemin={min} aria-valuemax={max} aria-valuenow={Number(value.toFixed(2))} aria-valuetext={`${Math.round(share * 100)}%`}
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); dragging.current = true; fromPointer(e); }}
      onPointerMove={(e) => { if (dragging.current) fromPointer(e); }}
      onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); nudge(0.02); }
        if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); nudge(-0.02); }
      }}
      className={`relative cursor-pointer touch-none select-none outline-none focus-visible:ring-1 focus-visible:ring-white/40 ${horizontal ? 'h-7' : 'w-12'} ${className}`}
    >
      {horizontal ? (
        <>
          <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-black/45" />
          <div className="absolute left-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full" style={{ width: `${share * 100}%`, background: color }} />
          <div className="absolute top-1/2 flex h-6 w-3.5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-[4px] bg-gradient-to-b from-slate-300 to-slate-500 shadow-md"
            style={{ left: `${share * 100}%` }}>
            <span className="h-3.5 w-0.5 rounded" style={{ background: color }} />
          </div>
        </>
      ) : (
        <>
          <div className="absolute inset-y-0 left-1/2 w-1.5 -translate-x-1/2 rounded-full bg-black/45" />
          <div className="absolute bottom-0 left-1/2 w-1.5 -translate-x-1/2 rounded-full"
            style={{ height: `${share * 100}%`, background: `linear-gradient(to top, ${color}55, ${color})`, boxShadow: `0 0 14px ${color}66` }} />
          <div className="absolute left-1/2 flex h-5 w-9 -translate-x-1/2 translate-y-1/2 items-center justify-center rounded-[5px] bg-gradient-to-b from-slate-400 to-slate-600 shadow-lg"
            style={{ bottom: `${share * 100}%` }}>
            <span className="h-0.5 w-5 rounded" style={{ background: color }} />
          </div>
        </>
      )}
    </div>
  );
}

type SlotProps = {
  on: boolean;
  color: string;
  /** the small line above the name */
  label: string;
  name: string;
  onToggle: () => void;
  ariaLabel?: string;
  /** makes the caption a button too: it opens the switch's own settings */
  onOpen?: () => void;
  open?: boolean;
  children?: React.ReactNode;
};

/** A switch in a channel strip: a coloured power square, a small caption, and what it switches. */
export function Slot({ on, color, label, name, onToggle, ariaLabel, onOpen, open, children }: SlotProps) {
  const caption = (
    <>
      <span className="text-[10px] text-slate-400">{label}</span>
      <span className={`truncate text-[13px] font-medium ${on ? 'text-slate-100' : 'text-slate-400'}`}>{name}</span>
    </>
  );
  return (
    <div className="flex h-11 items-stretch overflow-hidden rounded-lg bg-[#27324a]">
      <button type="button" onClick={onToggle} aria-pressed={on} aria-label={ariaLabel ?? name}
        className="flex w-11 shrink-0 items-center justify-center transition-colors"
        style={on ? { background: color, color: '#0e1422' } : { background: '#1f2940', color: '#64748b' }}>
        <Power className="h-4 w-4" />
      </button>
      {onOpen ? (
        <button type="button" onClick={onOpen} aria-expanded={open} aria-label={`הגדרות ${ariaLabel ?? name}`}
          className="flex min-w-0 flex-1 flex-col justify-center px-2 text-start leading-tight hover:bg-[#31405e]">
          {caption}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 flex-col justify-center px-2 leading-tight">{caption}</div>
      )}
      {children}
    </div>
  );
}

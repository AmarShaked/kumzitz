import { useEffect } from 'react';
import { X } from 'lucide-react';
import { TARGET_GROUPS, type MidiMap } from './midiMap';

type MidiMapPanelProps = {
  map: MidiMap;
  /** the target waiting for a control to be moved */
  learning: string | null;
  connected: boolean;
  onLearn: (targetId: string | null) => void;
  onClear: (targetId: string) => void;
  onClose: () => void;
};

/** Teach the keyboard's knobs, faders and buttons what to move: pick a row, move the control. */
export default function MidiMapPanel({ map, learning, connected, onLearn, onClear, onClose }: MidiMapPanelProps) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-label="מיפוי בקרים" onClick={(e) => e.stopPropagation()}
        className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-[#182033] p-4 text-slate-100 shadow-2xl ring-1 ring-white/10">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-base font-bold">מיפוי בקרים</h2>
          <button type="button" onClick={onClose} aria-label="סגירה" className="rounded-full p-1.5 text-zinc-400 hover:bg-white/10 hover:text-zinc-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mb-3 text-xs leading-relaxed text-zinc-500">
          לחצו על "למד" ליד פעולה, ואז הזיזו פיידר, סובבו כפתור או לחצו על כפתור במקלדת. כל בקר שולט בפעולה אחת.
          כפתורי Program Change בוחרים שיר בסט־ליסט לפי מספרו (או פריסט, כשאין סט־ליסט) בלי צורך במיפוי.
          {!connected && ' כרגע לא מחוברת מקלדת MIDI.'}
        </p>
        <div className="space-y-4">
          {TARGET_GROUPS.map(({ group, items }) => (
            <div key={group}>
              <h3 className="mb-1.5 text-xs font-medium text-zinc-500">{group}</h3>
              <ul className="divide-y divide-white/5 rounded-xl bg-white/[0.04]">
                {items.map((t) => {
                  const cc = map[t.id];
                  const active = learning === t.id;
                  return (
                    <li key={t.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                      <span className="flex-1">{t.name}</span>
                      <span className={`w-28 text-center text-xs ${active ? 'animate-pulse text-amber-300' : cc === undefined ? 'text-zinc-600' : 'font-bold text-emerald-300'}`} dir={active ? 'rtl' : 'ltr'}>
                        {active ? 'הזיזו בקר…' : cc === undefined ? '—' : `CC ${cc}`}
                      </span>
                      <button type="button" onClick={() => onLearn(active ? null : t.id)} aria-label={`${active ? 'ביטול' : 'למד'}: ${t.name}`}
                        className={`w-14 rounded-lg py-1 text-xs font-medium ${active ? 'bg-amber-400 text-black' : 'bg-white/10 text-zinc-200 hover:bg-white/20'}`}>
                        {active ? 'ביטול' : 'למד'}
                      </button>
                      <button type="button" onClick={() => onClear(t.id)} disabled={cc === undefined} aria-label={`ניקוי: ${t.name}`}
                        className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100 disabled:opacity-20">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

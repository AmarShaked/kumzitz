import { ChevronDown, ChevronUp, Pencil, Plus, X } from 'lucide-react';
import type { Song } from '../../types/song';
import { PANEL } from './controls';
import type { Preset } from './presets';
import type { SetlistEntry } from './setlist';

type SetlistBarProps = {
  list: SetlistEntry[];
  /** the entry being played, if the open song was reached through the setlist */
  current: number | null;
  songs: Song[];
  presets: Preset[];
  editing: boolean;
  /** whether a song is open that could be added */
  canAdd: boolean;
  onGo: (index: number) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onMove: (index: number, by: -1 | 1) => void;
  onPreset: (index: number, presetId: string | null) => void;
  onEditing: (editing: boolean) => void;
};

/** The gig's songs in order. Each one opens its chords and switches to its preset. */
export default function SetlistBar({ list, current, songs, presets, editing, canAdd, onGo, onAdd, onRemove, onMove, onPreset, onEditing }: SetlistBarProps) {
  const title = (id: string) => songs.find((s) => s.id === id)?.title ?? 'שיר שנמחק';
  const presetName = (id: string | null) => presets.find((p) => p.id === id)?.name;
  const step = (by: number) => onGo(Math.max(0, Math.min(list.length - 1, (current ?? (by > 0 ? -1 : list.length)) + by)));

  return (
    <div className={`${PANEL} flex flex-col overflow-hidden`}>
      <div className="flex items-center justify-between border-b border-white/5 px-3 py-2.5">
        <h2 className="text-sm font-medium text-[#a8c5f0]">שירי ההופעה</h2>
        {list.length > 0 && (
          <button type="button" onClick={() => onEditing(!editing)} aria-expanded={editing} aria-label="עריכה"
            className={`rounded-md p-1.5 ${editing ? 'bg-[#a8c5f0] text-[#0e1422]' : 'text-slate-400 hover:bg-white/10 hover:text-slate-100'}`}>
            <Pencil className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <ol className="max-h-56 min-h-24 overflow-y-auto [scrollbar-color:#3b4763_transparent] [scrollbar-width:thin]">
        {list.length === 0 && <li className="px-3 py-3 text-xs leading-relaxed text-slate-500">פתחו שיר והוסיפו אותו עם הפלוס, יחד עם הפריסט שמנגנים בו.</li>}
        {list.map((e, i) => (
          <li key={i} className={current === i ? 'bg-[#232d45]' : ''}>
            <button type="button" onClick={() => onGo(i)} aria-current={current === i}
              className={`flex w-full items-baseline gap-2 px-3 py-2 text-start text-sm hover:bg-white/5 ${current === i ? 'font-bold text-white' : 'text-slate-300'}`}>
              <span className="w-3 text-[10px] text-slate-500">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate">{title(e.songId)}</span>
              {!editing && presetName(e.presetId) && <span className="shrink-0 text-[11px] font-normal text-slate-500">{presetName(e.presetId)}</span>}
            </button>
            {editing && (
              <div className="flex items-center gap-1 px-3 pb-2 ps-8">
                <select value={e.presetId ?? ''} onChange={(ev) => onPreset(i, ev.target.value || null)} aria-label={`פריסט לשיר ${title(e.songId)}`}
                  className="min-w-0 flex-1 rounded-md bg-[#27324a] px-1.5 py-1 text-xs text-slate-100">
                  <option value="" className="text-black">בלי פריסט</option>
                  {presets.map((p) => <option key={p.id} value={p.id} className="text-black">{p.name}</option>)}
                </select>
                <button type="button" onClick={() => onMove(i, -1)} disabled={i === 0} aria-label={`הזזה למעלה: ${title(e.songId)}`}
                  className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-slate-100 disabled:opacity-20"><ChevronUp className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => onMove(i, 1)} disabled={i === list.length - 1} aria-label={`הזזה למטה: ${title(e.songId)}`}
                  className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-slate-100 disabled:opacity-20"><ChevronDown className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => onRemove(i)} aria-label={`הסרה מהסט־ליסט: ${title(e.songId)}`}
                  className="rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-slate-100"><X className="h-3.5 w-3.5" /></button>
              </div>
            )}
          </li>
        ))}
      </ol>

      <div className="flex items-center justify-between border-t border-white/5 px-3 py-2 text-sm text-slate-300">
        <button type="button" onClick={() => step(-1)} disabled={!list.length || (current !== null && current <= 0)} aria-label="השיר הקודם"
          className="rounded-md px-2 py-1 hover:bg-white/10 disabled:opacity-30">הקודם</button>
        <button type="button" onClick={onAdd} disabled={!canAdd} aria-label="הוספת השיר" title={canAdd ? 'הוספת השיר הפתוח לסט־ליסט' : 'פתחו שיר כדי להוסיף אותו'}
          className="rounded-md border border-slate-500 p-1 hover:bg-white/10 disabled:opacity-30"><Plus className="h-4 w-4" /></button>
        <button type="button" onClick={() => step(1)} disabled={!list.length || (current !== null && current >= list.length - 1)} aria-label="השיר הבא"
          className="rounded-md px-2 py-1 hover:bg-white/10 disabled:opacity-30">הבא</button>
      </div>
    </div>
  );
}

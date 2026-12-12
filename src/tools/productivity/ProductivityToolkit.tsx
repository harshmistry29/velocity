import React, { useEffect, useMemo, useState } from 'react';
import { marked } from 'marked';
import { Check, Edit2, Flame, Pause, Pin, Play, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { CopyButton, Panel, PrimaryButton, StatCard } from '../../components/UiPrimitives';
import { downloadBlob, downloadText } from '../../utils/fileHelpers';
import { buildTextPdfBytes, pdfBytesToBlob } from '../../utils/pdfClient';
import { exportAllVelocityData, importAllVelocityData, readLocal, writeLocal } from '../../utils/storage';

function chime() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + 0.5);
  } catch { /* ignore */ }
}

/* 1. To-Do List & Mini Kanban */
interface TodoItem { id: string; text: string; status: 'todo' | 'doing' | 'done'; priority: 'high' | 'med' | 'low'; }
const TodoKanban: React.FC = () => {
  const [items, setItems] = useState<TodoItem[]>(() => readLocal('vel_todos', [
    { id: '1', text: 'Organize study notes to PDF', status: 'todo', priority: 'high' },
    { id: '2', text: 'Send client invoice', status: 'doing', priority: 'med' },
  ]));
  const [text, setText] = useState('');
  const [priority, setPriority] = useState<TodoItem['priority']>('med');

  const update = (next: TodoItem[]) => { setItems(next); writeLocal('vel_todos', next); };

  const add = () => {
    if (!text.trim()) return;
    update([{ id: crypto.randomUUID(), text: text.trim(), status: 'todo', priority }, ...items]);
    setText('');
  };

  const doneCount = items.filter((i) => i.status === 'done').length;
  const pct = items.length ? Math.round((doneCount / items.length) * 100) : 0;

  return (
    <div className="space-y-4">
      <Panel title="Add Task" right={<span className="font-mono text-xs font-bold">{doneCount}/{items.length} done ({pct}%)</span>}>
        <div className="mb-3 h-2 w-full overflow-hidden rounded-full border border-[var(--border-app)] bg-[var(--bg-muted)]">
          <div className="h-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="Add a new task..." className="w-full sm:w-auto sm:flex-1 sm:min-w-[200px] px-3 py-2" />
          <select value={priority} onChange={(e) => setPriority(e.target.value as TodoItem['priority'])} className="px-3 py-2">
            <option value="high">High Priority</option>
            <option value="med">Medium</option>
            <option value="low">Low</option>
          </select>
          <PrimaryButton onClick={add} icon={<Plus className="h-3.5 w-3.5" />}>Add Task</PrimaryButton>
        </div>
      </Panel>
      <div className="grid gap-4 md:grid-cols-3">
        {([['todo', 'To Do'], ['doing', 'In Progress'], ['done', 'Done']] as const).map(([col, title]) => (
          <Panel key={col} title={`${title} (${items.filter((i) => i.status === col).length})`}>
            <div className="space-y-2 text-xs">
              {items.filter((i) => i.status === col).map((it) => (
                <div key={it.id} style={{ backgroundColor: 'var(--bg-muted)' }} className="rounded-xl border border-[var(--border-app)] p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className={col === 'done' ? 'line-through opacity-50' : 'font-semibold'}>{it.text}</span>
                    <button onClick={() => update(items.filter((x) => x.id !== it.id))} className="text-rose-500"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${it.priority === 'high' ? 'bg-rose-500/20 text-rose-500' : it.priority === 'med' ? 'bg-amber-500/20 text-amber-500' : 'bg-zinc-500/20 text-zinc-500'}`}>{it.priority}</span>
                    <div className="flex gap-1">
                      {col !== 'todo' && <button onClick={() => update(items.map((x) => x.id === it.id ? { ...x, status: 'todo' } : x))} className="rounded border border-[var(--border-app)] bg-[var(--bg-card)] px-2 py-0.5 text-[10px] font-bold">To Do</button>}
                      {col !== 'doing' && <button onClick={() => update(items.map((x) => x.id === it.id ? { ...x, status: 'doing' } : x))} className="rounded bg-blue-500/20 px-2 py-0.5 text-[10px] font-bold text-blue-500">Doing</button>}
                      {col !== 'done' && <button onClick={() => update(items.map((x) => x.id === it.id ? { ...x, status: 'done' } : x))} className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-500">Done</button>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        ))}
      </div>
    </div>
  );
};

/* 2. Habit Tracker & 26-Week Activity Heatmap (Inspired by Lite Habit Tracker) */
interface Habit { id: string; name: string; pinned?: boolean; dates: Record<string, boolean>; }
const HabitTracker: React.FC = () => {
  const [habits, setHabits] = useState<Habit[]>(() => readLocal('vel_habits', [
    { id: '1', name: 'Deep Focus / Study 1h', pinned: true, dates: {} },
    { id: '2', name: 'Workout / Walk 30m', pinned: true, dates: {} },
  ]));
  const [activeId, setActiveId] = useState(() => habits[0]?.id || '1');
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [hoverDay, setHoverDay] = useState<{ date: string; doneNames: string[] } | null>(null);

  const save = (next: Habit[]) => { setHabits(next); writeLocal('vel_habits', next); };
  const today = new Date().toISOString().slice(0, 10);

  const days = useMemo(() => {
    const arr: string[] = [];
    const base = new Date();
    for (let i = 181; i >= 0; i--) {
      const d = new Date(base);
      d.setDate(base.getDate() - i);
      arr.push(d.toISOString().slice(0, 10));
    }
    return arr;
  }, []);

  const current = habits.find((h) => h.id === activeId) || habits[0];
  const toggleDay = (hid: string, dateStr: string) => {
    save(habits.map((h) => h.id === hid ? { ...h, dates: { ...h.dates, [dateStr]: !h.dates[dateStr] } } : h));
  };

  const calcStreak = (h: Habit) => {
    let s = 0;
    const d = new Date();
    if (!h.dates[d.toISOString().slice(0, 10)]) d.setDate(d.getDate() - 1);
    while (h.dates[d.toISOString().slice(0, 10)]) { s++; d.setDate(d.getDate() - 1); }
    return s;
  };

  const streak = current ? calcStreak(current) : 0;
  const totalDone = habits.reduce((sum, h) => sum + Object.values(h.dates).filter(Boolean).length, 0);
  const todayDoneCount = habits.filter((h) => h.dates[today]).length;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Today's Routines" value={`${todayDoneCount}/${habits.length}`} accent="text-emerald-500" />
        <StatCard label="Active Habit Streak" value={`${streak} day(s)`} accent="text-orange-500" />
        <StatCard label="All-Time Check-ins" value={totalDone} />
      </div>

      <Panel title="Daily Habits (Click circle to mark today)">
        <div className="flex flex-wrap gap-2 mb-4 text-xs">
          <input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && newName.trim()) { const id = crypto.randomUUID(); save([...habits, { id, name: newName.trim(), pinned: false, dates: {} }]); setActiveId(id); setNewName(''); } }} placeholder="Add a daily habit (e.g. Read 20 pages, Workout)..." className="flex-1 px-3 py-2" />
          <PrimaryButton onClick={() => { if (!newName.trim()) return; const id = crypto.randomUUID(); save([...habits, { id, name: newName.trim(), pinned: false, dates: {} }]); setActiveId(id); setNewName(''); }} icon={<Plus className="h-3.5 w-3.5" />}>Add Habit</PrimaryButton>
        </div>

        <div className="space-y-2 text-xs">
          {habits.map((h) => {
            const doneToday = Boolean(h.dates[today]);
            const hStreak = calcStreak(h);
            return (
              <div
                key={h.id}
                onClick={() => setActiveId(h.id)}
                style={{ backgroundColor: current?.id === h.id ? 'var(--bg-muted)' : 'transparent' }}
                className="flex cursor-pointer flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-app)] px-3 py-2.5 transition"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <button
                    onClick={(e) => { e.stopPropagation(); toggleDay(h.id, today); }}
                    style={doneToday ? { backgroundColor: '#10b981', borderColor: '#10b981', color: '#fff' } : { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-transform active:scale-90"
                    title="Mark today"
                  >
                    {doneToday && <Check className="h-3.5 w-3.5" />}
                  </button>

                  {editingId === h.id ? (
                    <div onClick={(e) => e.stopPropagation()} className="flex items-center gap-1.5 flex-1">
                      <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="flex-1 px-2 py-1 text-xs" />
                      <button onClick={() => { save(habits.map((x) => x.id === h.id ? { ...x, name: editTitle.trim() || x.name } : x)); setEditingId(null); }} className="text-emerald-500 p-1"><Check className="h-3.5 w-3.5" /></button>
                      <button onClick={() => setEditingId(null)} className="text-rose-500 p-1"><X className="h-3.5 w-3.5" /></button>
                    </div>
                  ) : (
                    <span className={`font-bold truncate ${doneToday ? 'line-through opacity-60' : ''}`}>{h.name}</span>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                  {hStreak > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-orange-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-orange-500">
                      <Flame className="h-3 w-3" /> {hStreak}d
                    </span>
                  )}
                  <button onClick={() => save(habits.map((x) => x.id === h.id ? { ...x, pinned: !x.pinned } : x))} title="Pin daily" className={`p-1 ${h.pinned ? 'text-amber-500' : 'opacity-40 hover:opacity-100'}`}>
                    <Pin className="h-3.5 w-3.5" />
                  </button>
                  <button onClick={() => { setEditingId(h.id); setEditTitle(h.name); }} title="Rename" className="p-1 opacity-50 hover:opacity-100">
                    <Edit2 className="h-3.5 w-3.5" />
                  </button>
                  {habits.length > 1 && (
                    <button onClick={() => save(habits.filter((x) => x.id !== h.id))} title="Delete" className="p-1 text-rose-500 opacity-70 hover:opacity-100">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Panel>

      <Panel
        title="26-Week Activity Heatmap (All Habits Combined)"
        right={
          hoverDay ? (
            <span className="font-mono text-[11px] font-bold">
              {hoverDay.date}: {hoverDay.doneNames.length ? hoverDay.doneNames.join(', ') : 'No check-ins'}
            </span>
          ) : (
            <span style={{ color: 'var(--text-muted)' }} className="text-[11px]">Hover any square for day details</span>
          )
        }
      >
        <div className="grid grid-flow-col grid-rows-7 gap-1.5 overflow-x-auto pb-2">
          {days.map((d) => {
            const doneNames = habits.filter((h) => h.dates[d]).map((h) => h.name);
            const lvl = doneNames.length;
            const bg =
              lvl === 0 ? 'var(--bg-muted)' :
              lvl === 1 ? 'rgba(13, 148, 136, 0.35)' :
              lvl === 2 ? 'rgba(13, 148, 136, 0.65)' :
              'rgba(13, 148, 136, 1)';
            return (
              <button
                key={d}
                onMouseEnter={() => setHoverDay({ date: d, doneNames })}
                onMouseLeave={() => setHoverDay(null)}
                onClick={() => current && toggleDay(current.id, d)}
                title={`${d}: ${lvl} completed`}
                style={{ backgroundColor: bg }}
                className="h-4 w-4 rounded-[4px] border border-[var(--border-app)] transition-transform hover:scale-125"
              />
            );
          })}
        </div>
      </Panel>
    </div>
  );
};

/* 3. Notes Manager */
interface Note { id: string; title: string; body: string; updatedAt: string; }
const NotesManager: React.FC = () => {
  const [notes, setNotes] = useState<Note[]>(() => readLocal('vel_notes', [
    { id: '1', title: 'Welcome Note', body: '# My Local Notes\n\nEverything stays on your device.', updatedAt: new Date().toLocaleDateString() },
  ]));
  const [activeId, setActiveId] = useState(() => notes[0]?.id || '1');
  const [preview, setPreview] = useState(false);

  const save = (next: Note[]) => { setNotes(next); writeLocal('vel_notes', next); };
  const active = notes.find((n) => n.id === activeId) || notes[0];

  const updateActive = (patch: Partial<Note>) => {
    if (!active) return;
    save(notes.map((n) => n.id === active.id ? { ...n, ...patch, updatedAt: new Date().toLocaleTimeString() } : n));
  };

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Panel title={`Notes (${notes.length})`} right={<button onClick={() => { const id = crypto.randomUUID(); save([{ id, title: 'Untitled Note', body: '', updatedAt: 'Now' }, ...notes]); setActiveId(id); }} className="text-xs font-bold text-[var(--accent)]">+ New</button>}>
        <div className="space-y-1.5 text-xs max-h-96 overflow-auto">
          {notes.map((n) => (
            <div key={n.id} onClick={() => setActiveId(n.id)} className={`flex cursor-pointer items-center justify-between rounded-xl px-3 py-2 ${active?.id === n.id ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'hover:bg-slate-100 dark:hover:bg-[var(--bg-muted)]'}`}>
              <div className="truncate font-semibold">{n.title || 'Untitled'}</div>
              {notes.length > 1 && <button onClick={(e) => { e.stopPropagation(); save(notes.filter((x) => x.id !== n.id)); }} className="opacity-70 hover:opacity-100"><Trash2 className="h-3.5 w-3.5" /></button>}
            </div>
          ))}
        </div>
      </Panel>
      {active && (
        <Panel className="lg:col-span-2" title={`Editing • ${active.updatedAt}`} right={
          <div className="flex gap-2 text-xs">
            <button onClick={() => setPreview((p) => !p)} className="rounded-lg border border-[var(--border-strong)] px-2.5 py-1">{preview ? 'Edit' : 'Preview'}</button>
            <button onClick={() => downloadText(active.body, `${active.title || 'note'}.md`)} className="rounded-lg border border-[var(--border-strong)] px-2.5 py-1">.MD</button>
            <PrimaryButton onClick={async () => downloadBlob(pdfBytesToBlob(await buildTextPdfBytes(active.body, { title: active.title })), `${active.title || 'note'}.pdf`)}>PDF</PrimaryButton>
          </div>
        }>
          <input value={active.title} onChange={(e) => updateActive({ title: e.target.value })} className="mb-3 w-full rounded-xl border border-[var(--border-app)] px-3 py-2 text-sm font-bold" />
          {preview ? (
            <div className="prose prose-sm dark:prose-invert max-w-none min-h-[260px] rounded-xl border border-[var(--border-app)] p-4" dangerouslySetInnerHTML={{ __html: String(marked.parse(active.body)) }} />
          ) : (
            <textarea rows={12} value={active.body} onChange={(e) => updateActive({ body: e.target.value })} className="w-full rounded-xl border border-[var(--border-app)] p-3 font-mono text-xs" />
          )}
        </Panel>
      )}
    </div>
  );
};

/* 4. Daily Timebox Planner */
const HOURS = ['07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00'];
const DailyPlanner: React.FC = () => {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [blocks, setBlocks] = useState<Record<string, Record<string, string>>>(() => readLocal('vel_planner', {}));

  const dayMap = blocks[date] || {};
  const setSlot = (h: string, val: string) => {
    const next = { ...blocks, [date]: { ...dayMap, [h]: val } };
    setBlocks(next); writeLocal('vel_planner', next);
  };

  return (
    <Panel title="Daily Timebox Schedule" right={<input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-lg border border-[var(--border-app)] px-2.5 py-1 text-xs" />}>
      <div className="space-y-1.5 text-xs">
        {HOURS.map((h) => (
          <div key={h} className="flex items-center gap-3">
            <span className="w-14 font-mono text-slate-400">{h}</span>
            <input value={dayMap[h] || ''} onChange={(e) => setSlot(h, e.target.value)} placeholder="Plan focus block..." className="flex-1 rounded-lg border border-[var(--border-app)] bg-slate-50 dark:bg-slate-950 px-3 py-1.5" />
          </div>
        ))}
      </div>
    </Panel>
  );
};

/* 5. Calendar & .ICS Event Maker */
const CalendarIcsMaker: React.FC = () => {
  const [title, setTitle] = useState('Project Sync');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [start, setStart] = useState('10:00');
  const [end, setEnd] = useState('11:00');
  const [loc, setLoc] = useState('Online / Room 2');
  const [desc, setDesc] = useState('Agenda discussion');

  const downloadIcs = () => {
    const fmt = (d: string, t: string) => `${d.replace(/-/g, '')}T${t.replace(':', '')}00`;
    const ics = `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Velocity//EN\r\nBEGIN:VEVENT\r\nUID:${crypto.randomUUID()}\r\nDTSTAMP:${fmt(date, start)}Z\r\nDTSTART:${fmt(date, start)}\r\nDTEND:${fmt(date, end)}\r\nSUMMARY:${title}\r\nLOCATION:${loc}\r\nDESCRIPTION:${desc}\r\nEND:VEVENT\r\nEND:VCALENDAR`;
    downloadText(ics, `${title.toLowerCase().replace(/\s+/g, '-')}.ics`, 'text/calendar');
  };

  return (
    <Panel title="Calendar Event (.ICS Invite Generator)" right={<PrimaryButton onClick={downloadIcs}>Download .ICS Event</PrimaryButton>}>
      <div className="grid gap-3 sm:grid-cols-2 text-xs">
        <label>Event Title<input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>
        <label>Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>
        <label>Start Time<input type="time" value={start} onChange={(e) => setStart(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>
        <label>End Time<input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>
        <label>Location / Link<input value={loc} onChange={(e) => setLoc(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>
        <label>Description<input value={desc} onChange={(e) => setDesc(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>
      </div>
    </Panel>
  );
};

/* 6. 75-Day Challenge Blocks (Inspired by Lite Habit Tracker) */
interface ChallengeState { startDate: string | null; completedDays: number[]; }
const SeventyFiveChallenge: React.FC = () => {
  const [challenge, setChallenge] = useState<ChallengeState>(() => readLocal('vel_75hard', { startDate: null, completedDays: [] }));

  const save = (next: ChallengeState) => { setChallenge(next); writeLocal('vel_75hard', next); };

  if (!challenge.startDate) {
    return (
      <Panel title="75-Day Consistency Challenge">
        <div className="py-10 text-center space-y-4">
          <div className="text-2xl font-black">75-Day Challenge Blocks</div>
          <p style={{ color: 'var(--text-muted)' }} className="mx-auto max-w-md text-xs">
            Commit to 75 days of daily discipline. Define your own rules and check off one block every day.
          </p>
          <PrimaryButton onClick={() => save({ startDate: new Date().toISOString(), completedDays: [] })} icon={<Flame className="h-4 w-4" />}>
            Start Day 1 Today
          </PrimaryButton>
        </div>
      </Panel>
    );
  }

  const daysPassed = Math.floor((Date.now() - new Date(challenge.startDate).getTime()) / 86400000);
  const currentDay = Math.min(75, Math.max(1, daysPassed + 1));
  const doneCount = challenge.completedDays.length;
  const pct = Math.round((doneCount / 75) * 100);

  const toggleDay = (day: number) => {
    if (day > currentDay) return;
    const exists = challenge.completedDays.includes(day);
    save({
      ...challenge,
      completedDays: exists ? challenge.completedDays.filter((d) => d !== day) : [...challenge.completedDays, day],
    });
  };

  return (
    <div className="space-y-4">
      <Panel
        title={`Day ${currentDay} of 75 • ${doneCount} Completed (${pct}%)`}
        right={
          <button
            onClick={() => { if (window.confirm('Restart back to Day 1?')) save({ startDate: new Date().toISOString(), completedDays: [] }); }}
            style={{ backgroundColor: 'var(--bg-muted)' }}
            className="v-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Restart
          </button>
        }
      >
        <div className="mb-4 h-3 w-full overflow-hidden rounded-full border border-[var(--border-app)] bg-[var(--bg-muted)]">
          <div className="h-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
        <div className="grid grid-cols-5 sm:grid-cols-10 md:grid-cols-15 gap-2">
          {Array.from({ length: 75 }, (_, i) => i + 1).map((day) => {
            const completed = challenge.completedDays.includes(day);
            const isToday = day === currentDay;
            const future = day > currentDay;
            return (
              <button
                key={day}
                disabled={future}
                onClick={() => toggleDay(day)}
                style={
                  completed
                    ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--border-strong)' }
                    : isToday
                      ? { backgroundColor: 'var(--bg-card)', borderColor: 'var(--accent)' }
                      : { backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }
                }
                className={`aspect-square rounded-xl border-2 text-xs font-extrabold transition ${
                  future ? 'opacity-40 cursor-not-allowed' : 'hover:scale-105 cursor-pointer'
                }`}
              >
                {day}
              </button>
            );
          })}
        </div>
      </Panel>
    </div>
  );
};

/* 7. Focus Mode (Circular SVG Ring Pomodoro Timer) */
const PomodoroTimer: React.FC = () => {
  const [mode, setMode] = useState<'focus' | 'short' | 'long'>('focus');
  const durations = { focus: 25 * 60, short: 5 * 60, long: 15 * 60 };
  const [left, setLeft] = useState(durations.focus);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setLeft((p) => {
        if (p <= 1) {
          setRunning(false);
          chime();
          return 0;
        }
        return p - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [running]);

  const switchMode = (m: 'focus' | 'short' | 'long') => {
    setMode(m);
    setRunning(false);
    setLeft(durations[m]);
  };

  const total = durations[mode];
  const r = 92;
  const circ = 2 * Math.PI * r;
  const offset = circ - (left / total) * circ;

  return (
    <Panel title="Focus Mode">
      <div className="flex flex-col items-center py-4 gap-5">
        <div className="flex flex-wrap gap-2 text-xs">
          {([['focus', 'Focus (25m)'], ['short', 'Short Break (5m)'], ['long', 'Long Break (15m)']] as const).map(([m, label]) => (
            <button
              key={m}
              onClick={() => switchMode(m)}
              style={mode === m ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' } : { backgroundColor: 'var(--bg-muted)' }}
              className="v-btn px-3 py-1.5 font-bold"
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative flex h-56 w-56 items-center justify-center">
          <svg className="h-56 w-56 -rotate-90" viewBox="0 0 220 220">
            <circle cx="110" cy="110" r={r} fill="none" stroke="var(--bg-muted)" strokeWidth="12" />
            <circle
              cx="110"
              cy="110"
              r={r}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={circ}
              strokeDashoffset={offset}
              style={{ transition: 'stroke-dashoffset 0.5s linear' }}
            />
          </svg>
          <div className="absolute text-center">
            <div className="font-mono text-4xl font-black">
              {String(Math.floor(left / 60)).padStart(2, '0')}:{String(left % 60).padStart(2, '0')}
            </div>
            <div style={{ color: 'var(--text-muted)' }} className="mt-1 text-[11px] font-bold uppercase tracking-wider">
              {mode === 'focus' ? 'Deep Work' : 'Break'}
            </div>
          </div>
        </div>

        <div className="flex gap-2.5 text-xs">
          <PrimaryButton onClick={() => setRunning((x) => !x)} icon={running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}>
            {running ? 'Pause' : 'Start Session'}
          </PrimaryButton>
          <button
            onClick={() => { setRunning(false); setLeft(durations[mode]); }}
            style={{ backgroundColor: 'var(--bg-muted)' }}
            className="v-btn inline-flex items-center gap-1.5 px-4 py-2 font-bold"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </button>
        </div>
      </div>
    </Panel>
  );
};

/* 8. Time Tracker & Timesheet */
interface TimeLog { id: string; project: string; seconds: number; date: string; }
const TimeTracker: React.FC = () => {
  const [project, setProject] = useState('Client Design');
  const [sec, setSec] = useState(0);
  const [running, setRunning] = useState(false);
  const [logs, setLogs] = useState<TimeLog[]>(() => readLocal('vel_timelogs', []));

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [running]);

  const stopAndSave = () => {
    setRunning(false);
    if (sec > 0) {
      const next = [{ id: crypto.randomUUID(), project, seconds: sec, date: new Date().toLocaleDateString() }, ...logs];
      setLogs(next); writeLocal('vel_timelogs', next);
    }
    setSec(0);
  };

  const fmt = (s: number) => `${String(Math.floor(s / 3600)).padStart(2, '0')}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  return (
    <div className="space-y-4">
      <Panel title="Active Project Timer">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <input value={project} onChange={(e) => setProject(e.target.value)} className="flex-1 rounded-xl border border-[var(--border-app)] px-3 py-2" />
          <span className="font-mono text-2xl font-bold text-emerald-400">{fmt(sec)}</span>
          <PrimaryButton onClick={() => setRunning((r) => !r)}>{running ? 'Pause' : 'Start'}</PrimaryButton>
          <button onClick={stopAndSave} className="rounded-xl border border-[var(--border-strong)] px-3 py-2 font-semibold">Log Entry</button>
        </div>
      </Panel>
      <Panel title={`Timesheet (${logs.length})`} right={<button onClick={() => downloadText(['Date,Project,Seconds', ...logs.map((l) => `${l.date},"${l.project}",${l.seconds}`)].join('\n'), 'timesheet.csv')} className="text-xs font-semibold text-[var(--accent)]">Export CSV</button>}>
        <div className="space-y-1.5 text-xs">
          {logs.map((l) => (
            <div key={l.id} className="flex justify-between rounded bg-[var(--bg-muted)] px-3 py-2">
              <span><strong>{l.project}</strong> <span className="text-slate-400">({l.date})</span></span>
              <span className="font-mono">{fmt(l.seconds)}</span>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
};

/* 9. Meeting Notes & Actions */
const MeetingManager: React.FC = () => {
  const [title, setTitle] = useState('Weekly Product Sync');
  const [attendees, setAttendees] = useState('Harsh, Priya, Alex');
  const [notes, setNotes] = useState('- Reviewed Q4 launch milestones\n- Agreed to keep toolkit 100% local');
  const [actions, setActions] = useState('- [ ] Finalize invoice PDF export\n- [ ] Share build link');

  const md = `# ${title}\n**Date:** ${new Date().toLocaleDateString()}\n**Attendees:** ${attendees}\n\n## Discussion\n${notes}\n\n## Action Items\n${actions}`;

  return (
    <Panel title="Meeting Notes & Action Items" right={<div className="flex gap-2"><CopyButton text={md} label="Copy Summary" /><PrimaryButton onClick={() => downloadText(md, 'meeting-notes.md')}>Export .MD</PrimaryButton></div>}>
      <div className="grid gap-3 sm:grid-cols-2 text-xs mb-3">
        <label>Meeting Title<input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>
        <label>Attendees<input value={attendees} onChange={(e) => setAttendees(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>
      </div>
      <div className="grid gap-4 lg:grid-cols-2 text-xs">
        <label>Discussion Notes<textarea rows={7} value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] p-3 font-mono" /></label>
        <label>Action Items<textarea rows={7} value={actions} onChange={(e) => setActions(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] p-3 font-mono" /></label>
      </div>
    </Panel>
  );
};

/* 10. Study Flashcards & Local Data Backup */
interface Card { id: string; front: string; back: string; }
const FlashcardsBackup: React.FC = () => {
  const [cards, setCards] = useState<Card[]>(() => readLocal('vel_cards', [
    { id: '1', front: 'What is HTTP 404?', back: 'Not Found — the requested resource does not exist.' },
    { id: '2', front: 'What does AES-GCM provide?', back: 'Authenticated encryption (confidentiality + integrity).' },
  ]));
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');

  const save = (next: Card[]) => { setCards(next); writeLocal('vel_cards', next); };
  const curr = cards[idx % Math.max(1, cards.length)];

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={`Study Card (${cards.length ? (idx % cards.length) + 1 : 0} / ${cards.length})`}>
          {curr ? (
            <div onClick={() => setFlipped((f) => !f)} className="flex min-h-[160px] cursor-pointer items-center justify-center rounded-2xl border border-indigo-500/30 bg-indigo-500/10 p-6 text-center">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[var(--accent)] mb-2">{flipped ? 'Answer' : 'Question (Click to flip)'}</div>
                <div className="text-base font-bold">{flipped ? curr.back : curr.front}</div>
              </div>
            </div>
          ) : <p className="text-xs text-slate-400">Add a card on the right.</p>}
          <div className="mt-3 flex justify-between text-xs">
            <button onClick={() => { setFlipped(false); setIdx((i) => (i + 1) % Math.max(1, cards.length)); }} className="rounded-xl bg-[var(--accent)] px-4 py-2 font-semibold text-white">Next Card →</button>
            {curr && <button onClick={() => save(cards.filter((c) => c.id !== curr.id))} className="text-rose-400">Delete Card</button>}
          </div>
        </Panel>
        <Panel title="Add Flashcard">
          <div className="space-y-2.5 text-xs">
            <input value={front} onChange={(e) => setFront(e.target.value)} placeholder="Front (Question / Term)" className="w-full rounded-xl border border-[var(--border-app)] px-3 py-2" />
            <textarea rows={3} value={back} onChange={(e) => setBack(e.target.value)} placeholder="Back (Answer / Definition)" className="w-full rounded-xl border border-[var(--border-app)] p-3" />
            <PrimaryButton onClick={() => { if (!front.trim() || !back.trim()) return; save([...cards, { id: crypto.randomUUID(), front, back }]); setFront(''); setBack(''); }} icon={<Check className="h-3.5 w-3.5" />}>Add to Deck</PrimaryButton>
          </div>
        </Panel>
      </div>
      <Panel title="Full Local Workspace Backup (All Velocity Data)">
        <div className="flex flex-wrap gap-3 text-xs">
          <PrimaryButton onClick={() => downloadText(exportAllVelocityData(), `velocity-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json')}>Export Full Backup JSON</PrimaryButton>
          <label className="cursor-pointer rounded-xl border border-[var(--border-strong)] px-4 py-2 font-semibold">
            Restore Backup JSON
            <input type="file" accept=".json" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { importAllVelocityData(await f.text()); window.location.reload(); } }} />
          </label>
        </div>
      </Panel>
    </div>
  );
};

export default function ProductivityToolkit({ toolId }: { toolId: string }) {
  switch (toolId) {
    case 'todo-list': return <TodoKanban />;
    case 'habit-tracker': return <HabitTracker />;
    case '75-challenge': return <SeventyFiveChallenge />;
    case 'notes-manager': return <NotesManager />;
    case 'daily-planner': return <DailyPlanner />;
    case 'calendar-ics': return <CalendarIcsMaker />;
    case 'pomodoro-timer': return <PomodoroTimer />;
    case 'time-tracker': return <TimeTracker />;
    case 'meeting-manager': return <MeetingManager />;
    case 'study-flashcards': return <FlashcardsBackup />;
    default: return <TodoKanban />;
  }
}

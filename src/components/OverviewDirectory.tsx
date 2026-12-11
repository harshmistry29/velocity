import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowRight,
  Briefcase,
  Check,
  CheckCircle2,
  Clock,
  Flame,
  GraduationCap,
  Plus,
  QrCode,
  Sparkles,
  Star,
  StickyNote,
  Upload,
  X,
} from 'lucide-react';
import { CATEGORY_BY_ID, TOOL_CATEGORIES } from '../data/categories';
import { CATEGORY_ICON, CATEGORY_PASTEL } from '../data/categoryIcons';
import { TOOL_BY_ID, TOOLS_MANIFEST } from '../data/toolsRegistry';
import type { ToolCategoryId } from '../types/tool';
import { formatBytes } from '../utils/fileHelpers';
import { readLocal, writeLocal } from '../utils/storage';
import { useToast } from '../context/ToastContext';

interface HomeWorkbenchProps {
  favorites: string[];
  recent: string[];
  selectedCategory: ToolCategoryId | 'essentials' | 'all';
  onSelectCategory: (cat: ToolCategoryId | 'essentials' | 'all') => void;
  onOpenTool: (id: string) => void;
  onToggleFavorite: (e: React.MouseEvent, id: string) => void;
}

const ESSENTIAL_IDS = [
  'merge-pdf',
  'split-pdf',
  'organize-pdf',
  'compress-pdf',
  'word-to-pdf',
  'pdf-to-word',
  'images-to-pdf',
  'image-editor',
  'image-compressor',
  'scoopy-screenshot',
  'invoice-generator',
  'qr-generator',
  'attendance-calc',
];

const ROLE_PACKS = [
  { id: 'student', label: 'Student', icon: GraduationCap, color: 'var(--cat-calculators)', tools: ['attendance-calc', 'cgpa-calc', 'notes-manager', 'merge-pdf', 'images-to-pdf'] },
  { id: 'office', label: 'Office & Client', icon: Briefcase, color: 'var(--cat-business)', tools: ['merge-pdf', 'word-to-pdf', 'pptx-to-pdf', 'compress-pdf', 'pdf-protect'] },
  { id: 'creator', label: 'Creator & Photo', icon: Sparkles, color: 'var(--cat-creator)', tools: ['image-editor', 'scoopy-screenshot', 'passport-photo', 'business-card', 'certificate-maker'] },
];

function detectRoute(file: File): { label: string; ids: string[] } {
  const n = file.name.toLowerCase();
  if (n.endsWith('.pdf') || file.type === 'application/pdf') {
    return { label: 'PDF detected', ids: ['merge-pdf', 'compress-pdf', 'organize-pdf', 'split-pdf', 'pdf-to-word', 'pdf-to-images', 'pdf-protect'] };
  }
  if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|svg|gif)$/.test(n)) {
    return { label: 'Image detected', ids: ['image-editor', 'image-compressor', 'scoopy-screenshot', 'image-resizer', 'passport-photo', 'images-to-pdf'] };
  }
  if (n.endsWith('.docx')) return { label: 'Word document', ids: ['word-to-pdf', 'zip-unzip', 'file-type-detector'] };
  if (n.endsWith('.pptx')) return { label: 'PowerPoint deck', ids: ['pptx-to-pdf', 'zip-unzip', 'file-type-detector'] };
  if (/\.(xlsx|xls|csv)$/.test(n)) return { label: 'Spreadsheet', ids: ['excel-to-pdf', 'csv-json-cleaner', 'zip-unzip'] };
  if (/\.(md|markdown|txt)$/.test(n)) return { label: 'Text / Markdown', ids: ['markdown-html-pdf', 'word-counter', 'text-formatter'] };
  if (file.type.startsWith('video/') || /\.(mp4|webm|mov)$/.test(n)) return { label: 'Video file', ids: ['video-converter', 'zip-unzip'] };
  if (file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a)$/.test(n)) return { label: 'Audio file', ids: ['audio-editor', 'zip-unzip'] };
  return { label: 'File ready', ids: ['file-type-detector', 'duplicate-finder', 'zip-unzip', 'file-splitter'] };
}

export const HomeWorkbench: React.FC<HomeWorkbenchProps> = ({
  favorites,
  recent,
  selectedCategory,
  onSelectCategory,
  onOpenTool,
  onToggleFavorite,
}) => {
  const { showToast } = useToast();
  const [heroTab, setHeroTab] = useState<'drop' | 'note' | 'qr' | 'tasks'>('drop');
  const [droppedFile, setDroppedFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [quickNote, setQuickNote] = useState<string>(() => readLocal('vel_hero_note', 'Jot down a quick note or link here — auto-saved locally.'));
  const [qrInput, setQrInput] = useState('https://velocity.local');
  const [qrImg, setQrImg] = useState('');
  const [todos, setTodos] = useState<{ id: string; text: string; status: 'todo' | 'doing' | 'done'; priority: 'high' | 'med' | 'low' }[]>(() =>
    readLocal('vel_todos', [
      { id: '1', text: 'Merge project PDFs', status: 'todo', priority: 'high' },
      { id: '2', text: 'Send client invoice', status: 'doing', priority: 'med' },
    ])
  );
  const [newTask, setNewTask] = useState('');

  useEffect(() => {
    if (heroTab === 'qr' && qrInput.trim()) {
      QRCode.toDataURL(qrInput, { width: 160, margin: 1 }).then(setQrImg).catch(() => {});
    }
  }, [heroTab, qrInput]);

  const route = useMemo(() => (droppedFile ? detectRoute(droppedFile) : null), [droppedFile]);
  const habits = useMemo(() => readLocal<{ dates?: Record<string, boolean> }[]>('vel_habits', []), []);
  const todayStr = new Date().toISOString().slice(0, 10);
  const habitsDone = habits.filter((h) => h.dates?.[todayStr]).length;
  const pendingCount = todos.filter((t) => t.status !== 'done').length;

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  const saveTaskToggle = (id: string) => {
    const next = todos.map((t) => (t.id === id ? { ...t, status: t.status === 'done' ? 'todo' : 'done' } : t)) as typeof todos;
    setTodos(next);
    writeLocal('vel_todos', next);
  };

  const addHeroTask = () => {
    if (!newTask.trim()) return;
    const next = [{ id: crypto.randomUUID(), text: newTask.trim(), status: 'todo' as const, priority: 'med' as const }, ...todos];
    setTodos(next);
    writeLocal('vel_todos', next);
    setNewTask('');
    showToast('Task added');
  };

  const displayedTools = useMemo(() => {
    if (selectedCategory === 'essentials') {
      return ESSENTIAL_IDS.map((id) => TOOL_BY_ID.get(id)!).filter(Boolean);
    }
    if (selectedCategory === 'all') {
      return TOOLS_MANIFEST;
    }
    return TOOLS_MANIFEST.filter((t) => t.category === selectedCategory);
  }, [selectedCategory]);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 pb-16 animate-enter">
      {/* 1. Split Hero + Instant Mini-Workbench */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-[1.1fr_1fr] items-stretch">
        <div className="v-card flex flex-col justify-between p-6">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                style={{ backgroundColor: 'var(--cat-productivity)', color: '#111' }}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] px-2.5 py-0.5 text-[11px] font-extrabold"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-700 animate-pulse" />
                100% Local • No Sign-Up
              </span>
              <span style={{ color: 'var(--text-muted)' }} className="font-mono text-[11px] font-semibold">
                {new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
              </span>
            </div>

            <h1 className="mt-4 text-3xl font-black tracking-tight sm:text-4xl leading-[1.08]">
              {greeting}.<br />
              Pick a tool, get it done.
            </h1>

            <p style={{ color: 'var(--text-muted)' }} className="mt-2.5 text-sm leading-relaxed">
              90 fast client-side utilities — PDFs, Scoopy screenshots, Word/Excel, habits, 75-day blocks & invoicing. Press <kbd style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }} className="rounded border px-1.5 py-0.5 font-mono text-[10px]">Ctrl K</kbd> anytime to jump in milliseconds.
            </p>
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            <button
              onClick={() => onOpenTool('todo-list')}
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="v-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              {pendingCount} tasks left
            </button>
            <button
              onClick={() => onOpenTool('habit-tracker')}
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="v-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold"
            >
              <Flame className="h-3.5 w-3.5 text-orange-500" />
              {habitsDone}/{habits.length} habits today
            </button>
            <button
              onClick={() => onOpenTool('attendance-calc')}
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="v-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold"
            >
              <GraduationCap className="h-3.5 w-3.5 text-blue-500" />
              Attendance
            </button>
          </div>
        </div>

        {/* Right: Interactive Mini-Workbench */}
        <div className="v-card flex flex-col justify-between p-5">
          <div style={{ borderColor: 'var(--border-app)' }} className="mb-3 flex flex-wrap items-center gap-1.5 border-b pb-3">
            {(
              [
                ['drop', 'Smart Drop', Upload],
                ['note', 'Quick Note', StickyNote],
                ['qr', 'Instant QR', QrCode],
                ['tasks', 'Today Tasks', CheckCircle2],
              ] as const
            ).map(([id, label, Icon]) => {
              const active = heroTab === id;
              return (
                <button
                  key={id}
                  onClick={() => setHeroTab(id)}
                  style={
                    active
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--border-strong)' }
                      : { backgroundColor: 'var(--bg-muted)', color: 'var(--text-main)' }
                  }
                  className="v-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-bold"
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              );
            })}
          </div>

          {heroTab === 'drop' && (
            <div
              onClick={() => !droppedFile && fileRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                if (e.dataTransfer.files?.[0]) setDroppedFile(e.dataTransfer.files[0]);
              }}
              style={{
                backgroundColor: dragging ? 'var(--bg-muted)' : 'transparent',
                borderColor: dragging ? 'var(--accent)' : 'var(--border-strong)',
              }}
              className="flex flex-1 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-5 text-center transition"
            >
              <input
                ref={fileRef}
                type="file"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.[0]) setDroppedFile(e.target.files[0]);
                  e.target.value = '';
                }}
              />
              {!droppedFile ? (
                <>
                  <div
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                    className="mb-2.5 flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-strong)]"
                  >
                    <Upload className="h-5 w-5" />
                  </div>
                  <div className="text-sm font-extrabold">Drop any file to auto-pick a tool</div>
                  <p style={{ color: 'var(--text-muted)' }} className="mt-1 text-xs">
                    PDF, JPG/PNG, DOCX, Excel, MP4, MP3, or ZIP
                  </p>
                </>
              ) : (
                <div onClick={(e) => e.stopPropagation()} className="w-full space-y-3 text-left animate-enter">
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--border-app)] pb-2">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-extrabold">{droppedFile.name}</div>
                      <div style={{ color: 'var(--text-muted)' }} className="text-[11px]">{formatBytes(droppedFile.size)} • {route?.label}</div>
                    </div>
                    <button onClick={() => setDroppedFile(null)} className="p-1"><X className="h-4 w-4" /></button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {route?.ids.map((id) => {
                      const t = TOOL_BY_ID.get(id);
                      if (!t) return null;
                      return (
                        <button key={id} onClick={() => onOpenTool(id)} style={CATEGORY_PASTEL[t.category].style} className="v-btn inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold">
                          {t.name} <ArrowRight className="h-3 w-3" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {heroTab === 'note' && (
            <div className="flex flex-1 flex-col gap-2.5 animate-enter">
              <textarea
                rows={5}
                value={quickNote}
                onChange={(e) => { setQuickNote(e.target.value); writeLocal('vel_hero_note', e.target.value); }}
                className="w-full flex-1 p-3 text-xs font-medium"
              />
              <div className="flex items-center justify-between text-[11px]">
                <span style={{ color: 'var(--text-muted)' }}>Auto-saved locally</span>
                <button onClick={() => onOpenTool('notes-manager')} className="font-bold underline">Open Full Notes →</button>
              </div>
            </div>
          )}

          {heroTab === 'qr' && (
            <div className="flex flex-1 items-center gap-4 animate-enter">
              <div className="flex-1 space-y-2.5">
                <input value={qrInput} onChange={(e) => setQrInput(e.target.value)} placeholder="URL or text..." className="w-full px-3 py-2 text-xs" />
                <div className="flex gap-2">
                  {qrImg && <a href={qrImg} download="velocity-qr.png" className="v-btn-accent inline-flex items-center gap-1.5 px-3 py-1.5 text-xs">Save PNG</a>}
                  <button onClick={() => onOpenTool('qr-generator')} className="text-xs font-bold underline">Full Studio →</button>
                </div>
              </div>
              {qrImg && <img src={qrImg} alt="Instant QR" className="h-32 w-32 shrink-0 rounded-xl border border-[var(--border-app)] bg-white p-1.5" />}
            </div>
          )}

          {heroTab === 'tasks' && (
            <div className="flex flex-1 flex-col justify-between gap-2.5 animate-enter">
              <div className="flex gap-2">
                <input value={newTask} onChange={(e) => setNewTask(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addHeroTask()} placeholder="Quick add task..." className="flex-1 px-3 py-1.5 text-xs" />
                <button onClick={addHeroTask} className="v-btn-accent px-3 py-1.5 text-xs"><Plus className="h-3.5 w-3.5" /></button>
              </div>
              <div className="max-h-32 overflow-y-auto space-y-1.5">
                {todos.slice(0, 5).map((t) => (
                  <button key={t.id} onClick={() => saveTaskToggle(t.id)} style={{ backgroundColor: 'var(--bg-muted)' }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-semibold">
                    <span className={`flex h-4 w-4 items-center justify-center rounded border border-[var(--border-strong)] ${t.status === 'done' ? 'bg-emerald-500 text-white' : 'bg-[var(--bg-card)]'}`}>
                      {t.status === 'done' && <Check className="h-3 w-3" />}
                    </span>
                    <span className={t.status === 'done' ? 'line-through opacity-50' : ''}>{t.text}</span>
                  </button>
                ))}
              </div>
              <button onClick={() => onOpenTool('todo-list')} className="self-end text-[11px] font-bold underline">Open Kanban Board →</button>
            </div>
          )}
        </div>
      </section>

      {/* 2. Pinned & Recent Dock */}
      {(favorites.length > 0 || recent.length > 0) && (
        <section className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-app)] bg-[var(--bg-card)] px-4 py-3">
          <span style={{ color: 'var(--text-muted)' }} className="flex items-center gap-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider mr-1">
            <Clock className="h-3.5 w-3.5" /> Quick Dock:
          </span>
          {Array.from(new Set([...favorites, ...recent]))
            .slice(0, 9)
            .map((id) => {
              const t = TOOL_BY_ID.get(id);
              if (!t) return null;
              const isFav = favorites.includes(id);
              return (
                <button
                  key={id}
                  onClick={() => onOpenTool(id)}
                  style={isFav ? CATEGORY_PASTEL[t.category].style : { backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold"
                >
                  {isFav && <Star className="h-3 w-3 fill-current" />}
                  {t.name}
                </button>
              );
            })}
        </section>
      )}

      {/* 3. Role Packs (3 balanced columns) */}
      <section className="grid gap-3 sm:grid-cols-3">
        {ROLE_PACKS.map((pack) => {
          const PIcon = pack.icon;
          return (
            <div key={pack.id} className="v-card p-3.5 space-y-2.5">
              <div className="flex items-center gap-2">
                <span style={{ backgroundColor: pack.color, color: '#111' }} className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-strong)]">
                  <PIcon className="h-3.5 w-3.5" />
                </span>
                <span className="text-xs font-extrabold">{pack.label} Pack</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {pack.tools.map((tid) => {
                  const t = TOOL_BY_ID.get(tid);
                  if (!t) return null;
                  return (
                    <button key={tid} onClick={() => onOpenTool(tid)} style={{ backgroundColor: 'var(--bg-muted)' }} className="rounded-md border border-[var(--border-app)] px-2 py-0.5 text-[11px] font-semibold hover:border-[var(--accent)]">
                      {t.name}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </section>

      {/* 4. Focused Tabbed Tool Explorer (Zero Endless Scrolling!) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border-app)] pb-3">
          <button
            onClick={() => onSelectCategory('essentials')}
            style={
              selectedCategory === 'essentials'
                ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--border-strong)' }
                : { backgroundColor: 'var(--bg-card)' }
            }
            className="v-btn px-3 py-1.5 text-xs font-extrabold"
          >
            Top Essentials (12)
          </button>

          {TOOL_CATEGORIES.map((cat) => {
            const count = TOOLS_MANIFEST.filter((t) => t.category === cat.id).length;
            const active = selectedCategory === cat.id;
            const Icon = CATEGORY_ICON[cat.id];
            return (
              <button
                key={cat.id}
                onClick={() => onSelectCategory(cat.id)}
                style={
                  active
                    ? { ...CATEGORY_PASTEL[cat.id].style, borderColor: 'var(--border-strong)' }
                    : { backgroundColor: 'var(--bg-card)' }
                }
                className="v-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold"
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{cat.shortLabel}</span>
                <span className="font-mono text-[10px] opacity-65">{count}</span>
              </button>
            );
          })}

          <button
            onClick={() => onSelectCategory('all')}
            style={
              selectedCategory === 'all'
                ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--border-strong)' }
                : { backgroundColor: 'var(--bg-muted)' }
            }
            className="v-btn ml-auto px-3 py-1.5 text-xs font-bold"
          >
            View All (90)
          </button>
        </div>

        {/* Active Tab Subtitle */}
        {selectedCategory !== 'essentials' && selectedCategory !== 'all' && (
          <div className="flex items-center justify-between text-xs">
            <span className="font-extrabold">{CATEGORY_BY_ID.get(selectedCategory)?.label}</span>
            <span style={{ color: 'var(--text-muted)' }}>{CATEGORY_BY_ID.get(selectedCategory)?.description}</span>
          </div>
        )}

        {/* Crisp Tool Grid for Selected Tab */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {displayedTools.map((tool) => {
            const Icon = CATEGORY_ICON[tool.category];
            const pinned = favorites.includes(tool.id);
            return (
              <div
                key={tool.id}
                onClick={() => onOpenTool(tool.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onOpenTool(tool.id); }}
                className="v-card v-card-hover group flex cursor-pointer items-start gap-3 p-3.5"
              >
                <span
                  style={CATEGORY_PASTEL[tool.category].style}
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-strong)] transition-transform group-hover:scale-105 group-hover:-rotate-3 ${tool.comingSoon ? 'opacity-65' : ''}`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className={`truncate text-[13px] font-extrabold group-hover:underline ${tool.comingSoon ? 'opacity-75' : ''}`}>{tool.name}</span>
                    {tool.comingSoon && (
                      <span className="shrink-0 rounded-full border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9px] font-black uppercase text-amber-600 dark:text-amber-400">
                        Soon
                      </span>
                    )}
                  </div>
                  <p style={{ color: 'var(--text-muted)' }} className="mt-0.5 line-clamp-2 text-[11px] leading-snug">
                    {tool.description}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => onToggleFavorite(e, tool.id)}
                  title={pinned ? 'Unpin' : 'Pin'}
                  className={`shrink-0 rounded p-1 ${pinned ? 'text-amber-500' : 'opacity-0 group-hover:opacity-100 text-[var(--text-muted)]'}`}
                >
                  <Star className={`h-3.5 w-3.5 ${pinned ? 'fill-amber-400' : ''}`} />
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};

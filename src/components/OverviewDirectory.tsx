import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowRight,
  ArrowUpRight,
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
import type { ToolCategoryId, ToolManifestItem } from '../types/tool';
import { formatBytes } from '../utils/fileHelpers';
import { readLocal, writeLocal } from '../utils/storage';
import { useToast } from '../context/ToastContext';
import { useVelocityTheme } from '../context/ThemeContext';
import { ShowcaseArtwork } from './ShowcaseArtwork';

interface ToolShowcaseCardProps {
  tool: ToolManifestItem;
  badge?: string;
  pinned?: boolean;
  onOpenTool: (id: string) => void;
  onToggleFavorite?: (e: React.MouseEvent, id: string) => void;
}

const ToolShowcaseCard: React.FC<ToolShowcaseCardProps> = ({
  tool,
  badge,
  pinned = false,
  onOpenTool,
  onToggleFavorite,
}) => {
  const cat = CATEGORY_BY_ID.get(tool.category);
  const Icon = CATEGORY_ICON[tool.category];
  return (
    <div
      onClick={() => onOpenTool(tool.id)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onOpenTool(tool.id); }}
      className="v-card v-card-hover group cursor-pointer overflow-hidden flex flex-col justify-between"
    >
      {/* Pastel Hatched Header with Tool-Specific Banner Graphic */}
      <div
        style={{
          backgroundColor: `color-mix(in srgb, var(--cat-${tool.category}) var(--cat-banner-mix, 18%), var(--bg-muted))`,
          borderColor: 'var(--border-app)',
        }}
        className="vel-hatch border-b px-4 pt-3 pb-4"
      >
        <div className="mb-3 flex items-center justify-between text-[10px] font-bold">
          <span style={{ color: 'var(--text-muted)' }}>{cat?.shortLabel}</span>
          <div className="flex items-center gap-1.5">
            {tool.comingSoon && (
              <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[8.5px] font-black uppercase text-amber-600 dark:text-amber-400">
                Soon
              </span>
            )}
            {badge && <span style={{ color: 'var(--text-muted)' }}>{badge}</span>}
            {onToggleFavorite && (
              <button
                type="button"
                onClick={(e) => onToggleFavorite(e, tool.id)}
                title={pinned ? 'Unpin' : 'Pin'}
                className={`rounded p-0.5 transition ${pinned ? 'text-amber-500' : 'opacity-0 group-hover:opacity-100 text-[var(--text-muted)]'}`}
              >
                <Star className={`h-3.5 w-3.5 ${pinned ? 'fill-amber-400' : ''}`} />
              </button>
            )}
          </div>
        </div>
        <div className="vel-art-stage flex h-20 items-center justify-center transition-transform duration-200 group-hover:scale-[1.03]">
          <ShowcaseArtwork toolId={tool.id} category={tool.category} />
        </div>
      </div>

      {/* Crisp Tool Info Bottom Half */}
      <div className={`flex flex-1 flex-col justify-between p-4 gap-3 ${tool.comingSoon ? 'opacity-80' : ''}`}>
        <div>
          <div className="flex items-center gap-2">
            <span
              style={CATEGORY_PASTEL[tool.category].style}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-strong)]"
            >
              <Icon className="h-3.5 w-3.5" />
            </span>
            <span className="truncate text-sm font-black group-hover:underline">{tool.name}</span>
          </div>
          <p style={{ color: 'var(--text-muted)' }} className="mt-2 line-clamp-2 text-xs leading-relaxed">
            {tool.description}
          </p>
        </div>
        <div className="flex items-center justify-end text-xs font-extrabold">
          <span className="inline-flex items-center gap-1 transition-transform group-hover:translate-x-0.5">
            Open <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </div>
      </div>
    </div>
  );
};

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

const FEATURED_SHOWCASE_IDS = ['image-editor', 'compress-pdf', 'organize-pdf', 'scoopy-screenshot', 'unit-calc'];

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
  const theme = useVelocityTheme();
  const isDoodle = theme === 'doodle';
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

  // Up to 3 Showcase Cards: Recently Used tools first, filled by flagship Featured tools cleanly
  const showcaseCards = useMemo(() => {
    const validRecent = recent.filter((id) => TOOL_BY_ID.has(id));
    const list: { id: string; badge: 'Recent' | 'Featured' }[] = [];
    for (const id of validRecent) {
      if (list.length >= 3) break;
      if (!list.some((x) => x.id === id)) list.push({ id, badge: 'Recent' });
    }
    for (const id of FEATURED_SHOWCASE_IDS) {
      if (list.length >= 3) break;
      if (TOOL_BY_ID.has(id) && !list.some((x) => x.id === id)) {
        list.push({ id, badge: 'Featured' });
      }
    }
    return list;
  }, [recent]);

  const displayedTools = useMemo(() => {
    if (selectedCategory === 'essentials') {
      return ESSENTIAL_IDS.map((id) => TOOL_BY_ID.get(id)!).filter(Boolean);
    }
    if (selectedCategory === 'all') {
      return TOOLS_MANIFEST;
    }
    return TOOLS_MANIFEST.filter((t) => t.category === selectedCategory);
  }, [selectedCategory]);

  const activeCategoryIndex = useMemo(() => {
    if (selectedCategory === 'essentials' || selectedCategory === 'all') return -1;
    return TOOL_CATEGORIES.findIndex((c) => c.id === selectedCategory);
  }, [selectedCategory]);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-7 pb-16 animate-enter">
      {/* 1. Editorial Hero Card + Interactive Mini-Workbench */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-[1.12fr_1fr] items-stretch">
        <div className="v-card relative overflow-hidden flex flex-col justify-between p-6">
          <div className="vel-hatch pointer-events-none absolute right-0 top-0 h-28 w-44 rounded-bl-3xl opacity-55" />

          <div className="relative">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  style={{ backgroundColor: 'var(--text-main)', color: 'var(--bg-card)' }}
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  {TOOLS_MANIFEST.length} Tools
                </span>
                <span style={{ color: 'var(--text-muted)' }} className="text-[11px] font-bold">
                  Everything runs locally
                </span>
              </div>
              <span style={{ color: 'var(--text-muted)' }} className="font-mono text-[11px] font-semibold">
                {new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
              </span>
            </div>

            <h1 className="mt-4 text-3xl font-black tracking-tight sm:text-[2.35rem] leading-[1.06]">
              {greeting}.<br />
              <span style={{ color: 'var(--accent)' }}>Pick a tool,</span> get it done.
            </h1>

            <p style={{ color: 'var(--text-muted)' }} className="mt-2.5 max-w-lg text-[13.5px] leading-relaxed">
              PDF studio, image editor, office converters, calculators &amp; local productivity. Press{' '}
              <kbd
                style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
                className="rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold"
              >
                Ctrl K
              </kbd>{' '}
              anytime to jump in milliseconds.
            </p>

            {/* Clean 3-stat mini strip */}
            <div className="mt-4 grid grid-cols-3 gap-2">
              <button
                onClick={() => onOpenTool('todo-list')}
                style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
                className="flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition hover:border-[var(--accent)]"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                <div className="min-w-0">
                  <div className="text-xs font-black leading-tight">{pendingCount}</div>
                  <div style={{ color: 'var(--text-muted)' }} className="truncate text-[10px] font-semibold">Tasks left</div>
                </div>
              </button>
              <button
                onClick={() => onOpenTool('habit-tracker')}
                style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
                className="flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition hover:border-[var(--accent)]"
              >
                <Flame className="h-4 w-4 shrink-0 text-orange-500" />
                <div className="min-w-0">
                  <div className="text-xs font-black leading-tight">{habitsDone}/{habits.length}</div>
                  <div style={{ color: 'var(--text-muted)' }} className="truncate text-[10px] font-semibold">Habits today</div>
                </div>
              </button>
              <button
                onClick={() => onOpenTool('attendance-calc')}
                style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
                className="flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition hover:border-[var(--accent)]"
              >
                <GraduationCap className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                <div className="min-w-0">
                  <div className="text-xs font-black leading-tight">75%+</div>
                  <div style={{ color: 'var(--text-muted)' }} className="truncate text-[10px] font-semibold">Attendance</div>
                </div>
              </button>
            </div>
          </div>

          {/* Sponsor / Companion Tool Spotlight: xBoard */}
          <a
            href="https://hxboard.netlify.app/"
            target="_blank"
            rel="noopener noreferrer"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--accent) 7%, var(--bg-muted))',
              borderColor: 'var(--border-app)',
            }}
            className="group relative mt-4 flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition hover:border-[var(--accent)] hover:-translate-y-0.5"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border shadow-2xs"
                aria-hidden="true"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                  <rect x="3" y="4" width="9" height="7" rx="2" stroke="var(--accent)" strokeWidth="2" />
                  <circle cx="17.5" cy="16.5" r="3.5" stroke="currentColor" strokeWidth="2" />
                  <path d="M12 8C15 8 15 12 16 13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeDasharray="2 2" />
                </svg>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-black tracking-tight">xBoard</span>
                  <span
                    style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)', borderColor: 'var(--border-app)' }}
                    className="rounded border px-1.5 py-0.5 font-mono text-[8.5px] font-bold uppercase tracking-wider"
                  >
                    Companion App
                  </span>
                </div>
                <p style={{ color: 'var(--text-muted)' }} className="truncate text-[11px]">
                  Real-time infinite whiteboard &amp; collaborative sketching studio
                </p>
              </div>
            </div>
            <span
              style={{ backgroundColor: 'var(--text-main)', color: 'var(--bg-card)' }}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold transition-transform group-hover:translate-x-0.5"
            >
              Try xBoard <ArrowUpRight className="h-3 w-3" />
            </span>
          </a>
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
              style={
                isDoodle
                  ? {
                      backgroundColor: dragging
                        ? 'var(--bg-muted)'
                        : 'color-mix(in srgb, var(--cat-pdf) 10%, var(--bg-card))',
                      borderColor: dragging ? 'var(--accent)' : 'var(--border-app)',
                    }
                  : {
                      backgroundColor: dragging ? 'var(--bg-muted)' : 'transparent',
                      borderColor: dragging ? 'var(--accent)' : 'var(--border-strong)',
                    }
              }
              className={`group flex flex-1 cursor-pointer flex-col items-center justify-center border-2 border-dashed p-5 text-center transition ${
                isDoodle ? 'rounded-2xl' : 'rounded-xl'
              }`}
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
                    style={
                      isDoodle
                        ? {
                            backgroundColor: 'var(--bg-card)',
                            color: 'var(--text-main)',
                            borderColor: 'var(--border-strong)',
                            boxShadow: 'var(--shadow-sm)',
                          }
                        : { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }
                    }
                    className={`mb-2.5 flex h-11 w-11 items-center justify-center rounded-xl border transition-transform ${
                      isDoodle
                        ? '-rotate-6 group-hover:rotate-0'
                        : 'border-[var(--border-strong)]'
                    }`}
                  >
                    <Upload className="h-5 w-5" />
                  </div>
                  <div className="text-sm font-extrabold">Drop any file to auto-pick a tool</div>
                  <p style={{ color: 'var(--text-muted)' }} className="mt-1 text-xs">
                    PDF, JPG/PNG, DOCX, Excel, MP4, MP3, or ZIP
                  </p>
                  {isDoodle && (
                    <span
                      style={{ backgroundColor: 'var(--text-main)', color: 'var(--bg-card)' }}
                      className="mt-3 rounded-lg px-3.5 py-1.5 text-[11px] font-extrabold"
                    >
                      Choose file
                    </span>
                  )}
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

      {/* 2. Polished Quick Dock */}
      {(favorites.length > 0 || recent.length > 0) && (
        <section className="v-card flex flex-wrap items-center gap-2 px-4 py-3">
          <span
            style={{ backgroundColor: 'var(--bg-muted)', color: 'var(--text-muted)', borderColor: 'var(--border-app)' }}
            className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider mr-1"
          >
            <Clock className="h-3 w-3" /> Quick Dock
          </span>
          {Array.from(new Set([...favorites, ...recent]))
            .slice(0, 8)
            .map((id) => {
              const t = TOOL_BY_ID.get(id);
              if (!t) return null;
              const isFav = favorites.includes(id);
              const isDark = theme === 'midnight';
              return (
                <button
                  key={id}
                  onClick={() => onOpenTool(id)}
                  style={
                    isFav
                      ? isDark
                        ? {
                            backgroundColor: 'var(--bg-muted)',
                            color: 'var(--text-main)',
                            borderColor: 'var(--border-strong)',
                          }
                        : CATEGORY_PASTEL[t.category].style
                      : { backgroundColor: isDark ? 'var(--bg-page)' : 'var(--bg-muted)' }
                  }
                  className="v-btn inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold"
                >
                  {isFav && (
                    <Star
                      className="h-3 w-3 fill-current"
                      style={isDark ? { color: 'var(--accent)' } : undefined}
                    />
                  )}
                  {t.name}
                </button>
              );
            })}
        </section>
      )}

      {/* 3. Recently Used & Featured Visual Showcase Cards (Replacing the 3 Pack Cards!) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-black tracking-tight">
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
            {recent.length > 0 ? 'Recently Used & Featured' : 'Featured Studio Tools'}
          </h2>
          <span style={{ color: 'var(--text-muted)' }} className="text-[11px] font-semibold">
            Pick up right where you left off
          </span>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          {showcaseCards.map(({ id, badge }) => {
            const tool = TOOL_BY_ID.get(id);
            if (!tool) return null;
            return (
              <ToolShowcaseCard
                key={tool.id}
                tool={tool}
                badge={badge}
                onOpenTool={onOpenTool}
              />
            );
          })}
        </div>
      </section>

      {/* 4. Focused Tabbed Tool Explorer */}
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
            Top Essentials ({ESSENTIAL_IDS.length})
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
                    ? theme === 'midnight'
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--border-strong)' }
                      : { ...CATEGORY_PASTEL[cat.id].style, borderColor: 'var(--border-strong)' }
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
            View All ({TOOLS_MANIFEST.length})
          </button>
        </div>

        {/* Category Banner (Doodle) vs Classic Compact Subtitle (Paper / Midnight) */}
        {selectedCategory !== 'essentials' && selectedCategory !== 'all' && (
          isDoodle ? (() => {
            const cat = CATEGORY_BY_ID.get(selectedCategory);
            if (!cat) return null;
            const CatIcon = CATEGORY_ICON[cat.id];
            return (
              <div
                style={{
                  backgroundColor: `color-mix(in srgb, var(--cat-${cat.id}) 20%, var(--bg-card))`,
                  borderColor: 'var(--border-app)',
                }}
                className="v-card relative overflow-hidden p-5 sm:px-6 flex items-center justify-between gap-4"
              >
                <div className="relative z-10 space-y-2 max-w-xl">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-bold">
                    <span style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)' }} className="rounded border px-1.5 py-0.5 font-mono text-[10px]">
                      {String(activeCategoryIndex + 1).padStart(2, '0')}
                    </span>
                    <span style={{ color: 'var(--text-muted)' }}>Category</span>
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-black tracking-tight">{cat.label}</h2>
                  <p style={{ color: 'var(--text-muted)' }} className="text-xs sm:text-sm">
                    {cat.description}
                  </p>
                  <div className="flex items-center gap-3 pt-1">
                    <span style={{ backgroundColor: 'var(--text-main)', color: 'var(--bg-card)' }} className="rounded-lg px-2.5 py-1 text-[11px] font-extrabold">
                      {displayedTools.length} tools
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      {cat.id === 'downloads' ? 'Local companion / FFmpeg planned' : 'Everything runs locally'}
                    </span>
                  </div>
                </div>
                <CatIcon className="hidden sm:block h-28 w-28 shrink-0 opacity-[0.09] -rotate-6 pointer-events-none" />
              </div>
            );
          })() : (
            <div className="flex items-center justify-between text-xs">
              <span className="font-extrabold">{CATEGORY_BY_ID.get(selectedCategory)?.label}</span>
              <span style={{ color: 'var(--text-muted)' }}>{CATEGORY_BY_ID.get(selectedCategory)?.description}</span>
            </div>
          )
        )}

        {/* Tool Grid: Illustrated Banner Cards (Doodle Only) vs Classic Compact Tiles (Paper / Midnight) */}
        {isDoodle ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {displayedTools.map((tool) => (
              <ToolShowcaseCard
                key={tool.id}
                tool={tool}
                pinned={favorites.includes(tool.id)}
                onOpenTool={onOpenTool}
                onToggleFavorite={onToggleFavorite}
              />
            ))}
          </div>
        ) : (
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
        )}
      </section>
    </div>
  );
};

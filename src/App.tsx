import React, { Suspense, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Clock,
  Download,
  Loader2,
  Star,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { HomeWorkbench } from './components/OverviewDirectory';
import { THEMES, TopNavbar, type VelocityTheme } from './components/TopNavbar';
import { ToastProvider, useToast } from './context/ToastContext';
import { ToolHandoffProvider } from './context/ToolHandoffContext';
import { CATEGORY_BY_ID } from './data/categories';
import { CATEGORY_ICON, CATEGORY_PASTEL } from './data/categoryIcons';
import { LAZY_TOOLKITS, TOOL_BY_ID, TOOLS_MANIFEST } from './data/toolsRegistry';
import type { ToolCategoryId } from './types/tool';
import { downloadText } from './utils/fileHelpers';
import { exportAllVelocityData, importAllVelocityData, readLocal, writeLocal } from './utils/storage';

function VelocityShell() {
  const { showToast } = useToast();
  const [theme, setTheme] = useState<VelocityTheme>(() => {
    const saved = localStorage.getItem('velocity-theme-v2') as VelocityTheme | null;
    return saved && THEMES.some((t) => t.id === saved) ? saved : 'paper';
  });
  const [activeToolId, setActiveToolId] = useState<string | null>(() => {
    const hash = window.location.hash.replace('#', '');
    return TOOL_BY_ID.has(hash) ? hash : null;
  });
  const [selectedCategory, setSelectedCategory] = useState<ToolCategoryId | 'essentials' | 'all'>('essentials');
  const [backupOpen, setBackupOpen] = useState(false);
  const [backupMsg, setBackupMsg] = useState('');
  const [favorites, setFavorites] = useState<string[]>(() => readLocal('velocity_favs', []));
  const [recent, setRecent] = useState<string[]>(() => readLocal('velocity_recent', []));
  const [previewComingSoon, setPreviewComingSoon] = useState(false);

  useEffect(() => {
    setPreviewComingSoon(false);
  }, [activeToolId]);

  useEffect(() => {
    document.body.className = `theme-${theme} antialiased`;
    document.documentElement.classList.toggle('dark', theme === 'midnight');
    localStorage.setItem('velocity-theme-v2', theme);
  }, [theme]);

  useEffect(() => {
    const onHash = () => {
      const id = window.location.hash.replace('#', '');
      setActiveToolId(TOOL_BY_ID.has(id) ? id : null);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const openTool = (id: string) => {
    setActiveToolId(id);
    window.location.hash = id;
    setRecent((prev) => {
      const next = [id, ...prev.filter((x) => x !== id)].slice(0, 8);
      writeLocal('velocity_recent', next);
      return next;
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const goHome = () => {
    setActiveToolId(null);
    window.location.hash = '';
  };

  const toggleFavorite = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const exists = favorites.includes(id);
    const next = exists ? favorites.filter((x) => x !== id) : [...favorites, id];
    setFavorites(next);
    writeLocal('velocity_favs', next);
    showToast(exists ? 'Removed from Quick Dock' : 'Pinned to Quick Dock');
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const count = importAllVelocityData(await file.text());
      setBackupMsg(`Restored ${count} local stores! Reloading...`);
      setTimeout(() => window.location.reload(), 800);
    } catch (err) {
      setBackupMsg(err instanceof Error ? err.message : 'Invalid backup JSON');
    }
  };

  const activeTool = activeToolId ? TOOL_BY_ID.get(activeToolId) || null : null;
  const ActiveToolkit = activeTool ? LAZY_TOOLKITS[activeTool.category] : null;
  const activeCat = activeTool ? CATEGORY_BY_ID.get(activeTool.category)! : null;

  const siblingTools = useMemo(() => {
    if (!activeTool) return [];
    return TOOLS_MANIFEST.filter((t) => t.category === activeTool.category);
  }, [activeTool]);

  return (
    <ToolHandoffProvider onOpenTool={openTool}>
    <div className="min-h-screen flex flex-col">
      <TopNavbar
        theme={theme}
        onSetTheme={(t) => {
          setTheme(t);
          showToast(`Theme: ${THEMES.find((x) => x.id === t)?.label}`, 'info');
        }}
        onGoHome={goHome}
        onOpenTool={openTool}
        onSelectCategoryOnHome={(cat) => {
          setSelectedCategory(cat);
          setActiveToolId(null);
          window.location.hash = '';
        }}
        onOpenBackup={() => setBackupOpen(true)}
      />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {activeTool && ActiveToolkit && activeCat ? (
          <div key={activeTool.id} className="space-y-5 animate-enter">
            {/* Breadcrumb & Quick Sibling Category Strip (Zero Sidebar Travelling!) */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <button
                    onClick={goHome}
                    style={{ backgroundColor: 'var(--bg-card)' }}
                    className="v-btn inline-flex items-center gap-1.5 px-3 py-1.5 font-bold"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Home
                  </button>
                  <ChevronRight style={{ color: 'var(--text-muted)' }} className="h-3.5 w-3.5" />
                  <button
                    onClick={() => {
                      setSelectedCategory(activeCat.id);
                      goHome();
                    }}
                    style={{ color: 'var(--text-muted)' }}
                    className="font-bold hover:underline"
                  >
                    {activeCat.label}
                  </button>
                  <ChevronRight style={{ color: 'var(--text-muted)' }} className="h-3.5 w-3.5" />
                  <span className="font-extrabold">{activeTool.name}</span>
                </div>

                <span
                  style={{ backgroundColor: 'var(--cat-productivity)', color: '#111' }}
                  className="rounded-full border border-[var(--border-strong)] px-2.5 py-0.5 font-mono text-[10px] font-bold"
                >
                  100% Local • Zero Uploads
                </span>
              </div>

              {/* Horizontal Sibling Tool Switcher (1-click switching inside the active category!) */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {siblingTools.map((sib) => {
                  const active = sib.id === activeTool.id;
                  return (
                    <button
                      key={sib.id}
                      onClick={() => openTool(sib.id)}
                      style={
                        active
                          ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--border-strong)' }
                          : { backgroundColor: 'var(--bg-card)' }
                      }
                      className="v-btn shrink-0 px-2.5 py-1 text-[11.5px] font-bold inline-flex items-center gap-1"
                    >
                      <span>{sib.name}</span>
                      {sib.comingSoon && (
                        <span className="rounded bg-amber-500/20 px-1 py-0.5 font-mono text-[8.5px] font-black uppercase text-amber-600 dark:text-amber-300">
                          Soon
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tool Header Card */}
            <div className="v-card flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
              <div className="flex items-center gap-3.5">
                {(() => {
                  const Icon = CATEGORY_ICON[activeTool.category];
                  return (
                    <div
                      style={CATEGORY_PASTEL[activeTool.category].style}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)]"
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                  );
                })()}
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="text-xl font-black tracking-tight">{activeTool.name}</h1>
                    {activeTool.comingSoon && (
                      <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-black uppercase text-amber-600 dark:text-amber-400">
                        Coming Soon
                      </span>
                    )}
                    <button
                      onClick={(e) => toggleFavorite(e, activeTool.id)}
                      title="Pin to Quick Dock"
                      style={{ backgroundColor: 'var(--bg-muted)' }}
                      className="v-btn p-1.5"
                    >
                      <Star className={`h-3.5 w-3.5 ${favorites.includes(activeTool.id) ? 'fill-amber-400 text-amber-500' : ''}`} />
                    </button>
                  </div>
                  <p style={{ color: 'var(--text-muted)' }} className="mt-0.5 text-xs">{activeTool.description}</p>
                </div>
              </div>

              {activeTool.nextTools && activeTool.nextTools.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span style={{ color: 'var(--text-muted)' }} className="font-mono text-[10px] font-bold uppercase tracking-wider mr-1">
                    Next:
                  </span>
                  {activeTool.nextTools.map((nid) => {
                    const next = TOOL_BY_ID.get(nid);
                    if (!next) return null;
                    return (
                      <button
                        key={nid}
                        onClick={() => openTool(nid)}
                        style={{ backgroundColor: 'var(--bg-muted)' }}
                        className="v-btn inline-flex items-center gap-1 px-2.5 py-1.5 font-bold"
                      >
                        {next.name} <ArrowRight className="h-3 w-3" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {activeTool.comingSoon && !previewComingSoon ? (
              <div className="v-card p-6 sm:p-8 text-center space-y-4">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-400">
                  <Clock className="h-6 w-6" />
                </div>
                <div className="space-y-1.5 max-w-lg mx-auto">
                  <h2 className="text-lg font-black">{activeTool.name} is Coming Soon</h2>
                  <p style={{ color: 'var(--text-muted)' }} className="text-xs leading-relaxed">
                    {activeTool.comingSoonNote ||
                      'This tool is queued in our section-by-section quality upgrade roadmap.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={goHome}
                    className="v-btn-accent inline-flex items-center gap-1.5 px-4 py-2 text-xs"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Browse Live Tools
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewComingSoon(true)}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold"
                  >
                    <Wrench className="h-3.5 w-3.5" /> Preview Early Prototype
                  </button>
                </div>
              </div>
            ) : (
              <Suspense
                fallback={
                  <div style={{ color: 'var(--text-muted)' }} className="flex items-center justify-center gap-2 py-20 text-xs font-bold">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading {activeTool.name}...
                  </div>
                }
              >
                <ActiveToolkit toolId={activeTool.id} />
              </Suspense>
            )}
          </div>
        ) : (
          <HomeWorkbench
            favorites={favorites}
            recent={recent}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            onOpenTool={openTool}
            onToggleFavorite={toggleFavorite}
          />
        )}
      </main>

      {/* Backup Modal */}
      {backupOpen && (
        <div
          onClick={() => setBackupOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
        >
          <div onClick={(e) => e.stopPropagation()} className="v-card w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black">100% Local Data & Backup</h3>
              <button onClick={() => setBackupOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            <p style={{ color: 'var(--text-muted)' }} className="text-xs">
              Every note, to-do, habit heatmap, invoice, inventory item, CRM contact & encrypted vault entry stays in your browser. Export or restore a JSON snapshot anytime.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <button
                onClick={() => {
                  downloadText(exportAllVelocityData(), `velocity-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
                  setBackupMsg('Backup JSON downloaded.');
                  showToast('Backup exported');
                }}
                className="v-btn-accent flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs"
              >
                <Download className="h-3.5 w-3.5" /> Export Backup
              </button>
              <label
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="v-btn flex-1 cursor-pointer inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold"
              >
                <Upload className="h-3.5 w-3.5" /> Restore JSON
                <input type="file" accept=".json,application/json" onChange={handleImport} className="hidden" />
              </label>
            </div>
            {backupMsg && <p className="text-xs font-bold text-emerald-500">{backupMsg}</p>}
          </div>
        </div>
      )}
    </div>
    </ToolHandoffProvider>
  );
}

export function App() {
  return (
    <ToastProvider>
      <VelocityShell />
    </ToastProvider>
  );
}

export default App;

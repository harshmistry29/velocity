import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Database,
  Download,
  FolderSync,
  HelpCircle,
  Lightbulb,
  Loader2,
  ShieldCheck,
  Star,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { HomeWorkbench } from './components/OverviewDirectory';
import { THEMES, TopNavbar, type VelocityTheme } from './components/TopNavbar';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { ToolHandoffProvider } from './context/ToolHandoffContext';
import { CATEGORY_BY_ID } from './data/categories';
import { CATEGORY_ICON, CATEGORY_PASTEL } from './data/categoryIcons';
import { getToolGuide } from './data/toolGuides';
import { LAZY_TOOLKITS, TOOL_BY_ID, TOOLS_MANIFEST } from './data/toolsRegistry';
import type { ToolCategoryId } from './types/tool';
import { downloadBlob, downloadText, formatBytes } from './utils/fileHelpers';
import {
  exportAllVelocityDataAsync,
  hydrateVaultMirror,
  importVaultBackupFile,
  readLocal,
  writeLocal,
} from './utils/storage';
import {
  getVaultHealth,
  requestPersistentStorage,
  saveVaultBlobToDiskFile,
  type VaultHealthReport,
} from './utils/vaultStorage';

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
  const [vaultHealth, setVaultHealth] = useState<VaultHealthReport | null>(null);
  const [favorites, setFavorites] = useState<string[]>(() => readLocal('velocity_favs', []));
  const [recent, setRecent] = useState<string[]>(() => readLocal('velocity_recent', []));
  const [previewComingSoon, setPreviewComingSoon] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [mobileSiblingsOpen, setMobileSiblingsOpen] = useState(false);
  const railRef = useRef<HTMLDivElement>(null);

  const scrollRailBy = (dx: number) => {
    if (railRef.current) railRef.current.scrollLeft += dx;
  };

  // Convert vertical wheel over horizontal rail into instant horizontal scroll across all themes
  useEffect(() => {
    const el = railRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [theme, activeToolId]);

  useEffect(() => {
    void hydrateVaultMirror();
  }, []);

  useEffect(() => {
    if (!backupOpen) return;
    let alive = true;
    void getVaultHealth().then((report) => {
      if (alive) setVaultHealth(report);
    });
    return () => { alive = false; };
  }, [backupOpen]);

  useEffect(() => {
    setPreviewComingSoon(false);
    setGuideOpen(false);
    setMobileSiblingsOpen(false);
    const activeEl = railRef.current?.querySelector('[data-active-sib="true"]');
    if (activeEl instanceof HTMLElement) {
      activeEl.scrollIntoView({ inline: 'center', block: 'nearest' });
    }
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
      const count = await importVaultBackupFile(file);
      setBackupMsg(`Restored ${count} vault stores! Reloading...`);
      setTimeout(() => window.location.reload(), 800);
    } catch (err) {
      setBackupMsg(err instanceof Error ? err.message : 'Invalid backup file');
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
    <ThemeProvider theme={theme}>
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
      />

      <main className="mx-auto w-full max-w-6xl flex-1 px-2.5 py-3 sm:px-6 sm:py-8">
        {activeTool && ActiveToolkit && activeCat ? (
          <div key={activeTool.id} className="space-y-3 sm:space-y-5 animate-enter">
            {/* Compact 1-Row Tool Bar on Mobile (< sm) so the actual tool workspace starts right at top! */}
            <div className="sm:hidden space-y-2">
              <div className="v-card flex items-center justify-between gap-2 px-2.5 py-2">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={goHome}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                    aria-label="Back to home"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h1 className="truncate text-sm font-black tracking-tight">{activeTool.name}</h1>
                      {activeTool.comingSoon && (
                        <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[8.5px] font-black uppercase text-amber-600 dark:text-amber-400">
                          Soon
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => toggleFavorite(e, activeTool.id)}
                    title="Pin to Quick Dock"
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn flex h-8 w-8 items-center justify-center rounded-lg"
                  >
                    <Star className={`h-3.5 w-3.5 ${favorites.includes(activeTool.id) ? 'fill-amber-400 text-amber-500' : ''}`} />
                  </button>
                  {theme === 'doodle' && (
                    <button
                      type="button"
                      onClick={() => setGuideOpen((v) => !v)}
                      style={
                        guideOpen
                          ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--border-strong)' }
                          : { backgroundColor: 'var(--bg-muted)', color: 'var(--text-main)' }
                      }
                      className="v-btn flex h-8 w-8 items-center justify-center rounded-lg"
                      aria-label="How to use"
                    >
                      <HelpCircle className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setMobileSiblingsOpen((v) => !v)}
                    style={
                      mobileSiblingsOpen
                        ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--border-strong)' }
                        : { backgroundColor: 'var(--bg-muted)' }
                    }
                    className="v-btn inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-bold"
                  >
                    <span>Switch</span>
                    <ChevronDown className={`h-3 w-3 transition-transform ${mobileSiblingsOpen ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              </div>

              {mobileSiblingsOpen && (
                <div className="v-card p-2.5 space-y-2 animate-enter">
                  <div className="flex items-center justify-between text-[10.5px] font-bold">
                    <span style={{ color: 'var(--text-muted)' }}>{activeCat.label} ({siblingTools.length})</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCategory(activeCat.id);
                        goHome();
                      }}
                      className="text-[var(--accent)] font-extrabold"
                    >
                      View Category →
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 max-h-56 overflow-y-auto">
                    {siblingTools.map((sib) => {
                      const active = sib.id === activeTool.id;
                      return (
                        <button
                          key={sib.id}
                          type="button"
                          onClick={() => openTool(sib.id)}
                          style={
                            active
                              ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--border-strong)' }
                              : { backgroundColor: 'var(--bg-muted)' }
                          }
                          className="v-btn truncate px-2.5 py-2 text-left text-[11px] font-bold"
                        >
                          {sib.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Desktop Breadcrumb & Quick Sibling Category Strip */}
            <div className="hidden sm:block space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  <button
                    onClick={goHome}
                    style={{ backgroundColor: 'var(--bg-card)' }}
                    className="v-btn shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 font-bold"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Home
                  </button>
                  <ChevronRight style={{ color: 'var(--text-muted)' }} className="h-3.5 w-3.5 shrink-0" />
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
                  <ChevronRight style={{ color: 'var(--text-muted)' }} className="h-3.5 w-3.5 shrink-0" />
                  <span className="font-extrabold truncate">{activeTool.name}</span>
                </div>

                <span
                  style={{ backgroundColor: 'var(--cat-productivity)', color: 'var(--cat-fg)' }}
                  className="shrink-0 rounded-full border border-[var(--border-strong)] px-2.5 py-0.5 font-mono text-[10px] font-bold"
                >
                  {activeTool.category === 'downloads' ? 'Local yt-dlp / FFmpeg Planned' : '100% Local • Zero Uploads'}
                </span>
              </div>

              {/* Horizontal Sibling Tool Switcher: Fast zero-scrollbar rail across all themes */}
              {theme === 'doodle' ? (
                <div className="relative flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => scrollRailBy(-240)}
                    aria-label="Scroll tools left"
                    style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)', borderColor: 'var(--border-strong)' }}
                    className="v-btn hidden sm:flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>

                  <div className="relative flex-1 min-w-0">
                    <div
                      ref={railRef}
                      className="vel-rail-hide-scroll flex items-center gap-2 overflow-x-auto py-0.5 px-0.5"
                    >
                      {siblingTools.map((sib) => {
                        const active = sib.id === activeTool.id;
                        return (
                          <button
                            key={sib.id}
                            data-active-sib={active ? 'true' : undefined}
                            onClick={() => openTool(sib.id)}
                            style={
                              active
                                ? {
                                    backgroundColor: 'var(--accent)',
                                    color: 'var(--accent-fg)',
                                    borderColor: 'var(--border-strong)',
                                    boxShadow: '2px 2px 0px #18181b',
                                  }
                                : {
                                    backgroundColor: 'var(--bg-card)',
                                    color: 'var(--text-main)',
                                    borderColor: 'var(--border-strong)',
                                    boxShadow: '2px 2px 0px #18181b',
                                  }
                            }
                            className={`shrink-0 rounded-xl border-[1.5px] px-3 py-1.5 text-[11.5px] font-extrabold inline-flex items-center gap-1.5 transition-colors duration-100 ${
                              active ? '' : 'hover:bg-[var(--bg-muted)]'
                            }`}
                          >
                            {active && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
                            <span>{sib.name}</span>
                            {sib.comingSoon && (
                              <span
                                style={{
                                  backgroundColor: active ? 'rgba(255,255,255,0.2)' : 'rgba(245, 158, 11, 0.16)',
                                  color: active ? '#ffffff' : '#b45309',
                                }}
                                className="rounded px-1 py-0.5 font-mono text-[8.5px] font-black uppercase"
                              >
                                Soon
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => scrollRailBy(240)}
                    aria-label="Scroll tools right"
                    style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-main)', borderColor: 'var(--border-strong)' }}
                    className="v-btn hidden sm:flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <div
                  ref={railRef}
                  className="vel-rail-hide-scroll flex items-center gap-1.5 overflow-x-auto pb-0.5"
                >
                  {siblingTools.map((sib) => {
                    const active = sib.id === activeTool.id;
                    return (
                      <button
                        key={sib.id}
                        data-active-sib={active ? 'true' : undefined}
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
              )}
            </div>

            {/* Tool Header Card (Desktop+ only — mobile uses ultra-clean 1-row bar above) */}
            <div className="hidden sm:flex v-card flex-wrap items-center justify-between gap-4 p-5">
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                {(() => {
                  const Icon = CATEGORY_ICON[activeTool.category];
                  return (
                    <div
                      style={CATEGORY_PASTEL[activeTool.category].style}
                      className="flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)]"
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                  );
                })()}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <h1 className="text-lg sm:text-xl font-black tracking-tight leading-tight">{activeTool.name}</h1>
                    {activeTool.comingSoon && (
                      <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-black uppercase text-amber-600 dark:text-amber-400">
                        Soon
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
                    {theme === 'doodle' && (
                      <button
                        type="button"
                        onClick={() => setGuideOpen((v) => !v)}
                        style={
                          guideOpen
                            ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--border-strong)' }
                            : { backgroundColor: 'var(--bg-muted)', color: 'var(--text-main)' }
                        }
                        className="v-btn inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-extrabold"
                      >
                        <HelpCircle className="h-3.5 w-3.5" />
                        <span>How to use</span>
                      </button>
                    )}
                  </div>
                  <p style={{ color: 'var(--text-muted)' }} className="mt-1 text-xs leading-snug">{activeTool.description}</p>
                </div>
              </div>

              {activeTool.nextTools && activeTool.nextTools.length > 0 && (
                <div className="vel-rail-hide-scroll flex items-center gap-1.5 overflow-x-auto flex-nowrap sm:flex-wrap pb-0.5 text-[11px]">
                  <span style={{ color: 'var(--text-muted)' }} className="shrink-0 font-mono text-[10px] font-bold uppercase tracking-wider mr-0.5">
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
                        className="v-btn shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 font-bold"
                      >
                        {next.name} <ArrowRight className="h-3 w-3" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Doodle Exclusive Beginner 3-Step Guide Drawer */}
            {theme === 'doodle' && guideOpen && (() => {
              const guide = getToolGuide(activeTool);
              return (
                <div
                  style={{
                    backgroundColor: `color-mix(in srgb, var(--cat-${activeTool.category}) 12%, var(--bg-card))`,
                    borderColor: 'var(--border-strong)',
                  }}
                  className="v-card p-4 space-y-3 animate-enter"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 font-black">
                      <HelpCircle className="h-4 w-4 text-[var(--accent)]" />
                      Quick 3-Step Guide — {activeTool.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setGuideOpen(false)}
                      className="rounded-lg p-1 hover:bg-black/5"
                      aria-label="Close guide"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-3 text-xs">
                    {guide.steps.map((step, idx) => (
                      <div
                        key={idx}
                        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)' }}
                        className="flex items-start gap-2.5 rounded-xl border p-3"
                      >
                        <span
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md font-mono text-[10px] font-black"
                        >
                          {idx + 1}
                        </span>
                        <span className="font-semibold leading-snug">{step}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                    <Lightbulb className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    <span>Tip: {guide.tip}</span>
                  </div>
                </div>
              );
            })()}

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

      {/* Quiet minimal bottom bar so Backup / Changelog stay reachable with zero Navbar clutter */}
      <footer style={{ borderColor: 'var(--border-app)', color: 'var(--text-muted)' }} className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 border-t px-4 py-4 text-[11px] sm:px-6">
        <span>Velocity Studio • 100% Local</span>
        <div className="flex items-center gap-3 font-semibold">
          <button type="button" onClick={() => setBackupOpen(true)} className="hover:underline">
            Local Vault &amp; Backup
          </button>
          <a href="./changelog.html" target="_blank" rel="noopener noreferrer" className="hover:underline">
            Changelog ↗
          </a>
        </div>
      </footer>

      {/* Backup Modal */}
      {backupOpen && (
        <div
          onClick={() => setBackupOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
        >
          <div onClick={(e) => e.stopPropagation()} className="v-card w-full max-w-lg p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-black">
                <Database className="h-4 w-4 text-[var(--accent)]" /> Local Vault & Backup
              </h3>
              <button onClick={() => setBackupOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            <p style={{ color: 'var(--text-muted)' }} className="text-xs">
              Hot preferences live in localStorage while notes, logs & multi-year shards mirror to compressed IndexedDB Vault. Export gzip snapshots or save directly to a local/OneDrive folder.
            </p>

            {vaultHealth && (
              <div style={{ backgroundColor: 'var(--bg-muted)' }} className="rounded-xl border border-[var(--border-app)] p-3 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">Vault Footprint</span>
                  <span className="font-mono font-bold text-emerald-500">
                    {formatBytes(vaultHealth.vaultStoredBytes || vaultHealth.localStorageBytes)}
                    {vaultHealth.savingsPercent > 0 ? ` (${vaultHealth.savingsPercent}% gzipped)` : ''}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-[11px]">
                  <div className="rounded-lg border border-[var(--border-app)] bg-[var(--bg-card)] px-2.5 py-1.5">
                    <div style={{ color: 'var(--text-muted)' }}>Hot Local</div>
                    <div className="font-mono font-bold">{formatBytes(vaultHealth.localStorageBytes)}</div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-app)] bg-[var(--bg-card)] px-2.5 py-1.5">
                    <div style={{ color: 'var(--text-muted)' }}>IDB Shards</div>
                    <div className="font-mono font-bold">{vaultHealth.recordCount} keys</div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-app)] bg-[var(--bg-card)] px-2.5 py-1.5">
                    <div style={{ color: 'var(--text-muted)' }}>Browser Quota</div>
                    <div className="font-mono font-bold">
                      {vaultHealth.browserQuotaBytes ? formatBytes(vaultHealth.browserQuotaBytes, 1) : 'N/A'}
                    </div>
                  </div>
                </div>

                {vaultHealth.breakdown.length > 0 && (
                  <div className="space-y-1 pt-1">
                    <div style={{ color: 'var(--text-muted)' }} className="text-[10px] font-bold uppercase tracking-wider">Largest Stores</div>
                    {vaultHealth.breakdown.slice(0, 4).map((b) => (
                      <div key={b.key} className="flex items-center justify-between text-[11px]">
                        <span className="truncate font-mono">{b.key}</span>
                        <span className="font-mono opacity-80">
                          {formatBytes(b.storedBytes)}{b.compressed ? ` (raw ${formatBytes(b.rawBytes)})` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {vaultHealth.supportedPersistApi && (
                  <div className="flex items-center justify-between pt-1 border-t border-[var(--border-app)]">
                    <span className="flex items-center gap-1.5 text-[11px]">
                      <ShieldCheck className={`h-3.5 w-3.5 ${vaultHealth.persisted ? 'text-emerald-500' : 'text-amber-500'}`} />
                      {vaultHealth.persisted ? 'Protected from browser auto-eviction' : 'Browser eviction lock not enabled'}
                    </span>
                    {!vaultHealth.persisted && (
                      <button
                        onClick={async () => {
                          const ok = await requestPersistentStorage();
                          const next = await getVaultHealth();
                          setVaultHealth(next);
                          showToast(ok ? 'Persistent storage lock enabled!' : 'Browser declined persistent lock', ok ? 'success' : 'info');
                        }}
                        className="rounded-lg border border-[var(--border-strong)] px-2 py-0.5 text-[11px] font-bold hover:border-[var(--accent)]"
                      >
                        Protect
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                onClick={async () => {
                  const snap = await exportAllVelocityDataAsync();
                  const dateTag = new Date().toISOString().slice(0, 10);
                  downloadBlob(snap.compressedBlob, `velocity-vault-${dateTag}.${snap.ext}`);
                  setBackupMsg(`Exported ${formatBytes(snap.compressedBytes)} compressed (${formatBytes(snap.rawBytes)} raw).`);
                  showToast('Compressed vault exported');
                }}
                className="v-btn-accent inline-flex items-center justify-center gap-1.5 px-3 py-2.5 sm:py-2 text-xs"
              >
                <Download className="h-3.5 w-3.5" /> Export .velvault.gz
              </button>
              <button
                onClick={async () => {
                  const snap = await exportAllVelocityDataAsync();
                  const dateTag = new Date().toISOString().slice(0, 10);
                  const res = await saveVaultBlobToDiskFile(snap.compressedBlob, `velocity-vault-${dateTag}.${snap.ext}`);
                  if (res === 'saved') {
                    setBackupMsg('Saved compressed vault directly to disk folder.');
                    showToast('Synced to disk');
                  } else if (res === 'unsupported') {
                    downloadText(snap.jsonString, `velocity-backup-${dateTag}.json`, 'application/json');
                    setBackupMsg('Direct picker unavailable here — exported readable .json instead.');
                  }
                }}
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="v-btn inline-flex items-center justify-center gap-1.5 px-3 py-2.5 sm:py-2 text-xs font-bold"
              >
                <FolderSync className="h-3.5 w-3.5" /> {vaultHealth?.supportedDiskPicker ? 'Save to Disk / OneDrive' : 'Export Readable .json'}
              </button>
              <label
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="v-btn sm:col-span-2 cursor-pointer inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 text-xs font-bold"
              >
                <Upload className="h-3.5 w-3.5" /> Restore .velvault.gz or .json
                <input type="file" accept=".gz,.velvault.gz,.json,application/gzip,application/json" onChange={handleImport} className="hidden" />
              </label>
            </div>
            {backupMsg && <p className="text-xs font-bold text-emerald-500">{backupMsg}</p>}
          </div>
        </div>
      )}
    </div>
    </ToolHandoffProvider>
    </ThemeProvider>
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

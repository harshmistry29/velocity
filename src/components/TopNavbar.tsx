import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, LayoutGrid, Search, X } from 'lucide-react';
import { TOOL_CATEGORIES } from '../data/categories';
import { CATEGORY_ICON, CATEGORY_PASTEL } from '../data/categoryIcons';
import { TOOLS_MANIFEST } from '../data/toolsRegistry';
import type { ToolCategoryId } from '../types/tool';
import { VelocityLogo } from './VelocityLogo';

export type VelocityTheme = 'paper' | 'midnight' | 'doodle';

export const THEMES: { id: VelocityTheme; label: string; dot: string }[] = [
  { id: 'paper', label: 'Paper', dot: '#2563eb' },
  { id: 'midnight', label: 'Midnight', dot: '#18181b' },
  { id: 'doodle', label: 'Doodle', dot: '#4f46e5' },
];

interface TopNavbarProps {
  theme: VelocityTheme;
  onSetTheme: (t: VelocityTheme) => void;
  onGoHome: () => void;
  onOpenTool: (id: string) => void;
  onSelectCategoryOnHome: (cat: ToolCategoryId) => void;
}

export const TopNavbar: React.FC<TopNavbarProps> = ({
  theme,
  onSetTheme,
  onGoHome,
  onOpenTool,
  onSelectCategoryOnHome,
}) => {
  const [megaOpen, setMegaOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const mobileSearchRef = useRef<HTMLInputElement>(null);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (window.innerWidth < 640) {
          setMobileSearchOpen(true);
          requestAnimationFrame(() => mobileSearchRef.current?.focus());
        } else {
          searchRef.current?.focus();
        }
        setSearchOpen(true);
        setMegaOpen(false);
      } else if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        if (window.innerWidth < 640) {
          setMobileSearchOpen(true);
          requestAnimationFrame(() => mobileSearchRef.current?.focus());
        } else {
          searchRef.current?.focus();
        }
        setSearchOpen(true);
        setMegaOpen(false);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setMobileSearchOpen(false);
        setMegaOpen(false);
        searchRef.current?.blur();
        mobileSearchRef.current?.blur();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setMegaOpen(false);
        setSearchOpen(false);
        setMobileSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return TOOLS_MANIFEST.filter((t) => t.popular && !t.comingSoon).slice(0, 8);
    return TOOLS_MANIFEST.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.keywords.some((k) => k.toLowerCase().includes(q))
    )
      .sort((a, b) => Number(Boolean(a.comingSoon)) - Number(Boolean(b.comingSoon)))
      .slice(0, 10);
  }, [query]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [query]);

  const handleSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!matches.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((i) => (i + 1) % matches.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) => (i - 1 + matches.length) % matches.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = matches[highlightIdx];
      if (chosen) {
        onOpenTool(chosen.id);
        setSearchOpen(false);
        setMobileSearchOpen(false);
        setQuery('');
        searchRef.current?.blur();
        mobileSearchRef.current?.blur();
      }
    }
  };

  return (
    <header
      ref={navRef}
      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)' }}
      className="sticky top-0 z-40 border-b backdrop-blur-md"
    >
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 sm:gap-3 px-3 sm:px-6">
        {/* Left: Brand + Browse Mega-Menu */}
        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
          <button
            onClick={() => { onGoHome(); setMegaOpen(false); setMobileSearchOpen(false); }}
            className="text-left transition-transform hover:scale-[1.01]"
          >
            <VelocityLogo />
          </button>

          <button
            onClick={() => { setMegaOpen((v) => !v); setSearchOpen(false); }}
            style={
              megaOpen
                ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }
                : { backgroundColor: 'var(--bg-muted)', color: 'var(--text-main)' }
            }
            className="v-btn hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold"
          >
            <span>All Categories</span>
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${megaOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>

        {/* Center (Desktop+): Instant Keyboard Search */}
        <div className="relative hidden sm:block flex-1 max-w-md">
          <div className="relative flex items-center">
            <Search style={{ color: 'var(--text-muted)' }} className="pointer-events-none absolute left-3 h-3.5 w-3.5" />
            <input
              ref={searchRef}
              value={query}
              onFocus={() => { setSearchOpen(true); setMegaOpen(false); }}
              onChange={(e) => { setQuery(e.target.value); setSearchOpen(true); }}
              onKeyDown={handleSearchKey}
              placeholder="Jump to any tool (merge, editor, qr, emi)..."
              style={{
                backgroundColor: 'var(--bg-muted)',
                borderColor: 'var(--border-app)',
                color: 'var(--text-main)',
              }}
              className="w-full rounded-xl border py-1.5 pl-8 pr-14 text-xs font-semibold outline-none focus:border-[var(--accent)]"
            />
            {query ? (
              <button
                onClick={() => { setQuery(''); searchRef.current?.focus(); }}
                style={{ color: 'var(--text-muted)' }}
                className="absolute right-2.5 p-0.5"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <kbd
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)', color: 'var(--text-muted)' }}
                className="pointer-events-none absolute right-2 rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold hidden sm:inline"
              >
                Ctrl K
              </kbd>
            )}
          </div>

          {searchOpen && (
            <div
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-strong)',
                boxShadow: 'var(--shadow-md)',
              }}
              className="v-card absolute left-0 right-0 top-11 z-50 overflow-hidden p-1.5 animate-enter"
            >
              <div style={{ color: 'var(--text-muted)' }} className="px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider">
                {query ? `Matches (${matches.length})` : 'Popular Shortcuts — ↑↓ & Enter'}
              </div>
              {matches.length === 0 ? (
                <div style={{ color: 'var(--text-muted)' }} className="px-3 py-4 text-center text-xs">
                  No tools found for "{query}"
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto space-y-0.5">
                  {matches.map((tool, i) => {
                    const Icon = CATEGORY_ICON[tool.category];
                    const active = i === highlightIdx;
                    return (
                      <button
                        key={tool.id}
                        onMouseEnter={() => setHighlightIdx(i)}
                        onClick={() => {
                          onOpenTool(tool.id);
                          setSearchOpen(false);
                          setQuery('');
                        }}
                        style={active ? { backgroundColor: 'var(--bg-muted)' } : undefined}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition"
                      >
                        <span
                          style={CATEGORY_PASTEL[tool.category].style}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[var(--border-strong)]"
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-extrabold">{tool.name}</span>
                            {tool.comingSoon && (
                              <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9px] font-black uppercase text-amber-600 dark:text-amber-400">
                                Soon
                              </span>
                            )}
                          </div>
                          <div style={{ color: 'var(--text-muted)' }} className="truncate text-[10.5px]">{tool.description}</div>
                        </div>
                        {active && <span className="font-mono text-[10px] font-bold opacity-60">↵</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right (Mobile < sm): Search, Theme Cycle & Browse Drawer */}
        <div className="flex sm:hidden items-center gap-1.5 shrink-0">
          <button
            type="button"
            aria-label="Search tools"
            onClick={() => {
              const next = !mobileSearchOpen;
              setMobileSearchOpen(next);
              setSearchOpen(next);
              setMegaOpen(false);
              if (next) requestAnimationFrame(() => mobileSearchRef.current?.focus());
            }}
            style={
              mobileSearchOpen
                ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--border-strong)' }
                : { backgroundColor: 'var(--bg-muted)', color: 'var(--text-main)' }
            }
            className="v-btn flex h-9 w-9 items-center justify-center rounded-xl"
          >
            {mobileSearchOpen ? <X className="h-4 w-4" /> : <Search className="h-4 w-4" />}
          </button>

          <button
            type="button"
            aria-label="Switch theme"
            onClick={() => {
              const idx = THEMES.findIndex((t) => t.id === theme);
              onSetTheme(THEMES[(idx + 1) % THEMES.length].id);
            }}
            style={{ backgroundColor: 'var(--bg-muted)', color: 'var(--text-main)' }}
            className="v-btn inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-bold"
          >
            <span
              className="h-2.5 w-2.5 rounded-full border border-[var(--border-strong)]"
              style={{ backgroundColor: THEMES.find((t) => t.id === theme)?.dot }}
            />
            <span>{THEMES.find((t) => t.id === theme)?.label}</span>
          </button>

          <button
            type="button"
            aria-label="Browse all categories"
            onClick={() => {
              setMegaOpen((v) => !v);
              setMobileSearchOpen(false);
              setSearchOpen(false);
            }}
            style={
              megaOpen
                ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--border-strong)' }
                : { backgroundColor: 'var(--bg-muted)', color: 'var(--text-main)' }
            }
            className="v-btn inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-extrabold"
          >
            {megaOpen ? <X className="h-4 w-4" /> : <LayoutGrid className="h-3.5 w-3.5" />}
            <span>Browse</span>
          </button>
        </div>

        {/* Right (Desktop+): Clean Theme Switcher */}
        <div
          style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
          className="hidden sm:flex items-center gap-0.5 rounded-xl border p-1 shrink-0"
        >
          {THEMES.map((t) => {
            const active = theme === t.id;
            return (
              <button
                key={t.id}
                onClick={() => onSetTheme(t.id)}
                style={
                  active
                    ? { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)', boxShadow: 'var(--shadow-sm)' }
                    : undefined
                }
                className={`inline-flex items-center gap-1.5 rounded-lg border border-transparent px-2.5 py-1 text-[11px] font-bold transition ${
                  active ? '' : 'opacity-65 hover:opacity-100'
                }`}
              >
                <span className="h-2 w-2 rounded-full border border-[var(--border-strong)]" style={{ backgroundColor: t.dot }} />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Mobile Expandable Search Panel */}
      {mobileSearchOpen && (
        <div
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)' }}
          className="sm:hidden border-t px-3 py-2.5 space-y-2 animate-enter"
        >
          <div className="relative flex items-center">
            <Search style={{ color: 'var(--text-muted)' }} className="pointer-events-none absolute left-3 h-4 w-4" />
            <input
              ref={mobileSearchRef}
              value={query}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => { setQuery(e.target.value); setSearchOpen(true); }}
              onKeyDown={handleSearchKey}
              placeholder="Search 100 tools (merge, organize, compress...)"
              style={{
                backgroundColor: 'var(--bg-muted)',
                borderColor: 'var(--border-app)',
                color: 'var(--text-main)',
              }}
              className="w-full rounded-xl border py-2 pl-9 pr-9 text-sm font-semibold outline-none focus:border-[var(--accent)]"
            />
            {query && (
              <button
                type="button"
                onClick={() => { setQuery(''); mobileSearchRef.current?.focus(); }}
                style={{ color: 'var(--text-muted)' }}
                className="absolute right-2.5 p-1"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="max-h-[55dvh] overflow-y-auto space-y-1">
            {matches.length === 0 ? (
              <div style={{ color: 'var(--text-muted)' }} className="py-4 text-center text-xs">
                No tools found for "{query}"
              </div>
            ) : (
              matches.map((tool) => {
                const Icon = CATEGORY_ICON[tool.category];
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => {
                      onOpenTool(tool.id);
                      setSearchOpen(false);
                      setMobileSearchOpen(false);
                      setQuery('');
                    }}
                    style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
                    className="flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left"
                  >
                    <span
                      style={CATEGORY_PASTEL[tool.category].style}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-strong)]"
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-extrabold">{tool.name}</span>
                        {tool.comingSoon && (
                          <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9px] font-black uppercase text-amber-600 dark:text-amber-400">
                            Soon
                          </span>
                        )}
                      </div>
                      <div style={{ color: 'var(--text-muted)' }} className="truncate text-[11px]">{tool.description}</div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Clean 3×3 Category Mega-Popover / Mobile Scrollable Drawer */}
      {megaOpen && (
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-app)',
            boxShadow: 'var(--shadow-md)',
          }}
          className="border-t animate-enter max-h-[calc(100dvh-3.75rem)] overflow-y-auto"
        >
          <div className="mx-auto max-w-6xl px-3 py-4 sm:px-6 sm:py-5 space-y-4">
            {/* Explicit 3-Theme Bar on Mobile Drawer */}
            <div
              style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
              className="grid sm:hidden grid-cols-3 gap-1.5 rounded-xl border p-1.5"
            >
              {THEMES.map((t) => {
                const active = theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onSetTheme(t.id)}
                    style={
                      active
                        ? { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)', boxShadow: 'var(--shadow-sm)' }
                        : undefined
                    }
                    className={`flex items-center justify-center gap-1.5 rounded-lg border border-transparent py-2 text-xs font-bold ${
                      active ? '' : 'opacity-70'
                    }`}
                  >
                    <span className="h-2.5 w-2.5 rounded-full border border-[var(--border-strong)]" style={{ backgroundColor: t.dot }} />
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div className="grid gap-3 sm:gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {TOOL_CATEGORIES.map((cat) => {
                const tools = TOOLS_MANIFEST.filter((t) => t.category === cat.id);
                const Icon = CATEGORY_ICON[cat.id];
                return (
                  <div
                    key={cat.id}
                    style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
                    className="rounded-xl border p-3"
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <button
                        onClick={() => {
                          onSelectCategoryOnHome(cat.id);
                          setMegaOpen(false);
                        }}
                        className="flex items-center gap-2 text-xs font-extrabold hover:underline"
                      >
                        <span
                          style={CATEGORY_PASTEL[cat.id].style}
                          className="flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-strong)]"
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        {cat.label}
                      </button>
                      <span style={{ color: 'var(--text-muted)' }} className="font-mono text-[10px] font-bold">
                        {tools.length}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {tools.slice(0, 4).map((t) => (
                        <button
                          key={t.id}
                          onClick={() => {
                            onOpenTool(t.id);
                            setMegaOpen(false);
                          }}
                          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)' }}
                          className="rounded-md border px-2 py-1 text-[11px] font-semibold hover:border-[var(--accent)] transition"
                        >
                          {t.name}
                        </button>
                      ))}
                      {tools.length > 4 && (
                        <button
                          onClick={() => {
                            onSelectCategoryOnHome(cat.id);
                            setMegaOpen(false);
                          }}
                          style={{ color: 'var(--accent)' }}
                          className="px-1.5 py-1 text-[11px] font-extrabold hover:underline"
                        >
                          +{tools.length - 4} more →
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </header>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Database,
  Dices,
  History,
  Search,
  X,
} from 'lucide-react';
import { TOOL_CATEGORIES } from '../data/categories';
import { CATEGORY_ICON, CATEGORY_PASTEL } from '../data/categoryIcons';
import { TOOLS_MANIFEST } from '../data/toolsRegistry';
import type { ToolCategoryId } from '../types/tool';
import { VelocityLogo } from './VelocityLogo';

export type VelocityTheme = 'paper' | 'midnight' | 'doodle';

export const THEMES: { id: VelocityTheme; label: string; dot: string }[] = [
  { id: 'paper', label: 'Paper', dot: '#2563eb' },
  { id: 'midnight', label: 'Midnight', dot: '#facc15' },
  { id: 'doodle', label: 'Doodle', dot: '#ffd33d' },
];

interface TopNavbarProps {
  theme: VelocityTheme;
  onSetTheme: (t: VelocityTheme) => void;
  onGoHome: () => void;
  onOpenTool: (id: string) => void;
  onSelectCategoryOnHome: (cat: ToolCategoryId) => void;
  onOpenBackup: () => void;
}

export const TopNavbar: React.FC<TopNavbarProps> = ({
  theme,
  onSetTheme,
  onGoHome,
  onOpenTool,
  onSelectCategoryOnHome,
  onOpenBackup,
}) => {
  const [megaOpen, setMegaOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
        setSearchOpen(true);
        setMegaOpen(false);
      } else if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        searchRef.current?.focus();
        setSearchOpen(true);
        setMegaOpen(false);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setMegaOpen(false);
        searchRef.current?.blur();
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
        setQuery('');
        searchRef.current?.blur();
      }
    }
  };

  const openRandom = () => {
    const active = TOOLS_MANIFEST.filter((t) => !t.comingSoon);
    const pool = active.length > 0 ? active : TOOLS_MANIFEST;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick) onOpenTool(pick.id);
  };

  return (
    <header
      ref={navRef}
      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)' }}
      className="sticky top-0 z-40 border-b backdrop-blur-md"
    >
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        {/* Left: Brand + Browse Mega-Menu */}
        <div className="flex items-center gap-3 shrink-0">
          <button onClick={() => { onGoHome(); setMegaOpen(false); }} className="text-left transition-transform hover:scale-[1.01]">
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

        {/* Center: Instant Keyboard Search (Zero Travelling!) */}
        <div className="relative flex-1 max-w-md">
          <div className="relative flex items-center">
            <Search style={{ color: 'var(--text-muted)' }} className="pointer-events-none absolute left-3 h-3.5 w-3.5" />
            <input
              ref={searchRef}
              value={query}
              onFocus={() => { setSearchOpen(true); setMegaOpen(false); }}
              onChange={(e) => { setQuery(e.target.value); setSearchOpen(true); }}
              onKeyDown={handleSearchKey}
              placeholder="Jump to any tool (e.g. merge pdf, scoopy, qr, emi)..."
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

          {/* Instant Search Results Dropdown */}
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

        {/* Right: Theme Switcher + Random + Backup */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div
            style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
            className="hidden lg:flex items-center gap-1 rounded-xl border p-1"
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
                  className={`inline-flex items-center gap-1 rounded-lg border border-transparent px-2 py-1 text-[11px] font-bold transition ${
                    active ? '' : 'opacity-65 hover:opacity-100'
                  }`}
                >
                  <span className="h-2 w-2 rounded-full border border-black/30" style={{ backgroundColor: t.dot }} />
                  {t.label}
                </button>
              );
            })}
          </div>

          <button
            onClick={openRandom}
            title="Surprise Tool"
            style={{ backgroundColor: 'var(--bg-muted)' }}
            className="v-btn hidden sm:flex h-8 w-8 items-center justify-center"
          >
            <Dices className="h-3.5 w-3.5" />
          </button>

          <a
            href="./changelog.html"
            target="_blank"
            rel="noopener noreferrer"
            title="View Changelog"
            style={{ backgroundColor: 'var(--bg-muted)' }}
            className="v-btn hidden sm:flex h-8 w-8 items-center justify-center"
          >
            <History className="h-3.5 w-3.5" />
          </a>

          <button
            onClick={onOpenBackup}
            title="Local Backup & Restore"
            style={{ backgroundColor: 'var(--bg-muted)' }}
            className="v-btn flex h-8 w-8 items-center justify-center"
          >
            <Database className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Clean 3×3 Category Mega-Popover (No Scrolling, All 9 Categories at a Glance!) */}
      {megaOpen && (
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-app)',
            boxShadow: 'var(--shadow-md)',
          }}
          className="border-t animate-enter"
        >
          <div className="mx-auto max-w-6xl px-4 py-5 sm:px-6">
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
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

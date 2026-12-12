import React, { useMemo, useRef, useState } from 'react';
import { marked } from 'marked';
import {
  ArrowRight,
  Bold,
  CheckCircle2,
  Code,
  Columns2,
  Download,
  Eye,
  FileCode2,
  FileText,
  Heading1,
  Heading2,
  Italic,
  Layers,
  List,
  ListOrdered,
  Loader2,
  Lock,
  Merge,
  Minimize2,
  Minus,
  PenLine,
  Quote,
  Scissors,
  Sparkles,
  Stamp,
  Table as TableIcon,
  Upload,
} from 'lucide-react';
import { PrimaryButton } from '../../components/UiPrimitives';
import { useToast } from '../../context/ToastContext';
import { useReceiveHandoffFile, useToolHandoff } from '../../context/ToolHandoffContext';
import { downloadBlob, downloadText, formatBytes, stripExtension } from '../../utils/fileHelpers';
import { pdfBytesToBlob } from '../../utils/pdfClient';
import { buildExactVisualPdfFromDom, buildRichPdfFromHtml } from './richPdfBuilder';

type DocThemeId = 'paper' | 'cobalt' | 'editorial' | 'emerald';
type ViewLayout = 'split' | 'editor' | 'preview';
type ExportEngine = 'vector' | 'styled-visual';

interface ThemeStyleDef {
  id: DocThemeId;
  label: string;
  accent: string;
  headingColor: string;
  bodyColor: string;
  quoteBg: string;
  quoteBorder: string;
  tableHeaderBg: string;
  codeBg: string;
  fontCss: string;
}

const DOC_THEMES: Record<DocThemeId, ThemeStyleDef> = {
  paper: {
    id: 'paper',
    label: 'Clean Paper',
    accent: '#2563eb',
    headingColor: '#0f172a',
    bodyColor: '#1e293b',
    quoteBg: '#f8fafc',
    quoteBorder: '#94a3b8',
    tableHeaderBg: '#f1f5f9',
    codeBg: '#f1f5f9',
    fontCss: '"Inter", "Segoe UI", Arial, sans-serif',
  },
  cobalt: {
    id: 'cobalt',
    label: 'Modern Cobalt',
    accent: '#1d4ed8',
    headingColor: '#1e3a8a',
    bodyColor: '#1e293b',
    quoteBg: '#eff6ff',
    quoteBorder: '#3b82f6',
    tableHeaderBg: '#dbeafe',
    codeBg: '#eff6ff',
    fontCss: '"Segoe UI", "Inter", system-ui, sans-serif',
  },
  editorial: {
    id: 'editorial',
    label: 'Editorial Serif',
    accent: '#9f1239',
    headingColor: '#1c1917',
    bodyColor: '#292524',
    quoteBg: '#fef2f2',
    quoteBorder: '#e11d48',
    tableHeaderBg: '#f5f5f4',
    codeBg: '#f5f5f4',
    fontCss: 'Georgia, "Times New Roman", serif',
  },
  emerald: {
    id: 'emerald',
    label: 'Emerald Docs',
    accent: '#047857',
    headingColor: '#064e3b',
    bodyColor: '#1f2937',
    quoteBg: '#ecfdf5',
    quoteBorder: '#10b981',
    tableHeaderBg: '#d1fae5',
    codeBg: '#ecfdf5',
    fontCss: '"Inter", "Segoe UI", Arial, sans-serif',
  },
};

const TEMPLATES: { id: string; label: string; title: string; md: string }[] = [
  {
    id: 'spec',
    label: 'Project Spec',
    title: 'Product Engineering Spec',
    md: `# Product Launch Specification\n\n> **Status:** Approved Draft • **Owner:** Product Team • **Target:** Q4 Release\n\n## 1. Executive Summary\n\nThis document outlines the architecture, user workflow, and performance goals for our next local-first release.\n\n## 2. Core Requirements\n\n- **Zero-upload privacy:** All file parsing runs inside the browser sandbox\n- **Responsive UI:** Chunked worker yields keep progress smooth on large files\n- **Clean Exports:** Preserves typography, \`inline code\`, lists, and structured tables\n\n## 3. Delivery Milestones\n\n| Milestone | Owner | Target Date | Status |\n| --- | --- | --- | --- |\n| Architecture Review | Core Team | Week 1 | Complete |\n| UI Studio Build | Frontend | Week 2 | In Progress |\n| QA & Launch | All Hands | Week 3 | Scheduled |\n\n---\n\n## 4. Technical Notes\n\n\`\`\`ts\nexport async function processLocally(input: ArrayBuffer) {\n  return { verified: true, byteLength: input.byteLength };\n}\n\`\`\`\n`,
  },
  {
    id: 'notes',
    label: 'Meeting Notes',
    title: 'Weekly Team Sync Notes',
    md: `# Weekly Team Sync — Summary\n\n**Date:** December 11 • **Attendees:** Engineering, Design, Operations\n\n## Key Decisions\n\n1. Prioritize **PDF Studio** upgrades before Image & Creator modules.\n2. Standardize export cards with live progress bars and direct tool handoffs.\n3. Keep every core conversion 100% offline.\n\n## Action Items\n\n| Task | Assignee | Due Date |\n| --- | --- | --- |\n| Finalize PDF Redactor | Alex | Friday |\n| Audit mobile layout | Priya | Monday |\n| Publish v2 changelog | Sam | Tuesday |\n\n> Remember to archive test fixtures before tagging release.\n`,
  },
  {
    id: 'study',
    label: 'Study Cheat Sheet',
    title: 'Algorithm & System Design Notes',
    md: `# System Design Quick Reference\n\n## Caching Strategies\n\n- **Cache-Aside:** Application checks cache first, reads DB on miss, then populates cache.\n- **Write-Through:** Writes go synchronously to cache and backing store together.\n- **TTL Eviction:** Prevents stale reads using bounded lifetimes.\n\n## Complexity Cheat Table\n\n| Structure | Lookup | Insert | Notes |\n| --- | --- | --- | --- |\n| Hash Map | \`O(1)\` avg | \`O(1)\` avg | Resizes at load factor |\n| B-Tree Index | \`O(log n)\` | \`O(log n)\` | Disk-page friendly |\n| Trie | \`O(L)\` | \`O(L)\` | Great for prefix autocomplete |\n`,
  },
];

const NEXT_TOOLS: {
  id: string;
  title: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'compress-pdf', title: 'Compress PDF', subtitle: 'Shrink file size', icon: Minimize2 },
  { id: 'watermark-numbers-pdf', title: 'Watermark & Stamps', subtitle: 'Add header or watermark', icon: Stamp },
  { id: 'pdf-protect', title: 'Protect with Password', subtitle: 'AES-256 lock', icon: Lock },
  { id: 'organize-pdf', title: 'Organize Pages', subtitle: 'Reorder or crop pages', icon: Layers },
  { id: 'merge-pdf', title: 'Merge with PDFs', subtitle: 'Combine documents', icon: Merge },
  { id: 'split-pdf', title: 'Split PDF', subtitle: 'Divide into parts', icon: Scissors },
];

function sanitizeRenderedHtml(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

export const MarkdownToPdfTool: React.FC = () => {
  const { showToast } = useToast();
  const { handoffFile } = useToolHandoff();

  const [text, setText] = useState(TEMPLATES[0].md);
  const [title, setTitle] = useState(TEMPLATES[0].title);
  const [themeId, setThemeId] = useState<DocThemeId>('paper');
  const [viewLayout, setViewLayout] = useState<ViewLayout>('split');
  const [engine, setEngine] = useState<ExportEngine>('vector');

  const [pageSize, setPageSize] = useState<'a4' | 'letter'>('a4');
  const [landscape, setLandscape] = useState(false);
  const [marginPt, setMarginPt] = useState(44);
  const [fontSizePt, setFontSizePt] = useState(10.5);
  const [showPageNumbers, setShowPageNumbers] = useState(true);

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState<{ blob: Blob; file: File; filename: string } | null>(null);

  const editorRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const styledPaperRef = useRef<HTMLDivElement>(null);

  const theme = DOC_THEMES[themeId];
  const previewHtml = useMemo(() => sanitizeRenderedHtml(String(marked.parse(text))), [text]);

  const stats = useMemo(() => {
    const trimmed = text.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    const lines = trimmed ? text.split('\n').length : 0;
    const readMin = Math.max(1, Math.ceil(words / 220));
    return { words, chars: text.length, lines, readMin };
  }, [text]);

  const insertSyntax = (prefix: string, suffix = '', placeholder = 'text') => {
    const ta = editorRef.current;
    if (!ta) {
      setText((prev) => `${prev}\n${prefix}${placeholder}${suffix}`);
      return;
    }
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const selected = text.slice(start, end) || placeholder;
    const next = `${text.slice(0, start)}${prefix}${selected}${suffix}${text.slice(end)}`;
    setText(next);
    setResult(null);
    requestAnimationFrame(() => {
      ta.focus();
      const cursorPos = start + prefix.length + selected.length;
      ta.setSelectionRange(start + prefix.length, cursorPos);
    });
  };

  const handleLoadFile = async (files: File[]) => {
    const f = files[0];
    if (!f) return;
    const content = await f.text();
    setText(content);
    setTitle(stripExtension(f.name));
    setResult(null);
    showToast(`Loaded "${f.name}"`);
  };

  useReceiveHandoffFile('markdown-html-pdf', (f) => {
    void handleLoadFile([f]);
  });

  const exportPdf = async () => {
    if (busy) return;
    setErr('');
    setBusy(true);
    try {
      const cleanTitle = title.trim() || 'Velocity Document';
      let bytes: Uint8Array;

      if (engine === 'styled-visual' && styledPaperRef.current) {
        const el = styledPaperRef.current;
        if (el.offsetWidth > 0) {
          bytes = await buildExactVisualPdfFromDom([el], {
            title: cleanTitle,
            fontEmbedCSS: themePaperCss(themeId, fontSizePt, marginPt),
          });
        } else {
          // If Write-Only view hides the preview pane, measure cleanly offscreen
          const host = document.createElement('div');
          host.style.cssText = `position:fixed;left:-99999px;top:0;width:${paperWidthPx}px;background:#ffffff;z-index:-1;`;
          const clone = el.cloneNode(true) as HTMLElement;
          clone.style.maxWidth = 'none';
          clone.style.width = `${paperWidthPx}px`;
          host.appendChild(clone);
          document.body.appendChild(host);
          try {
            bytes = await buildExactVisualPdfFromDom([clone], {
              title: cleanTitle,
              fontEmbedCSS: themePaperCss(themeId, fontSizePt, marginPt),
            });
          } finally {
            document.body.removeChild(host);
          }
        }
      } else {
        bytes = await buildRichPdfFromHtml(previewHtml, {
          title: cleanTitle,
          pageSize,
          landscape,
          marginPt,
          baseFontSize: fontSizePt,
          showPageNumbers,
        });
      }

      const outName = `${cleanTitle.toLowerCase().replace(/[^a-z0-9-_]+/gi, '-').replace(/^-|-$/g, '') || 'document'}.pdf`;
      const blob = pdfBytesToBlob(bytes);
      const outFile = new File([blob], outName, { type: 'application/pdf' });
      downloadBlob(blob, outName);
      setResult({ blob, file: outFile, filename: outName });
      showToast(`Exported ${outName} (${formatBytes(blob.size)})`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'PDF export failed');
    } finally {
      setBusy(false);
    }
  };

  const paperWidthPx = landscape ? (pageSize === 'a4' ? 1122 : 1056) : pageSize === 'a4' ? 794 : 816;
  const padPx = Math.round(marginPt * (96 / 72));

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept=".md,.markdown,.txt,.html,text/markdown,text/plain"
        className="hidden"
        onChange={(e) => {
          const fs = Array.from(e.target.files ?? []);
          if (fs.length) void handleLoadFile(fs);
          e.target.value = '';
        }}
      />

      {/* Top Studio Bar */}
      <div className="v-card p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <FileText className="h-4 w-4 text-[var(--accent)]" />
            <input
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setResult(null);
              }}
              placeholder="Document Title..."
              className="w-56 rounded-lg px-2.5 py-1.5 text-xs font-extrabold"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="v-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold"
            >
              <Upload className="h-3.5 w-3.5" /> Import .MD/.TXT
            </button>
            <div className="flex items-center gap-1">
              {TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    setText(tpl.md);
                    setTitle(tpl.title);
                    setResult(null);
                  }}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn px-2 py-1 text-[11px] font-bold"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadText(text, `${stripExtension(title) || 'notes'}.md`, 'text/markdown')}
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="v-btn px-2.5 py-1.5 text-xs font-bold"
            >
              .MD
            </button>
            <button
              type="button"
              onClick={() =>
                downloadText(
                  `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>${themePaperCss(themeId, fontSizePt, marginPt)}</style></head><body><div class="vel-md-paper">${previewHtml}</div></body></html>`,
                  `${stripExtension(title) || 'notes'}.html`,
                  'text/html'
                )
              }
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="v-btn inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold"
            >
              <FileCode2 className="h-3.5 w-3.5" /> .HTML
            </button>
            <PrimaryButton
              disabled={busy}
              onClick={() => void exportPdf()}
              icon={busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : undefined}
            >
              {busy ? 'Generating PDF...' : 'Export Formatted PDF'}
            </PrimaryButton>
          </div>
        </div>

        {/* Theme, Layout, Engine & Typography Controls */}
        <div
          style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
          className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border px-3 py-2 text-xs"
        >
          <div className="flex items-center gap-1.5 font-bold">
            <span>Theme:</span>
            {(Object.values(DOC_THEMES) as ThemeStyleDef[]).map((th) => (
              <button
                key={th.id}
                type="button"
                onClick={() => setThemeId(th.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-bold transition-colors ${
                  themeId === th.id
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'bg-[var(--bg-card)] border border-[var(--border-app)]'
                }`}
              >
                <span style={{ backgroundColor: th.accent }} className="h-2.5 w-2.5 rounded-full" />
                {th.label}
              </button>
            ))}
          </div>

          <label className="flex items-center gap-1 font-bold">
            Page:
            <select
              value={pageSize}
              onChange={(e) => setPageSize(e.target.value as 'a4' | 'letter')}
              className="rounded-lg px-2 py-1 text-xs font-bold"
            >
              <option value="a4">A4</option>
              <option value="letter">US Letter</option>
            </select>
          </label>

          <label className="flex items-center gap-1 font-bold">
            Margin:
            <select
              value={marginPt}
              onChange={(e) => setMarginPt(Number(e.target.value))}
              className="rounded-lg px-2 py-1 text-xs font-bold"
            >
              <option value={28}>Narrow (28pt)</option>
              <option value={44}>Normal (44pt)</option>
              <option value={62}>Wide (62pt)</option>
            </select>
          </label>

          <label className="flex items-center gap-1.5 font-bold">
            Size: <span className="font-mono">{fontSizePt}pt</span>
            <input
              type="range"
              min={8.5}
              max={13.5}
              step={0.5}
              value={fontSizePt}
              onChange={(e) => setFontSizePt(Number(e.target.value))}
              className="w-20"
            />
          </label>

          <label className="flex items-center gap-1 font-bold">
            <input type="checkbox" checked={landscape} onChange={(e) => setLandscape(e.target.checked)} />
            Landscape
          </label>

          <label className="flex items-center gap-1 font-bold">
            <input type="checkbox" checked={showPageNumbers} onChange={(e) => setShowPageNumbers(e.target.checked)} />
            Page #
          </label>

          <label className="flex items-center gap-1 font-bold ml-auto">
            PDF Engine:
            <select
              value={engine}
              onChange={(e) => setEngine(e.target.value as ExportEngine)}
              className="rounded-lg px-2 py-1 text-xs font-bold"
            >
              <option value="vector">Selectable Vector Text</option>
              <option value="styled-visual">Styled Paper Theme (Visual)</option>
            </select>
          </label>
        </div>

        {/* Markdown Formatting Toolbar + View Switcher + Live Stats */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1">
            {[
              { icon: Heading1, title: 'Heading 1', fn: () => insertSyntax('# ', '', 'Section Title') },
              { icon: Heading2, title: 'Heading 2', fn: () => insertSyntax('## ', '', 'Subheading') },
              { icon: Bold, title: 'Bold', fn: () => insertSyntax('**', '**', 'bold text') },
              { icon: Italic, title: 'Italic', fn: () => insertSyntax('*', '*', 'italic text') },
              { icon: Code, title: 'Inline Code', fn: () => insertSyntax('`', '`', 'code') },
              { icon: Quote, title: 'Blockquote', fn: () => insertSyntax('\n> ', '\n', 'Key note or callout') },
              { icon: List, title: 'Bullet List', fn: () => insertSyntax('\n- ', '', 'List item') },
              { icon: ListOrdered, title: 'Numbered List', fn: () => insertSyntax('\n1. ', '', 'Step one') },
              {
                icon: TableIcon,
                title: 'Insert Table',
                fn: () =>
                  insertSyntax(
                    '\n| Column A | Column B | Column C |\n| --- | --- | --- |\n| Value 1 | Value 2 | Value 3 |\n',
                    '',
                    ''
                  ),
              },
              { icon: Minus, title: 'Horizontal Divider', fn: () => insertSyntax('\n---\n', '', '') },
            ].map((btn, i) => {
              const Icon = btn.icon;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={btn.fn}
                  title={btn.title}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn p-1.5"
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => insertSyntax('\n<hr class="vel-pagebreak" data-pagebreak="true" />\n', '', '')}
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="v-btn px-2 py-1 text-[11px] font-bold"
              title="Insert explicit PDF page break"
            >
              + Page Break
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span style={{ color: 'var(--text-muted)' }} className="font-mono text-[11px]">
              {stats.words} words • {stats.lines} lines • ~{stats.readMin}m read
            </span>
            <div className="flex items-center rounded-lg border border-[var(--border-app)] p-0.5">
              {(
                [
                  { id: 'split', icon: Columns2, label: 'Split' },
                  { id: 'editor', icon: PenLine, label: 'Write' },
                  { id: 'preview', icon: Eye, label: 'Paper' },
                ] as const
              ).map((v) => {
                const Icon = v.icon;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setViewLayout(v.id)}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold ${
                      viewLayout === v.id
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'opacity-70 hover:opacity-100'
                    }`}
                  >
                    <Icon className="h-3 w-3" /> {v.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {err && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-500">
          {err}
        </div>
      )}

      {/* Result Banner + Handoffs */}
      {result && !busy && (
        <div
          style={{ backgroundColor: 'var(--bg-card)', borderColor: '#10b981' }}
          className="v-card border-2 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-500">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-black">Formatted PDF ready & downloaded!</div>
                <p style={{ color: 'var(--text-muted)' }} className="text-xs font-mono">
                  {result.filename} • {formatBytes(result.blob.size)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => downloadBlob(result.blob, result.filename)}
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="v-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold"
            >
              <Download className="h-3.5 w-3.5" /> Download Again
            </button>
          </div>

          <div
            style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
            className="rounded-xl border p-3 space-y-2"
          >
            <div className="flex items-center gap-1.5 text-xs font-extrabold">
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              Continue with {result.filename}
            </div>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {NEXT_TOOLS.map((rec) => {
                const Icon = rec.icon;
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => handoffFile(result.file, rec.id)}
                    style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)' }}
                    className="v-card v-card-hover group flex items-center justify-between gap-1.5 p-2 text-left"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate text-[11px] font-extrabold">{rec.title}</span>
                    </div>
                    <ArrowRight className="h-3 w-3 shrink-0 opacity-60 group-hover:translate-x-0.5" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Split / Editor / Realistic Paper Preview */}
      <div className={`grid gap-4 ${viewLayout === 'split' ? 'lg:grid-cols-2' : ''}`}>
        {viewLayout !== 'preview' && (
          <div className="v-card flex flex-col p-3">
            <div style={{ color: 'var(--text-muted)' }} className="mb-1.5 flex items-center justify-between text-[11px] font-bold">
              <span>MARKDOWN / HTML SOURCE</span>
              <span>Drop or paste Markdown anywhere above</span>
            </div>
            <textarea
              ref={editorRef}
              rows={20}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setResult(null);
              }}
              className="w-full flex-1 resize-y rounded-xl p-3 font-mono text-xs leading-relaxed"
              placeholder="# Write your document in Markdown..."
            />
          </div>
        )}

        <div
          className={`v-card flex flex-col p-3 ${viewLayout === 'editor' ? 'hidden' : ''}`}
          style={{ backgroundColor: 'var(--bg-muted)' }}
        >
          <div style={{ color: 'var(--text-muted)' }} className="mb-2 flex items-center justify-between text-[11px] font-bold">
            <span>LIVE PAPER PREVIEW ({theme.label.toUpperCase()})</span>
            <span>{pageSize.toUpperCase()} • {fontSizePt}pt</span>
          </div>
          <div className="max-h-[560px] overflow-auto rounded-xl border border-[var(--border-app)] bg-slate-200/70 p-3 dark:bg-zinc-900">
            <style>{themePaperCss(themeId, fontSizePt, marginPt)}</style>
            <div
              ref={styledPaperRef}
              style={{
                maxWidth: `${paperWidthPx}px`,
                minHeight: '520px',
                padding: `${Math.max(18, Math.round(padPx * 0.75))}px`,
                fontFamily: theme.fontCss,
                fontSize: `${fontSizePt}pt`,
              }}
              className="vel-md-paper mx-auto rounded bg-white shadow-lg"
              dangerouslySetInnerHTML={{ __html: previewHtml }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

function themePaperCss(themeId: DocThemeId, fontSizePt: number, marginPt: number): string {
  const th = DOC_THEMES[themeId];
  return `
    .vel-md-paper {
      background: #ffffff;
      color: ${th.bodyColor};
      font-family: ${th.fontCss};
      font-size: ${fontSizePt}pt;
      line-height: 1.5;
      padding: ${marginPt}pt;
      box-sizing: border-box;
    }
    .vel-md-paper h1 { font-size: 1.85em; font-weight: 900; color: ${th.headingColor}; margin: 0 0 0.55em; border-bottom: 2px solid ${th.accent}; padding-bottom: 0.25em; }
    .vel-md-paper h2 { font-size: 1.38em; font-weight: 800; color: ${th.headingColor}; margin: 1.15em 0 0.45em; }
    .vel-md-paper h3 { font-size: 1.15em; font-weight: 700; color: ${th.headingColor}; margin: 0.9em 0 0.35em; }
    .vel-md-paper p { margin: 0 0 0.7em; }
    .vel-md-paper a { color: ${th.accent}; text-decoration: underline; }
    .vel-md-paper ul { list-style: disc; padding-left: 1.5em; margin: 0 0 0.7em; }
    .vel-md-paper ol { list-style: decimal; padding-left: 1.5em; margin: 0 0 0.7em; }
    .vel-md-paper li { margin: 0.2em 0; }
    .vel-md-paper blockquote {
      background: ${th.quoteBg};
      border-left: 3.5px solid ${th.quoteBorder};
      margin: 0.75em 0;
      padding: 0.55em 0.9em;
      border-radius: 0 6px 6px 0;
    }
    .vel-md-paper blockquote p:last-child { margin-bottom: 0; }
    .vel-md-paper code {
      background: ${th.codeBg};
      padding: 0.12em 0.35em;
      border-radius: 4px;
      font-family: "Consolas", "Courier New", monospace;
      font-size: 0.9em;
    }
    .vel-md-paper pre {
      background: ${th.codeBg};
      border: 1px solid rgba(15, 23, 42, 0.12);
      border-radius: 8px;
      padding: 0.75em 0.9em;
      overflow-x: auto;
      margin: 0.75em 0;
    }
    .vel-md-paper pre code { background: transparent; padding: 0; }
    .vel-md-paper table { width: 100%; border-collapse: collapse; margin: 0.8em 0; font-size: 0.92em; }
    .vel-md-paper th {
      background: ${th.tableHeaderBg};
      color: ${th.headingColor};
      font-weight: 800;
      text-align: left;
      border: 1px solid rgba(15, 23, 42, 0.18);
      padding: 0.45em 0.65em;
    }
    .vel-md-paper td { border: 1px solid rgba(15, 23, 42, 0.14); padding: 0.4em 0.65em; }
    .vel-md-paper hr { border: 0; border-top: 1.5px dashed rgba(100, 116, 139, 0.45); margin: 1em 0; }
    .vel-md-paper hr.vel-pagebreak { border-top: 2px dotted ${th.accent}; position: relative; }
  `;
}

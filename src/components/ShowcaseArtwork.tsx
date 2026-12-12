import React from 'react';
import { Lock, Scissors } from 'lucide-react';
import type { ToolCategoryId } from '../types/tool';

type BannerKind =
  | 'flow'
  | 'shrink'
  | 'pages'
  | 'signature'
  | 'image-sliders'
  | 'window'
  | 'table'
  | 'split-cut'
  | 'ocr'
  | 'redact'
  | 'watermark'
  | 'diff'
  | 'protect'
  | 'form'
  | 'grid-tiles'
  | 'crop-box'
  | 'blur-pixel'
  | 'checker-cut'
  | 'waveform'
  | 'video-frame'
  | 'timeline'
  | 'qr'
  | 'barcode'
  | 'kanban'
  | 'heatmap'
  | 'ring'
  | 'planner'
  | 'calendar'
  | 'flashcard'
  | 'doc-sheet'
  | 'receipt'
  | 'bars'
  | 'calc-pad'
  | 'eq-pill'
  | 'progress-pct'
  | 'resume'
  | 'badge-id'
  | 'certificate'
  | 'swatch'
  | 'wave';

interface BannerSpec {
  kind: BannerKind;
  a?: string;
  b?: string;
  tag?: string;
  lines?: string[];
  accentHex?: string;
}

const TOOL_SPECS: Record<string, BannerSpec> = {
  /* ---- 1. PDF & Docs (21) ---- */
  'merge-pdf': { kind: 'flow', a: 'PDF A', b: 'MERGED', tag: '+ PDF B' },
  'split-pdf': { kind: 'split-cut', a: '1–2', b: '3–4', tag: 'SPLIT' },
  'organize-pdf': { kind: 'pages', tag: '↻' },
  'compress-pdf': { kind: 'shrink', a: '12.4 MB', b: '3.2 MB', tag: '-74%' },
  'pdf-to-word': { kind: 'flow', a: 'PDF', b: 'DOCX' },
  'word-to-pdf': { kind: 'flow', a: 'DOCX', b: 'PDF' },
  'pdf-to-excel': { kind: 'flow', a: 'PDF', b: 'XLSX' },
  'excel-to-pdf': { kind: 'table', tag: '→ PDF', lines: ['A1', 'B2', 'C3'] },
  'pdf-to-markdown': { kind: 'flow', a: 'PDF', b: '# .MD' },
  'markdown-html-pdf': { kind: 'doc-sheet', tag: '.MD', lines: ['# Heading', 'Rich PDF'] },
  'pptx-to-pdf': { kind: 'video-frame', tag: 'SLIDES', a: '16:9', b: 'PDF' },
  'pdf-to-images': { kind: 'flow', a: 'PDF', b: 'PNG' },
  'images-to-pdf': { kind: 'flow', a: 'JPG+PNG', b: 'PDF' },
  'pdf-sign-edit': { kind: 'signature', tag: 'Sign Here ×' },
  'pdf-ocr': { kind: 'ocr', tag: 'OCR', lines: ['Abc 123', 'Scan'] },
  'watermark-numbers-pdf': { kind: 'watermark', tag: 'DRAFT', b: 'p.01' },
  'pdf-compare': { kind: 'diff', a: 'v1.pdf', b: 'v2.pdf' },
  'pdf-redactor': { kind: 'redact', tag: 'REDACTED' },
  'pdf-protect': { kind: 'protect', tag: 'AES-256' },
  'pdf-form-filler': { kind: 'form', lines: ['Full Name', 'Approved ✓'] },
  'pdf-repair-inspect': { kind: 'doc-sheet', tag: 'XRef', lines: ['Header OK', 'Fixed'] },

  /* ---- 2. Image & Photo (13) ---- */
  'image-editor': { kind: 'image-sliders' },
  'image-compressor': { kind: 'shrink', a: '4.2 MB', b: '980 KB', tag: 'WebP' },
  'image-resizer': { kind: 'crop-box', a: '1920', b: '1080', tag: 'PX' },
  'image-cropper': { kind: 'crop-box', a: '16 : 9', b: 'Crop', tag: '✂' },
  'image-converter': { kind: 'flow', a: 'PNG', b: 'WEBP', tag: '⇄' },
  'bg-remover': { kind: 'checker-cut', tag: 'PNG' },
  'passport-photo': { kind: 'grid-tiles', a: '2×2', b: 'A4', lines: ['ID', 'ID', 'ID', 'ID'] },
  'photo-collage': { kind: 'grid-tiles', a: 'GRID', b: 'MIX', lines: ['1', '2', '3', '4'] },
  'image-enhancer': { kind: 'diff', a: 'RAW', b: 'HDR+' },
  'privacy-blur': { kind: 'blur-pixel', tag: 'BLUR' },
  'image-ocr': { kind: 'ocr', tag: 'TEXT', lines: ['Hello', 'World'] },
  'scoopy-screenshot': { kind: 'window' },
  'grid-favicon': { kind: 'grid-tiles', a: '3×3', b: 'ICO', lines: ['■', '■', '■', '■'] },

  /* ---- 3. Files, Video & Audio (10) ---- */
  'zip-unzip': { kind: 'flow', a: 'Files', b: '.ZIP' },
  'file-type-detector': { kind: 'doc-sheet', tag: 'HEX', lines: ['25 50 44', 'magic id'] },
  'bulk-renamer': { kind: 'flow', a: 'IMG_1', b: '01_Doc' },
  'duplicate-finder': { kind: 'diff', a: 'SHA', b: '×2 Dupe' },
  'file-splitter': { kind: 'split-cut', a: '25MB', b: '25MB', tag: 'JOIN' },
  'video-compressor': { kind: 'shrink', a: '84 MB', b: '18 MB', tag: 'MP4' },
  'video-trimmer': { kind: 'timeline', a: '0:04', b: '0:28', tag: 'CLIP' },
  'video-converter': { kind: 'flow', a: 'MP4', b: 'GIF' },
  'audio-editor': { kind: 'waveform', tag: 'WAV', a: 'TRIM' },
  'voice-recorder': { kind: 'waveform', tag: '● REC', a: 'MIC', accentHex: '#ef4444' },

  /* ---- 4. Video & Link Downloader (8) ---- */
  'yt-mp3': { kind: 'waveform', tag: '▶ MP3', a: '320k', accentHex: '#ef4444' },
  'yt-mp4': { kind: 'video-frame', tag: '▶ HD', a: '4K', b: 'MP4' },
  'mp4-to-mp3': { kind: 'flow', a: 'MP4', b: 'MP3' },
  'social-video-dl': { kind: 'flow', a: 'REEL/X', b: 'MP4 ↓' },
  'yt-playlist-dl': { kind: 'pages', tag: '3× DL' },
  'yt-transcript': { kind: 'form', lines: ['[CC] 00:12', 'Transcript'] },
  'link-thumb-grab': { kind: 'video-frame', tag: 'IMG', a: '1280', b: 'THUMB' },
  'url-cleaner': { kind: 'diff', a: '?utm_s', b: 'clean/' },

  /* ---- 5. Productivity & Habits (10) ---- */
  'todo-list': { kind: 'kanban' },
  'habit-tracker': { kind: 'heatmap' },
  '75-challenge': { kind: 'grid-tiles', a: 'DAY', b: '75', lines: ['✓', '✓', '✓', '04'] },
  'notes-manager': { kind: 'doc-sheet', tag: 'NOTE', lines: ['# Notes', 'Saved local'] },
  'daily-planner': { kind: 'planner' },
  'calendar-ics': { kind: 'calendar', a: 'DEC', b: '12', tag: '.ICS' },
  'pomodoro-timer': { kind: 'ring', a: '25:00', tag: 'FOCUS' },
  'time-tracker': { kind: 'eq-pill', a: 'TASK', b: '01:42:18', tag: ':' },
  'meeting-manager': { kind: 'form', lines: ['Agenda', '[✓] Follow-up'] },
  'study-flashcards': { kind: 'flashcard', a: 'Front Q', b: 'Answer ↻' },

  /* ---- 6. Finance & Business (10) ---- */
  'invoice-generator': { kind: 'doc-sheet', tag: 'INV', lines: ['Item ×2', '$ 480.00'] },
  'quotation-maker': { kind: 'doc-sheet', tag: 'QUOTE', lines: ['Estimate', '$ 1,250'] },
  'receipt-generator': { kind: 'receipt', tag: 'PAID' },
  'expense-manager': { kind: 'bars', a: '+In', b: '-Out' },
  'gst-vat-calc': { kind: 'eq-pill', a: '+18%', b: 'GST', tag: '+' },
  'profit-margin': { kind: 'bars', a: 'COST', b: '+38%' },
  'inventory-manager': { kind: 'table', tag: 'SKU', lines: ['Qty', '48', 'OK'] },
  'mini-crm': { kind: 'badge-id', a: 'Lead', b: 'Active' },
  'salary-ctc': { kind: 'progress-pct', a: 'CTC Split', b: 'Net' },
  'trip-splitter': { kind: 'eq-pill', a: 'Split', b: '÷ 4', tag: '=' },

  /* ---- 7. QR, Links & Text (10) ---- */
  'qr-generator': { kind: 'qr', tag: 'SVG' },
  'wifi-qr': { kind: 'qr', tag: 'WI-FI' },
  'qr-scanner': { kind: 'qr', tag: 'SCAN' },
  'barcode-generator': { kind: 'barcode', tag: 'CODE39' },
  'utm-builder': { kind: 'flow', a: 'URL', b: '?utm=' },
  'word-counter': { kind: 'calc-pad', a: '428w', tag: '2m read' },
  'text-diff': { kind: 'diff', a: '- old', b: '+ new' },
  'csv-json-cleaner': { kind: 'table', tag: 'JSON', lines: ['col', 'row', 'ok'] },
  'text-formatter': { kind: 'eq-pill', a: 'abc', b: 'ABC', tag: '→' },
  'entity-extractor': { kind: 'form', lines: ['mail@x', 'https://'] },

  /* ---- 8. Calculators (6) ---- */
  'emi-calculator': { kind: 'bars', a: 'EMI', b: '8.5%' },
  'attendance-calc': { kind: 'progress-pct', a: 'Safe', b: '75.0%' },
  'currency-calc': { kind: 'eq-pill', a: '$ 10', b: '₹ 840', tag: '⇄' },
  'unit-calc': { kind: 'eq-pill', a: '1 mi', b: '1.609 km', tag: '=' },
  'percentage-calc': { kind: 'calc-pad', a: '25%', tag: 'DISC' },
  'cgpa-calc': { kind: 'progress-pct', a: 'CGPA', b: '9.40' },

  /* ---- 9. Creator & Pro (12) ---- */
  'resume-builder': { kind: 'resume' },
  'business-card': { kind: 'flashcard', a: 'Front', b: 'Contact' },
  'id-card-maker': { kind: 'badge-id', a: 'ID 09', b: 'PASS' },
  'yt-thumbnail': { kind: 'video-frame', tag: 'NEW!', a: '1280', b: '720' },
  'poster-maker': { kind: 'watermark', tag: 'EVENT', b: 'A4' },
  'certificate-maker': { kind: 'certificate' },
  'signature-pad': { kind: 'signature', tag: 'Ink PNG' },
  'print-sheet': { kind: 'grid-tiles', a: 'A4', b: 'PRINT', lines: ['▪', '▪', '▪', '▪'] },
  'email-signature': { kind: 'badge-id', a: '@mail', b: 'HTML' },
  'citation-maker': { kind: 'doc-sheet', tag: 'IEEE', lines: ['[1] Author', '2026'] },
  'color-contrast': { kind: 'swatch' },
  'svg-backdrop': { kind: 'wave' },
};

const CARD_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--bg-card)',
  borderColor: 'var(--border-app)',
  color: 'var(--art-ink)',
};

const PillBox: React.FC<{ children: React.ReactNode; accented?: boolean }> = ({ children, accented }) => (
  <span
    style={
      accented
        ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--border-strong)' }
        : CARD_STYLE
    }
    className="rounded-md border px-2 py-1 font-mono text-[10px] font-black shadow-2xs"
  >
    {children}
  </span>
);

export const ShowcaseArtwork: React.FC<{ toolId: string; category: ToolCategoryId }> = ({
  toolId,
}) => {
  const s = TOOL_SPECS[toolId] || { kind: 'doc-sheet', tag: 'TOOL', lines: ['Local', 'Ready'] };

  switch (s.kind) {
    case 'flow':
      return (
        <div className="flex items-center gap-1.5">
          <PillBox>{s.a}</PillBox>
          <span className="font-mono text-[11px] font-black opacity-55">{s.tag || '→'}</span>
          <PillBox accented>{s.b}</PillBox>
        </div>
      );

    case 'shrink':
      return (
        <div className="flex flex-col items-center gap-0.5 text-center font-mono">
          <div className="flex items-center gap-1.5">
            <span className="text-[10.5px] font-bold opacity-65 line-through">{s.a}</span>
            {s.tag && <span className="rounded bg-black/10 dark:bg-white/15 px-1 py-0.2 text-[8.5px] font-bold">{s.tag}</span>}
          </div>
          <span className="text-[9px] opacity-60">↓</span>
          <PillBox accented>{s.b}</PillBox>
        </div>
      );

    case 'eq-pill':
      return (
        <div className="flex items-center gap-1.5">
          <PillBox>{s.a}</PillBox>
          <span className="font-mono text-[11px] font-bold opacity-50">{s.tag || '='}</span>
          <PillBox accented>{s.b}</PillBox>
        </div>
      );

    case 'split-cut':
      return (
        <div className="flex items-center gap-1.5 font-mono text-[9.5px] font-bold">
          <span style={CARD_STYLE} className="rounded-md border px-2 py-2 shadow-2xs">
            {s.a}
          </span>
          <Scissors className="h-3.5 w-3.5 text-[var(--accent)] -rotate-45" />
          <span style={{ ...CARD_STYLE, borderColor: 'var(--accent)' }} className="rounded-md border px-2 py-2 shadow-2xs">
            {s.b}
          </span>
        </div>
      );

    case 'pages':
      return (
        <div className="flex items-center justify-center gap-1.5">
          {[1, 2, 3].map((n, idx) => (
            <div
              key={n}
              style={{
                ...CARD_STYLE,
                borderColor: idx === 1 ? 'var(--accent)' : 'var(--border-app)',
                transform: idx === 1 ? 'translateY(-3px) rotate(-2deg)' : undefined,
              }}
              className="flex h-12 w-9 flex-col justify-between rounded-md border p-1 shadow-2xs font-mono text-[8.5px] font-bold"
            >
              <span>{n}</span>
              <div className="space-y-0.5 opacity-30">
                <div className="h-0.5 w-full rounded bg-current" />
                <div className="h-0.5 w-2/3 rounded bg-current" />
              </div>
            </div>
          ))}
          <span className="ml-0.5 font-mono text-[10px] font-black opacity-75">{s.tag}</span>
        </div>
      );

    case 'signature':
      return (
        <div style={CARD_STYLE} className="w-34 rounded-lg border px-2.5 py-2 shadow-2xs">
          <svg viewBox="0 0 100 30" className="w-full h-6">
            <path d="M6 21 Q 16 4, 24 19 T 46 15 T 68 19 Q 78 7, 92 17" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
          </svg>
          <div style={{ borderColor: 'var(--border-app)' }} className="mt-0.5 border-t border-dashed pt-0.5 font-mono text-[7.5px] font-bold uppercase tracking-wider opacity-60">
            {s.tag}
          </div>
        </div>
      );

    case 'image-sliders':
      return (
        <div className="flex items-center justify-center gap-3 px-2">
          <div style={CARD_STYLE} className="w-24 rounded-lg border p-1 shadow-2xs">
            <svg viewBox="0 0 110 62" className="w-full h-auto rounded">
              <rect width="110" height="62" rx="4" fill="#dbeafe" />
              <circle cx="80" cy="18" r="7" fill="#fbbf24" opacity="0.85" />
              <path d="M0 54L34 24L58 44L78 30L110 54V62H0Z" fill="#ffffff" stroke="#18181b" strokeWidth="2.5" strokeLinejoin="round" />
            </svg>
          </div>
          <div className="flex flex-col gap-1.5 w-14">
            {[0.72, 0.35, 0.8].map((pos, idx) => (
              <div key={idx} className="relative h-1.5 w-full rounded-full bg-black/15 dark:bg-white/25">
                <div style={{ left: `${pos * 74}%`, backgroundColor: 'var(--accent)', borderColor: 'var(--bg-card)' }} className="absolute -top-1 h-3 w-3 rounded-sm border-2" />
              </div>
            ))}
          </div>
        </div>
      );

    case 'window':
      return (
        <div style={{ ...CARD_STYLE, borderColor: 'var(--border-strong)' }} className="w-34 rounded-xl border p-2 shadow-xs">
          <div className="mb-1.5 flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          </div>
          <div className="space-y-1">
            <div className="h-1.5 w-3/4 rounded-full bg-current opacity-20" />
            <div className="h-1.5 w-full rounded-full bg-current opacity-15" />
            <div className="h-1.5 w-2/3 rounded-full bg-current opacity-15" />
          </div>
        </div>
      );

    case 'table':
      return (
        <div style={CARD_STYLE} className="w-32 rounded-lg border p-2 shadow-2xs font-mono text-[8.5px]">
          <div className="mb-1 flex items-center justify-between font-black">
            <span className="text-[var(--accent)]">GRID</span>
            <span className="opacity-60">{s.tag}</span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {(s.lines || ['A', 'B', 'C']).map((cell, i) => (
              <div key={i} style={{ backgroundColor: 'var(--bg-muted)' }} className="rounded px-1 py-0.5 text-center font-bold">
                {cell}
              </div>
            ))}
          </div>
        </div>
      );

    case 'ocr':
      return (
        <div style={CARD_STYLE} className="relative w-30 rounded-lg border p-2 shadow-2xs font-mono text-[8.5px]">
          <div className="flex justify-between font-black mb-1">
            <span>{s.tag}</span>
            <span className="text-emerald-500">●</span>
          </div>
          <div className="space-y-0.5 opacity-60">
            <div>{s.lines?.[0]}</div>
            <div>{s.lines?.[1]}</div>
          </div>
          <div style={{ backgroundColor: 'var(--accent)' }} className="mt-1 h-0.5 w-full rounded-full" />
        </div>
      );

    case 'redact':
      return (
        <div style={CARD_STYLE} className="w-32 rounded-lg border p-2.5 shadow-2xs space-y-1.5">
          <div className="h-2 w-4/5 rounded-sm bg-current" />
          <div className="h-1.5 w-full rounded-full bg-current opacity-15" />
          <div className="h-2 w-3/5 rounded-sm bg-current" />
          <div className="font-mono text-[7.5px] font-black tracking-wider opacity-55">{s.tag}</div>
        </div>
      );

    case 'watermark':
      return (
        <div style={CARD_STYLE} className="relative flex h-14 w-28 items-center justify-center rounded-lg border shadow-2xs overflow-hidden">
          <span className="-rotate-12 font-mono text-[11px] font-black tracking-widest opacity-25">{s.tag}</span>
          {s.b && <span className="absolute bottom-1 right-1.5 font-mono text-[7.5px] font-bold opacity-60">{s.b}</span>}
        </div>
      );

    case 'diff':
      return (
        <div style={CARD_STYLE} className="w-34 rounded-lg border p-2 shadow-2xs font-mono text-[9px] space-y-1">
          <div className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-600 font-bold truncate">{s.a}</div>
          <div className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-700 font-bold truncate">{s.b}</div>
        </div>
      );

    case 'protect':
      return (
        <div style={CARD_STYLE} className="flex items-center gap-2 rounded-xl border px-3 py-2 shadow-2xs">
          <span style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }} className="flex h-7 w-7 items-center justify-center rounded-lg">
            <Lock className="h-3.5 w-3.5" />
          </span>
          <div className="font-mono text-[9.5px] font-black">{s.tag}</div>
        </div>
      );

    case 'form':
      return (
        <div style={CARD_STYLE} className="w-32 rounded-lg border p-2 shadow-2xs font-mono text-[8.5px] space-y-1">
          {(s.lines || ['Field', 'Done']).map((line, idx) => (
            <div key={idx} style={{ backgroundColor: 'var(--bg-muted)' }} className="rounded px-1.5 py-0.5 font-bold truncate">
              {line}
            </div>
          ))}
        </div>
      );

    case 'grid-tiles':
      return (
        <div style={CARD_STYLE} className="flex items-center gap-2 rounded-lg border p-2 shadow-2xs font-mono">
          <div className="grid grid-cols-2 gap-1">
            {(s.lines || ['1', '2', '3', '4']).map((t, i) => (
              <span key={i} style={{ backgroundColor: 'var(--bg-muted)' }} className="flex h-4 w-4 items-center justify-center rounded-[3px] text-[7.5px] font-black">
                {t}
              </span>
            ))}
          </div>
          <div className="text-[9px] font-black leading-tight">
            <div>{s.a}</div>
            <div style={{ color: 'var(--accent)' }}>{s.b}</div>
          </div>
        </div>
      );

    case 'crop-box':
      return (
        <div style={{ ...CARD_STYLE, borderColor: 'var(--border-strong)' }} className="flex h-13 w-28 items-center justify-center rounded-lg border-2 border-dashed font-mono text-[9.5px] font-black gap-1">
          <span>{s.a}</span>
          <span className="opacity-50">×</span>
          <span style={{ color: 'var(--accent)' }}>{s.b}</span>
        </div>
      );

    case 'blur-pixel':
      return (
        <div style={CARD_STYLE} className="flex items-center gap-2 rounded-lg border p-2 shadow-2xs">
          <div className="grid grid-cols-3 gap-0.5">
            {[0.2, 0.5, 0.85, 0.45, 0.9, 0.3, 0.7, 0.25, 0.6].map((op, i) => (
              <span key={i} style={{ backgroundColor: 'var(--accent)', opacity: op }} className="h-2.5 w-2.5 rounded-[1px]" />
            ))}
          </div>
          <span className="font-mono text-[9px] font-black">{s.tag}</span>
        </div>
      );

    case 'checker-cut':
      return (
        <div style={CARD_STYLE} className="flex h-13 w-28 overflow-hidden rounded-lg border shadow-2xs">
          <div className="w-1/2 bg-[radial-gradient(#94a3b8_1px,transparent_1px)] [background-size:6px_6px] opacity-60" />
          <div className="flex w-1/2 items-center justify-center font-mono text-[9.5px] font-black">
            {s.tag}
          </div>
        </div>
      );

    case 'waveform':
      return (
        <div style={CARD_STYLE} className="flex items-center gap-2 rounded-xl border px-3 py-2 shadow-2xs font-mono text-[9.5px] font-black">
          <div className="flex items-center gap-0.5 h-5">
            {[35, 85, 55, 100, 45, 90, 60].map((h, i) => (
              <span key={i} style={{ height: `${h}%`, backgroundColor: s.accentHex || 'var(--accent)' }} className="w-1 rounded-full" />
            ))}
          </div>
          <span>{s.tag}</span>
        </div>
      );

    case 'video-frame':
      return (
        <div style={CARD_STYLE} className="flex w-32 items-center justify-between rounded-lg border p-2 shadow-2xs font-mono">
          <div>
            <div className="text-[8px] font-bold opacity-55">{s.a}</div>
            <div className="text-[10px] font-black">{s.b}</div>
          </div>
          <PillBox accented>{s.tag}</PillBox>
        </div>
      );

    case 'timeline':
      return (
        <div style={CARD_STYLE} className="w-34 rounded-lg border p-2 shadow-2xs font-mono text-[8.5px]">
          <div className="mb-1 flex justify-between font-bold opacity-60">
            <span>{s.a}</span>
            <span>{s.tag}</span>
            <span>{s.b}</span>
          </div>
          <div style={{ backgroundColor: 'var(--bg-muted)' }} className="h-2.5 w-full rounded-full p-0.5">
            <div style={{ backgroundColor: 'var(--accent)' }} className="mx-auto h-full w-3/5 rounded-full" />
          </div>
        </div>
      );

    case 'qr':
      return (
        <div style={CARD_STYLE} className="flex items-center gap-2.5 rounded-xl border px-2.5 py-2 shadow-2xs">
          <svg viewBox="0 0 24 24" className="h-8 w-8" fill="currentColor">
            <rect x="2" y="2" width="7" height="7" rx="1.2" fill="none" stroke="currentColor" strokeWidth="2" />
            <rect x="4.5" y="4.5" width="2" height="2" />
            <rect x="15" y="2" width="7" height="7" rx="1.2" fill="none" stroke="currentColor" strokeWidth="2" />
            <rect x="17.5" y="4.5" width="2" height="2" />
            <rect x="2" y="15" width="7" height="7" rx="1.2" fill="none" stroke="currentColor" strokeWidth="2" />
            <rect x="4.5" y="17.5" width="2" height="2" />
            <rect x="13" y="13" width="3" height="3" />
            <rect x="18" y="14" width="3" height="3" />
            <rect x="14" y="18" width="6" height="3" />
          </svg>
          <span className="font-mono text-[9.5px] font-black">{s.tag}</span>
        </div>
      );

    case 'barcode':
      return (
        <div style={CARD_STYLE} className="rounded-lg border px-3 py-2 text-center shadow-2xs">
          <div className="flex items-end justify-center gap-0.5 h-6">
            {[2, 1, 3, 1, 2, 2, 1, 3, 1, 2].map((w, i) => (
              <span key={i} style={{ width: `${w * 1.5}px` }} className="h-full bg-current" />
            ))}
          </div>
          <div className="mt-1 font-mono text-[7.5px] font-bold tracking-widest opacity-65">{s.tag}</div>
        </div>
      );

    case 'kanban':
      return (
        <div className="grid grid-cols-3 gap-1.5 w-34">
          {['TODO', 'DOING', 'DONE'].map((col, idx) => (
            <div key={col} style={{ ...CARD_STYLE, borderColor: idx === 2 ? 'var(--accent)' : 'var(--border-app)' }} className="rounded-md border p-1 shadow-2xs space-y-1">
              <div className="font-mono text-[6.5px] font-black opacity-60">{col}</div>
              <div className="h-1.5 w-full rounded bg-current opacity-20" />
              <div className="h-1.5 w-2/3 rounded bg-[var(--accent)] opacity-75" />
            </div>
          ))}
        </div>
      );

    case 'heatmap':
      return (
        <div style={CARD_STYLE} className="rounded-lg border p-2 shadow-2xs">
          <div className="grid grid-cols-7 gap-1">
            {[1, 2, 0, 3, 2, 3, 1, 2, 3, 3, 1, 0, 2, 3].map((lvl, idx) => (
              <span
                key={idx}
                style={{
                  backgroundColor: lvl === 0 ? 'var(--bg-muted)' : 'var(--accent)',
                  opacity: lvl === 0 ? 1 : 0.35 + lvl * 0.2,
                }}
                className="h-2.5 w-2.5 rounded-[2px]"
              />
            ))}
          </div>
        </div>
      );

    case 'ring':
      return (
        <div style={CARD_STYLE} className="flex items-center gap-2.5 rounded-xl border px-3 py-1.5 shadow-2xs font-mono">
          <svg viewBox="0 0 36 36" className="h-8 w-8 -rotate-90">
            <circle cx="18" cy="18" r="14" fill="none" stroke="var(--bg-muted)" strokeWidth="4" />
            <circle cx="18" cy="18" r="14" fill="none" stroke="var(--accent)" strokeWidth="4" strokeDasharray="88" strokeDashoffset="22" strokeLinecap="round" />
          </svg>
          <div>
            <div className="text-[10.5px] font-black">{s.a}</div>
            <div className="text-[7.5px] font-bold opacity-55">{s.tag}</div>
          </div>
        </div>
      );

    case 'planner':
      return (
        <div style={CARD_STYLE} className="w-32 rounded-lg border p-2 shadow-2xs font-mono text-[8px] space-y-1">
          <div className="flex items-center gap-1.5">
            <span className="opacity-55">09:00</span>
            <span style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }} className="flex-1 rounded px-1 py-0.5 font-bold">Focus</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="opacity-55">10:00</span>
            <span style={{ backgroundColor: 'var(--bg-muted)' }} className="flex-1 rounded px-1 py-0.5 font-bold">Study</span>
          </div>
        </div>
      );

    case 'calendar':
      return (
        <div style={CARD_STYLE} className="w-18 overflow-hidden rounded-lg border text-center shadow-2xs font-mono">
          <div style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }} className="py-0.5 text-[8px] font-black">
            {s.a}
          </div>
          <div className="py-1 text-base font-black leading-none">{s.b}</div>
          <div className="pb-1 text-[7.5px] font-bold opacity-55">{s.tag}</div>
        </div>
      );

    case 'flashcard':
      return (
        <div className="flex items-center gap-1 font-mono text-[8.5px] font-black">
          <span style={CARD_STYLE} className="rounded-md border px-2 py-2.5 shadow-2xs">
            {s.a}
          </span>
          <span style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--accent)', color: 'var(--art-ink)' }} className="rounded-md border px-2 py-2.5 shadow-2xs -ml-2 rotate-3">
            {s.b}
          </span>
        </div>
      );

    case 'receipt':
      return (
        <div style={CARD_STYLE} className="w-28 rounded-lg border border-b-2 border-dashed p-2 shadow-2xs font-mono text-[8px]">
          <div className="flex justify-between font-black">
            <span>Total</span>
            <span className="text-emerald-600">{s.tag}</span>
          </div>
          <div className="mt-1 h-1.5 w-full rounded bg-current opacity-15" />
          <div className="mt-1 h-1.5 w-2/3 rounded bg-current opacity-15" />
        </div>
      );

    case 'bars':
      return (
        <div style={CARD_STYLE} className="flex items-end gap-2 rounded-lg border px-3 py-2 shadow-2xs font-mono">
          <div className="flex items-end gap-1 h-7">
            <span style={{ backgroundColor: 'var(--bg-muted)' }} className="w-2 h-3 rounded-t" />
            <span style={{ backgroundColor: 'var(--accent)', opacity: 0.65 }} className="w-2 h-5 rounded-t" />
            <span style={{ backgroundColor: 'var(--accent)' }} className="w-2 h-7 rounded-t" />
          </div>
          <div className="text-[9px] font-black leading-tight">
            <div className="opacity-55">{s.a}</div>
            <div>{s.b}</div>
          </div>
        </div>
      );

    case 'calc-pad':
      return (
        <div style={CARD_STYLE} className="w-26 rounded-lg border p-2 shadow-2xs font-mono text-center">
          <div style={{ backgroundColor: 'var(--bg-muted)' }} className="mb-1 rounded px-1.5 py-0.5 text-[10px] font-black">
            {s.a}
          </div>
          <div className="text-[8px] font-bold opacity-60">{s.tag}</div>
        </div>
      );

    case 'progress-pct':
      return (
        <div style={CARD_STYLE} className="w-30 rounded-lg border p-2 shadow-2xs font-mono">
          <div className="mb-1 flex justify-between text-[9px] font-black">
            <span>{s.a}</span>
            <span style={{ color: 'var(--accent)' }}>{s.b}</span>
          </div>
          <div style={{ backgroundColor: 'var(--bg-muted)' }} className="h-2 w-full rounded-full overflow-hidden">
            <div style={{ backgroundColor: 'var(--accent)' }} className="h-full w-3/4 rounded-full" />
          </div>
        </div>
      );

    case 'resume':
      return (
        <div style={CARD_STYLE} className="flex w-28 gap-2 rounded-lg border p-2 shadow-2xs">
          <div style={{ backgroundColor: 'var(--bg-muted)' }} className="w-7 rounded p-1 space-y-1">
            <div className="h-3 w-3 rounded-full bg-[var(--accent)] mx-auto" />
            <div className="h-1 w-full rounded bg-current opacity-20" />
          </div>
          <div className="flex-1 space-y-1">
            <div className="h-2 w-full rounded bg-current opacity-30" />
            <div className="h-1.5 w-3/4 rounded bg-current opacity-15" />
            <div className="h-1.5 w-full rounded bg-current opacity-15" />
          </div>
        </div>
      );

    case 'badge-id':
      return (
        <div style={CARD_STYLE} className="flex items-center gap-2 rounded-xl border px-2.5 py-2 shadow-2xs font-mono">
          <span style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }} className="flex h-6 w-6 items-center justify-center rounded-full text-[9px] font-black">
            ●
          </span>
          <div className="text-[8.5px] font-black leading-tight">
            <div>{s.a}</div>
            <div className="opacity-55">{s.b}</div>
          </div>
        </div>
      );

    case 'certificate':
      return (
        <div style={{ ...CARD_STYLE, borderColor: 'var(--border-strong)' }} className="relative flex h-13 w-30 flex-col items-center justify-center rounded-lg border-2 p-2 shadow-2xs">
          <div className="h-1.5 w-14 rounded-full bg-current opacity-25" />
          <div className="mt-1 h-1 w-10 rounded-full bg-current opacity-15" />
          <span style={{ backgroundColor: 'var(--accent)' }} className="mt-1.5 h-3 w-3 rounded-full" />
        </div>
      );

    case 'swatch':
      return (
        <div style={CARD_STYLE} className="flex items-center gap-2 rounded-xl border px-3 py-2 shadow-2xs">
          <div className="flex -space-x-1.5">
            {['#4f46e5', '#f43f5e', '#10b981'].map((hex) => (
              <span key={hex} style={{ backgroundColor: hex, borderColor: 'var(--bg-card)' }} className="h-5 w-5 rounded-full border-2" />
            ))}
          </div>
          <span className="font-mono text-[9px] font-black">AAA</span>
        </div>
      );

    case 'wave':
      return (
        <div style={CARD_STYLE} className="w-30 overflow-hidden rounded-lg border shadow-2xs">
          <svg viewBox="0 0 120 48" className="w-full h-11">
            <path d="M0 32 Q 30 14, 60 28 T 120 22 L120 48 L0 48 Z" fill="var(--accent)" opacity="0.25" />
            <path d="M0 38 Q 35 20, 70 34 T 120 30 L120 48 L0 48 Z" fill="var(--accent)" opacity="0.55" />
          </svg>
        </div>
      );

    case 'doc-sheet':
    default:
      return (
        <div style={CARD_STYLE} className="w-32 rounded-lg border p-2.5 shadow-2xs space-y-1">
          <div className="flex items-center justify-between font-mono text-[8px] font-black">
            <span className="h-2 w-8 rounded-full bg-[var(--accent)] opacity-85" />
            <span className="opacity-60">{s.tag}</span>
          </div>
          <div className="font-mono text-[8px] font-bold opacity-65 truncate">{s.lines?.[0]}</div>
          <div className="h-1.5 w-3/4 rounded-full bg-current opacity-15" />
        </div>
      );
  }
};

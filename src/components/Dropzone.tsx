import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileCheck2, Upload } from 'lucide-react';
import { useVelocityTheme } from '../context/ThemeContext';

interface DropzoneProps {
  accept?: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  title?: string;
  subtitle?: string;
  compact?: boolean;
}

function matchesAccept(file: File, accept?: string): boolean {
  if (!accept || accept.trim() === '*') return true;
  const rules = accept.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (rules.length === 0) return true;
  const fname = file.name.toLowerCase();
  const mime = (file.type || '').toLowerCase();
  return rules.some((rule) => {
    if (rule.startsWith('.')) return fname.endsWith(rule);
    if (rule.endsWith('/*')) return mime.startsWith(rule.slice(0, -1));
    return mime === rule;
  });
}

function getFormatBadges(accept?: string): string[] {
  if (!accept || accept.trim() === '*') return ['Any local file'];
  const lower = accept.toLowerCase();
  const badges: string[] = [];
  if (lower.includes('pdf')) badges.push('PDF');
  if (lower.includes('image/')) badges.push('PNG', 'JPG', 'WebP');
  else {
    if (lower.includes('.png')) badges.push('PNG');
    if (lower.includes('.jpg') || lower.includes('.jpeg')) badges.push('JPG');
    if (lower.includes('.webp')) badges.push('WebP');
  }
  if (lower.includes('.svg')) badges.push('SVG');
  if (lower.includes('.docx')) badges.push('DOCX');
  if (lower.includes('.xlsx')) badges.push('XLSX');
  if (lower.includes('.csv')) badges.push('CSV');
  if (lower.includes('.pptx')) badges.push('PPTX');
  if (lower.includes('video/')) badges.push('MP4', 'WebM', 'MOV');
  if (lower.includes('audio/')) badges.push('MP3', 'WAV', 'OGG');
  if (lower.includes('.zip')) badges.push('ZIP');
  if (lower.includes('.md') || lower.includes('.txt')) badges.push('MD', 'TXT');
  return badges.length > 0 ? Array.from(new Set(badges)).slice(0, 4) : ['Local file'];
}

export const Dropzone: React.FC<DropzoneProps> = ({
  accept,
  multiple = false,
  onFiles,
  title = 'Select file(s) or drop here',
  subtitle = 'Processed 100% locally in your browser — never uploaded',
  compact = false,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const isDoodle = useVelocityTheme() === 'doodle';
  const formatBadges = useMemo(() => getFormatBadges(accept), [accept]);

  const handleFiles = (fileList: FileList | File[] | null) => {
    if (!fileList) return;
    const raw = Array.isArray(fileList) ? fileList : Array.from(fileList);
    const filtered = raw.filter((f) => matchesAccept(f, accept));
    if (filtered.length === 0) return;
    onFiles(multiple ? filtered : [filtered[0]]);
    if (inputRef.current) inputRef.current.value = '';
  };

  // Clipboard Ctrl+V support on full Doodle Dropzone
  useEffect(() => {
    if (!isDoodle || compact) return;
    const onPaste = (e: ClipboardEvent) => {
      const tag = (document.activeElement?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (document.activeElement as HTMLElement)?.isContentEditable) {
        return;
      }
      const files = e.clipboardData?.files;
      if (files && files.length > 0) {
        const valid = Array.from(files).filter((f) => matchesAccept(f, accept));
        if (valid.length > 0) {
          e.preventDefault();
          onFiles(multiple ? valid : [valid[0]]);
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [accept, compact, isDoodle, multiple, onFiles]);

  /* ---- Classic Paper & Midnight Dropzone (unchanged previous design) ---- */
  if (!isDoodle) {
    return (
      <div
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        style={{
          backgroundColor: dragging ? 'var(--bg-muted)' : 'var(--bg-card)',
          borderColor: dragging ? 'var(--accent)' : 'var(--border-strong)',
          borderRadius: 'var(--radius-card)',
        }}
        className={`group cursor-pointer border-2 border-dashed transition-all ${
          compact ? 'px-3.5 py-3.5 sm:px-4 sm:py-4' : 'px-4 py-6 sm:px-6 sm:py-8'
        } flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-3.5 text-center sm:text-left`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          onChange={(e) => handleFiles(e.target.files)}
          className="hidden"
        />
        <div
          style={{
            backgroundColor: 'var(--accent)',
            color: 'var(--accent-fg)',
            border: 'var(--border-w) solid var(--border-strong)',
            boxShadow: 'var(--shadow-sm)',
          }}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-transform group-hover:-rotate-6 group-hover:scale-105"
        >
          <Upload className="h-4 w-4" />
        </div>
        <div>
          <p className="text-xs font-extrabold">{title}</p>
          <p style={{ color: 'var(--text-muted)' }} className="mt-0.5 text-[11px]">
            {subtitle}
          </p>
        </div>
      </div>
    );
  }

  /* ---- Doodle Theme Exclusive Compact Dropzone ---- */
  if (compact) {
    return (
      <div
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        style={{
          backgroundColor: dragging
            ? 'color-mix(in srgb, var(--accent) 10%, var(--bg-card))'
            : 'var(--bg-card)',
          borderColor: dragging ? 'var(--accent)' : 'var(--border-strong)',
          borderRadius: 'var(--radius-card)',
          boxShadow: 'var(--shadow-sm)',
        }}
        className="group cursor-pointer border-[1.5px] p-3 transition-all hover:-translate-y-0.5"
      >
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          onChange={(e) => handleFiles(e.target.files)}
          className="hidden"
        />
        <div
          style={{
            backgroundColor: 'color-mix(in srgb, var(--cat-pdf) 8%, var(--bg-muted))',
            borderColor: dragging ? 'var(--accent)' : 'var(--border-app)',
          }}
          className="vel-hatch flex items-center justify-between gap-3 rounded-xl border-2 border-dashed px-3.5 py-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              style={{
                backgroundColor: 'var(--bg-card)',
                color: 'var(--text-main)',
                borderColor: 'var(--border-strong)',
                boxShadow: '2px 2px 0px #18181b',
              }}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-[1.5px] -rotate-3 transition-transform group-hover:rotate-0"
            >
              <Upload className="h-4 w-4" />
            </div>
            <div className="min-w-0 text-left">
              <p className="truncate text-xs font-black">{title}</p>
              <p style={{ color: 'var(--text-muted)' }} className="truncate text-[11px]">
                {subtitle}
              </p>
            </div>
          </div>
          <span
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
              borderColor: 'var(--border-strong)',
              boxShadow: '2px 2px 0px #18181b',
            }}
            className="shrink-0 rounded-xl border-[1.5px] px-3 py-1.5 text-[11px] font-extrabold transition-transform group-hover:-translate-y-0.5"
          >
            {multiple ? 'Add files' : 'Choose'}
          </span>
        </div>
      </div>
    );
  }

  /* ---- Doodle Theme Exclusive Framed Guided Studio Dropzone ---- */
  return (
    <div
      onClick={() => inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        handleFiles(e.dataTransfer.files);
      }}
      style={{
        backgroundColor: 'var(--bg-card)',
        borderColor: dragging ? 'var(--accent)' : 'var(--border-strong)',
        borderRadius: 'var(--radius-card)',
        boxShadow: dragging ? '4px 4px 0px var(--accent)' : 'var(--shadow-sm)',
      }}
      className={`group cursor-pointer border-[1.5px] p-3 transition-all duration-200 ${
        dragging ? 'scale-[0.995]' : 'hover:shadow-[3px_3px_0px_#18181b]'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        onChange={(e) => handleFiles(e.target.files)}
        className="hidden"
      />

      {/* Framed Pastel Hatched Drop Stage */}
      <div
        style={{
          backgroundColor: dragging
            ? 'color-mix(in srgb, var(--accent) 12%, var(--bg-card))'
            : 'color-mix(in srgb, var(--cat-pdf) 10%, var(--bg-muted))',
          borderColor: dragging ? 'var(--accent)' : 'var(--border-app)',
        }}
        className="vel-hatch rounded-xl border-2 border-dashed px-4 py-6 sm:px-6 sm:py-10 flex flex-col items-center justify-center text-center transition-colors"
      >
        {/* Top Format Hint Pills */}
        <div className="mb-4 flex flex-wrap items-center justify-center gap-1.5">
          {formatBadges.map((fmt) => (
            <span
              key={fmt}
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-app)',
                color: 'var(--text-main)',
              }}
              className="rounded-md border px-2 py-0.5 font-mono text-[10px] font-extrabold shadow-2xs"
            >
              {fmt}
            </span>
          ))}
          {multiple && (
            <span
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent) 14%, var(--bg-card))',
                borderColor: 'var(--accent)',
                color: 'var(--accent)',
              }}
              className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-extrabold"
            >
              <FileCheck2 className="h-3 w-3" /> Multi-file
            </span>
          )}
        </div>

        {/* Tilted Floating Icon Card */}
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            color: dragging ? 'var(--accent)' : 'var(--text-main)',
            borderColor: 'var(--border-strong)',
            boxShadow: '3px 3px 0px #18181b',
          }}
          className={`mb-4 flex h-12 w-12 items-center justify-center rounded-xl border-[1.5px] transition-transform duration-200 ${
            dragging ? 'rotate-0 scale-110' : '-rotate-6 group-hover:rotate-0 group-hover:scale-105'
          }`}
        >
          <Upload className="h-5 w-5" />
        </div>

        <h3 className="text-base sm:text-xl font-black tracking-tight">
          {dragging ? 'Release to load files cleanly!' : title}
        </h3>
        <p style={{ color: 'var(--text-muted)' }} className="mt-1 max-w-md text-xs sm:text-[13px]">
          {subtitle}
        </p>

        {/* Pressable Tactile CTA Button + Ctrl+V */}
        <div className="mt-4 sm:mt-5 flex flex-wrap items-center justify-center gap-3 text-xs">
          <span
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
              borderColor: 'var(--border-strong)',
              boxShadow: '2.5px 2.5px 0px #18181b',
            }}
            className="rounded-xl border-[1.5px] px-5 py-2.5 sm:py-2 text-xs font-extrabold transition-all group-hover:-translate-y-0.5 group-hover:shadow-[3.5px_3.5px_0px_#18181b]"
          >
            {multiple ? 'Choose files' : 'Choose file'}
          </span>
          <span style={{ color: 'var(--text-muted)' }} className="hidden sm:inline-flex items-center gap-1 text-xs font-semibold">
            or paste
            <kbd
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)', color: 'var(--text-main)' }}
              className="rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold shadow-2xs"
            >
              Ctrl
            </kbd>
            <kbd
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)', color: 'var(--text-main)' }}
              className="rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold shadow-2xs"
            >
              V
            </kbd>
          </span>
        </div>

        <div className="mt-4 inline-flex items-center gap-1.5 text-[11px] font-semibold">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          <span style={{ color: 'var(--text-muted)' }}>100% offline • Your files stay on this device</span>
        </div>
      </div>
    </div>
  );
};

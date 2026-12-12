import React, { useEffect, useRef, useState } from 'react';
import { PDFDocument } from '@cantoo/pdf-lib';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Download,
  FileDown,
  FilePlus2,
  FileText,
  GripVertical,
  Layers,
  Loader2,
  Lock,
  Minimize2,
  RotateCcw,
  Scissors,
  Sparkles,
  Stamp,
  Trash2,
} from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { PrimaryButton } from '../../components/UiPrimitives';
import { useToast } from '../../context/ToastContext';
import { useToolHandoff, useReceiveHandoffFiles } from '../../context/ToolHandoffContext';
import { formatBytes, downloadBlob, stripExtension } from '../../utils/fileHelpers';
import { pdfBytesToBlob } from '../../utils/pdfClient';
import { renderPdfFirstPageThumbnail, yieldToUiFrame } from './pdfThumb';

interface PdfQueueItem {
  id: string;
  file: File;
  pages: number;
  encrypted?: boolean;
  thumbUrl: string | null;
  thumbLoading: boolean;
}

type MergeStage = 'idle' | 'merging' | 'saving' | 'downloading' | 'done';

interface MergeProgress {
  stage: MergeStage;
  percent: number;
  headline: string;
  detail: string;
}

interface MergedResult {
  blob: Blob;
  file: File;
  filename: string;
  totalPages: number;
  sourceCount: number;
  durationMs: number;
}

const RECOMMENDATIONS: {
  id: string;
  title: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
  highlightLarge?: boolean;
}[] = [
  {
    id: 'compress-pdf',
    title: 'Compress PDF',
    subtitle: 'Shrink file size for email or uploads',
    icon: Minimize2,
    highlightLarge: true,
  },
  {
    id: 'pdf-to-word',
    title: 'PDF to Word (DOCX)',
    subtitle: 'Convert merged PDF to editable Word doc',
    icon: FileText,
  },
  {
    id: 'watermark-numbers-pdf',
    title: 'Page Numbers & Watermark',
    subtitle: 'Add Page 1 of N or custom stamps',
    icon: Stamp,
  },
  {
    id: 'pdf-protect',
    title: 'Protect with Password',
    subtitle: 'Lock with AES-256 encryption',
    icon: Lock,
  },
  {
    id: 'organize-pdf',
    title: 'Organize Pages',
    subtitle: 'Rotate, reorder, or delete pages',
    icon: Layers,
  },
  {
    id: 'split-pdf',
    title: 'Split / Extract Pages',
    subtitle: 'Extract a range or separate pages',
    icon: Scissors,
  },
];

export const MergePdfTool: React.FC = () => {
  const { showToast } = useToast();
  const { handoffFile } = useToolHandoff();
  const [pdfs, setPdfs] = useState<PdfQueueItem[]>([]);
  const [outputName, setOutputName] = useState('velocity-merged.pdf');
  const [err, setErr] = useState('');
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [progress, setProgress] = useState<MergeProgress>({
    stage: 'idle',
    percent: 0,
    headline: '',
    detail: '',
  });
  const [result, setResult] = useState<MergedResult | null>(null);
  const idSeq = useRef(0);
  const addInputRef = useRef<HTMLInputElement>(null);

  const busy = progress.stage === 'merging' || progress.stage === 'saving' || progress.stage === 'downloading';

  // Auto-suggest output name from first PDF when queue starts empty
  useEffect(() => {
    if (pdfs.length === 0) {
      setOutputName('velocity-merged.pdf');
    } else if (pdfs.length > 0 && outputName === 'velocity-merged.pdf') {
      setOutputName(`${stripExtension(pdfs[0].file.name)}-merged.pdf`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdfs.length]);

  const addFiles = async (incoming: File[]) => {
    setErr('');
    setResult(null);
    const added: PdfQueueItem[] = [];

    for (const file of incoming) {
      if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
        continue;
      }
      try {
        const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
        const itemId = `pdf-${++idSeq.current}`;
        added.push({
          id: itemId,
          file,
          pages: doc.getPageCount(),
          encrypted: doc.isEncrypted,
          thumbUrl: null,
          thumbLoading: true,
        });
      } catch {
        setErr(`Could not read "${file.name}". It may be corrupted or unsupported.`);
      }
    }

    if (added.length === 0) return;

    setPdfs((prev) => [...prev, ...added]);

    // Generate page-1 thumbnails asynchronously without blocking interaction
    for (const item of added) {
      renderPdfFirstPageThumbnail(item.file).then((thumbUrl) => {
        setPdfs((prev) =>
          prev.map((p) => (p.id === item.id ? { ...p, thumbUrl, thumbLoading: false } : p))
        );
      });
    }
  };

  useReceiveHandoffFiles('merge-pdf', (fs) => {
    void addFiles(fs);
  });

  const moveItem = (idx: number, dir: -1 | 1) => {
    setPdfs((prev) => {
      const next = [...prev];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const reorderByDrop = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    setPdfs((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const removeItem = (id: string) => {
    setPdfs((prev) => prev.filter((p) => p.id !== id));
    setResult(null);
  };

  const clearAll = () => {
    setPdfs([]);
    setResult(null);
    setErr('');
    setProgress({ stage: 'idle', percent: 0, headline: '', detail: '' });
  };

  const mergeAndDownload = async () => {
    if (pdfs.length < 2 || busy) return;
    setErr('');
    setResult(null);
    const startedAt = performance.now();
    const totalPagesAll = pdfs.reduce((sum, p) => sum + p.pages, 0);
    let copiedPagesCount = 0;

    try {
      setProgress({
        stage: 'merging',
        percent: 4,
        headline: 'Starting local PDF merge...',
        detail: `Preparing ${pdfs.length} files (${totalPagesAll} pages)`,
      });
      await yieldToUiFrame();

      const out = await PDFDocument.create();

      for (let fileIdx = 0; fileIdx < pdfs.length; fileIdx++) {
        const item = pdfs[fileIdx];
        setProgress({
          stage: 'merging',
          percent: Math.max(5, Math.round((copiedPagesCount / Math.max(1, totalPagesAll)) * 75)),
          headline: `Reading & merging file ${fileIdx + 1} of ${pdfs.length}`,
          detail: `${item.file.name} (${item.pages} pages • ${formatBytes(item.file.size)})`,
        });
        await yieldToUiFrame();

        const buffer = await item.file.arrayBuffer();
        const src = await PDFDocument.load(buffer, { ignoreEncryption: true });
        const indices = src.getPageIndices();

        // Copy pages in chunks so huge PDFs update progress smoothly without freezing
        const CHUNK_SIZE = 20;
        for (let start = 0; start < indices.length; start += CHUNK_SIZE) {
          const slice = indices.slice(start, start + CHUNK_SIZE);
          const copied = await out.copyPages(src, slice);
          copied.forEach((pg) => out.addPage(pg));
          copiedPagesCount += slice.length;

          const pct = Math.min(76, Math.round((copiedPagesCount / Math.max(1, totalPagesAll)) * 76));
          setProgress({
            stage: 'merging',
            percent: pct,
            headline: `Merging file ${fileIdx + 1} of ${pdfs.length}: ${item.file.name}`,
            detail: `Copied ${copiedPagesCount} of ${totalPagesAll} pages (${pct}%)`,
          });
          await yieldToUiFrame();
        }
      }

      setProgress({
        stage: 'saving',
        percent: 84,
        headline: 'Building final merged PDF...',
        detail: `Assembling ${totalPagesAll} pages into a single PDF document`,
      });
      await yieldToUiFrame();

      const mergedBytes = await out.save();

      const cleanName = outputName.trim()
        ? outputName.trim().toLowerCase().endsWith('.pdf')
          ? outputName.trim()
          : `${outputName.trim()}.pdf`
        : 'velocity-merged.pdf';

      const blob = pdfBytesToBlob(mergedBytes);
      const mergedFile = new File([blob], cleanName, { type: 'application/pdf' });

      setProgress({
        stage: 'downloading',
        percent: 96,
        headline: 'Preparing & starting download...',
        detail: `${cleanName} (${formatBytes(blob.size)}) — handing off to browser`,
      });
      await yieldToUiFrame();

      downloadBlob(blob, cleanName);
      const durationMs = Math.round(performance.now() - startedAt);

      setProgress({
        stage: 'done',
        percent: 100,
        headline: 'Merge complete & download started!',
        detail: `${cleanName} • ${formatBytes(blob.size)} • ${totalPagesAll} pages`,
      });

      setResult({
        blob,
        file: mergedFile,
        filename: cleanName,
        totalPages: totalPagesAll,
        sourceCount: pdfs.length,
        durationMs,
      });

      showToast(`Downloading ${cleanName} (${formatBytes(blob.size)})`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Merge failed. One of the PDFs may be password-protected.');
      setProgress({ stage: 'idle', percent: 0, headline: '', detail: '' });
    }
  };

  const totalPages = pdfs.reduce((sum, p) => sum + p.pages, 0);
  const totalBytes = pdfs.reduce((sum, p) => sum + p.file.size, 0);
  const isLargeOutput = result ? result.blob.size > 2 * 1024 * 1024 : false;

  return (
    <div className="space-y-3.5 sm:space-y-5">
      <input
        ref={addInputRef}
        type="file"
        accept=".pdf,application/pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          const fs = Array.from(e.target.files ?? []);
          if (fs.length > 0) void addFiles(fs);
          e.target.value = '';
        }}
      />

      <div className={pdfs.length > 0 ? 'hidden sm:block' : ''}>
        <Dropzone
          accept=".pdf,application/pdf"
          multiple
          onFiles={addFiles}
          compact={pdfs.length > 0}
          title={pdfs.length > 0 ? 'Add more PDFs to the merge queue' : 'Drop two or more PDFs to merge'}
          subtitle="Select multiple PDFs at once • Drag cards to reorder • 100% local in your browser"
        />
      </div>

      {err && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-500">
          {err}
        </div>
      )}

      {/* Live Merge & Download Progress Banner */}
      {(busy || progress.stage === 'done') && (
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: progress.stage === 'done' ? '#10b981' : 'var(--accent)',
          }}
          className="v-card border-2 p-4 sm:p-5 space-y-3 animate-enter"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                style={{
                  backgroundColor:
                    progress.stage === 'done'
                      ? 'rgba(16, 185, 129, 0.14)'
                      : 'color-mix(in srgb, var(--accent) 16%, transparent)',
                  color: progress.stage === 'done' ? '#10b981' : 'var(--accent)',
                }}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              >
                {progress.stage === 'done' ? (
                  <CheckCircle2 className="h-5 w-5" />
                ) : progress.stage === 'downloading' ? (
                  <FileDown className="h-5 w-5 animate-bounce" />
                ) : (
                  <Loader2 className="h-5 w-5 animate-spin" />
                )}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-black">{progress.headline}</span>
                  <span
                    style={{ backgroundColor: 'var(--bg-muted)', color: 'var(--text-muted)' }}
                    className="rounded-full px-2 py-0.5 font-mono text-[10px] font-bold"
                  >
                    {progress.stage === 'merging'
                      ? 'Step 1/3 • Merging'
                      : progress.stage === 'saving'
                        ? 'Step 2/3 • Building PDF'
                        : progress.stage === 'downloading'
                          ? 'Step 3/3 • Downloading'
                          : 'Completed'}
                  </span>
                </div>
                <p style={{ color: 'var(--text-muted)' }} className="mt-0.5 text-xs">
                  {progress.detail}
                </p>
              </div>
            </div>

            <div className="font-mono text-lg font-black tabular-nums">{progress.percent}%</div>
          </div>

          {/* Progress bar */}
          <div
            style={{ backgroundColor: 'var(--bg-muted)' }}
            className="h-2.5 w-full overflow-hidden rounded-full border border-[var(--border-app)]"
          >
            <div
              style={{
                width: `${progress.percent}%`,
                backgroundColor: progress.stage === 'done' ? '#10b981' : 'var(--accent)',
              }}
              className="h-full rounded-full transition-all duration-200 ease-out"
            />
          </div>

          {/* Post-merge actions + Download Again */}
          {result && progress.stage === 'done' && (
            <div className="pt-2 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--border-app)] pt-3">
                <div style={{ color: 'var(--text-muted)' }} className="text-[11px] font-mono">
                  Merged {result.sourceCount} PDFs ({result.totalPages} pages) in{' '}
                  {(result.durationMs / 1000).toFixed(2)}s • Check your browser downloads bar
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      downloadBlob(result.blob, result.filename);
                      showToast(`Re-downloading ${result.filename}`);
                    }}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold"
                  >
                    <Download className="h-3.5 w-3.5" /> Download Again
                  </button>
                  <button
                    type="button"
                    onClick={clearAll}
                    style={{ backgroundColor: 'var(--bg-card)' }}
                    className="v-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> New Merge
                  </button>
                </div>
              </div>

              {/* Direct Tool Handoff Recommendations */}
              <div
                style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
                className="rounded-xl border p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold">
                    <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                    Continue with this merged PDF in another tool
                  </div>
                  <span style={{ color: 'var(--text-muted)' }} className="text-[10px] font-mono">
                    1-click direct transfer
                  </span>
                </div>

                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {RECOMMENDATIONS.map((rec) => {
                    const Icon = rec.icon;
                    const highlight = rec.highlightLarge && isLargeOutput;
                    return (
                      <button
                        key={rec.id}
                        type="button"
                        onClick={() => handoffFile(result.file, rec.id)}
                        style={{
                          backgroundColor: 'var(--bg-card)',
                          borderColor: highlight ? 'var(--accent)' : 'var(--border-app)',
                        }}
                        className="v-card v-card-hover group flex items-center justify-between gap-2.5 p-2.5 text-left"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            style={{ backgroundColor: 'var(--bg-muted)' }}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-app)]"
                          >
                            <Icon className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-extrabold">{rec.title}</span>
                              {highlight && (
                                <span
                                  style={{
                                    backgroundColor: 'var(--accent)',
                                    color: 'var(--accent-fg)',
                                  }}
                                  className="shrink-0 rounded px-1 py-0.5 text-[9px] font-black uppercase"
                                >
                                  Recommended
                                </span>
                              )}
                            </div>
                            <p style={{ color: 'var(--text-muted)' }} className="truncate text-[10.5px]">
                              {rec.subtitle}
                            </p>
                          </div>
                        </div>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:opacity-100" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Selected PDFs Queue & Card Grid */}
      {pdfs.length > 0 && (
        <div className="v-card p-3.5 sm:p-5 space-y-3.5 sm:space-y-4">
          {/* Toolbar */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-3 border-b border-[var(--border-app)] pb-3 sm:pb-3.5">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span className="text-sm font-black">Merge Queue</span>
              <span
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="rounded-full border border-[var(--border-app)] px-2 sm:px-2.5 py-0.5 font-mono text-[10.5px] sm:text-[11px] font-bold"
              >
                {pdfs.length} {pdfs.length === 1 ? 'file' : 'files'}
              </span>
              <span
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="rounded-full border border-[var(--border-app)] px-2 sm:px-2.5 py-0.5 font-mono text-[10.5px] sm:text-[11px] font-bold"
              >
                {totalPages} {totalPages === 1 ? 'page' : 'pages'}
              </span>
              <span
                style={{ backgroundColor: 'var(--bg-muted)', color: 'var(--text-muted)' }}
                className="rounded-full border border-[var(--border-app)] px-2 sm:px-2.5 py-0.5 font-mono text-[10.5px] sm:text-[11px] font-bold"
              >
                {formatBytes(totalBytes)}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => addInputRef.current?.click()}
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="v-btn sm:hidden ml-auto inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-extrabold"
              >
                <FilePlus2 className="h-3.5 w-3.5" /> + Add
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <input
                type="text"
                value={outputName}
                onChange={(e) => setOutputName(e.target.value)}
                aria-label="Merged output filename"
                placeholder="velocity-merged.pdf"
                className="min-w-[140px] flex-1 sm:flex-none sm:w-52 px-2.5 py-1.5 font-mono text-xs"
              />
              {pdfs.length > 1 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPdfs((p) => [...p].reverse())}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn px-2.5 py-1.5 text-xs font-bold disabled:opacity-40"
                >
                  Reverse
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={clearAll}
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="v-btn px-2.5 py-1.5 text-xs font-bold text-rose-500 disabled:opacity-40"
              >
                Clear
              </button>
              <PrimaryButton
                disabled={pdfs.length < 2 || busy}
                onClick={mergeAndDownload}
                icon={busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : undefined}
                className="hidden md:inline-flex"
              >
                {busy ? 'Processing...' : pdfs.length < 2 ? 'Add 1 more PDF' : 'Merge & Download'}
              </PrimaryButton>
            </div>
          </div>

          {/* Rich File Cards Grid */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {pdfs.map((item, idx) => {
              const isDragging = dragIdx === idx;
              const isDropTarget = dragOverIdx === idx && dragIdx !== idx;

              return (
                <div
                  key={item.id}
                  draggable={!busy}
                  onDragStart={() => setDragIdx(idx)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragOverIdx !== idx) setDragOverIdx(idx);
                  }}
                  onDragLeave={() => {
                    if (dragOverIdx === idx) setDragOverIdx(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragIdx !== null) reorderByDrop(dragIdx, idx);
                    setDragIdx(null);
                    setDragOverIdx(null);
                  }}
                  onDragEnd={() => {
                    setDragIdx(null);
                    setDragOverIdx(null);
                  }}
                  style={{
                    backgroundColor: 'var(--bg-muted)',
                    borderColor: isDropTarget ? 'var(--accent)' : 'var(--border-app)',
                  }}
                  className={`v-card flex flex-col justify-between gap-3 p-3 transition-all ${
                    isDragging ? 'opacity-50 scale-[0.98]' : ''
                  } ${isDropTarget ? 'ring-2 ring-[var(--accent)]' : ''}`}
                >
                  {/* Card Top Bar */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                        className="inline-flex h-5 min-w-[24px] items-center justify-center rounded-md px-1.5 font-mono text-[10px] font-black"
                      >
                        #{idx + 1}
                      </span>
                      <span
                        style={{ color: 'var(--text-muted)' }}
                        className="hidden sm:inline-flex cursor-grab items-center gap-0.5 text-[10px] font-mono active:cursor-grabbing"
                        title="Drag card to reorder"
                      >
                        <GripVertical className="h-3.5 w-3.5" />
                        Drag
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-1">
                      <button
                        type="button"
                        disabled={idx === 0 || busy}
                        onClick={() => moveItem(idx, -1)}
                        title="Move earlier"
                        style={{ backgroundColor: 'var(--bg-card)' }}
                        className="v-btn p-2 sm:p-1 disabled:opacity-30"
                      >
                        <ArrowUp className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === pdfs.length - 1 || busy}
                        onClick={() => moveItem(idx, 1)}
                        title="Move later"
                        style={{ backgroundColor: 'var(--bg-card)' }}
                        className="v-btn p-2 sm:p-1 disabled:opacity-30"
                      >
                        <ArrowDown className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => removeItem(item.id)}
                        title="Remove PDF"
                        style={{ backgroundColor: 'var(--bg-card)' }}
                        className="v-btn p-2 sm:p-1 text-rose-500 disabled:opacity-30"
                      >
                        <Trash2 className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                      </button>
                    </div>
                  </div>

                  {/* Card Body: Page 1 Thumbnail + Details */}
                  <div className="flex items-start gap-3">
                    <div
                      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)' }}
                      className="flex h-24 w-[72px] shrink-0 items-center justify-center overflow-hidden rounded-lg border shadow-xs"
                    >
                      {item.thumbUrl ? (
                        <img
                          src={item.thumbUrl}
                          alt={`${item.file.name} page 1`}
                          className="h-full w-full object-cover object-top"
                        />
                      ) : item.thumbLoading ? (
                        <Loader2 style={{ color: 'var(--text-muted)' }} className="h-4 w-4 animate-spin" />
                      ) : (
                        <FileText className="h-6 w-6 text-rose-400" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="line-clamp-2 break-all text-xs font-extrabold leading-snug" title={item.file.name}>
                        {item.file.name}
                      </p>
                      <div className="flex flex-wrap gap-1.5 font-mono text-[10px] font-bold">
                        <span
                          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)' }}
                          className="rounded-md border px-1.5 py-0.5"
                        >
                          {item.pages} {item.pages === 1 ? 'page' : 'pages'}
                        </span>
                        <span
                          style={{
                            backgroundColor: 'var(--bg-card)',
                            borderColor: 'var(--border-app)',
                            color: 'var(--text-muted)',
                          }}
                          className="rounded-md border px-1.5 py-0.5"
                        >
                          {formatBytes(item.file.size)}
                        </span>
                        {item.encrypted && (
                          <span className="rounded-md border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-amber-500">
                            Protected
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Thumb-Zone Mobile Sticky Bottom CTA */}
      {pdfs.length >= 1 && (
        <div
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)', boxShadow: 'var(--shadow-md)' }}
          className="md:hidden sticky bottom-2.5 z-30 vel-safe-bottom flex items-center justify-between gap-3 rounded-2xl border p-2.5 backdrop-blur-md"
        >
          <div className="min-w-0 text-xs">
            <div className="font-black">
              {pdfs.length === 1 ? '1 PDF ready — add 1 more' : `${pdfs.length} PDFs • ${totalPages} pages`}
            </div>
            <div style={{ color: 'var(--text-muted)' }} className="truncate font-mono text-[10.5px]">
              {outputName || 'velocity-merged.pdf'}
            </div>
          </div>
          {pdfs.length < 2 ? (
            <PrimaryButton
              disabled={busy}
              onClick={() => addInputRef.current?.click()}
              icon={<FilePlus2 className="h-3.5 w-3.5" />}
              className="shrink-0 py-2.5"
            >
              Add PDF
            </PrimaryButton>
          ) : (
            <PrimaryButton
              disabled={busy}
              onClick={mergeAndDownload}
              icon={busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : undefined}
              className="shrink-0 py-2.5"
            >
              {busy ? `${progress.percent}%` : 'Merge PDF'}
            </PrimaryButton>
          )}
        </div>
      )}
    </div>
  );
};

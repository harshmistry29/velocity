import React, { useState } from 'react';
import { PDFDocument } from '@cantoo/pdf-lib';
import JSZip from 'jszip';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  FileCheck2,
  FileDown,
  FileText,
  Info,
  Layers,
  Loader2,
  Lock,
  Merge,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Stamp,
  Trash2,
} from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { PrimaryButton } from '../../components/UiPrimitives';
import { useToast } from '../../context/ToastContext';
import { useReceiveHandoffFiles, useToolHandoff } from '../../context/ToolHandoffContext';
import { canvasToBlob, downloadBlob, formatBytes, stripExtension } from '../../utils/fileHelpers';
import { pdfBytesToBlob, pdfjsLib } from '../../utils/pdfClient';
import { renderPdfFirstPageThumbnail, yieldToUiFrame } from './pdfThumb';

type CompressionPreset = 'smart' | 'lossless' | 'balanced' | 'strong' | 'extreme' | 'custom';

interface PdfCompressItem {
  id: string;
  file: File;
  pages: number;
  thumbUrl: string | null;
  thumbLoading: boolean;
}

interface CompressedFileResult {
  sourceName: string;
  outputName: string;
  originalSize: number;
  compressedSize: number;
  bytes: Uint8Array;
  file: File;
  blob: Blob;
  methodUsed: 'lossless' | 'raster' | 'original';
  note?: string;
  rasterTestedSize?: number;
}

interface CompressProgress {
  stage: 'idle' | 'analyzing' | 'compressing' | 'finalizing' | 'done';
  percent: number;
  headline: string;
  detail: string;
}

const PRESETS: {
  id: CompressionPreset;
  label: string;
  badge: string;
  desc: string;
  quality?: number;
  scale?: number;
}[] = [
  {
    id: 'smart',
    label: 'Smart Auto',
    badge: 'Recommended',
    desc: 'Tests lossless & balanced shrink, then keeps whichever is smallest.',
    quality: 0.72,
    scale: 1.25,
  },
  {
    id: 'lossless',
    label: 'Lossless Text',
    badge: 'Crisp Text',
    desc: 'Strips PDF bloat & keeps 100% selectable text and sharp vectors.',
  },
  {
    id: 'balanced',
    label: 'Balanced',
    badge: '70% • 1.25x',
    desc: 'Great for mixed docs & slides without visible blur.',
    quality: 0.7,
    scale: 1.25,
  },
  {
    id: 'strong',
    label: 'Strong Shrink',
    badge: '50% • 1.0x',
    desc: 'Best for scanned PDFs, receipts, and image-heavy files.',
    quality: 0.5,
    scale: 1.0,
  },
  {
    id: 'extreme',
    label: 'Extreme',
    badge: '32% • 0.75x',
    desc: 'Maximum size reduction for strict upload portals.',
    quality: 0.32,
    scale: 0.75,
  },
  {
    id: 'custom',
    label: 'Custom',
    badge: 'Manual',
    desc: 'Fine-tune exact JPEG quality and render DPI scale.',
  },
];

const NEXT_TOOL_RECS: {
  id: string;
  title: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  {
    id: 'pdf-protect',
    title: 'Protect with Password',
    subtitle: 'Lock with AES-256 encryption',
    icon: Lock,
  },
  {
    id: 'merge-pdf',
    title: 'Merge with Other PDFs',
    subtitle: 'Combine into a larger document',
    icon: Merge,
  },
  {
    id: 'pdf-to-word',
    title: 'PDF to Word (DOCX)',
    subtitle: 'Extract text to editable Word',
    icon: FileText,
  },
  {
    id: 'watermark-numbers-pdf',
    title: 'Watermark & Page Numbers',
    subtitle: 'Add stamps or Page X of Y',
    icon: Stamp,
  },
  {
    id: 'organize-pdf',
    title: 'Organize Pages',
    subtitle: 'Reorder, rotate, or delete pages',
    icon: Layers,
  },
  {
    id: 'split-pdf',
    title: 'Split / Extract Pages',
    subtitle: 'Pull out specific page ranges',
    icon: Scissors,
  },
];

async function runLosslessOptimize(buffer: ArrayBuffer): Promise<Uint8Array> {
  const src = await PDFDocument.load(buffer, { ignoreEncryption: true });
  const clean = await PDFDocument.create();
  const copied = await clean.copyPages(src, src.getPageIndices());
  copied.forEach((p) => clean.addPage(p));
  return clean.save({ useObjectStreams: true });
}

async function runRasterCompress(
  buffer: ArrayBuffer,
  quality: number,
  scale: number,
  onPage: (pageNum: number, totalPages: number) => void
): Promise<Uint8Array> {
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)) }).promise;
  const out = await PDFDocument.create();
  for (let i = 1; i <= pdf.numPages; i++) {
    onPage(i, pdf.numPages);
    await yieldToUiFrame();
    const page = await pdf.getPage(i);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
      const jpgBlob = await canvasToBlob(canvas, 'image/jpeg', quality);
      const img = await out.embedJpg(await jpgBlob.arrayBuffer());
      const origVp = page.getViewport({ scale: 1 });
      const pg = out.addPage([origVp.width, origVp.height]);
      pg.drawImage(img, { x: 0, y: 0, width: origVp.width, height: origVp.height });
    }
  }
  void pdf.cleanup();
  return out.save({ useObjectStreams: true });
}

export const CompressPdfTool: React.FC = () => {
  const { showToast } = useToast();
  const { handoffFile } = useToolHandoff();

  const [items, setItems] = useState<PdfCompressItem[]>([]);
  const [preset, setPreset] = useState<CompressionPreset>('smart');
  const [customQuality, setCustomQuality] = useState(0.65);
  const [customScale, setCustomScale] = useState(1.25);
  const [autoDownload, setAutoDownload] = useState(true);
  const [err, setErr] = useState('');
  const [progress, setProgress] = useState<CompressProgress>({
    stage: 'idle',
    percent: 0,
    headline: '',
    detail: '',
  });
  const [results, setResults] = useState<CompressedFileResult[]>([]);
  const [downloadedOnce, setDownloadedOnce] = useState(false);

  const busy =
    progress.stage === 'analyzing' ||
    progress.stage === 'compressing' ||
    progress.stage === 'finalizing';

  const addFiles = async (incoming: File[]) => {
    setErr('');
    setResults([]);
    setDownloadedOnce(false);
    setProgress({ stage: 'idle', percent: 0, headline: '', detail: '' });

    const added: PdfCompressItem[] = [];
    for (const file of incoming) {
      if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
        continue;
      }
      try {
        const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
        added.push({
          id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          file,
          pages: doc.getPageCount(),
          thumbUrl: null,
          thumbLoading: true,
        });
      } catch {
        setErr(`Could not read "${file.name}". It may be corrupted or encrypted.`);
      }
    }

    if (added.length === 0) return;

    setItems((prev) => [...prev, ...added]);
    showToast(
      added.length === 1
        ? `Selected ${added[0].file.name} (${added[0].pages} pages • ${formatBytes(added[0].file.size)})`
        : `Added ${added.length} PDFs to compress queue`
    );

    for (const item of added) {
      renderPdfFirstPageThumbnail(item.file).then((thumbUrl) => {
        setItems((prev) =>
          prev.map((x) => (x.id === item.id ? { ...x, thumbUrl, thumbLoading: false } : x))
        );
      });
    }
  };

  useReceiveHandoffFiles('compress-pdf', (fs) => {
    setItems([]);
    void addFiles(fs);
  });

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((x) => x.id !== id));
    setResults([]);
    setProgress({ stage: 'idle', percent: 0, headline: '', detail: '' });
  };

  const clearAll = () => {
    setItems([]);
    setResults([]);
    setErr('');
    setDownloadedOnce(false);
    setProgress({ stage: 'idle', percent: 0, headline: '', detail: '' });
  };

  const activeQuality =
    preset === 'custom'
      ? customQuality
      : PRESETS.find((p) => p.id === preset)?.quality ?? 0.7;
  const activeScale =
    preset === 'custom'
      ? customScale
      : PRESETS.find((p) => p.id === preset)?.scale ?? 1.25;

  const triggerDownloadAll = async (list: CompressedFileResult[]) => {
    if (list.length === 0) return;
    if (list.length === 1) {
      downloadBlob(list[0].blob, list[0].outputName);
      showToast(`Downloading ${list[0].outputName} (${formatBytes(list[0].compressedSize)})`);
    } else {
      const zip = new JSZip();
      list.forEach((r) => zip.file(r.outputName, r.bytes));
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(zipBlob, 'velocity-compressed-pdfs.zip');
      showToast(`Downloading velocity-compressed-pdfs.zip (${formatBytes(zipBlob.size)})`);
    }
    setDownloadedOnce(true);
  };

  const compressAll = async () => {
    if (items.length === 0 || busy) return;
    setErr('');
    setResults([]);
    setDownloadedOnce(false);

    const outResults: CompressedFileResult[] = [];

    try {
      for (let idx = 0; idx < items.length; idx++) {
        const item = items[idx];
        const origSize = item.file.size;
        const outputName = `${stripExtension(item.file.name)}-compressed.pdf`;

        setProgress({
          stage: 'analyzing',
          percent: Math.round((idx / items.length) * 100) + 5,
          headline: `Analyzing ${item.file.name} (${idx + 1}/${items.length})`,
          detail: `Running lossless structure optimization (${item.pages} pages • ${formatBytes(origSize)})`,
        });
        await yieldToUiFrame();

        const rawBuf = await item.file.arrayBuffer();
        const rawBytes = new Uint8Array(rawBuf);
        const losslessBytes = await runLosslessOptimize(rawBuf);

        let chosenBytes: Uint8Array = losslessBytes;
        let methodUsed: CompressedFileResult['methodUsed'] = 'lossless';
        let note: string | undefined;
        let rasterTestedSize: number | undefined;

        const isTinyVectorPdf = origSize < 160 * 1024 && origSize / Math.max(1, item.pages) < 120 * 1024;

        if (preset === 'lossless') {
          if (losslessBytes.length >= origSize) {
            chosenBytes = rawBytes;
            methodUsed = 'original';
            note = 'This PDF is already losslessly compact — kept original crisp file.';
          } else {
            note = 'Lossless cleanup removed unused PDF overhead while keeping text selectable.';
          }
        } else {
          // Run rasterization unless Smart Auto sees an already tiny vector PDF?
          // Even for tiny PDFs, if user explicitly picked balanced/strong/extreme/custom, test it or guard against bloat!
          const shouldTestRaster = preset !== 'smart' || !isTinyVectorPdf || losslessBytes.length >= origSize;

          let rasterBytes: Uint8Array | null = null;
          if (shouldTestRaster) {
            rasterBytes = await runRasterCompress(rawBuf, activeQuality, activeScale, (pg, total) => {
              const fileSlice = 100 / items.length;
              const pct = Math.min(
                92,
                Math.round(idx * fileSlice + (pg / Math.max(1, total)) * fileSlice * 0.85)
              );
              setProgress({
                stage: 'compressing',
                percent: Math.max(8, pct),
                headline: `Compressing ${item.file.name} (${idx + 1}/${items.length})`,
                detail: `Optimizing page ${pg} of ${total} (${Math.round(activeQuality * 100)}% quality, ${activeScale}x DPI)`,
              });
            });
            rasterTestedSize = rasterBytes.length;
          }

          setProgress({
            stage: 'finalizing',
            percent: Math.min(96, Math.round(((idx + 0.92) / items.length) * 100)),
            headline: `Verifying size savings for ${item.file.name}...`,
            detail: 'Comparing original, lossless, and image-compressed outputs',
          });
          await yieldToUiFrame();

          // Pick strictly smallest valid candidate so we NEVER bloat the file!
          const candidates: { bytes: Uint8Array; method: CompressedFileResult['methodUsed'] }[] = [
            { bytes: rawBytes, method: 'original' },
            { bytes: losslessBytes, method: 'lossless' },
          ];
          if (rasterBytes) {
            candidates.push({ bytes: rasterBytes, method: 'raster' });
          }

          candidates.sort((a, b) => a.bytes.length - b.bytes.length);
          const best = candidates[0];
          chosenBytes = best.bytes;
          methodUsed = best.method;

          if (rasterBytes && best.method !== 'raster') {
            note = `Image rasterization would have increased size to ${formatBytes(rasterBytes.length)} because this PDF mainly contains compact vector text. Kept the smaller ${formatBytes(chosenBytes.length)} ${best.method === 'lossless' ? 'lossless-optimized' : 'original'} PDF instead.`;
          } else if (best.method === 'original') {
            note = 'Already at minimum size — kept original crisp PDF.';
          } else if (best.method === 'lossless') {
            note = 'Lossless optimization achieved the smallest size while preserving selectable text.';
          } else {
            note = `Re-encoded pages at ${Math.round(activeQuality * 100)}% JPEG quality (${activeScale}x DPI).`;
          }
        }

        const blob = pdfBytesToBlob(chosenBytes);
        const outFile = new File([blob], outputName, { type: 'application/pdf' });

        outResults.push({
          sourceName: item.file.name,
          outputName,
          originalSize: origSize,
          compressedSize: chosenBytes.length,
          bytes: chosenBytes,
          file: outFile,
          blob,
          methodUsed,
          note,
          rasterTestedSize,
        });
      }

      setResults(outResults);
      const totalOrig = outResults.reduce((s, r) => s + r.originalSize, 0);
      const totalComp = outResults.reduce((s, r) => s + r.compressedSize, 0);
      const totalSaved = Math.max(0, totalOrig - totalComp);
      const savedPct = totalOrig > 0 ? Math.round((totalSaved / totalOrig) * 100) : 0;

      setProgress({
        stage: 'done',
        percent: 100,
        headline:
          totalSaved > 0
            ? `Compression complete — ${savedPct}% smaller!`
            : 'Already at optimal size!',
        detail: `${formatBytes(totalOrig)} → ${formatBytes(totalComp)} (${
          totalSaved > 0 ? `saved ${formatBytes(totalSaved)}` : '0 B bloat prevented'
        })`,
      });

      if (autoDownload) {
        await triggerDownloadAll(outResults);
      } else {
        showToast('Compression complete — ready to download');
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Compression failed');
      setProgress({ stage: 'idle', percent: 0, headline: '', detail: '' });
    }
  };

  const totalOrigBytes = items.reduce((s, x) => s + x.file.size, 0);
  const totalPages = items.reduce((s, x) => s + x.pages, 0);
  const resultOrigTotal = results.reduce((s, r) => s + r.originalSize, 0);
  const resultCompTotal = results.reduce((s, r) => s + r.compressedSize, 0);
  const resultSavedTotal = Math.max(0, resultOrigTotal - resultCompTotal);
  const resultSavedPct = resultOrigTotal > 0 ? Math.round((resultSavedTotal / resultOrigTotal) * 100) : 0;

  return (
    <div className="space-y-5">
      {/* Step indicator */}
      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
        {[
          { step: '1', label: 'Select PDF', active: items.length === 0, done: items.length > 0 },
          { step: '2', label: 'Choose Preset & Compress', active: items.length > 0 && results.length === 0, done: results.length > 0 },
          { step: '3', label: 'Download or Continue', active: results.length > 0, done: downloadedOnce },
        ].map((s, idx) => (
          <React.Fragment key={s.step}>
            <div
              style={{
                backgroundColor: s.done
                  ? 'rgba(16, 185, 129, 0.14)'
                  : s.active
                    ? 'var(--accent)'
                    : 'var(--bg-card)',
                color: s.done
                  ? '#10b981'
                  : s.active
                    ? 'var(--accent-fg)'
                    : 'var(--text-muted)',
                borderColor: s.done ? 'rgba(16, 185, 129, 0.4)' : 'var(--border-app)',
              }}
              className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1"
            >
              <span className="font-mono text-[10px] font-black">{s.done ? '✓' : s.step}</span>
              <span>{s.label}</span>
            </div>
            {idx < 2 && <ArrowRight style={{ color: 'var(--text-muted)' }} className="h-3 w-3 opacity-50" />}
          </React.Fragment>
        ))}
      </div>

      {/* Dropzone */}
      <Dropzone
        accept=".pdf,application/pdf"
        multiple
        compact={items.length > 0}
        onFiles={addFiles}
        title={items.length > 0 ? 'Add another PDF to compress' : 'Drop one or more PDFs to compress locally'}
        subtitle="Smart engine prevents size bloat on text PDFs & shrinks scanned/image PDFs • 100% private"
      />

      {err && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-500">
          {err}
        </div>
      )}

      {/* Selected PDF(s) Card */}
      {items.length > 0 && (
        <div className="v-card p-4 sm:p-5 space-y-4 animate-enter">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-app)] pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400">
                <FileCheck2 className="h-3.5 w-3.5" />
                {items.length === 1 ? 'File Selected & Ready' : `${items.length} Files Selected & Ready`}
              </span>
              <span
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="rounded-full border border-[var(--border-app)] px-2.5 py-0.5 font-mono text-[11px] font-bold"
              >
                {totalPages} {totalPages === 1 ? 'page' : 'pages'}
              </span>
              <span
                style={{ backgroundColor: 'var(--bg-muted)', color: 'var(--text-muted)' }}
                className="rounded-full border border-[var(--border-app)] px-2.5 py-0.5 font-mono text-[11px] font-bold"
              >
                {formatBytes(totalOrigBytes)} total
              </span>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={clearAll}
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="v-btn inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold text-rose-500 disabled:opacity-40"
            >
              <Trash2 className="h-3 w-3" /> Clear
            </button>
          </div>

          {/* File Preview Cards */}
          <div className={`grid gap-3 ${items.length === 1 ? 'grid-cols-1' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
            {items.map((item) => {
              const kbPerPage = item.file.size / 1024 / Math.max(1, item.pages);
              const isCompactTextHint = item.file.size < 160 * 1024 && kbPerPage < 120;

              return (
                <div
                  key={item.id}
                  style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
                  className="v-card flex items-start justify-between gap-3 p-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)' }}
                      className="flex h-20 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border"
                    >
                      {item.thumbUrl ? (
                        <img
                          src={item.thumbUrl}
                          alt={`${item.file.name} preview`}
                          className="h-full w-full object-cover object-top"
                        />
                      ) : item.thumbLoading ? (
                        <Loader2 style={{ color: 'var(--text-muted)' }} className="h-4 w-4 animate-spin" />
                      ) : (
                        <FileText className="h-5 w-5 text-rose-400" />
                      )}
                    </div>

                    <div className="min-w-0 space-y-1.5">
                      <p className="line-clamp-2 break-all text-xs font-extrabold" title={item.file.name}>
                        {item.file.name}
                      </p>
                      <div className="flex flex-wrap gap-1.5 font-mono text-[10px] font-bold">
                        <span
                          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)' }}
                          className="rounded border px-1.5 py-0.5"
                        >
                          {item.pages} {item.pages === 1 ? 'page' : 'pages'}
                        </span>
                        <span
                          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)' }}
                          className="rounded border px-1.5 py-0.5"
                        >
                          {formatBytes(item.file.size)}
                        </span>
                      </div>
                      <p style={{ color: 'var(--text-muted)' }} className="text-[10.5px] leading-snug">
                        {isCompactTextHint
                          ? 'Text/vector PDF detected — Smart Auto preserves crisp text without size bloat.'
                          : 'Good candidate for image & stream compression.'}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => removeItem(item.id)}
                    title="Remove file"
                    style={{ backgroundColor: 'var(--bg-card)' }}
                    className="v-btn shrink-0 p-1.5 text-rose-500 disabled:opacity-30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Compression Presets */}
          <div className="space-y-2.5 pt-1">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="text-xs font-extrabold flex items-center gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5" /> Compression Mode
              </span>
              <label className="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoDownload}
                  onChange={(e) => setAutoDownload(e.target.checked)}
                />
                Auto-download when compressed
              </label>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
              {PRESETS.map((p) => {
                const selected = preset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={busy}
                    onClick={() => setPreset(p.id)}
                    style={{
                      backgroundColor: selected ? 'var(--bg-card)' : 'var(--bg-muted)',
                      borderColor: selected ? 'var(--accent)' : 'var(--border-app)',
                    }}
                    className={`v-card p-2.5 sm:p-3 text-left transition-all disabled:opacity-50 ${
                      selected ? 'ring-2 ring-[var(--accent)]' : 'hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
                      <span className="text-xs font-black">{p.label}</span>
                      <span
                        style={
                          selected
                            ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }
                            : { backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }
                        }
                        className="rounded px-1.5 py-0.5 font-mono text-[9px] sm:text-[9.5px] font-bold"
                      >
                        {p.badge}
                      </span>
                    </div>
                    <p style={{ color: 'var(--text-muted)' }} className="mt-1 line-clamp-2 text-[10px] sm:text-[10.5px] leading-snug">
                      {p.desc}
                    </p>
                  </button>
                );
              })}
            </div>

            {preset === 'custom' && (
              <div
                style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
                className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 sm:gap-6 rounded-xl border p-3.5 text-xs"
              >
                <label className="flex items-center justify-between sm:justify-start gap-2 font-semibold">
                  <span>Quality: <strong className="font-mono">{Math.round(customQuality * 100)}%</strong></span>
                  <input
                    type="range"
                    min={0.2}
                    max={0.95}
                    step={0.05}
                    value={customQuality}
                    onChange={(e) => setCustomQuality(Number(e.target.value))}
                    className="w-36 sm:w-auto align-middle"
                  />
                </label>
                <label className="flex items-center justify-between sm:justify-start gap-2 font-semibold">
                  <span>DPI Scale: <strong className="font-mono">{customScale}x</strong></span>
                  <input
                    type="range"
                    min={0.5}
                    max={2}
                    step={0.25}
                    value={customScale}
                    onChange={(e) => setCustomScale(Number(e.target.value))}
                    className="w-36 sm:w-auto align-middle"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Primary Action Bar */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3 border-t border-[var(--border-app)] pt-3.5">
            <span style={{ color: 'var(--text-muted)' }} className="text-[11px]">
              Never increases your file size — automatically keeps the smallest valid PDF.
            </span>
            <PrimaryButton
              disabled={items.length === 0 || busy}
              onClick={compressAll}
              icon={busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
              className="w-full sm:w-auto px-5 py-2.5 text-xs"
            >
              {busy
                ? `Compressing (${progress.percent}%)...`
                : items.length === 1
                  ? 'Compress PDF'
                  : `Compress ${items.length} PDFs`}
            </PrimaryButton>
          </div>
        </div>
      )}

      {/* Live Progress & Result Card */}
      {(busy || progress.stage === 'done') && (
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: progress.stage === 'done' ? '#10b981' : 'var(--accent)',
          }}
          className="v-card border-2 p-4 sm:p-5 space-y-4 animate-enter"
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
                ) : (
                  <Loader2 className="h-5 w-5 animate-spin" />
                )}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-black">{progress.headline}</span>
                  <span
                    style={{ backgroundColor: 'var(--bg-muted)', color: 'var(--text-muted)' }}
                    className="rounded-full px-2 py-0.5 font-mono text-[10px] font-bold"
                  >
                    {progress.stage === 'analyzing'
                      ? 'Step 1/3 • Analyzing'
                      : progress.stage === 'compressing'
                        ? 'Step 2/3 • Compressing'
                        : progress.stage === 'finalizing'
                          ? 'Step 3/3 • Verifying'
                          : downloadedOnce
                            ? 'Downloaded'
                            : 'Ready'}
                  </span>
                </div>
                <p style={{ color: 'var(--text-muted)' }} className="mt-0.5 text-xs">
                  {progress.detail}
                </p>
              </div>
            </div>
            <div className="font-mono text-lg font-black tabular-nums">{progress.percent}%</div>
          </div>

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

          {/* Detailed Compression Results */}
          {results.length > 0 && progress.stage === 'done' && (
            <div className="space-y-4 pt-1">
              {/* Before / After Stats */}
              <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5">
                <div
                  style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
                  className="rounded-xl border p-2.5 sm:p-3"
                >
                  <div style={{ color: 'var(--text-muted)' }} className="text-[10px] sm:text-[11px] font-semibold">
                    Original
                  </div>
                  <div className="mt-0.5 font-mono text-sm sm:text-lg font-black">{formatBytes(resultOrigTotal)}</div>
                </div>
                <div
                  style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
                  className="rounded-xl border p-2.5 sm:p-3"
                >
                  <div style={{ color: 'var(--text-muted)' }} className="text-[10px] sm:text-[11px] font-semibold">
                    Compressed
                  </div>
                  <div className="mt-0.5 font-mono text-sm sm:text-lg font-black text-emerald-500">
                    {formatBytes(resultCompTotal)}
                  </div>
                </div>
                <div
                  style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
                  className="rounded-xl border p-2.5 sm:p-3"
                >
                  <div style={{ color: 'var(--text-muted)' }} className="text-[10px] sm:text-[11px] font-semibold">
                    Saved
                  </div>
                  <div className="mt-0.5 font-mono text-sm sm:text-lg font-black">
                    {resultSavedTotal > 0 ? `${resultSavedPct}%` : 'Optimal'}
                  </div>
                </div>
              </div>

              {/* Per-file summary notes */}
              <div className="space-y-2">
                {results.map((r, i) => {
                  const saved = Math.max(0, r.originalSize - r.compressedSize);
                  const pct = r.originalSize > 0 ? Math.round((saved / r.originalSize) * 100) : 0;
                  return (
                    <div
                      key={`${r.sourceName}-${i}`}
                      style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
                      className="rounded-xl border p-3 space-y-1.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="font-extrabold truncate">{r.outputName}</span>
                          <span className="font-mono text-[11px]">
                            {formatBytes(r.originalSize)} → <strong>{formatBytes(r.compressedSize)}</strong>
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                              saved > 0
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                : 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                            }`}
                          >
                            {saved > 0 ? `${pct}% smaller` : 'Optimal size'}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            downloadBlob(r.blob, r.outputName);
                            setDownloadedOnce(true);
                            showToast(`Downloading ${r.outputName}`);
                          }}
                          style={{ backgroundColor: 'var(--bg-card)' }}
                          className="v-btn inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold"
                        >
                          <Download className="h-3 w-3" /> Download
                        </button>
                      </div>

                      {r.note && (
                        <p style={{ color: 'var(--text-muted)' }} className="flex items-start gap-1.5 text-[11px]">
                          <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-sky-500" />
                          <span>{r.note}</span>
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Action row */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--border-app)] pt-3">
                <span style={{ color: 'var(--text-muted)' }} className="text-[11px] font-mono">
                  {downloadedOnce
                    ? '✓ Download started — check your browser downloads bar'
                    : 'Ready to save locally'}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <PrimaryButton
                    onClick={() => void triggerDownloadAll(results)}
                    icon={<Download className="h-3.5 w-3.5" />}
                  >
                    {results.length > 1
                      ? downloadedOnce
                        ? 'Download ZIP Again'
                        : 'Download All (ZIP)'
                      : downloadedOnce
                        ? 'Download PDF Again'
                        : 'Download Compressed PDF'}
                  </PrimaryButton>
                  <button
                    type="button"
                    onClick={clearAll}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Compress Another
                  </button>
                </div>
              </div>

              {/* Direct Handoff Recommendations (for single compressed PDF) */}
              {results.length === 1 && (
                <div
                  style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
                  className="rounded-xl border p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold">
                      <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                      Continue with this compressed PDF in another tool
                    </div>
                    <span style={{ color: 'var(--text-muted)' }} className="text-[10px] font-mono">
                      1-click direct transfer
                    </span>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {NEXT_TOOL_RECS.map((rec) => {
                      const Icon = rec.icon;
                      return (
                        <button
                          key={rec.id}
                          type="button"
                          onClick={() => handoffFile(results[0].file, rec.id)}
                          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)' }}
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
                              <div className="truncate text-xs font-extrabold">{rec.title}</div>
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
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

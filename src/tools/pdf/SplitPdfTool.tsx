import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PDFDocument } from '@cantoo/pdf-lib';
import JSZip from 'jszip';
import {
  Archive,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileCheck2,
  FileOutput,
  FileText,
  Layers,
  Loader2,
  Lock,
  Minimize2,
  Plus,
  RotateCcw,
  Scissors,
  Sparkles,
  Stamp,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { PrimaryButton } from '../../components/UiPrimitives';
import { useToast } from '../../context/ToastContext';
import { useReceiveHandoffFile, useToolHandoff } from '../../context/ToolHandoffContext';
import { downloadBlob, formatBytes, stripExtension } from '../../utils/fileHelpers';
import { parsePageRanges, pdfBytesToBlob } from '../../utils/pdfClient';
import {
  renderHighResPagePreview,
  streamPdfPageThumbnails,
  yieldToUiFrame,
} from './pdfThumb';

type SplitMode = 'cuts' | 'extract' | 'chunks' | 'ranges';

interface RangeSpecRow {
  id: string;
  name: string;
  rangeText: string;
}

interface PlannedPart {
  key: string;
  label: string;
  filename: string;
  pages: number[]; // 1-based page numbers
  colorIdx: number;
}

interface SplitOutputPart {
  filename: string;
  pageLabel: string;
  pageCount: number;
  bytes: Uint8Array;
  blob: Blob;
  file: File;
  colorIdx: number;
}

interface SplitProgress {
  stage: 'idle' | 'splitting' | 'zipping' | 'done';
  percent: number;
  headline: string;
  detail: string;
}

const PART_COLORS = [
  { border: '#3b82f6', bg: 'rgba(59, 130, 246, 0.14)', text: '#3b82f6' },
  { border: '#10b981', bg: 'rgba(16, 185, 129, 0.14)', text: '#10b981' },
  { border: '#f59e0b', bg: 'rgba(245, 158, 11, 0.16)', text: '#d97706' },
  { border: '#8b5cf6', bg: 'rgba(139, 92, 246, 0.14)', text: '#8b5cf6' },
  { border: '#ec4899', bg: 'rgba(236, 72, 153, 0.14)', text: '#ec4899' },
  { border: '#06b6d4', bg: 'rgba(6, 182, 212, 0.14)', text: '#0891b2' },
];

const QUICK_HANDOFF_TOOLS: {
  id: string;
  label: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'compress-pdf', label: 'Compress', icon: Minimize2 },
  { id: 'pdf-protect', label: 'Protect', icon: Lock },
  { id: 'organize-pdf', label: 'Organize', icon: Layers },
  { id: 'pdf-to-word', label: 'To Word', icon: FileText },
  { id: 'watermark-numbers-pdf', label: 'Watermark', icon: Stamp },
];

function summarizePageList(pages: number[]): string {
  if (pages.length === 0) return 'None';
  const parts: string[] = [];
  let start = pages[0];
  let prev = pages[0];
  for (let i = 1; i < pages.length; i++) {
    if (pages[i] === prev + 1) {
      prev = pages[i];
    } else {
      parts.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = pages[i];
      prev = pages[i];
    }
  }
  parts.push(start === prev ? `${start}` : `${start}-${prev}`);
  return `P.${parts.join(', ')}`;
}

export const SplitPdfTool: React.FC = () => {
  const { showToast } = useToast();
  const { handoffFile } = useToolHandoff();

  const [file, setFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [mode, setMode] = useState<SplitMode>('cuts');

  // Visual thumbnails
  const [thumbs, setThumbs] = useState<Record<number, string | null>>({});
  const [thumbsDone, setThumbsDone] = useState(0);
  const [thumbsActive, setThumbsActive] = useState(false);
  const [density, setDensity] = useState<'comfort' | 'compact'>('comfort');

  // Mode 1: Visual Cut Points (sorted 1-based page numbers after which a split happens)
  const [cutAfter, setCutAfter] = useState<number[]>([]);
  const [partNames, setPartNames] = useState<Record<number, string>>({});
  const [batchPrefix, setBatchPrefix] = useState('Chapter');
  const [cutEveryInput, setCutEveryInput] = useState(2);

  // Mode 2: Extract Pages (visual selection + range sync)
  const [selectedPages, setSelectedPages] = useState<number[]>([]);
  const [lastClickedPage, setLastClickedPage] = useState<number | null>(null);
  const [rangeText, setRangeText] = useState('1-2');
  const [extractAsZip, setExtractAsZip] = useState(false);

  // Mode 3: Fixed Chunks
  const [chunkSize, setChunkSize] = useState(2);

  // Mode 4: Custom Multi-Ranges
  const [rangeRows, setRangeRows] = useState<RangeSpecRow[]>([
    { id: 'r1', name: 'part-1', rangeText: '1-2' },
  ]);

  // High-res Zoom Inspector Modal
  const [zoomPage, setZoomPage] = useState<number | null>(null);
  const [zoomHiUrl, setZoomHiUrl] = useState<string | null>(null);
  const [zoomLoading, setZoomLoading] = useState(false);

  // Progress & Results
  const [err, setErr] = useState('');
  const [progress, setProgress] = useState<SplitProgress>({
    stage: 'idle',
    percent: 0,
    headline: '',
    detail: '',
  });
  const [outputs, setOutputs] = useState<SplitOutputPart[]>([]);
  const [zipBlob, setZipBlob] = useState<Blob | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const changeInputRef = useRef<HTMLInputElement>(null);
  const rowSeq = useRef(2);
  const busy = progress.stage === 'splitting' || progress.stage === 'zipping';

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // Escape key for zoom modal
  useEffect(() => {
    if (zoomPage === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomPage(null);
      else if (e.key === 'ArrowLeft' && zoomPage > 1) setZoomPage(zoomPage - 1);
      else if (e.key === 'ArrowRight' && zoomPage < pageCount) setZoomPage(zoomPage + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomPage, pageCount]);

  // Load high-res preview when zoomPage changes
  useEffect(() => {
    if (!file || zoomPage === null) {
      setZoomHiUrl(null);
      return;
    }
    let active = true;
    setZoomLoading(true);
    setZoomHiUrl(thumbs[zoomPage] ?? null);
    renderHighResPagePreview(file, zoomPage, 840).then((url) => {
      if (!active) return;
      if (url) setZoomHiUrl(url);
      setZoomLoading(false);
    });
    return () => {
      active = false;
    };
  }, [file, zoomPage, thumbs]);

  const loadFile = async (incoming: File) => {
    setErr('');
    setOutputs([]);
    setZipBlob(null);
    setProgress({ stage: 'idle', percent: 0, headline: '', detail: '' });
    abortRef.current?.abort();

    try {
      const doc = await PDFDocument.load(await incoming.arrayBuffer(), { ignoreEncryption: true });
      const count = doc.getPageCount();
      setFile(incoming);
      setPageCount(count);

      // Sensible defaults based on page count
      const midCut = count >= 2 ? [Math.floor(count / 2)] : [];
      setCutAfter(midCut);
      setPartNames({});
      setCutEveryInput(Math.max(1, Math.min(3, Math.floor(count / 2) || 1)));

      const initialExtract = Array.from({ length: Math.min(2, count) }, (_, i) => i + 1);
      setSelectedPages(initialExtract);
      setRangeText(`1-${Math.min(2, count)}`);
      setLastClickedPage(null);

      setChunkSize(Math.max(1, Math.min(2, count)));
      setRangeRows([
        { id: 'r1', name: 'part-1', rangeText: `1-${Math.min(2, count)}` },
        ...(count > 2
          ? [{ id: 'r2', name: 'part-2', rangeText: `${Math.min(3, count)}-${count}` }]
          : []),
      ]);

      setThumbs({});
      setThumbsDone(0);
      setThumbsActive(true);
      showToast(`Loaded ${incoming.name} (${count} pages)`);

      const controller = new AbortController();
      abortRef.current = controller;
      void streamPdfPageThumbnails(
        incoming,
        count,
        (pNum, url) => {
          setThumbs((prev) => ({ ...prev, [pNum]: url }));
          setThumbsDone((c) => c + 1);
        },
        { targetWidth: 240, signal: controller.signal }
      ).finally(() => {
        if (!controller.signal.aborted) setThumbsActive(false);
      });
    } catch {
      setThumbsActive(false);
      setErr(`Could not open "${incoming.name}". It may be corrupted or encrypted.`);
    }
  };

  useReceiveHandoffFile('split-pdf', (f) => {
    void loadFile(f);
  });

  const baseName = file ? stripExtension(file.name) : 'document';

  // Compute planned output parts for ALL modes so the user ALWAYS sees a crystal-clear live plan!
  const plannedParts: PlannedPart[] = useMemo(() => {
    if (!file || pageCount === 0) return [];

    if (mode === 'cuts') {
      const sortedCuts = Array.from(new Set(cutAfter))
        .filter((c) => c >= 1 && c < pageCount)
        .sort((a, b) => a - b);
      const boundaries = [0, ...sortedCuts, pageCount];
      const parts: PlannedPart[] = [];
      for (let i = 0; i < boundaries.length - 1; i++) {
        const start = boundaries[i] + 1;
        const end = boundaries[i + 1];
        const pages = Array.from({ length: end - start + 1 }, (_, k) => start + k);
        const custom = partNames[i]?.trim();
        const defaultName = `${baseName}-part-${i + 1}`;
        const rawName = custom || defaultName;
        parts.push({
          key: `cut-part-${i}`,
          label: `Part ${i + 1}`,
          filename: rawName.toLowerCase().endsWith('.pdf') ? rawName : `${rawName}.pdf`,
          pages,
          colorIdx: i % PART_COLORS.length,
        });
      }
      return parts;
    }

    if (mode === 'extract') {
      if (selectedPages.length === 0) return [];
      if (extractAsZip) {
        return selectedPages.map((p, i) => ({
          key: `ext-${p}`,
          label: `Page ${p}`,
          filename: `${baseName}-page-${p}.pdf`,
          pages: [p],
          colorIdx: i % PART_COLORS.length,
        }));
      }
      return [
        {
          key: 'ext-combined',
          label: 'Extracted PDF',
          filename: `${baseName}-extracted-${selectedPages.length}p.pdf`,
          pages: selectedPages,
          colorIdx: 0,
        },
      ];
    }

    if (mode === 'chunks') {
      const size = Math.max(1, chunkSize);
      const parts: PlannedPart[] = [];
      let partIdx = 0;
      for (let start = 1; start <= pageCount; start += size) {
        const end = Math.min(pageCount, start + size - 1);
        const pages = Array.from({ length: end - start + 1 }, (_, k) => start + k);
        const custom = partNames[partIdx]?.trim();
        const rawName = custom || `${baseName}-part-${partIdx + 1}`;
        parts.push({
          key: `chunk-${partIdx}`,
          label: `Part ${partIdx + 1}`,
          filename: rawName.toLowerCase().endsWith('.pdf') ? rawName : `${rawName}.pdf`,
          pages,
          colorIdx: partIdx % PART_COLORS.length,
        });
        partIdx++;
      }
      return parts;
    }

    // Custom Multi-Ranges
    return rangeRows
      .map((row, idx) => {
        const pages = parsePageRanges(row.rangeText, pageCount);
        const clean = row.name.trim() || `${baseName}-range-${idx + 1}`;
        return {
          key: row.id,
          label: row.name.trim() || `Range ${idx + 1}`,
          filename: clean.toLowerCase().endsWith('.pdf') ? clean : `${clean}.pdf`,
          pages,
          colorIdx: idx % PART_COLORS.length,
        };
      })
      .filter((p) => p.pages.length > 0);
  }, [file, pageCount, mode, cutAfter, partNames, baseName, selectedPages, extractAsZip, chunkSize, rangeRows]);

  // Map 1-based page number -> which planned parts include it
  const pageMembership = useMemo(() => {
    const map = new Map<number, PlannedPart[]>();
    plannedParts.forEach((part) => {
      part.pages.forEach((p) => {
        const arr = map.get(p) ?? [];
        arr.push(part);
        map.set(p, arr);
      });
    });
    return map;
  }, [plannedParts]);

  // Cut helpers
  const toggleCutAfter = (pageNum: number) => {
    if (pageNum < 1 || pageNum >= pageCount) return;
    setCutAfter((prev) =>
      prev.includes(pageNum)
        ? prev.filter((x) => x !== pageNum)
        : [...prev, pageNum].sort((a, b) => a - b)
    );
    setOutputs([]);
    setZipBlob(null);
  };

  const applyCutEveryN = (n: number) => {
    const step = Math.max(1, n);
    const cuts: number[] = [];
    for (let p = step; p < pageCount; p += step) {
      cuts.push(p);
    }
    setCutAfter(cuts);
    setOutputs([]);
    setZipBlob(null);
  };

  // Extract mode selection helpers
  const toggleExtractPage = (pageNum: number, shiftKey: boolean) => {
    setSelectedPages((prev) => {
      const set = new Set(prev);
      if (shiftKey && lastClickedPage !== null) {
        const start = Math.min(lastClickedPage, pageNum);
        const end = Math.max(lastClickedPage, pageNum);
        for (let p = start; p <= end; p++) set.add(p);
      } else if (set.has(pageNum)) {
        set.delete(pageNum);
      } else {
        set.add(pageNum);
      }
      const next = Array.from(set).sort((a, b) => a - b);
      setRangeText(summarizePageList(next).replace(/^P\./, ''));
      return next;
    });
    setLastClickedPage(pageNum);
    setOutputs([]);
    setZipBlob(null);
  };

  const setExtractPreset = (pages: number[]) => {
    setSelectedPages(pages);
    setRangeText(pages.length ? summarizePageList(pages).replace(/^P\./, '') : '');
    setOutputs([]);
    setZipBlob(null);
  };

  const handleRangeInputChange = (val: string) => {
    setRangeText(val);
    const parsed = parsePageRanges(val, pageCount).sort((a, b) => a - b);
    setSelectedPages(parsed);
    setOutputs([]);
    setZipBlob(null);
  };

  const applyBatchPrefixNames = (prefix: string) => {
    const clean = prefix.trim();
    if (!clean) {
      setPartNames({});
      showToast('Reset part names to defaults');
      return;
    }
    const next: Record<number, string> = {};
    plannedParts.forEach((_, idx) => {
      next[idx] = `${clean}-${idx + 1}`;
    });
    setPartNames(next);
    showToast(`Renamed ${plannedParts.length} parts to ${clean}-1 .. ${clean}-${plannedParts.length}`);
  };

  const renameOutputFile = (idx: number, rawName: string) => {
    const trimmed = rawName.trim();
    const safeName = trimmed
      ? trimmed.toLowerCase().endsWith('.pdf')
        ? trimmed
        : `${trimmed}.pdf`
      : `part-${idx + 1}.pdf`;
    setOutputs((prev) =>
      prev.map((item, i) =>
        i === idx
          ? {
              ...item,
              filename: safeName,
              file: new File([item.blob], safeName, { type: 'application/pdf' }),
            }
          : item
      )
    );
    setZipBlob(null); // Rebuild ZIP with updated names on next ZIP download
  };

  const downloadOutputsAsZip = async () => {
    if (outputs.length === 0) return;
    let blobToSave = zipBlob;
    if (!blobToSave) {
      const zip = new JSZip();
      const used = new Map<string, number>();
      outputs.forEach((b) => {
        const c = used.get(b.filename) ?? 0;
        used.set(b.filename, c + 1);
        const fname = c === 0 ? b.filename : `${stripExtension(b.filename)}-${c + 1}.pdf`;
        zip.file(fname, b.bytes);
      });
      blobToSave = await zip.generateAsync({ type: 'blob' });
      setZipBlob(blobToSave);
    }
    const zipName = `${baseName}-split-${outputs.length}-files.zip`;
    downloadBlob(blobToSave, zipName);
    showToast(`Downloading ${zipName}`);
  };

  // Run Split & Build Outputs
  const runSplit = async () => {
    if (!file || busy || plannedParts.length === 0) return;
    setErr('');
    setOutputs([]);
    setZipBlob(null);

    try {
      setProgress({
        stage: 'splitting',
        percent: 5,
        headline: `Loading ${file.name}...`,
        detail: `Preparing ${plannedParts.length} output file${plannedParts.length === 1 ? '' : 's'}`,
      });
      await yieldToUiFrame();

      const src = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
      const built: SplitOutputPart[] = [];

      // Deduplicate identical filenames cleanly
      const usedNames = new Map<string, number>();

      for (let i = 0; i < plannedParts.length; i++) {
        const part = plannedParts[i];
        const count = usedNames.get(part.filename) ?? 0;
        usedNames.set(part.filename, count + 1);
        const finalFilename =
          count === 0
            ? part.filename
            : `${stripExtension(part.filename)}-${count + 1}.pdf`;

        const pct = Math.min(84, Math.max(8, Math.round(((i + 0.5) / plannedParts.length) * 84)));
        setProgress({
          stage: 'splitting',
          percent: pct,
          headline: `Creating ${part.label} (${i + 1} of ${plannedParts.length})...`,
          detail: `${finalFilename} • ${summarizePageList(part.pages)}`,
        });
        await yieldToUiFrame();

        const out = await PDFDocument.create();
        const copied = await out.copyPages(
          src,
          part.pages.map((p) => p - 1)
        );
        copied.forEach((pg) => out.addPage(pg));
        const bytes = await out.save({ useObjectStreams: true });
        const blob = pdfBytesToBlob(bytes);
        const outFile = new File([blob], finalFilename, { type: 'application/pdf' });

        built.push({
          filename: finalFilename,
          pageLabel: summarizePageList(part.pages),
          pageCount: part.pages.length,
          bytes,
          blob,
          file: outFile,
          colorIdx: part.colorIdx,
        });
      }

      if (built.length === 1) {
        downloadBlob(built[0].blob, built[0].filename);
        setOutputs(built);
        setProgress({
          stage: 'done',
          percent: 100,
          headline: 'Split PDF ready & download started!',
          detail: `${built[0].filename} • ${built[0].pageCount} pages • ${formatBytes(built[0].blob.size)}`,
        });
        showToast(`Downloading ${built[0].filename}`);
      } else {
        setProgress({
          stage: 'zipping',
          percent: 92,
          headline: `Bundling ${built.length} PDFs into ZIP...`,
          detail: 'You can download the full ZIP or any individual part below',
        });
        await yieldToUiFrame();

        const zip = new JSZip();
        built.forEach((b) => zip.file(b.filename, b.bytes));
        const generatedZip = await zip.generateAsync({ type: 'blob' });
        setZipBlob(generatedZip);
        setOutputs(built);

        const zipName = `${baseName}-split-${built.length}-files.zip`;
        downloadBlob(generatedZip, zipName);

        setProgress({
          stage: 'done',
          percent: 100,
          headline: `Created ${built.length} split PDFs & started ZIP download!`,
          detail: `${zipName} (${formatBytes(generatedZip.size)}) — or download individual files below`,
        });
        showToast(`Downloading ${zipName}`);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Split failed');
      setProgress({ stage: 'idle', percent: 0, headline: '', detail: '' });
    }
  };

  return (
    <div className="space-y-3.5 sm:space-y-5">
      <input
        ref={changeInputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void loadFile(f);
          e.target.value = '';
        }}
      />

      {/* Workflow steps (desktop / before file loaded on mobile) */}
      <div className={`${file ? 'hidden sm:flex' : 'flex'} flex-wrap items-center gap-2 text-[11px] font-bold`}>
        {[
          { step: '1', label: 'Load PDF', active: !file, done: !!file },
          {
            step: '2',
            label: 'Place Cuts or Pick Pages Visually',
            active: !!file && outputs.length === 0,
            done: outputs.length > 0,
          },
          { step: '3', label: 'Download Parts / ZIP or Continue', active: outputs.length > 0, done: outputs.length > 0 },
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

      <div className={file ? 'hidden sm:block' : ''}>
        <Dropzone
          accept=".pdf,application/pdf"
          compact={!!file}
          onFiles={(fs) => void loadFile(fs[0])}
          title={file ? 'Load a different PDF to split' : 'Drop a PDF to visually split into parts or extract pages'}
          subtitle="Place scissor cut points between pages • Color-coded output parts • Download individual PDFs or ZIP • 100% local"
        />
      </div>

      {err && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-500">
          {err}
        </div>
      )}

      {/* Progress & Output Files Panel */}
      {(busy || progress.stage === 'done') && (
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: progress.stage === 'done' ? '#10b981' : 'var(--accent)',
          }}
          className="v-card border-2 p-4 sm:p-5 space-y-4"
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
                <div className="text-sm font-black">{progress.headline}</div>
                <p style={{ color: 'var(--text-muted)' }} className="mt-0.5 text-xs">
                  {progress.detail}
                </p>
              </div>
            </div>
            <span className="font-mono text-lg font-black tabular-nums">{progress.percent}%</span>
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

          {outputs.length > 0 && progress.stage === 'done' && (
            <div className="space-y-3 border-t border-[var(--border-app)] pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-extrabold">
                  <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                  Split Files Ready ({outputs.length}) — download or send directly to another tool
                </div>
                {outputs.length > 1 && (
                  <button
                    type="button"
                    onClick={() => void downloadOutputsAsZip()}
                    className="v-btn-accent inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                  >
                    <Archive className="h-3.5 w-3.5" /> Download All (ZIP
                    {zipBlob ? ` • ${formatBytes(zipBlob.size)}` : ''})
                  </button>
                )}
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {outputs.map((out, idx) => {
                  const col = PART_COLORS[out.colorIdx % PART_COLORS.length];
                  return (
                    <div
                      key={`${out.pageLabel}-${idx}`}
                      style={{
                        backgroundColor: 'var(--bg-muted)',
                        borderColor: 'var(--border-app)',
                        borderLeftColor: col.border,
                        borderLeftWidth: '4px',
                      }}
                      className="v-card flex flex-col justify-between gap-2.5 p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              value={stripExtension(out.filename)}
                              onChange={(e) => renameOutputFile(idx, e.target.value)}
                              aria-label={`Rename ${out.filename}`}
                              className="w-full min-w-0 px-2 py-1 font-mono text-xs font-extrabold"
                            />
                            <span style={{ color: 'var(--text-muted)' }} className="font-mono text-[10.5px] font-bold shrink-0">
                              .pdf
                            </span>
                          </div>
                          <div style={{ color: 'var(--text-muted)' }} className="mt-1 font-mono text-[10.5px]">
                            {out.pageLabel} • {out.pageCount} {out.pageCount === 1 ? 'page' : 'pages'} •{' '}
                            {formatBytes(out.blob.size)}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            downloadBlob(out.blob, out.filename);
                            showToast(`Downloading ${out.filename}`);
                          }}
                          style={{ backgroundColor: 'var(--bg-card)' }}
                          className="v-btn shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-extrabold"
                        >
                          <Download className="h-3 w-3" /> Save
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1 border-t border-[var(--border-app)] pt-2">
                        <span style={{ color: 'var(--text-muted)' }} className="text-[10px] font-mono mr-1">
                          Send to:
                        </span>
                        {QUICK_HANDOFF_TOOLS.map((tool) => {
                          const Icon = tool.icon;
                          return (
                            <button
                              key={tool.id}
                              type="button"
                              onClick={() => handoffFile(out.file, tool.id)}
                              style={{ backgroundColor: 'var(--bg-card)' }}
                              className="v-btn inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold"
                            >
                              <Icon className="h-2.5 w-2.5" /> {tool.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main Split Workspace */}
      {file && (
        <div className="v-card p-3 sm:p-5 space-y-3.5 sm:space-y-4">
          {/* Top Header */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-3 border-b border-[var(--border-app)] pb-3 sm:pb-3.5">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
              <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400">
                <FileCheck2 className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{file.name}</span>
              </span>
              <span
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="rounded-full border border-[var(--border-app)] px-2 sm:px-2.5 py-0.5 font-mono text-[10.5px] sm:text-[11px] font-bold"
              >
                {pageCount}p • {formatBytes(file.size)}
              </span>
              <span
                style={{ backgroundColor: 'var(--bg-muted)', color: 'var(--accent)' }}
                className="rounded-full border border-[var(--border-app)] px-2 sm:px-2.5 py-0.5 font-mono text-[10.5px] sm:text-[11px] font-black"
              >
                {plannedParts.length} {plannedParts.length === 1 ? 'output' : 'outputs'}
              </span>
              {thumbsActive && thumbsDone < pageCount && (
                <span style={{ color: 'var(--text-muted)' }} className="inline-flex items-center gap-1 font-mono text-[10.5px]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  {thumbsDone}/{pageCount}
                </span>
              )}
              <button
                type="button"
                onClick={() => changeInputRef.current?.click()}
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="v-btn sm:hidden ml-auto px-2.5 py-0.5 text-[10.5px] font-bold"
              >
                Change
              </button>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2">
              <div className="flex items-center gap-0.5 rounded-lg border border-[var(--border-app)] p-0.5">
                <button
                  type="button"
                  onClick={() => setDensity('comfort')}
                  style={density === 'comfort' ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' } : {}}
                  className="rounded-md px-2 py-1 text-[10.5px] font-bold"
                >
                  <span className="sm:hidden">2×</span>
                  <span className="hidden sm:inline">Large</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDensity('compact')}
                  style={density === 'compact' ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' } : {}}
                  className="rounded-md px-2 py-1 text-[10.5px] font-bold"
                >
                  <span className="sm:hidden">3×</span>
                  <span className="hidden sm:inline">Compact</span>
                </button>
              </div>

              <PrimaryButton
                disabled={busy || plannedParts.length === 0}
                onClick={() => void runSplit()}
                icon={busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Scissors className="h-3.5 w-3.5" />}
                className="hidden md:inline-flex"
              >
                {busy
                  ? `Splitting (${progress.percent}%)...`
                  : plannedParts.length <= 1
                    ? 'Export Split PDF'
                    : `Split into ${plannedParts.length} PDFs`}
              </PrimaryButton>
            </div>
          </div>

          {/* 4 Visual Mode Tabs — Sleek 2x2 grid on phones */}
          <div className="grid grid-cols-2 gap-1.5 sm:gap-2 lg:grid-cols-4 text-xs">
            {(
              [
                {
                  id: 'cuts',
                  title: 'Visual Cut Points',
                  desc: 'Click ✂ scissors between pages to divide into color-coded parts',
                },
                {
                  id: 'extract',
                  title: 'Pick & Extract Pages',
                  desc: 'Click pages or enter ranges to pull out specific pages',
                },
                {
                  id: 'chunks',
                  title: 'Every N Pages',
                  desc: 'Auto-split into equal chunks (e.g. every 2 or 5 pages)',
                },
                {
                  id: 'ranges',
                  title: 'Custom Ranges',
                  desc: 'Build multiple custom named PDFs from specific page ranges',
                },
              ] as { id: SplitMode; title: string; desc: string }[]
            ).map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setMode(tab.id);
                    setOutputs([]);
                    setZipBlob(null);
                  }}
                  style={{
                    backgroundColor: active ? 'var(--bg-card)' : 'var(--bg-muted)',
                    borderColor: active ? 'var(--accent)' : 'var(--border-app)',
                  }}
                  className={`v-card p-2.5 sm:p-3 text-left transition-all ${
                    active ? 'ring-2 ring-[var(--accent)]' : 'hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[11.5px] sm:text-xs font-black leading-tight">{tab.title}</span>
                    {active && (
                      <span
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                        className="hidden sm:inline rounded px-1.5 py-0.5 font-mono text-[9px] font-black uppercase"
                      >
                        Active
                      </span>
                    )}
                  </div>
                  <p style={{ color: 'var(--text-muted)' }} className="hidden sm:block mt-1 text-[10.5px] leading-snug">
                    {tab.desc}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Mode-Specific Controls */}
          <div
            style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
            className="rounded-xl border p-3.5 space-y-3 text-xs"
          >
            {mode === 'cuts' && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-extrabold">Quick Cuts:</span>
                  <div className="flex items-center gap-1">
                    <span style={{ color: 'var(--text-muted)' }} className="text-[11px]">Every</span>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, pageCount - 1)}
                      value={cutEveryInput}
                      onChange={(e) => setCutEveryInput(Math.max(1, Number(e.target.value) || 1))}
                      className="w-14 px-2 py-1 font-mono text-xs"
                    />
                    <span style={{ color: 'var(--text-muted)' }} className="text-[11px]">pages</span>
                    <button
                      type="button"
                      onClick={() => applyCutEveryN(cutEveryInput)}
                      style={{ backgroundColor: 'var(--bg-card)' }}
                      className="v-btn px-2.5 py-1 font-bold"
                    >
                      Apply
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => applyCutEveryN(1)}
                    style={{ backgroundColor: 'var(--bg-card)' }}
                    className="v-btn px-2.5 py-1 font-bold"
                  >
                    Cut Every Page
                  </button>
                  <button
                    type="button"
                    onClick={() => setCutAfter([])}
                    style={{ backgroundColor: 'var(--bg-card)' }}
                    className="v-btn inline-flex items-center gap-1 px-2.5 py-1 font-bold"
                  >
                    <RotateCcw className="h-3 w-3" /> Clear Cuts
                  </button>
                </div>
                <span style={{ color: 'var(--text-muted)' }} className="text-[11px]">
                  Click <strong>✂ Cut</strong> on any page card below to split right after that page.
                </span>
              </div>
            )}

            {mode === 'extract' && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-extrabold mr-1">Pages:</span>
                  <input
                    type="text"
                    value={rangeText}
                    onChange={(e) => handleRangeInputChange(e.target.value)}
                    placeholder="e.g. 1-3, 5, 7-9"
                    className="min-w-[120px] flex-1 sm:flex-none sm:w-52 px-2.5 py-1.5 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setExtractPreset(Array.from({ length: pageCount }, (_, i) => i + 1))}
                    style={{ backgroundColor: 'var(--bg-card)' }}
                    className="v-btn px-2 py-1.5 font-bold"
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setExtractPreset(Array.from({ length: pageCount }, (_, i) => i + 1).filter((p) => p % 2 === 1))
                    }
                    style={{ backgroundColor: 'var(--bg-card)' }}
                    className="v-btn px-2 py-1.5 font-bold"
                  >
                    Odd
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setExtractPreset(Array.from({ length: pageCount }, (_, i) => i + 1).filter((p) => p % 2 === 0))
                    }
                    style={{ backgroundColor: 'var(--bg-card)' }}
                    className="v-btn px-2 py-1.5 font-bold"
                  >
                    Even
                  </button>
                  <button
                    type="button"
                    onClick={() => setExtractPreset([])}
                    style={{ backgroundColor: 'var(--bg-card)' }}
                    className="v-btn px-2 py-1.5 font-bold text-rose-500"
                  >
                    Clear
                  </button>
                </div>

                <label className="flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={extractAsZip}
                    onChange={(e) => setExtractAsZip(e.target.checked)}
                  />
                  Save each selected page as its own PDF (ZIP)
                </label>
              </div>
            )}

            {mode === 'chunks' && (
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-extrabold">Pages per split PDF:</span>
                {[1, 2, 3, 5, 10].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setChunkSize(n)}
                    style={
                      chunkSize === n
                        ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }
                        : { backgroundColor: 'var(--bg-card)' }
                    }
                    className="v-btn px-3 py-1.5 font-mono font-bold"
                  >
                    {n} {n === 1 ? 'pg' : 'pgs'}
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, pageCount)}
                  value={chunkSize}
                  onChange={(e) => setChunkSize(Math.max(1, Number(e.target.value) || 1))}
                  className="w-20 px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
            )}

            {mode === 'ranges' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-extrabold">Define Named Output Ranges</span>
                  <button
                    type="button"
                    onClick={() =>
                      setRangeRows((prev) => [
                        ...prev,
                        {
                          id: `r${++rowSeq.current}`,
                          name: `part-${prev.length + 1}`,
                          rangeText: `1-${Math.min(2, pageCount)}`,
                        },
                      ])
                    }
                    style={{ backgroundColor: 'var(--bg-card)' }}
                    className="v-btn inline-flex items-center gap-1 px-2.5 py-1 font-bold"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Output PDF
                  </button>
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  {rangeRows.map((row, idx) => {
                    const parsed = parsePageRanges(row.rangeText, pageCount);
                    const col = PART_COLORS[idx % PART_COLORS.length];
                    return (
                      <div
                        key={row.id}
                        style={{
                          backgroundColor: 'var(--bg-card)',
                          borderColor: 'var(--border-app)',
                          borderLeftColor: col.border,
                          borderLeftWidth: '4px',
                        }}
                        className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:gap-2 rounded-xl border p-2"
                      >
                        <input
                          type="text"
                          value={row.name}
                          onChange={(e) =>
                            setRangeRows((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, name: e.target.value } : r))
                            )
                          }
                          placeholder="Filename"
                          className="w-24 sm:w-28 min-w-0 px-2 py-1 font-mono text-[11px]"
                        />
                        <input
                          type="text"
                          value={row.rangeText}
                          onChange={(e) =>
                            setRangeRows((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, rangeText: e.target.value } : r))
                            )
                          }
                          placeholder="e.g. 1-3, 5"
                          className="flex-1 min-w-[80px] px-2 py-1 font-mono text-[11px]"
                        />
                        <span style={{ color: 'var(--text-muted)' }} className="shrink-0 font-mono text-[10px]">
                          {parsed.length}p
                        </span>
                        {rangeRows.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setRangeRows((prev) => prev.filter((r) => r.id !== row.id))}
                            className="rounded p-1 text-rose-500 hover:bg-rose-500/10"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Live Planned Output Breakdown & Chapter Renamer */}
            {plannedParts.length > 0 && (
              <div className="border-t border-[var(--border-app)] pt-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-extrabold flex items-center gap-1.5">
                    <FileOutput className="h-3.5 w-3.5" /> Live Split Plan ({plannedParts.length}{' '}
                    {plannedParts.length === 1 ? 'output file' : 'output files'})
                  </span>

                  {(mode === 'cuts' || mode === 'chunks') && plannedParts.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span style={{ color: 'var(--text-muted)' }} className="text-[10px] font-mono">
                        Quick name all:
                      </span>
                      {['Chapter', 'Part', 'Unit', 'Section'].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setBatchPrefix(preset);
                            applyBatchPrefixNames(preset);
                          }}
                          style={{ backgroundColor: 'var(--bg-card)' }}
                          className="v-btn px-2 py-0.5 text-[10px] font-bold"
                        >
                          {preset}-1..
                        </button>
                      ))}
                      <input
                        type="text"
                        value={batchPrefix}
                        onChange={(e) => setBatchPrefix(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && applyBatchPrefixNames(batchPrefix)}
                        placeholder="Custom prefix"
                        className="w-24 px-2 py-0.5 font-mono text-[10.5px]"
                      />
                      <button
                        type="button"
                        onClick={() => applyBatchPrefixNames(batchPrefix)}
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                        className="v-btn px-2 py-0.5 text-[10px] font-extrabold"
                      >
                        Apply
                      </button>
                      {Object.keys(partNames).length > 0 && (
                        <button
                          type="button"
                          onClick={() => applyBatchPrefixNames('')}
                          style={{ backgroundColor: 'var(--bg-card)' }}
                          className="v-btn px-2 py-0.5 text-[10px] font-bold text-rose-500"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {plannedParts.map((part, idx) => {
                    const col = PART_COLORS[part.colorIdx % PART_COLORS.length];
                    const canRename = mode === 'cuts' || mode === 'chunks';
                    return (
                      <div
                        key={part.key}
                        style={{
                          backgroundColor: 'var(--bg-card)',
                          borderColor: col.border,
                        }}
                        className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px]"
                      >
                        <span
                          style={{ backgroundColor: col.border }}
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                        />
                        {canRename ? (
                          <div className="flex items-center gap-0.5">
                            <input
                              type="text"
                              value={partNames[idx] ?? stripExtension(part.filename)}
                              onChange={(e) =>
                                setPartNames((prev) => ({ ...prev, [idx]: e.target.value }))
                              }
                              aria-label={`${part.label} filename`}
                              className="w-28 border-0! bg-transparent! p-0! font-mono text-[11px] font-extrabold focus:ring-0!"
                            />
                            <span style={{ color: 'var(--text-muted)' }} className="font-mono text-[10px]">
                              .pdf
                            </span>
                          </div>
                        ) : (
                          <span className="font-extrabold">{part.label}</span>
                        )}
                        <span style={{ color: 'var(--text-muted)' }} className="font-mono text-[10px]">
                          {summarizePageList(part.pages)} ({part.pages.length}p)
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Visual Thumbnail Page Grid with Cut Tracking */}
          <div
            className={`grid gap-2.5 sm:gap-3.5 ${
              density === 'compact'
                ? 'grid-cols-3 md:grid-cols-4 lg:grid-cols-6'
                : 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4'
            }`}
          >
            {Array.from({ length: pageCount }, (_, i) => i + 1).map((pageNum) => {
              const thumb = thumbs[pageNum];
              const thumbLoaded = Object.prototype.hasOwnProperty.call(thumbs, pageNum);
              const memberParts = pageMembership.get(pageNum) ?? [];
              const primaryPart = memberParts[0];
              const col = primaryPart
                ? PART_COLORS[primaryPart.colorIdx % PART_COLORS.length]
                : null;
              const isSelected = mode === 'extract' && selectedPages.includes(pageNum);
              const hasCut = mode === 'cuts' && cutAfter.includes(pageNum);
              const canCut = mode === 'cuts' && pageNum < pageCount;

              return (
                <div
                  key={pageNum}
                  onClick={(e) => {
                    if (mode === 'extract') {
                      toggleExtractPage(pageNum, e.shiftKey);
                    }
                  }}
                  style={{
                    backgroundColor: isSelected
                      ? 'color-mix(in srgb, var(--accent) 10%, var(--bg-muted))'
                      : 'var(--bg-muted)',
                    borderColor: col ? col.border : 'var(--border-app)',
                    borderTopWidth: col ? '4px' : undefined,
                  }}
                  className={`v-card relative flex flex-col justify-between gap-1.5 sm:gap-2 p-2 sm:p-2.5 transition-all ${
                    mode === 'extract' ? 'cursor-pointer' : ''
                  } ${isSelected ? 'ring-2 ring-[var(--accent)]' : ''} ${
                    mode === 'extract' && !isSelected ? 'opacity-65 hover:opacity-100' : ''
                  }`}
                >
                  {/* Visual Split Divider Marker: outer gutter on desktop, safe top-right ribbon on phones */}
                  {hasCut && (
                    <>
                      <div
                        title={`PDF splits after Page ${pageNum}`}
                        className="hidden sm:flex pointer-events-none absolute -right-2.5 top-2 bottom-2 z-20 flex-col items-center justify-center"
                      >
                        <div className="h-full w-1 rounded-full bg-amber-500 shadow" />
                        <span className="absolute rounded-full bg-amber-500 px-1.5 py-0.5 font-mono text-[9px] font-black text-slate-950 shadow">
                          ✂
                        </span>
                      </div>
                    </>
                  )}

                  {/* Card Header */}
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {mode === 'extract' && (
                        <span
                          style={
                            isSelected
                              ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--accent)' }
                              : { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }
                          }
                          className="flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[9px] font-black"
                        >
                          {isSelected && <Check className="h-3 w-3" />}
                        </span>
                      )}
                      <span className="font-mono text-[11px] sm:text-xs font-black whitespace-nowrap">
                        <span className="sm:hidden">P.{pageNum}</span>
                        <span className="hidden sm:inline">Page {pageNum}</span>
                      </span>
                      {primaryPart && (
                        <span
                          style={{ backgroundColor: col?.bg, color: col?.text }}
                          className={`truncate rounded px-1 sm:px-1.5 py-0.5 font-mono text-[9px] sm:text-[9.5px] font-black ${
                            density === 'compact' ? 'hidden sm:inline' : ''
                          }`}
                        >
                          {memberParts.length > 1
                            ? `${memberParts.length} parts`
                            : primaryPart.label}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setZoomPage(pageNum);
                      }}
                      title="Inspect Page Up Close"
                      style={{ backgroundColor: 'var(--bg-card)' }}
                      className="v-btn p-1 shrink-0"
                    >
                      <ZoomIn className="h-3 w-3" />
                    </button>
                  </div>

                  {/* Page Thumbnail */}
                  <div
                    onClick={(e) => {
                      if (mode !== 'extract') {
                        e.stopPropagation();
                        setZoomPage(pageNum);
                      }
                    }}
                    style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)' }}
                    className={`relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-lg border ${
                      mode !== 'extract' ? 'cursor-zoom-in' : ''
                    }`}
                  >
                    {thumb ? (
                      <img
                        src={thumb}
                        alt={`Page ${pageNum}`}
                        draggable={false}
                        className="max-h-full max-w-full object-contain pointer-events-none"
                      />
                    ) : !thumbLoaded ? (
                      <div className="flex flex-col items-center gap-1.5">
                        <Loader2 style={{ color: 'var(--text-muted)' }} className="h-5 w-5 animate-spin" />
                        <span style={{ color: 'var(--text-muted)' }} className="font-mono text-[10px]">
                          P.{pageNum}
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-1">
                        <FileText className="h-7 w-7 text-rose-400" />
                        <span className="font-mono text-[10px] font-bold">Page {pageNum}</span>
                      </div>
                    )}
                  </div>

                  {/* Card Footer Action */}
                  {mode === 'cuts' && (
                    <div>
                      {canCut ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleCutAfter(pageNum);
                          }}
                          style={
                            hasCut
                              ? { backgroundColor: '#f59e0b', color: '#111827', borderColor: '#d97706' }
                              : { backgroundColor: 'var(--bg-card)' }
                          }
                          className="v-btn w-full inline-flex items-center justify-center gap-1 sm:gap-1.5 px-1.5 sm:px-2 py-1.5 text-[10.5px] sm:text-[11px] font-extrabold"
                        >
                          <Scissors className="h-3 w-3 shrink-0" />
                          <span className="sm:hidden">{hasCut ? `Cut P.${pageNum} ✓` : `Cut P.${pageNum}`}</span>
                          <span className="hidden sm:inline">{hasCut ? `Cut After P.${pageNum} ✓` : `Cut After P.${pageNum}`}</span>
                        </button>
                      ) : (
                        <div
                          style={{ color: 'var(--text-muted)' }}
                          className="py-1 text-center font-mono text-[10px] font-bold"
                        >
                          End of Document
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Mobile Sticky Split Action Bar */}
      {file && (
        <div
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)', boxShadow: 'var(--shadow-md)' }}
          className="md:hidden sticky bottom-2.5 z-30 vel-safe-bottom flex items-center justify-between gap-3 rounded-2xl border p-2.5 backdrop-blur-md"
        >
          <div className="min-w-0 text-xs">
            <div className="font-black">
              {plannedParts.length} {plannedParts.length === 1 ? 'PDF output' : 'PDF outputs'}
            </div>
            <div style={{ color: 'var(--text-muted)' }} className="truncate text-[10.5px]">
              {mode === 'cuts'
                ? `${cutAfter.length} cut point${cutAfter.length === 1 ? '' : 's'} placed`
                : mode === 'extract'
                  ? `${selectedPages.length} pages picked`
                  : `${pageCount} pages ready`}
            </div>
          </div>
          <PrimaryButton
            disabled={busy || plannedParts.length === 0}
            onClick={() => void runSplit()}
            icon={busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Scissors className="h-3.5 w-3.5" />}
            className="shrink-0 py-2.5"
          >
            {busy ? `${progress.percent}%` : plannedParts.length <= 1 ? 'Export PDF' : `Split (${plannedParts.length})`}
          </PrimaryButton>
        </div>
      )}

      {/* High-Res Page Zoom & Cut Modal */}
      {file &&
        zoomPage !== null &&
        createPortal(
          <div
            onClick={() => setZoomPage(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2.5 sm:p-4 backdrop-blur-xs"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="v-card flex max-h-[94dvh] sm:max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden shadow-2xl"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-app)] px-4 py-2.5">
                <div className="flex items-center gap-2 text-sm font-black">
                  <span>
                    Page {zoomPage} of {pageCount}
                  </span>
                  {zoomLoading && (
                    <span style={{ color: 'var(--text-muted)' }} className="inline-flex items-center gap-1 text-[11px] font-normal">
                      <Loader2 className="h-3 w-3 animate-spin" /> Loading high-res...
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={zoomPage <= 1}
                    onClick={() => setZoomPage((p) => (p && p > 1 ? p - 1 : p))}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn p-1.5 disabled:opacity-30"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={zoomPage >= pageCount}
                    onClick={() => setZoomPage((p) => (p && p < pageCount ? p + 1 : p))}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn p-1.5 disabled:opacity-30"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>

                  {mode === 'cuts' && zoomPage < pageCount && (
                    <button
                      type="button"
                      onClick={() => toggleCutAfter(zoomPage)}
                      style={
                        cutAfter.includes(zoomPage)
                          ? { backgroundColor: '#f59e0b', color: '#111827' }
                          : { backgroundColor: 'var(--bg-muted)' }
                      }
                      className="v-btn inline-flex items-center gap-1 px-2.5 py-1 text-xs font-extrabold"
                    >
                      <Scissors className="h-3.5 w-3.5" />
                      {cutAfter.includes(zoomPage) ? 'Remove Cut' : `Cut After P.${zoomPage}`}
                    </button>
                  )}

                  {mode === 'extract' && (
                    <button
                      type="button"
                      onClick={() => toggleExtractPage(zoomPage, false)}
                      style={
                        selectedPages.includes(zoomPage)
                          ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }
                          : { backgroundColor: 'var(--bg-muted)' }
                      }
                      className="v-btn inline-flex items-center gap-1 px-2.5 py-1 text-xs font-extrabold"
                    >
                      <Check className="h-3.5 w-3.5" />
                      {selectedPages.includes(zoomPage) ? 'Selected' : 'Select Page'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setZoomPage(null)}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn p-1.5"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="flex flex-1 items-center justify-center overflow-auto p-4"
              >
                {zoomHiUrl ? (
                  <img
                    src={zoomHiUrl}
                    alt={`Page ${zoomPage}`}
                    className="max-h-[72vh] max-w-full rounded shadow-lg"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 py-12">
                    <Loader2 className="h-6 w-6 animate-spin" />
                    <span className="text-xs font-semibold">Rendering page preview...</span>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

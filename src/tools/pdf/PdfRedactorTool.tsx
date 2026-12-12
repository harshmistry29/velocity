import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PDFDocument } from '@cantoo/pdf-lib';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  EyeOff,
  FileCheck2,
  Layers,
  Loader2,
  Lock,
  Mail,
  Merge,
  Minimize2,
  MousePointer,
  Phone,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Undo2,
} from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { PrimaryButton } from '../../components/UiPrimitives';
import { useToast } from '../../context/ToastContext';
import { useReceiveHandoffFile, useToolHandoff } from '../../context/ToolHandoffContext';
import { canvasToBlob, downloadBlob, formatBytes, stripExtension } from '../../utils/fileHelpers';
import { pdfBytesToBlob, pdfjsLib } from '../../utils/pdfClient';
import { renderHighResPagePreview, streamPdfPageThumbnails, yieldToUiFrame } from './pdfThumb';

type RedactStyle = 'black' | 'white' | 'pixelate';
type ToolMode = 'draw' | 'select';

interface RedactBox {
  id: string;
  x: number; // normalized 0..1 from left
  y: number; // normalized 0..1 from top
  w: number; // normalized 0..1
  h: number; // normalized 0..1
  label?: string;
}

const NEXT_TOOLS: {
  id: string;
  title: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'pdf-protect', title: 'Protect with Password', subtitle: 'Add AES-256 encryption', icon: Lock },
  { id: 'compress-pdf', title: 'Compress PDF', subtitle: 'Shrink flattened PDF size', icon: Minimize2 },
  { id: 'organize-pdf', title: 'Organize Pages', subtitle: 'Reorder or delete pages', icon: Layers },
  { id: 'merge-pdf', title: 'Merge with PDFs', subtitle: 'Combine documents', icon: Merge },
];

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

function burnBoxesOntoCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  boxes: RedactBox[],
  style: RedactStyle,
  stampLabel: string
): void {
  for (const b of boxes) {
    const px = Math.round(b.x * w);
    const py = Math.round(b.y * h);
    const pw = Math.max(2, Math.round(b.w * w));
    const ph = Math.max(2, Math.round(b.h * h));

    if (style === 'pixelate') {
      const tiny = document.createElement('canvas');
      tiny.width = Math.max(3, Math.round(pw / 16));
      tiny.height = Math.max(3, Math.round(ph / 16));
      const tCtx = tiny.getContext('2d');
      if (tCtx) {
        tCtx.drawImage(ctx.canvas, px, py, pw, ph, 0, 0, tiny.width, tiny.height);
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tiny, 0, 0, tiny.width, tiny.height, px, py, pw, ph);
        ctx.restore();
      }
    } else {
      ctx.fillStyle = style === 'white' ? '#ffffff' : '#000000';
      ctx.fillRect(px, py, pw, ph);
      if (style === 'black' && stampLabel.trim() && ph > 14 && pw > 42) {
        ctx.save();
        ctx.fillStyle = '#ffffff';
        const fontPx = Math.max(8, Math.min(13, Math.round(ph * 0.45)));
        ctx.font = `bold ${fontPx}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(stampLabel.trim(), px + pw / 2, py + ph / 2, pw - 6);
        ctx.restore();
      }
    }
  }
}

export const PdfRedactorTool: React.FC = () => {
  const { showToast } = useToast();
  const { handoffFile } = useToolHandoff();

  const [file, setFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [activePage, setActivePage] = useState(1);

  const [thumbs, setThumbs] = useState<Record<number, string | null>>({});
  const [pageUrl, setPageUrl] = useState<string | null>(null);
  const [loadingPage, setLoadingPage] = useState(false);

  const [boxesByPage, setBoxesByPage] = useState<Record<number, RedactBox[]>>({});
  const [history, setHistory] = useState<Record<number, RedactBox[]>[]>([]);
  const [toolMode, setToolMode] = useState<ToolMode>('draw');
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null);

  const [draftBox, setDraftBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragCtxRef = useRef<{
    kind: 'new' | 'move';
    boxId?: string;
    startX: number;
    startY: number;
    origBox?: RedactBox;
  } | null>(null);

  // Security & Style settings
  const [redactStyle, setRedactStyle] = useState<RedactStyle>('black');
  const [stampLabel, setStampLabel] = useState('');
  const [exportDpiScale, setExportDpiScale] = useState<number>(2);
  const [flattenAllPages, setFlattenAllPages] = useState(false);
  const [scrubMetadata, setScrubMetadata] = useState(true);

  // Auto-redact search
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);

  // Export
  const [exporting, setExporting] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [result, setResult] = useState<{ blob: Blob; file: File; filename: string; totalRedacted: number } | null>(null);

  const thumbAbortRef = useRef<AbortController | null>(null);
  const boxSeq = useRef(0);

  useEffect(() => {
    return () => {
      thumbAbortRef.current?.abort();
    };
  }, []);

  const loadPdf = async (f: File) => {
    thumbAbortRef.current?.abort();
    setResult(null);
    const doc = await PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true });
    const count = doc.getPageCount();
    setFile(f);
    setPageCount(count);
    setActivePage(1);
    setBoxesByPage({});
    setHistory([]);
    setSelectedBoxId(null);
    setThumbs({});

    const ctrl = new AbortController();
    thumbAbortRef.current = ctrl;
    void streamPdfPageThumbnails(
      f,
      count,
      (pNum, url) => setThumbs((prev) => ({ ...prev, [pNum]: url })),
      { targetWidth: 160, signal: ctrl.signal }
    );
    showToast(`Loaded ${f.name} (${count} pages)`);
  };

  useReceiveHandoffFile('pdf-redactor', (f) => {
    void loadPdf(f);
  });

  useEffect(() => {
    if (!file) return;
    let active = true;
    setLoadingPage(true);
    setSelectedBoxId(null);
    void renderHighResPagePreview(file, activePage, 920).then((url) => {
      if (!active) return;
      setPageUrl(url);
      setLoadingPage(false);
    });
    return () => {
      active = false;
    };
  }, [file, activePage]);

  const currentBoxes = boxesByPage[activePage] ?? [];
  const totalBoxes = useMemo(
    () => Object.values(boxesByPage).reduce((sum, arr) => sum + arr.length, 0),
    [boxesByPage]
  );

  const pushHistoryAndSet = (updater: (prev: Record<number, RedactBox[]>) => Record<number, RedactBox[]>) => {
    setHistory((h) => [...h.slice(-24), boxesByPage]);
    setBoxesByPage(updater);
    setResult(null);
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setBoxesByPage(prev);
    setSelectedBoxId(null);
    showToast('Undid last redaction edit');
  };

  const deleteBox = (pageNum: number, id: string) => {
    pushHistoryAndSet((prev) => ({
      ...prev,
      [pageNum]: (prev[pageNum] ?? []).filter((b) => b.id !== id),
    }));
    if (selectedBoxId === id) setSelectedBoxId(null);
  };

  // Delete selected box with Delete/Backspace when not typing in input
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!selectedBoxId) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteBox(activePage, selectedBoxId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Pointer drawing & box moving over stage
  const toNorm = (clientX: number, clientY: number) => {
    const r = stageRef.current!.getBoundingClientRect();
    return {
      x: clamp((clientX - r.left) / Math.max(1, r.width), 0, 1),
      y: clamp((clientY - r.top) / Math.max(1, r.height), 0, 1),
    };
  };

  const handleStageDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!stageRef.current || toolMode !== 'draw') {
      if (toolMode === 'select') setSelectedBoxId(null);
      return;
    }
    e.preventDefault();
    stageRef.current.setPointerCapture(e.pointerId);
    const pt = toNorm(e.clientX, e.clientY);
    dragCtxRef.current = { kind: 'new', startX: pt.x, startY: pt.y };
    setDraftBox({ x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const handleBoxDown = (e: React.PointerEvent<HTMLDivElement>, box: RedactBox) => {
    e.stopPropagation();
    setSelectedBoxId(box.id);
    if (toolMode !== 'select' || !stageRef.current) return;
    stageRef.current.setPointerCapture(e.pointerId);
    const pt = toNorm(e.clientX, e.clientY);
    dragCtxRef.current = { kind: 'move', boxId: box.id, startX: pt.x, startY: pt.y, origBox: { ...box } };
  };

  const handleStageMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ctx = dragCtxRef.current;
    if (!ctx || !stageRef.current) return;
    const pt = toNorm(e.clientX, e.clientY);

    if (ctx.kind === 'new') {
      setDraftBox({
        x: Math.min(ctx.startX, pt.x),
        y: Math.min(ctx.startY, pt.y),
        w: Math.abs(pt.x - ctx.startX),
        h: Math.abs(pt.y - ctx.startY),
      });
    } else if (ctx.kind === 'move' && ctx.boxId && ctx.origBox) {
      const dx = pt.x - ctx.startX;
      const dy = pt.y - ctx.startY;
      const nx = clamp(ctx.origBox.x + dx, 0, 1 - ctx.origBox.w);
      const ny = clamp(ctx.origBox.y + dy, 0, 1 - ctx.origBox.h);
      setBoxesByPage((prev) => ({
        ...prev,
        [activePage]: (prev[activePage] ?? []).map((b) =>
          b.id === ctx.boxId ? { ...b, x: nx, y: ny } : b
        ),
      }));
    }
  };

  const handleStageUp = () => {
    const ctx = dragCtxRef.current;
    dragCtxRef.current = null;
    if (ctx?.kind === 'new' && draftBox && draftBox.w > 0.01 && draftBox.h > 0.008) {
      const newBox: RedactBox = {
        id: `rb-${++boxSeq.current}`,
        ...draftBox,
      };
      pushHistoryAndSet((prev) => ({
        ...prev,
        [activePage]: [...(prev[activePage] ?? []), newBox],
      }));
      setSelectedBoxId(newBox.id);
    }
    setDraftBox(null);
  };

  // Search & Auto-Redact across entire PDF
  const runAutoRedactPattern = async (pattern: RegExp, labelTag: string) => {
    if (!file || searching) return;
    setSearching(true);
    try {
      const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
      const newBoxes: Record<number, RedactBox[]> = { ...boxesByPage };
      let matchCount = 0;

      for (let pNum = 1; pNum <= pdf.numPages; pNum++) {
        const page = await pdf.getPage(pNum);
        const vp = page.getViewport({ scale: 1 });
        const content = await page.getTextContent();

        interface ItemSeg {
          str: string;
          x: number;
          yTop: number;
          w: number;
          h: number;
        }

        // Convert each text item to viewport top-down px coords
        const items: ItemSeg[] = [];
        for (const raw of content.items) {
          if (!('str' in raw) || !raw.str) continue;
          const tx = pdfjsLib.Util.transform(vp.transform, raw.transform);
          const itemH = Math.max(6, (raw.height || 0) * vp.scale || Math.hypot(tx[2], tx[3]) || 11);
          const itemW = Math.max(2, (raw.width || 0) * vp.scale || raw.str.length * itemH * 0.5);
          items.push({
            str: raw.str,
            x: tx[4],
            yTop: tx[5] - itemH * 0.88,
            w: itemW,
            h: itemH * 1.15,
          });
        }

        // Group items on matching baselines into visual lines so kerning splits still match phrases/emails
        items.sort((a, b) => a.yTop - b.yTop || a.x - b.x);
        const lines: ItemSeg[][] = [];
        for (const it of items) {
          const lastLine = lines[lines.length - 1];
          if (lastLine && Math.abs(lastLine[0].yTop - it.yTop) <= Math.max(4, it.h * 0.45)) {
            lastLine.push(it);
          } else {
            lines.push([it]);
          }
        }

        for (const ln of lines) {
          ln.sort((a, b) => a.x - b.x);
          let lineStr = '';
          const charOwners: { seg: ItemSeg; charIdx: number }[] = [];

          ln.forEach((seg, sIdx) => {
            if (sIdx > 0) {
              const prev = ln[sIdx - 1];
              const gap = seg.x - (prev.x + prev.w);
              if (gap > seg.h * 0.22) {
                lineStr += ' ';
                charOwners.push({ seg, charIdx: 0 });
              }
            }
            for (let ci = 0; ci < seg.str.length; ci++) {
              lineStr += seg.str[ci];
              charOwners.push({ seg, charIdx: ci });
            }
          });

          pattern.lastIndex = 0;
          let m: RegExpExecArray | null;
          while ((m = pattern.exec(lineStr)) !== null) {
            if (m[0].length === 0) {
              pattern.lastIndex++;
              continue;
            }
            const startIdx = m.index;
            const endIdx = startIdx + m[0].length - 1;
            let minX = Number.POSITIVE_INFINITY;
            let maxX = Number.NEGATIVE_INFINITY;
            let minY = Number.POSITIVE_INFINITY;
            let maxY = Number.NEGATIVE_INFINITY;

            for (let k = startIdx; k <= endIdx && k < charOwners.length; k++) {
              const own = charOwners[k];
              const len = Math.max(1, own.seg.str.length);
              const charW = own.seg.w / len;
              const cx1 = own.seg.x + own.charIdx * charW;
              const cx2 = cx1 + charW;
              minX = Math.min(minX, cx1);
              maxX = Math.max(maxX, cx2);
              minY = Math.min(minY, own.seg.yTop);
              maxY = Math.max(maxY, own.seg.yTop + own.seg.h);
            }

            if (Number.isFinite(minX) && maxX > minX) {
              const padX = 2.5 / vp.width;
              const padY = 1.5 / vp.height;
              const box: RedactBox = {
                id: `rb-${++boxSeq.current}`,
                x: clamp(minX / vp.width - padX, 0, 0.99),
                y: clamp(minY / vp.height - padY, 0, 0.99),
                w: clamp((maxX - minX) / vp.width + padX * 2, 0.015, 1),
                h: clamp((maxY - minY) / vp.height + padY * 2, 0.012, 1),
                label: labelTag,
              };
              newBoxes[pNum] = [...(newBoxes[pNum] ?? []), box];
              matchCount++;
            }
          }
        }
        await yieldToUiFrame();
      }

      if (matchCount === 0) {
        showToast(`No matches found for "${labelTag}"`);
      } else {
        setHistory((h) => [...h.slice(-24), boxesByPage]);
        setBoxesByPage(newBoxes);
        setResult(null);
        showToast(`Marked ${matchCount} redaction${matchCount > 1 ? 's' : ''} across the PDF`);
      }
    } finally {
      setSearching(false);
    }
  };

  const handleSearchAutoRedact = () => {
    const q = searchQuery.trim();
    if (!q) return;
    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    void runAutoRedactPattern(new RegExp(escaped, 'gi'), q);
  };

  // Burn permanent redactions & save PDF
  const exportRedactedPdf = async () => {
    if (!file || exporting) return;
    setExporting(true);
    setProgressPct(4);
    setProgressLabel('Initializing permanent burn-in engine...');

    try {
      const srcBytes = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(srcBytes.slice(0)) }).promise;
      const srcVecDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
      const outDoc = await PDFDocument.create();

      if (scrubMetadata) {
        outDoc.setTitle('');
        outDoc.setAuthor('');
        outDoc.setSubject('');
        outDoc.setKeywords([]);
        outDoc.setCreator('Velocity Redactor');
        outDoc.setProducer('Velocity Redactor');
      }

      for (let i = 1; i <= pdf.numPages; i++) {
        const boxes = boxesByPage[i] ?? [];
        setProgressPct(Math.min(94, Math.round((i / pdf.numPages) * 94)));

        if (boxes.length === 0 && !flattenAllPages) {
          setProgressLabel(`Copying clean vector page ${i} of ${pdf.numPages}...`);
          const [copied] = await outDoc.copyPages(srcVecDoc, [i - 1]);
          outDoc.addPage(copied);
        } else {
          setProgressLabel(
            boxes.length > 0
              ? `Burning ${boxes.length} redaction${boxes.length > 1 ? 's' : ''} onto page ${i}/${pdf.numPages}...`
              : `Flattening page ${i}/${pdf.numPages}...`
          );
          await yieldToUiFrame();

          const pg = await pdf.getPage(i);
          const vp = pg.getViewport({ scale: exportDpiScale });
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(vp.width));
          canvas.height = Math.max(1, Math.round(vp.height));
          const ctx = canvas.getContext('2d')!;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await pg.render({ canvasContext: ctx, viewport: vp, canvas }).promise;

          if (boxes.length > 0) {
            burnBoxesOntoCanvas(ctx, canvas.width, canvas.height, boxes, redactStyle, stampLabel);
          }

          const blob = await canvasToBlob(canvas, 'image/png', 1);
          const embedded = await outDoc.embedPng(await blob.arrayBuffer());
          const origVp = pg.getViewport({ scale: 1 });
          const newPage = outDoc.addPage([origVp.width, origVp.height]);
          newPage.drawImage(embedded, {
            x: 0,
            y: 0,
            width: origVp.width,
            height: origVp.height,
          });
        }
      }

      setProgressPct(98);
      setProgressLabel('Saving redacted PDF...');
      await yieldToUiFrame();

      const outBytes = await outDoc.save({ useObjectStreams: true });
      const outName = `${stripExtension(file.name)}-redacted.pdf`;
      const outBlob = pdfBytesToBlob(outBytes);
      const outFile = new File([outBlob], outName, { type: 'application/pdf' });
      downloadBlob(outBlob, outName);

      setProgressPct(100);
      setProgressLabel('Redaction complete!');
      setResult({ blob: outBlob, file: outFile, filename: outName, totalRedacted: totalBoxes });
      showToast(`Exported ${outName} with ${totalBoxes} permanent redaction${totalBoxes !== 1 ? 's' : ''}`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <Dropzone
        accept=".pdf,application/pdf"
        compact={Boolean(file)}
        onFiles={(fs) => {
          if (fs[0]) void loadPdf(fs[0]);
        }}
        title={
          file
            ? 'Load another PDF to redact sensitive details'
            : 'Drop a PDF to draw or auto-search permanent redactions'
        }
        subtitle="Drag boxes across any page or auto-find emails, phones & keywords • Flattens redacted pages into pixels so hidden text cannot be copied"
      />

      {exporting && (
        <div className="v-card border-2 border-[var(--accent)] p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-extrabold">
            <span className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              {progressLabel}
            </span>
            <span className="font-mono">{progressPct}%</span>
          </div>
          <div style={{ backgroundColor: 'var(--bg-muted)' }} className="h-2 w-full overflow-hidden rounded-full">
            <div style={{ width: `${progressPct}%`, backgroundColor: 'var(--accent)' }} className="h-full transition-all" />
          </div>
        </div>
      )}

      {result && !exporting && (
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
                <div className="text-sm font-black">
                  Redacted PDF saved & downloaded! ({result.totalRedacted} permanent burns)
                </div>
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
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {NEXT_TOOLS.map((rec) => {
                const Icon = rec.icon;
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => handoffFile(result.file, rec.id)}
                    style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)' }}
                    className="v-card v-card-hover group flex items-center justify-between gap-2 p-2 text-left"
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

      {file && (
        <div className="space-y-4">
          {/* Top Redaction Studio Bar */}
          <div className="v-card p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
                  <FileCheck2 className="h-3.5 w-3.5" />
                  {file.name} ({pageCount}p)
                </span>
                <span style={{ backgroundColor: 'var(--bg-muted)' }} className="rounded-full px-2.5 py-1 font-mono text-xs font-black">
                  {totalBoxes} total redactions
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={history.length === 0}
                  onClick={handleUndo}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold disabled:opacity-35"
                >
                  <Undo2 className="h-3.5 w-3.5" /> Undo
                </button>
                {currentBoxes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => pushHistoryAndSet((prev) => ({ ...prev, [activePage]: [] }))}
                    className="rounded-lg bg-rose-500/15 px-2.5 py-1.5 text-xs font-bold text-rose-500 hover:bg-rose-500/25"
                  >
                    Clear Page ({currentBoxes.length})
                  </button>
                )}
                <PrimaryButton
                  disabled={exporting || (totalBoxes === 0 && !flattenAllPages)}
                  onClick={() => void exportRedactedPdf()}
                >
                  <EyeOff className="mr-1.5 inline h-3.5 w-3.5" />
                  {exporting ? `Burning (${progressPct}%)...` : `Burn Redactions & Export (${totalBoxes})`}
                </PrimaryButton>
              </div>
            </div>

            {/* Search & Auto-Redact + Appearance Bar */}
            <div
              style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
              className="flex flex-wrap items-center gap-2.5 rounded-xl border p-2.5 text-xs"
            >
              <div className="flex items-center gap-1.5 w-full sm:flex-1 sm:min-w-[240px]">
                <Search className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSearchAutoRedact();
                  }}
                  placeholder="Find text/ID across ALL pages to redact..."
                  className="w-full rounded-lg px-2.5 py-1 text-xs"
                />
                <button
                  type="button"
                  disabled={searching || !searchQuery.trim()}
                  onClick={handleSearchAutoRedact}
                  className="v-btn-accent shrink-0 px-2.5 py-1 text-[11px] font-extrabold disabled:opacity-40"
                >
                  {searching ? 'Scanning...' : 'Mark All'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  disabled={searching}
                  onClick={() => void runAutoRedactPattern(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, 'Email')}
                  style={{ backgroundColor: 'var(--bg-card)' }}
                  className="v-btn inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold"
                >
                  <Mail className="h-3 w-3 text-sky-500" /> Auto Emails
                </button>
                <button
                  type="button"
                  disabled={searching}
                  onClick={() => void runAutoRedactPattern(/(?:\+?\d[\d\s().-]{7,15}\d)/g, 'Phone')}
                  style={{ backgroundColor: 'var(--bg-card)' }}
                  className="v-btn inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold"
                >
                  <Phone className="h-3 w-3 text-emerald-500" /> Auto Phones
                </button>
              </div>
            </div>

            {/* Tool Mode, Mask Style, DPI & Security Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setToolMode('draw')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-extrabold ${
                    toolMode === 'draw' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-muted)]'
                  }`}
                >
                  <Square className="h-3.5 w-3.5" /> Draw Box
                </button>
                <button
                  type="button"
                  onClick={() => setToolMode('select')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-extrabold ${
                    toolMode === 'select' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-muted)]'
                  }`}
                >
                  <MousePointer className="h-3.5 w-3.5" /> Move / Delete Box
                </button>
                <span className="mx-1 opacity-30">|</span>
                <label className="flex items-center gap-1 font-bold">
                  Style:
                  <select
                    value={redactStyle}
                    onChange={(e) => setRedactStyle(e.target.value as RedactStyle)}
                    className="rounded-lg px-2 py-1 text-xs font-bold"
                  >
                    <option value="black">Solid Blackout</option>
                    <option value="white">Whiteout</option>
                    <option value="pixelate">Mosaic Pixelate</option>
                  </select>
                </label>
                {redactStyle === 'black' && (
                  <input
                    type="text"
                    value={stampLabel}
                    onChange={(e) => setStampLabel(e.target.value)}
                    placeholder="Box stamp (e.g. REDACTED)"
                    className="w-36 rounded-lg px-2 py-1 text-xs"
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1 font-bold">
                  Quality:
                  <select
                    value={exportDpiScale}
                    onChange={(e) => setExportDpiScale(Number(e.target.value))}
                    className="rounded-lg px-2 py-1 text-xs font-bold"
                  >
                    <option value={2}>2x (144 DPI)</option>
                    <option value={3}>3x (216 DPI Crisp)</option>
                  </select>
                </label>
                <label className="flex items-center gap-1 font-bold">
                  <input
                    type="checkbox"
                    checked={flattenAllPages}
                    onChange={(e) => setFlattenAllPages(e.target.checked)}
                  />
                  Flatten ALL pages
                </label>
                <label className="flex items-center gap-1 font-bold" title="Strips Title, Author, and Producer info">
                  <input
                    type="checkbox"
                    checked={scrubMetadata}
                    onChange={(e) => setScrubMetadata(e.target.checked)}
                  />
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" /> Scrub metadata
                </label>
              </div>
            </div>
          </div>

          {/* Workspace: Page Strip (Horizontal on phone/tablet, vertical sidebar on lg+) + Main Redaction Canvas */}
          <div className="grid gap-3.5 sm:gap-4 lg:grid-cols-[175px_1fr]">
            {/* Page Navigator Strip */}
            <div className="v-card p-2 sm:p-2.5">
              <div style={{ color: 'var(--text-muted)' }} className="mb-1.5 px-1 text-[10.5px] font-extrabold uppercase">
                Pages ({pageCount})
              </div>
              <div className="vel-rail-hide-scroll flex lg:flex-col gap-2 overflow-x-auto lg:overflow-y-auto lg:max-h-[650px] pb-0.5 lg:pb-0">
                {Array.from({ length: pageCount }, (_, i) => i + 1).map((pNum) => {
                  const count = (boxesByPage[pNum] ?? []).length;
                  const active = pNum === activePage;
                  return (
                    <button
                      key={pNum}
                      type="button"
                      onClick={() => setActivePage(pNum)}
                      style={{
                        backgroundColor: active ? 'var(--bg-card)' : 'var(--bg-muted)',
                        borderColor: active ? 'var(--accent)' : 'var(--border-app)',
                      }}
                      className={`w-20 shrink-0 lg:w-full rounded-xl border p-1.5 text-left transition-all ${
                        active ? 'ring-2 ring-[var(--accent)]' : 'opacity-85 hover:opacity-100'
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between text-[10.5px] font-black">
                        <span>P.{pNum}</span>
                        {count > 0 && (
                          <span className="rounded bg-rose-600 px-1.5 py-0.5 font-mono text-[9px] text-white">
                            {count}
                          </span>
                        )}
                      </div>
                      <div className="flex h-20 items-center justify-center overflow-hidden rounded bg-white">
                        {thumbs[pNum] ? (
                          <img src={thumbs[pNum]!} alt={`Page ${pNum}`} className="max-h-full max-w-full object-contain" />
                        ) : (
                          <span className="text-[10px] text-slate-400 font-mono">...</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right Interactive Redaction Canvas */}
            <div className="v-card p-3 sm:p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 font-extrabold">
                  <span>Page {activePage} of {pageCount}</span>
                  <span style={{ color: 'var(--text-muted)' }} className="font-mono text-[11px]">
                    ({currentBoxes.length} box{currentBoxes.length === 1 ? '' : 'es'} on this page)
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {selectedBoxId && (
                    <button
                      type="button"
                      onClick={() => deleteBox(activePage, selectedBoxId)}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-extrabold text-white"
                    >
                      <Trash2 className="h-3 w-3" /> Delete Selected
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={activePage <= 1}
                    onClick={() => setActivePage((p) => Math.max(1, p - 1))}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn p-1.5 disabled:opacity-30"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={activePage >= pageCount}
                    onClick={() => setActivePage((p) => Math.min(pageCount, p + 1))}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn p-1.5 disabled:opacity-30"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="flex min-h-[260px] sm:min-h-[420px] items-center justify-center rounded-xl border border-[var(--border-app)] p-2 sm:p-3 overflow-auto"
              >
                {pageUrl ? (
                  <div
                    ref={stageRef}
                    onPointerDown={handleStageDown}
                    onPointerMove={handleStageMove}
                    onPointerUp={handleStageUp}
                    className={`relative inline-block select-none overflow-hidden rounded bg-white shadow-xl touch-none ${
                      toolMode === 'draw' ? 'cursor-crosshair' : 'cursor-default'
                    }`}
                  >
                    <img
                      src={pageUrl}
                      alt={`Page ${activePage}`}
                      draggable={false}
                      className="block max-h-[620px] w-auto max-w-full pointer-events-none"
                    />

                    {/* Existing Redaction Boxes */}
                    {currentBoxes.map((b) => {
                      const isSel = selectedBoxId === b.id;
                      return (
                        <div
                          key={b.id}
                          onPointerDown={(e) => handleBoxDown(e, b)}
                          style={{
                            left: `${b.x * 100}%`,
                            top: `${b.y * 100}%`,
                            width: `${b.w * 100}%`,
                            height: `${b.h * 100}%`,
                            backgroundColor:
                              redactStyle === 'pixelate'
                                ? 'rgba(15, 23, 42, 0.55)'
                                : redactStyle === 'white'
                                  ? '#ffffff'
                                  : '#000000',
                            backdropFilter: redactStyle === 'pixelate' ? 'blur(5px)' : undefined,
                          }}
                          className={`group absolute flex items-center justify-center border transition-shadow ${
                            toolMode === 'select' ? 'cursor-move' : 'cursor-pointer'
                          } ${
                            isSel
                              ? 'border-2 border-amber-400 shadow-[0_0_0_2px_rgba(250,204,21,0.5)] z-20'
                              : redactStyle === 'white'
                                ? 'border-rose-400 z-10'
                                : 'border-rose-500/80 z-10'
                          }`}
                          title={b.label ? `Matched: ${b.label}` : 'Click Delete or switch to Move/Delete mode to adjust'}
                        >
                          {redactStyle === 'black' && stampLabel.trim() && (
                            <span className="truncate px-1 font-mono text-[9px] font-black text-white pointer-events-none">
                              {stampLabel}
                            </span>
                          )}
                          {redactStyle === 'pixelate' && (
                            <span className="truncate px-1 font-mono text-[8px] font-bold text-white/90 pointer-events-none">
                              BLUR
                            </span>
                          )}
                          <button
                            type="button"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              deleteBox(activePage, b.id);
                            }}
                            className="absolute -top-2.5 -right-2.5 hidden h-5 w-5 items-center justify-center rounded-full bg-rose-600 text-white shadow group-hover:flex"
                            title="Remove this redaction box"
                          >
                            <Eraser className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      );
                    })}

                    {/* Live Draft Drag Box */}
                    {draftBox && (
                      <div
                        style={{
                          left: `${draftBox.x * 100}%`,
                          top: `${draftBox.y * 100}%`,
                          width: `${draftBox.w * 100}%`,
                          height: `${draftBox.h * 100}%`,
                        }}
                        className="pointer-events-none absolute border-2 border-dashed border-amber-400 bg-black/50 z-30"
                      />
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2 py-20 text-xs">
                    {loadingPage && <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />}
                    <span>Rendering PDF page...</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

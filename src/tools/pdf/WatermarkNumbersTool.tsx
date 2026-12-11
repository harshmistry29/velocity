import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PDFDocument, StandardFonts, degrees, rgb } from '@cantoo/pdf-lib';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileCheck2,
  Hash,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Merge,
  Minimize2,
  Scissors,
  Sparkles,
  Stamp,
  Upload,
} from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { PrimaryButton } from '../../components/UiPrimitives';
import { useToast } from '../../context/ToastContext';
import { useReceiveHandoffFile, useToolHandoff } from '../../context/ToolHandoffContext';
import { canvasToBlob, downloadBlob, formatBytes, loadImageFromFile, stripExtension } from '../../utils/fileHelpers';
import { parsePageRanges, pdfBytesToBlob } from '../../utils/pdfClient';
import { renderHighResPagePreview, yieldToUiFrame } from './pdfThumb';

type WatermarkMode = 'single' | 'tiled' | 'image' | 'none';
type Anchor9 = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br';
type NumSlot = 'bc' | 'br' | 'bl' | 'tc' | 'tr' | 'tl';
type StampFontId = 'helvetica' | 'times' | 'courier';
type NumPatternId = 'page-of' | 'slash' | 'page-n' | 'dash' | 'roman' | 'custom';

const ANCHOR_COORDS: Record<Anchor9, [number, number]> = {
  tl: [0.18, 0.82],
  tc: [0.5, 0.82],
  tr: [0.82, 0.82],
  ml: [0.18, 0.5],
  mc: [0.5, 0.5],
  mr: [0.82, 0.5],
  bl: [0.18, 0.18],
  bc: [0.5, 0.18],
  br: [0.82, 0.18],
};

const QUICK_WATERMARKS = ['CONFIDENTIAL', 'DRAFT', 'APPROVED', 'INTERNAL ONLY', 'DO NOT COPY'];
const QUICK_COLORS = ['#ef4444', '#2563eb', '#0f172a', '#64748b', '#059669', '#d97706'];

const NEXT_TOOLS: {
  id: string;
  title: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'pdf-protect', title: 'Protect with Password', subtitle: 'AES-256 lock', icon: Lock },
  { id: 'compress-pdf', title: 'Compress PDF', subtitle: 'Shrink output size', icon: Minimize2 },
  { id: 'organize-pdf', title: 'Organize Pages', subtitle: 'Reorder or crop pages', icon: Layers },
  { id: 'split-pdf', title: 'Split PDF', subtitle: 'Divide into files', icon: Scissors },
  { id: 'merge-pdf', title: 'Merge PDF', subtitle: 'Combine documents', icon: Merge },
];

function toRoman(num: number): string {
  const table: [number, string][] = [
    [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'],
    [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'],
    [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i'],
  ];
  let n = Math.max(1, num);
  let out = '';
  for (const [val, sym] of table) {
    while (n >= val) {
      out += sym;
      n -= val;
    }
  }
  return out;
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean;
  const n = parseInt(full, 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export const WatermarkNumbersTool: React.FC = () => {
  const { showToast } = useToast();
  const { handoffFile } = useToolHandoff();

  const [file, setFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [pageSizePt, setPageSizePt] = useState<[number, number]>([595.28, 841.89]);
  const [previewPage, setPreviewPage] = useState(1);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  // Active controls tab
  const [panelTab, setPanelTab] = useState<'watermark' | 'numbers' | 'scope'>('watermark');

  // Watermark options
  const [wmMode, setWmMode] = useState<WatermarkMode>('single');
  const [wmText, setWmText] = useState('CONFIDENTIAL');
  const [wmFont, setWmFont] = useState<StampFontId>('helvetica');
  const [wmSizePt, setWmSizePt] = useState(52);
  const [wmAngle, setWmAngle] = useState(35);
  const [wmOpacity, setWmOpacity] = useState(0.22);
  const [wmColor, setWmColor] = useState('#ef4444');
  const [wmAnchor, setWmAnchor] = useState<Anchor9>('mc');
  const [tileSpacing, setTileSpacing] = useState<'dense' | 'balanced' | 'wide'>('balanced');

  // Logo watermark
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoScalePct, setLogoScalePct] = useState(28);
  const logoInputRef = useRef<HTMLInputElement>(null);

  // Page numbering & custom running label
  const [enableNumbers, setEnableNumbers] = useState(true);
  const [numPattern, setNumPattern] = useState<NumPatternId>('page-of');
  const [customNumTemplate, setCustomNumTemplate] = useState('Page {n} of {total}');
  const [numSlot, setNumSlot] = useState<NumSlot>('bc');
  const [numStart, setNumStart] = useState(1);
  const [skipCoverPage, setSkipCoverPage] = useState(false);
  const [numMarginPt, setNumMarginPt] = useState(22);
  const [numSizePt, setNumSizePt] = useState(9.5);
  const [numColor, setNumColor] = useState('#475569');
  const [runningNote, setRunningNote] = useState('');

  // Scope
  const [rangeMode, setRangeMode] = useState<'all' | 'odd' | 'even' | 'custom'>('all');
  const [customRangeText, setCustomRangeText] = useState('1-3');

  // Export state
  const [busy, setBusy] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [result, setResult] = useState<{ blob: Blob; file: File; filename: string } | null>(null);

  useEffect(() => {
    return () => {
      if (logoUrl) URL.revokeObjectURL(logoUrl);
    };
  }, [logoUrl]);

  const loadPdf = async (f: File) => {
    setResult(null);
    const doc = await PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true });
    const cnt = doc.getPageCount();
    const pg1 = doc.getPage(0);
    const { width, height } = pg1.getSize();
    setFile(f);
    setPageCount(cnt);
    setPageSizePt([width, height]);
    setPreviewPage(1);
    showToast(`Loaded ${f.name} (${cnt} pages)`);
  };

  useReceiveHandoffFile('watermark-numbers-pdf', (f) => {
    void loadPdf(f);
  });

  // Render live page background whenever file or previewPage changes
  useEffect(() => {
    if (!file) return;
    let active = true;
    setLoadingPreview(true);
    void renderHighResPagePreview(file, previewPage, 660).then((url) => {
      if (!active) return;
      setPreviewUrl(url);
      setLoadingPreview(false);
    });
    return () => {
      active = false;
    };
  }, [file, previewPage]);

  // Update pageSizePt cleanly for current preview page
  useEffect(() => {
    if (!file) return;
    let active = true;
    void file.arrayBuffer().then(async (buf) => {
      const d = await PDFDocument.load(buf, { ignoreEncryption: true });
      if (!active) return;
      const pg = d.getPage(Math.min(d.getPageCount() - 1, Math.max(0, previewPage - 1)));
      const sz = pg.getSize();
      setPageSizePt([sz.width, sz.height]);
    });
    return () => {
      active = false;
    };
  }, [file, previewPage]);

  const handleLogoPick = (files: File[]) => {
    const f = files[0];
    if (!f || !f.type.startsWith('image/')) return;
    if (logoUrl) URL.revokeObjectURL(logoUrl);
    setLogoFile(f);
    setLogoUrl(URL.createObjectURL(f));
    setWmMode('image');
  };

  const targetPageSet = useMemo(() => {
    const set = new Set<number>();
    if (pageCount === 0) return set;
    if (rangeMode === 'custom') {
      parsePageRanges(customRangeText, pageCount).forEach((p) => set.add(p));
      return set;
    }
    for (let p = 1; p <= pageCount; p++) {
      if (rangeMode === 'odd' && p % 2 === 0) continue;
      if (rangeMode === 'even' && p % 2 === 1) continue;
      set.add(p);
    }
    return set;
  }, [pageCount, rangeMode, customRangeText]);

  const formatPageLabel = (zeroIdx: number, total: number): string => {
    const disp = numStart + zeroIdx - (skipCoverPage ? 1 : 0);
    const totalDisp = total - (skipCoverPage ? 1 : 0) + (numStart - 1);
    if (numPattern === 'page-of') return `Page ${disp} of ${totalDisp}`;
    if (numPattern === 'slash') return `${disp} / ${totalDisp}`;
    if (numPattern === 'page-n') return `Page ${disp}`;
    if (numPattern === 'dash') return `- ${disp} -`;
    if (numPattern === 'roman') return toRoman(Math.max(1, disp));
    return customNumTemplate
      .replace(/\{n\}/gi, String(disp))
      .replace(/\{total\}/gi, String(totalDisp))
      .replace(/\{name\}/gi, stripExtension(file?.name || 'Document'))
      .replace(/\{date\}/gi, new Date().toLocaleDateString());
  };

  const tilePositions = useMemo(() => {
    const cols = tileSpacing === 'dense' ? 4 : tileSpacing === 'wide' ? 2 : 3;
    const rows = tileSpacing === 'dense' ? 5 : tileSpacing === 'wide' ? 3 : 4;
    const pts: [number, number][] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        pts.push([(c + 0.5) / cols, (r + 0.5) / rows]);
      }
    }
    return pts;
  }, [tileSpacing]);

  const exportStampedPdf = async () => {
    if (!file || busy) return;
    setBusy(true);
    setProgressPct(4);
    setProgressLabel('Loading PDF document...');
    await yieldToUiFrame();

    try {
      const doc = await PDFDocument.load(await file.arrayBuffer());
      const wmFontRef = await doc.embedFont(
        wmFont === 'times'
          ? StandardFonts.TimesRomanBold
          : wmFont === 'courier'
            ? StandardFonts.CourierBold
            : StandardFonts.HelveticaBold
      );
      const numFontRef = await doc.embedFont(
        wmFont === 'times'
          ? StandardFonts.TimesRoman
          : wmFont === 'courier'
            ? StandardFonts.Courier
            : StandardFonts.Helvetica
      );

      let embeddedLogo: Awaited<ReturnType<PDFDocument['embedPng']>> | null = null;
      if (wmMode === 'image' && logoFile) {
        if (logoFile.type === 'image/png') {
          embeddedLogo = await doc.embedPng(await logoFile.arrayBuffer());
        } else if (logoFile.type === 'image/jpeg') {
          embeddedLogo = await doc.embedJpg(await logoFile.arrayBuffer());
        } else {
          const im = await loadImageFromFile(logoFile);
          const c = document.createElement('canvas');
          c.width = im.naturalWidth;
          c.height = im.naturalHeight;
          c.getContext('2d')!.drawImage(im, 0, 0);
          embeddedLogo = await doc.embedPng(await (await canvasToBlob(c, 'image/png')).arrayBuffer());
        }
      }

      const [wr, wg, wb] = hexToRgbTuple(wmColor);
      const [nr, ng, nb] = hexToRgbTuple(numColor);
      const pages = doc.getPages();
      const rad = (wmAngle * Math.PI) / 180;

      const drawCenteredWatermarkText = (pg: ReturnType<PDFDocument['addPage']>, cx: number, cy: number, size: number) => {
        const clean = wmText.replace(/[^\x20-\x7E]/g, '?');
        if (!clean.trim()) return;
        const tw = wmFontRef.widthOfTextAtSize(clean, size);
        const th = size * 0.72;
        const x = cx - (tw / 2) * Math.cos(rad) + (th / 2) * Math.sin(rad);
        const y = cy - (tw / 2) * Math.sin(rad) - (th / 2) * Math.cos(rad);
        pg.drawText(clean, {
          x,
          y,
          size,
          font: wmFontRef,
          color: rgb(wr, wg, wb),
          opacity: wmOpacity,
          rotate: degrees(wmAngle),
        });
      };

      for (let i = 0; i < pages.length; i++) {
        const pageNum = i + 1;
        if (!targetPageSet.has(pageNum)) continue;

        const pg = pages[i];
        const { width, height } = pg.getSize();

        // 1. Watermark layer
        if (wmMode === 'single' && wmText.trim()) {
          const [ax, ay] = ANCHOR_COORDS[wmAnchor];
          drawCenteredWatermarkText(pg, ax * width, ay * height, wmSizePt);
        } else if (wmMode === 'tiled' && wmText.trim()) {
          const tiledSize = Math.max(14, Math.min(48, wmSizePt * 0.62));
          for (const [fx, fy] of tilePositions) {
            drawCenteredWatermarkText(pg, fx * width, fy * height, tiledSize);
          }
        } else if (wmMode === 'image' && embeddedLogo) {
          const [ax, ay] = ANCHOR_COORDS[wmAnchor];
          const targetW = width * (logoScalePct / 100);
          const sc = targetW / Math.max(1, embeddedLogo.width);
          const dw = embeddedLogo.width * sc;
          const dh = embeddedLogo.height * sc;
          const cx = ax * width;
          const cy = ay * height;
          const x = cx - (dw / 2) * Math.cos(rad) + (dh / 2) * Math.sin(rad);
          const y = cy - (dw / 2) * Math.sin(rad) - (dh / 2) * Math.cos(rad);
          pg.drawImage(embeddedLogo, {
            x,
            y,
            width: dw,
            height: dh,
            opacity: wmOpacity,
            rotate: degrees(wmAngle),
          });
        }

        // 2. Page Number & Header/Footer label layer
        const shouldSkipNum = skipCoverPage && pageNum === 1;
        if (enableNumbers && !shouldSkipNum) {
          const label = formatPageLabel(i, pages.length).replace(/[^\x20-\x7E]/g, '?');
          const lw = numFontRef.widthOfTextAtSize(label, numSizePt);
          const isTop = numSlot.startsWith('t');
          const ny = isTop ? height - numMarginPt - numSizePt * 0.8 : numMarginPt;
          let nx = (width - lw) / 2;
          if (numSlot.endsWith('l')) nx = numMarginPt;
          else if (numSlot.endsWith('r')) nx = Math.max(numMarginPt, width - numMarginPt - lw);

          pg.drawText(label, {
            x: nx,
            y: ny,
            size: numSizePt,
            font: numFontRef,
            color: rgb(nr, ng, nb),
          });
        }

        if (runningNote.trim() && !shouldSkipNum) {
          const noteClean = runningNote.trim().replace(/[^\x20-\x7E]/g, '?');
          const nw = numFontRef.widthOfTextAtSize(noteClean, numSizePt);
          const isTop = numSlot.startsWith('t');
          const ny = isTop ? height - numMarginPt - numSizePt * 0.8 : numMarginPt;
          // Place note on opposite horizontal side cleanly
          const nx = numSlot.endsWith('l') ? Math.max(numMarginPt, width - numMarginPt - nw) : numMarginPt;
          pg.drawText(noteClean, {
            x: nx,
            y: ny,
            size: numSizePt,
            font: numFontRef,
            color: rgb(nr, ng, nb),
          });
        }

        if (i % 10 === 0) {
          setProgressPct(Math.min(92, Math.round(((i + 1) / pages.length) * 92)));
          setProgressLabel(`Stamping page ${pageNum} of ${pages.length}...`);
          await yieldToUiFrame();
        }
      }

      setProgressPct(97);
      setProgressLabel('Saving stamped PDF...');
      await yieldToUiFrame();

      const bytes = await doc.save({ useObjectStreams: true });
      const outName = `${stripExtension(file.name)}-stamped.pdf`;
      const blob = pdfBytesToBlob(bytes);
      const outFile = new File([blob], outName, { type: 'application/pdf' });
      downloadBlob(blob, outName);

      setProgressPct(100);
      setProgressLabel('Done!');
      setResult({ blob, file: outFile, filename: outName });
      showToast(`Stamped ${targetPageSet.size} pages into ${outName}`);
    } finally {
      setBusy(false);
    }
  };

  // Live preview computed scale ratio (CSS preview overlay proportional to real PDF page points)
  const previewContainerW = 420;
  const previewScaleRatio = previewContainerW / Math.max(100, pageSizePt[0]);
  const fontCssFamily =
    wmFont === 'times'
      ? '"Times New Roman", Georgia, serif'
      : wmFont === 'courier'
        ? '"Courier New", monospace'
        : 'Helvetica, Arial, sans-serif';

  const previewApplies = targetPageSet.has(previewPage);
  const previewNumLabel = formatPageLabel(previewPage - 1, Math.max(1, pageCount));

  return (
    <div className="space-y-4">
      <input
        ref={logoInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/*"
        className="hidden"
        onChange={(e) => {
          const fs = Array.from(e.target.files ?? []);
          if (fs.length) handleLogoPick(fs);
          e.target.value = '';
        }}
      />

      <Dropzone
        accept=".pdf,application/pdf"
        compact={Boolean(file)}
        onFiles={(fs) => {
          if (fs[0]) void loadPdf(fs[0]);
        }}
        title={
          file
            ? 'Load another PDF for watermarks & numbering'
            : 'Drop a PDF to preview & stamp watermarks, logos, headers, and page numbers'
        }
        subtitle="Real-time WYSIWYG overlay on your PDF pages • Tiled & positioned text or logo watermarks • Custom numbering & skip-cover support"
      />

      {busy && (
        <div className="v-card border-2 border-[var(--accent)] p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-extrabold">
            <span className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              {progressLabel || 'Applying stamps...'}
            </span>
            <span className="font-mono">{progressPct}%</span>
          </div>
          <div style={{ backgroundColor: 'var(--bg-muted)' }} className="h-2 w-full overflow-hidden rounded-full">
            <div style={{ width: `${progressPct}%`, backgroundColor: 'var(--accent)' }} className="h-full transition-all" />
          </div>
        </div>
      )}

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
                <div className="text-sm font-black">Stamped PDF ready & downloaded!</div>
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
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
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
        <div className="grid gap-4 lg:grid-cols-[minmax(300px,460px)_1fr]">
          {/* Left Column: Live WYSIWYG PDF Page Overlay Preview */}
          <div className="v-card p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-extrabold">
                <FileCheck2 className="h-3.5 w-3.5 text-emerald-500" />
                Live Preview (P.{previewPage}/{pageCount})
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={previewPage <= 1}
                  onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn p-1 disabled:opacity-30"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={previewPage >= pageCount}
                  onClick={() => setPreviewPage((p) => Math.min(pageCount, p + 1))}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn p-1 disabled:opacity-30"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="flex items-center justify-center rounded-xl border border-[var(--border-app)] p-3 overflow-hidden"
            >
              {previewUrl ? (
                <div
                  style={{
                    width: `${previewContainerW}px`,
                    maxWidth: '100%',
                    aspectRatio: `${pageSizePt[0]} / ${pageSizePt[1]}`,
                  }}
                  className="relative overflow-hidden rounded bg-white shadow-xl select-none"
                >
                  <img
                    src={previewUrl}
                    alt={`Page ${previewPage}`}
                    className="h-full w-full object-contain pointer-events-none"
                  />

                  {!previewApplies && (
                    <div className="absolute top-2 left-2 rounded bg-amber-500/90 px-2 py-0.5 font-mono text-[10px] font-black text-white">
                      Skipped by page filter
                    </div>
                  )}

                  {/* Watermark Live Preview Layer */}
                  {previewApplies && wmMode === 'single' && wmText.trim() && (
                    <div
                      style={{
                        left: `${ANCHOR_COORDS[wmAnchor][0] * 100}%`,
                        bottom: `${ANCHOR_COORDS[wmAnchor][1] * 100}%`,
                        transform: `translate(-50%, 50%) rotate(${-wmAngle}deg)`,
                        fontFamily: fontCssFamily,
                        fontWeight: 700,
                        fontSize: `${wmSizePt * previewScaleRatio}px`,
                        color: wmColor,
                        opacity: wmOpacity,
                        whiteSpace: 'nowrap',
                      }}
                      className="pointer-events-none absolute leading-none"
                    >
                      {wmText}
                    </div>
                  )}

                  {previewApplies && wmMode === 'tiled' && wmText.trim() && (
                    <div className="pointer-events-none absolute inset-0 overflow-hidden">
                      {tilePositions.map(([fx, fy], idx) => (
                        <div
                          key={idx}
                          style={{
                            left: `${fx * 100}%`,
                            bottom: `${fy * 100}%`,
                            transform: `translate(-50%, 50%) rotate(${-wmAngle}deg)`,
                            fontFamily: fontCssFamily,
                            fontWeight: 700,
                            fontSize: `${Math.max(14, Math.min(48, wmSizePt * 0.62)) * previewScaleRatio}px`,
                            color: wmColor,
                            opacity: wmOpacity,
                            whiteSpace: 'nowrap',
                          }}
                          className="absolute leading-none"
                        >
                          {wmText}
                        </div>
                      ))}
                    </div>
                  )}

                  {previewApplies && wmMode === 'image' && logoUrl && (
                    <img
                      src={logoUrl}
                      alt="Watermark logo"
                      style={{
                        left: `${ANCHOR_COORDS[wmAnchor][0] * 100}%`,
                        bottom: `${ANCHOR_COORDS[wmAnchor][1] * 100}%`,
                        width: `${logoScalePct}%`,
                        transform: `translate(-50%, 50%) rotate(${-wmAngle}deg)`,
                        opacity: wmOpacity,
                      }}
                      className="pointer-events-none absolute max-w-none object-contain"
                    />
                  )}

                  {/* Page Numbers & Running Note Live Preview */}
                  {previewApplies && !(skipCoverPage && previewPage === 1) && (
                    <>
                      {enableNumbers && (
                        <div
                          style={{
                            ...(numSlot.startsWith('t')
                              ? { top: `${numMarginPt * previewScaleRatio}px` }
                              : { bottom: `${numMarginPt * previewScaleRatio}px` }),
                            ...(numSlot.endsWith('l')
                              ? { left: `${numMarginPt * previewScaleRatio}px` }
                              : numSlot.endsWith('r')
                                ? { right: `${numMarginPt * previewScaleRatio}px` }
                                : { left: '50%', transform: 'translateX(-50%)' }),
                            fontFamily: fontCssFamily,
                            fontSize: `${numSizePt * previewScaleRatio}px`,
                            color: numColor,
                          }}
                          className="pointer-events-none absolute whitespace-nowrap leading-none"
                        >
                          {previewNumLabel}
                        </div>
                      )}
                      {runningNote.trim() && (
                        <div
                          style={{
                            ...(numSlot.startsWith('t')
                              ? { top: `${numMarginPt * previewScaleRatio}px` }
                              : { bottom: `${numMarginPt * previewScaleRatio}px` }),
                            ...(numSlot.endsWith('l')
                              ? { right: `${numMarginPt * previewScaleRatio}px` }
                              : { left: `${numMarginPt * previewScaleRatio}px` }),
                            fontFamily: fontCssFamily,
                            fontSize: `${numSizePt * previewScaleRatio}px`,
                            color: numColor,
                          }}
                          className="pointer-events-none absolute whitespace-nowrap leading-none"
                        >
                          {runningNote}
                        </div>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2 py-20 text-xs">
                  {loadingPreview && <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />}
                  <span>Loading PDF page preview...</span>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Studio Configuration Panel */}
          <div className="v-card flex flex-col justify-between p-4 sm:p-5 space-y-4">
            <div className="space-y-4">
              {/* Control Section Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-app)] pb-3">
                <div className="flex items-center gap-1.5 text-xs">
                  {[
                    { id: 'watermark' as const, label: 'Watermark & Logo', icon: Stamp },
                    { id: 'numbers' as const, label: 'Page Numbers & Headers', icon: Hash },
                    { id: 'scope' as const, label: `Pages (${targetPageSet.size}/${pageCount})`, icon: Layers },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setPanelTab(tab.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-extrabold transition-colors ${
                          panelTab === tab.id
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                            : 'bg-[var(--bg-muted)] opacity-80 hover:opacity-100'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* TAB 1: WATERMARK */}
              {panelTab === 'watermark' && (
                <div className="space-y-4 text-xs">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: 'single' as WatermarkMode, label: 'Positioned Text' },
                      { id: 'tiled' as WatermarkMode, label: 'Tiled Pattern' },
                      { id: 'image' as WatermarkMode, label: 'Logo / PNG' },
                      { id: 'none' as WatermarkMode, label: 'No Watermark' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setWmMode(opt.id)}
                        style={{
                          backgroundColor: wmMode === opt.id ? 'var(--bg-card)' : 'var(--bg-muted)',
                          borderColor: wmMode === opt.id ? 'var(--accent)' : 'var(--border-app)',
                        }}
                        className={`v-card p-2 text-center font-extrabold ${wmMode === opt.id ? 'ring-2 ring-[var(--accent)]' : ''}`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {(wmMode === 'single' || wmMode === 'tiled') && (
                    <>
                      <div className="space-y-1.5">
                        <span className="font-extrabold">Watermark Text</span>
                        <input
                          type="text"
                          value={wmText}
                          onChange={(e) => setWmText(e.target.value)}
                          placeholder="Enter watermark text..."
                          className="w-full rounded-xl px-3 py-2 font-bold"
                        />
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {QUICK_WATERMARKS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setWmText(preset)}
                              style={{ backgroundColor: 'var(--bg-muted)' }}
                              className="v-btn px-2 py-0.5 text-[10.5px] font-bold"
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="space-y-1 font-bold">
                          Font Family
                          <select
                            value={wmFont}
                            onChange={(e) => setWmFont(e.target.value as StampFontId)}
                            className="w-full rounded-xl px-2.5 py-2"
                          >
                            <option value="helvetica">Helvetica (Clean Sans)</option>
                            <option value="times">Times Roman (Editorial Serif)</option>
                            <option value="courier">Courier (Typewriter Mono)</option>
                          </select>
                        </label>
                        <div className="space-y-1 font-bold">
                          Color
                          <div className="flex items-center gap-1.5 pt-1">
                            {QUICK_COLORS.map((hex) => (
                              <button
                                key={hex}
                                type="button"
                                onClick={() => setWmColor(hex)}
                                style={{ backgroundColor: hex }}
                                className={`h-6 w-6 rounded-full border-2 ${
                                  wmColor.toLowerCase() === hex ? 'border-[var(--accent)] scale-110' : 'border-white/50'
                                }`}
                              />
                            ))}
                            <input
                              type="color"
                              value={wmColor}
                              onChange={(e) => setWmColor(e.target.value)}
                              className="h-7 w-10 rounded cursor-pointer"
                            />
                          </div>
                        </div>
                      </div>
                    </>
                  )}

                  {wmMode === 'image' && (
                    <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold">
                          {logoFile ? `${logoFile.name} (${formatBytes(logoFile.size)})` : 'Choose a transparent PNG/JPG logo or stamp'}
                        </span>
                        <button
                          type="button"
                          onClick={() => logoInputRef.current?.click()}
                          style={{ backgroundColor: 'var(--bg-muted)' }}
                          className="v-btn inline-flex items-center gap-1.5 px-3 py-1.5 font-bold"
                        >
                          <Upload className="h-3.5 w-3.5" /> {logoFile ? 'Change Logo' : 'Upload Logo'}
                        </button>
                      </div>
                      <label className="block space-y-1 font-bold">
                        Logo Size ({logoScalePct}% of page width)
                        <input
                          type="range"
                          min={8}
                          max={75}
                          value={logoScalePct}
                          onChange={(e) => setLogoScalePct(Number(e.target.value))}
                          className="w-full"
                        />
                      </label>
                    </div>
                  )}

                  {wmMode !== 'none' && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {wmMode !== 'image' && (
                        <label className="space-y-1 font-bold">
                          Size: <span className="font-mono">{wmSizePt}pt</span>
                          <input
                            type="range"
                            min={14}
                            max={110}
                            value={wmSizePt}
                            onChange={(e) => setWmSizePt(Number(e.target.value))}
                            className="w-full"
                          />
                        </label>
                      )}
                      <label className="space-y-1 font-bold">
                        Opacity: <span className="font-mono">{Math.round(wmOpacity * 100)}%</span>
                        <input
                          type="range"
                          min={0.05}
                          max={1}
                          step={0.05}
                          value={wmOpacity}
                          onChange={(e) => setWmOpacity(Number(e.target.value))}
                          className="w-full"
                        />
                      </label>
                      <label className="space-y-1 font-bold">
                        Rotation: <span className="font-mono">{wmAngle}°</span>
                        <input
                          type="range"
                          min={-90}
                          max={90}
                          step={5}
                          value={wmAngle}
                          onChange={(e) => setWmAngle(Number(e.target.value))}
                          className="w-full"
                        />
                        <div className="flex gap-1.5 pt-0.5">
                          {[-45, 0, 35, 45].map((a) => (
                            <button
                              key={a}
                              type="button"
                              onClick={() => setWmAngle(a)}
                              style={{ backgroundColor: 'var(--bg-muted)' }}
                              className="v-btn px-2 py-0.5 font-mono text-[10px]"
                            >
                              {a}°
                            </button>
                          ))}
                        </div>
                      </label>

                      {wmMode === 'tiled' ? (
                        <div className="space-y-1 font-bold">
                          Tile Density
                          <div className="grid grid-cols-3 gap-1.5 pt-1">
                            {(['dense', 'balanced', 'wide'] as const).map((d) => (
                              <button
                                key={d}
                                type="button"
                                onClick={() => setTileSpacing(d)}
                                className={`rounded-lg py-1.5 capitalize font-bold ${
                                  tileSpacing === d
                                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                                    : 'bg-[var(--bg-muted)]'
                                }`}
                              >
                                {d}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1 font-bold">
                          9-Point Position Anchor
                          <div className="grid grid-cols-3 gap-1 w-28 pt-1">
                            {(['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'] as Anchor9[]).map((anc) => (
                              <button
                                key={anc}
                                type="button"
                                onClick={() => setWmAnchor(anc)}
                                className={`h-6 rounded border text-[9px] font-black uppercase ${
                                  wmAnchor === anc
                                    ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                                    : 'border-[var(--border-app)] bg-[var(--bg-muted)]'
                                }`}
                              >
                                {anc}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: PAGE NUMBERS & HEADERS */}
              {panelTab === 'numbers' && (
                <div className="space-y-3.5 text-xs">
                  <label className="flex items-center gap-2 font-extrabold">
                    <input
                      type="checkbox"
                      checked={enableNumbers}
                      onChange={(e) => setEnableNumbers(e.target.checked)}
                    />
                    Add Page Numbers
                  </label>

                  {enableNumbers && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="space-y-1 font-bold">
                        Numbering Style
                        <select
                          value={numPattern}
                          onChange={(e) => setNumPattern(e.target.value as NumPatternId)}
                          className="w-full rounded-xl px-2.5 py-2"
                        >
                          <option value="page-of">Page 1 of {pageCount}</option>
                          <option value="slash">1 / {pageCount}</option>
                          <option value="page-n">Page 1</option>
                          <option value="dash">- 1 -</option>
                          <option value="roman">Roman (i, ii, iii...)</option>
                          <option value="custom">Custom Template</option>
                        </select>
                      </label>

                      <label className="space-y-1 font-bold">
                        Position Slot
                        <select
                          value={numSlot}
                          onChange={(e) => setNumSlot(e.target.value as NumSlot)}
                          className="w-full rounded-xl px-2.5 py-2"
                        >
                          <option value="bc">Bottom Center</option>
                          <option value="br">Bottom Right</option>
                          <option value="bl">Bottom Left</option>
                          <option value="tc">Top Center</option>
                          <option value="tr">Top Right</option>
                          <option value="tl">Top Left</option>
                        </select>
                      </label>

                      {numPattern === 'custom' && (
                        <label className="sm:col-span-2 space-y-1 font-bold">
                          Custom Pattern (`{'{n}'}`, `{'{total}'}`, `{'{date}'}`, `{'{name}'}`)
                          <input
                            type="text"
                            value={customNumTemplate}
                            onChange={(e) => setCustomNumTemplate(e.target.value)}
                            className="w-full rounded-xl px-3 py-2 font-mono"
                          />
                        </label>
                      )}

                      <label className="space-y-1 font-bold">
                        Start Numbering From
                        <input
                          type="number"
                          min={0}
                          value={numStart}
                          onChange={(e) => setNumStart(Math.max(0, Number(e.target.value)))}
                          className="w-full rounded-xl px-3 py-1.5 font-mono"
                        />
                      </label>

                      <div className="flex items-center pt-5">
                        <label className="flex items-center gap-2 font-bold">
                          <input
                            type="checkbox"
                            checked={skipCoverPage}
                            onChange={(e) => setSkipCoverPage(e.target.checked)}
                          />
                          Skip Page 1 (Cover Sheet)
                        </label>
                      </div>

                      <label className="space-y-1 font-bold">
                        Font Size: <span className="font-mono">{numSizePt}pt</span>
                        <input
                          type="range"
                          min={7}
                          max={16}
                          step={0.5}
                          value={numSizePt}
                          onChange={(e) => setNumSizePt(Number(e.target.value))}
                          className="w-full"
                        />
                      </label>

                      <label className="space-y-1 font-bold">
                        Edge Margin: <span className="font-mono">{numMarginPt}pt</span>
                        <input
                          type="range"
                          min={10}
                          max={56}
                          value={numMarginPt}
                          onChange={(e) => setNumMarginPt(Number(e.target.value))}
                          className="w-full"
                        />
                      </label>
                    </div>
                  )}

                  <div className="grid gap-3 border-t border-[var(--border-app)] pt-3 sm:grid-cols-[1fr_auto]">
                    <label className="space-y-1 font-bold">
                      Optional Header / Footer Side Note (Opposite Corner)
                      <input
                        type="text"
                        value={runningNote}
                        onChange={(e) => setRunningNote(e.target.value)}
                        placeholder="e.g. Acme Corp • Internal Report 2026"
                        className="w-full rounded-xl px-3 py-2"
                      />
                    </label>
                    <label className="space-y-1 font-bold">
                      Text Color
                      <input
                        type="color"
                        value={numColor}
                        onChange={(e) => setNumColor(e.target.value)}
                        className="block h-9 w-14 rounded cursor-pointer"
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* TAB 3: PAGE SCOPE */}
              {panelTab === 'scope' && (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: 'all' as const, label: `All Pages (${pageCount})` },
                      { id: 'odd' as const, label: 'Odd Pages Only' },
                      { id: 'even' as const, label: 'Even Pages Only' },
                      { id: 'custom' as const, label: 'Custom Range' },
                    ].map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setRangeMode(s.id)}
                        style={{
                          backgroundColor: rangeMode === s.id ? 'var(--bg-card)' : 'var(--bg-muted)',
                          borderColor: rangeMode === s.id ? 'var(--accent)' : 'var(--border-app)',
                        }}
                        className={`v-card p-2 text-center font-bold ${rangeMode === s.id ? 'ring-2 ring-[var(--accent)]' : ''}`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>

                  {rangeMode === 'custom' && (
                    <label className="block space-y-1 font-bold">
                      Target Page Range (e.g. `1-3, 5, 8-12`)
                      <input
                        type="text"
                        value={customRangeText}
                        onChange={(e) => setCustomRangeText(e.target.value)}
                        className="w-full rounded-xl px-3 py-2 font-mono"
                      />
                    </label>
                  )}

                  <p style={{ color: 'var(--text-muted)' }}>
                    Currently applying to <strong>{targetPageSet.size}</strong> of {pageCount} pages.
                  </p>
                </div>
              )}
            </div>

            <div className="border-t border-[var(--border-app)] pt-3 flex flex-wrap items-center justify-between gap-3">
              <span style={{ color: 'var(--text-muted)' }} className="text-[11px]">
                {wmMode === 'image' && !logoFile ? (
                  <span className="inline-flex items-center gap-1 text-amber-500 font-bold">
                    <ImageIcon className="h-3.5 w-3.5" /> Upload a logo image or switch to Text Watermark
                  </span>
                ) : (
                  `Applying ${wmMode === 'none' ? 'no watermark' : `${wmMode} watermark`}${enableNumbers ? ' + page numbers' : ''}`
                )}
              </span>

              <PrimaryButton
                disabled={busy || targetPageSet.size === 0 || (wmMode === 'none' && !enableNumbers && !runningNote.trim())}
                onClick={() => void exportStampedPdf()}
              >
                {busy ? `Stamping (${progressPct}%)...` : `Apply & Download PDF (${targetPageSet.size}p)`}
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

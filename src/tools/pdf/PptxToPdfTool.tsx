import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib';
import { toCanvas } from 'html-to-image';
import {
  ArrowRight,
  Ban,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Grid2x2,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Minimize2,
  Presentation,
  Scissors,
  Sparkles,
  StickyNote,
  X,
  ZoomIn,
} from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { PrimaryButton } from '../../components/UiPrimitives';
import { useToast } from '../../context/ToastContext';
import { useReceiveHandoffFile, useToolHandoff } from '../../context/ToolHandoffContext';
import { downloadBlob, formatBytes, stripExtension } from '../../utils/fileHelpers';
import { pdfBytesToBlob } from '../../utils/pdfClient';
import { yieldToUiFrame } from './pdfThumb';
import {
  type ParsedPptxDeck,
  type PptxElement,
  type PptxPara,
  type PptxSlideData,
  parsePptxArchive,
} from './pptxParser';
import { buildRichPdfFromRenderedDom } from './richPdfBuilder';

type PptxExportMode = 'slides' | 'handout-2' | 'handout-4' | 'handout-6' | 'vector';

const PT_TO_PX = 96 / 72;

const NEXT_TOOLS: {
  id: string;
  title: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'compress-pdf', title: 'Compress PDF', subtitle: 'Reduce deck PDF size', icon: Minimize2 },
  { id: 'pdf-to-images', title: 'PDF to Images', subtitle: 'Export slides as PNG/JPG', icon: ImageIcon },
  { id: 'split-pdf', title: 'Split PDF', subtitle: 'Split sections or chapters', icon: Scissors },
  { id: 'organize-pdf', title: 'Organize Pages', subtitle: 'Reorder or remove slides', icon: Layers },
  { id: 'pdf-protect', title: 'Protect PDF', subtitle: 'AES-256 password lock', icon: Lock },
];

const SlideParagraphsView: React.FC<{ paras: PptxPara[] }> = ({ paras }) => (
  <>
    {paras.map((p, idx) => (
      <div
        key={idx}
        style={{
          textAlign: p.align,
          marginTop: `${p.spaceBeforePt}pt`,
          marginBottom: `${p.spaceAfterPt}pt`,
          paddingLeft: `${p.level * 16}pt`,
          lineHeight: 1.24,
        }}
      >
        {p.bullet && (
          <span
            style={{
              marginRight: '6pt',
              fontSize: `${p.runs[0]?.fontSizePt ?? 16}pt`,
              color: p.runs[0]?.color ?? '#1e293b',
            }}
          >
            {p.bullet}
          </span>
        )}
        {p.runs.map((r, rIdx) => (
          <span
            key={rIdx}
            style={{
              fontFamily: `"${r.fontFamily}", "Calibri", "Segoe UI", Arial, sans-serif`,
              fontSize: `${r.fontSizePt}pt`,
              fontWeight: r.bold ? 700 : 400,
              fontStyle: r.italic ? 'italic' : 'normal',
              textDecoration: [r.underline ? 'underline' : '', r.strike ? 'line-through' : '']
                .filter(Boolean)
                .join(' ') || 'none',
              color: r.color,
              whiteSpace: 'pre-wrap',
              overflowWrap: 'break-word',
            }}
          >
            {r.text}
          </span>
        ))}
      </div>
    ))}
  </>
);

const SlideElementView: React.FC<{ el: PptxElement }> = ({ el }) => {
  const { box } = el;
  const basePos: React.CSSProperties = {
    position: 'absolute',
    left: `${box.xPt}pt`,
    top: `${box.yPt}pt`,
    width: `${Math.max(2, box.wPt)}pt`,
    height: `${Math.max(2, box.hPt)}pt`,
    transform: [
      box.rotDeg ? `rotate(${box.rotDeg}deg)` : '',
      box.flipH ? 'scaleX(-1)' : '',
      box.flipV ? 'scaleY(-1)' : '',
    ]
      .filter(Boolean)
      .join(' ') || undefined,
    transformOrigin: 'center center',
    boxSizing: 'border-box',
  };

  if (el.kind === 'image') {
    const clipStyle =
      el.cropRect && el.cropRect.some((x) => Math.abs(x) > 0.005)
        ? `inset(${(el.cropRect[1] * 100).toFixed(2)}% ${(el.cropRect[2] * 100).toFixed(2)}% ${(el.cropRect[3] * 100).toFixed(2)}% ${(el.cropRect[0] * 100).toFixed(2)}%)`
        : undefined;
    return (
      <div
        style={{
          ...basePos,
          overflow: 'hidden',
          border: el.strokeColor && el.strokeWidthPt > 0 ? `${el.strokeWidthPt}pt solid ${el.strokeColor}` : undefined,
        }}
      >
        <img
          src={el.src}
          alt=""
          draggable={false}
          style={{
            width: '100%',
            height: '100%',
            maxWidth: 'none',
            objectFit: 'fill',
            display: 'block',
            clipPath: clipStyle,
          }}
        />
      </div>
    );
  }

  if (el.kind === 'line') {
    const sw = Math.max(0.8, el.strokeWidthPt);
    const w = Math.max(4, box.wPt);
    const h = Math.max(4, box.hPt);
    const isFlatHoriz = box.hPt <= 3;
    const isFlatVert = box.wPt <= 3;
    const x1 = isFlatVert ? w / 2 : 0;
    const y1 = isFlatHoriz ? h / 2 : 0;
    const x2 = isFlatVert ? w / 2 : w;
    const y2 = isFlatHoriz ? h / 2 : h;
    return (
      <svg
        width={`${w}pt`}
        height={`${h}pt`}
        viewBox={`0 0 ${w} ${h}`}
        style={{ ...basePos, overflow: 'visible', maxWidth: 'none' }}
      >
        <line
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={el.strokeColor}
          strokeWidth={sw}
          strokeDasharray={el.strokeDash}
        />
      </svg>
    );
  }

  if (el.kind === 'table') {
    return (
      <div style={{ ...basePos, overflow: 'hidden' }}>
        <table style={{ width: '100%', height: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
          <colgroup>
            {el.colWidthsPt.map((w, cIdx) => (
              <col key={cIdx} style={{ width: `${w}pt` }} />
            ))}
          </colgroup>
          <tbody>
            {el.rows.map((row, rIdx) => (
              <tr key={rIdx} style={{ height: `${row.heightPt}pt` }}>
                {row.cells.map((cell, cIdx) =>
                  cell.hiddenMerge ? null : (
                    <td
                      key={cIdx}
                      colSpan={cell.colSpan}
                      rowSpan={cell.rowSpan}
                      style={{
                        background: cell.fillCss,
                        border: cell.borderCss,
                        padding: '4pt 6pt',
                        verticalAlign: cell.vAlign,
                      }}
                    >
                      <SlideParagraphsView paras={cell.textParas} />
                    </td>
                  )
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  // Standard shape / text box
  const borderRadius =
    el.geom === 'ellipse' ? '9999px' : el.geom.includes('round') ? '10pt' : undefined;
  const justifyContent =
    el.vAlign === 'middle' ? 'center' : el.vAlign === 'bottom' ? 'flex-end' : 'flex-start';

  return (
    <div
      style={{
        ...basePos,
        background: el.fillCss,
        border:
          el.strokeColor && el.strokeWidthPt > 0
            ? `${el.strokeWidthPt}pt ${el.strokeDash?.startsWith('2') ? 'dotted' : el.strokeDash ? 'dashed' : 'solid'} ${el.strokeColor}`
            : undefined,
        borderRadius,
        padding: `${el.padPt[0]}pt ${el.padPt[1]}pt ${el.padPt[2]}pt ${el.padPt[3]}pt`,
        display: 'flex',
        flexDirection: 'column',
        justifyContent,
        overflow: 'visible',
      }}
    >
      <SlideParagraphsView paras={el.paras} />
    </div>
  );
};

const SlideStageCanvas = React.forwardRef<HTMLDivElement, { slide: PptxSlideData }>(({ slide }, ref) => (
  <div
    ref={ref}
    style={{
      width: `${slide.widthPt * PT_TO_PX}px`,
      height: `${slide.heightPt * PT_TO_PX}px`,
      background: slide.backgroundCss || '#ffffff',
      position: 'relative',
      overflow: 'hidden',
      fontFamily: '"Calibri", "Segoe UI", Arial, sans-serif',
      color: '#0f172a',
    }}
  >
    {slide.backgroundImg && (
      <img
        src={slide.backgroundImg}
        alt=""
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          maxWidth: 'none',
          objectFit: 'cover',
        }}
      />
    )}
    {slide.elements.map((el, idx) => (
      <SlideElementView key={idx} el={el} />
    ))}
  </div>
));

const ScaledSlideThumb: React.FC<{ slide: PptxSlideData; targetWidthPx: number }> = ({
  slide,
  targetWidthPx,
}) => {
  const nativeW = slide.widthPt * PT_TO_PX;
  const nativeH = slide.heightPt * PT_TO_PX;
  const scale = targetWidthPx / Math.max(1, nativeW);
  const outH = nativeH * scale;
  return (
    <div
      style={{ width: `${targetWidthPx}px`, height: `${outH}px`, position: 'relative', overflow: 'hidden' }}
      className="mx-auto rounded-lg border border-black/15 bg-white shadow-sm"
    >
      <div
        style={{
          width: `${nativeW}px`,
          height: `${nativeH}px`,
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
        }}
      >
        <SlideStageCanvas slide={slide} />
      </div>
    </div>
  );
};

export const PptxToPdfTool: React.FC = () => {
  const { showToast } = useToast();
  const { handoffFile } = useToolHandoff();

  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [deck, setDeck] = useState<ParsedPptxDeck | null>(null);
  const [excludedSlides, setExcludedSlides] = useState<Set<number>>(new Set());
  const [mode, setMode] = useState<PptxExportMode>('slides');
  const [includeNotes, setIncludeNotes] = useState(true);
  const [zoomSlideIdx, setZoomSlideIdx] = useState<number | null>(null);

  const [captureSlide, setCaptureSlide] = useState<PptxSlideData | null>(null);
  const captureRef = useRef<HTMLDivElement>(null);

  const [parsing, setParsing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [err, setErr] = useState('');
  const [result, setResult] = useState<{ blob: Blob; file: File; filename: string; count: number } | null>(null);

  useEffect(() => {
    if (zoomSlideIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomSlideIdx(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomSlideIdx]);

  const loadPptx = async (files: File[]) => {
    const f = files[0];
    if (!f) return;
    setErr('');
    setResult(null);
    setSourceFile(f);
    setParsing(true);
    try {
      const parsed = await parsePptxArchive(await f.arrayBuffer());
      if (parsed.slides.length === 0) {
        throw new Error('No slides found inside this .pptx presentation.');
      }
      setDeck(parsed);
      setExcludedSlides(new Set());
      showToast(`Parsed ${f.name} (${parsed.slides.length} slides)`);
    } catch (e) {
      setDeck(null);
      setErr(e instanceof Error ? e.message : 'Could not parse .pptx presentation.');
    } finally {
      setParsing(false);
    }
  };

  useReceiveHandoffFile('pptx-to-pdf', (f) => {
    void loadPptx([f]);
  });

  const activeSlides = useMemo(
    () => (deck ? deck.slides.filter((s) => !excludedSlides.has(s.index)) : []),
    [deck, excludedSlides]
  );

  const toggleExcludeSlide = (slideIndex: number) => {
    setExcludedSlides((prev) => {
      const next = new Set(prev);
      if (next.has(slideIndex)) next.delete(slideIndex);
      else next.add(slideIndex);
      return next;
    });
    setResult(null);
  };

  const waitRenderTick = () =>
    new Promise<void>((res) => requestAnimationFrame(() => requestAnimationFrame(() => res())));

  const exportPdf = async () => {
    if (!sourceFile || !deck || activeSlides.length === 0 || exporting) return;
    setErr('');
    setExporting(true);
    setProgressPct(4);
    setProgressLabel('Preparing PowerPoint slides...');

    try {
      const title = stripExtension(sourceFile.name);
      let pdfBytes: Uint8Array;

      if (mode === 'vector') {
        const merged = await PDFDocument.create();
        merged.setTitle(title);
        for (let i = 0; i < activeSlides.length; i++) {
          setCaptureSlide(activeSlides[i]);
          setProgressPct(Math.round(((i + 0.8) / activeSlides.length) * 94));
          setProgressLabel(`Converting slide ${i + 1} of ${activeSlides.length} to selectable PDF...`);
          await waitRenderTick();
          if (!captureRef.current) continue;
          const singleBytes = await buildRichPdfFromRenderedDom([captureRef.current], { title });
          const singleDoc = await PDFDocument.load(singleBytes);
          const copied = await merged.copyPages(singleDoc, singleDoc.getPageIndices());
          copied.forEach((p) => merged.addPage(p));
        }
        setCaptureSlide(null);
        pdfBytes = await merged.save({ useObjectStreams: true });
      } else {
        // Raster 2x HD capture of each rendered slide stage
        const doc = await PDFDocument.create();
        doc.setTitle(title);
        const font = await doc.embedFont(StandardFonts.Helvetica);
        const bold = await doc.embedFont(StandardFonts.HelveticaBold);

        const slidePngJpg: { imgBytes: ArrayBuffer; slide: PptxSlideData }[] = [];
        for (let i = 0; i < activeSlides.length; i++) {
          const sl = activeSlides[i];
          setCaptureSlide(sl);
          setProgressPct(Math.round(((i + 0.5) / activeSlides.length) * 82));
          setProgressLabel(`Rendering slide ${i + 1} of ${activeSlides.length} at 2x HD...`);
          await waitRenderTick();

          if (!captureRef.current) continue;
          const canvas = await toCanvas(captureRef.current, {
            pixelRatio: 2,
            backgroundColor: '#ffffff',
            skipFonts: true,
            width: Math.round(sl.widthPt * PT_TO_PX),
            height: Math.round(sl.heightPt * PT_TO_PX),
          });
          const jpgUrl = canvas.toDataURL('image/jpeg', 0.93);
          const imgBytes = await (await fetch(jpgUrl)).arrayBuffer();
          slidePngJpg.push({ imgBytes, slide: sl });
          await yieldToUiFrame();
        }
        setCaptureSlide(null);

        if (mode === 'slides') {
          for (const entry of slidePngJpg) {
            const emb = await doc.embedJpg(entry.imgBytes);
            const pg = doc.addPage([entry.slide.widthPt, entry.slide.heightPt]);
            pg.drawImage(emb, { x: 0, y: 0, width: entry.slide.widthPt, height: entry.slide.heightPt });
          }
        } else {
          // Study Handouts (2, 4, or 6 slides per A4 Portrait page)
          const perPage = mode === 'handout-2' ? 2 : mode === 'handout-4' ? 4 : 6;
          const pw = 595.28;
          const ph = 841.89;
          const margin = 28;
          const cols = perPage === 2 ? 1 : 2;
          const rowsPerPg = perPage / cols;
          const gapX = 16;
          const gapY = 18;
          const cellW = (pw - margin * 2 - (cols - 1) * gapX) / cols;
          const cellH = (ph - margin * 2 - 22 - (rowsPerPg - 1) * gapY) / rowsPerPg;

          for (let start = 0; start < slidePngJpg.length; start += perPage) {
            const chunk = slidePngJpg.slice(start, start + perPage);
            const pg = doc.addPage([pw, ph]);
            pg.drawText(`${title} — Handouts`, {
              x: margin,
              y: ph - margin - 6,
              size: 10,
              font: bold,
              color: rgb(0.15, 0.18, 0.24),
            });

            for (let k = 0; k < chunk.length; k++) {
              const entry = chunk[k];
              const emb = await doc.embedJpg(entry.imgBytes);
              const r = Math.floor(k / cols);
              const c = k % cols;
              const cellX = margin + c * (cellW + gapX);
              const cellTop = ph - margin - 22 - r * (cellH + gapY);

              const notesReserve = includeNotes && entry.slide.notes && perPage === 2 ? 70 : 16;
              const availH = Math.max(40, cellH - notesReserve);
              const sc = Math.min(cellW / entry.slide.widthPt, availH / entry.slide.heightPt);
              const dw = entry.slide.widthPt * sc;
              const dh = entry.slide.heightPt * sc;
              const dx = cellX + (cellW - dw) / 2;
              const dy = cellTop - dh;

              pg.drawImage(emb, { x: dx, y: dy, width: dw, height: dh });
              pg.drawRectangle({
                x: dx,
                y: dy,
                width: dw,
                height: dh,
                borderWidth: 0.65,
                borderColor: rgb(0.75, 0.78, 0.84),
              });
              pg.drawText(`Slide ${entry.slide.index}`, {
                x: cellX,
                y: dy - 12,
                size: 8.5,
                font: bold,
                color: rgb(0.35, 0.4, 0.48),
              });

              if (includeNotes && entry.slide.notes && perPage === 2) {
                const snippet = entry.slide.notes.replace(/[^\x20-\x7E]/g, ' ').slice(0, 220);
                pg.drawText(`Notes: ${snippet}`, {
                  x: cellX,
                  y: dy - 26,
                  size: 8,
                  font,
                  color: rgb(0.3, 0.34, 0.4),
                  maxWidth: cellW,
                });
              }
            }
          }
        }
        pdfBytes = await doc.save({ useObjectStreams: true });
      }

      setProgressPct(100);
      setProgressLabel('Presentation PDF ready!');
      const outName = `${title}.pdf`;
      const blob = pdfBytesToBlob(pdfBytes);
      const outFile = new File([blob], outName, { type: 'application/pdf' });
      downloadBlob(blob, outName);
      setResult({ blob, file: outFile, filename: outName, count: activeSlides.length });
      showToast(`Exported ${outName} (${activeSlides.length} slides)`);
    } catch (e) {
      setCaptureSlide(null);
      setErr(e instanceof Error ? e.message : 'PowerPoint PDF export failed.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Offscreen full-resolution slide capture stage */}
      {captureSlide && (
        <div
          style={{
            position: 'fixed',
            left: '-99999px',
            top: 0,
            zIndex: -1,
            pointerEvents: 'none',
            backgroundColor: '#ffffff',
          }}
        >
          <SlideStageCanvas ref={captureRef} slide={captureSlide} />
        </div>
      )}

      <Dropzone
        accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
        compact={Boolean(deck)}
        onFiles={(fs) => void loadPptx(fs)}
        title={
          deck
            ? 'Load another PowerPoint (.pptx) deck'
            : 'Drop a PowerPoint (.pptx) presentation to convert slides or handouts to PDF'
        }
        subtitle="Preserves slide backgrounds, theme colors, shapes, tables, images & speaker notes • Full slides or 2/4/6-up handouts • 100% local"
      />

      {parsing && (
        <div className="flex items-center gap-2 text-xs font-bold text-[var(--accent)]">
          <Loader2 className="h-4 w-4 animate-spin" /> Parsing presentation slides, master theme & media...
        </div>
      )}

      {err && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-500">
          {err}
        </div>
      )}

      {exporting && (
        <div className="v-card border-2 border-[var(--accent)] p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-extrabold">
            <span className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              {progressLabel || 'Building presentation PDF...'}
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
                <div className="text-sm font-black">Presentation PDF ready & downloaded!</div>
                <p style={{ color: 'var(--text-muted)' }} className="text-xs font-mono">
                  {result.filename} • {result.count} slides • {formatBytes(result.blob.size)}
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

      {deck && sourceFile && (
        <div className="v-card p-4 space-y-4">
          {/* Header & Export Mode Picker */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-app)] pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-500/15 px-2.5 py-1 text-xs font-extrabold text-orange-600 dark:text-orange-400">
                <Presentation className="h-3.5 w-3.5" />
                {sourceFile.name} ({activeSlides.length}/{deck.slides.length} slides)
              </span>
              <span style={{ backgroundColor: 'var(--bg-muted)' }} className="rounded px-2 py-0.5 font-mono text-[11px] font-bold">
                {Math.round(deck.slideWidthPt)} × {Math.round(deck.slideHeightPt)} pt
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {mode === 'handout-2' && (
                <label className="flex items-center gap-1.5 text-xs font-bold">
                  <input type="checkbox" checked={includeNotes} onChange={(e) => setIncludeNotes(e.target.checked)} />
                  Include Speaker Notes
                </label>
              )}
              <PrimaryButton
                disabled={activeSlides.length === 0 || exporting}
                onClick={() => void exportPdf()}
              >
                {exporting ? `Exporting (${progressPct}%)...` : `Export PDF (${activeSlides.length} slides)`}
              </PrimaryButton>
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-5 text-xs">
            {[
              { id: 'slides' as PptxExportMode, title: 'Full Slides (Visual)', icon: Presentation, desc: 'Native aspect 2x crisp slides' },
              { id: 'handout-2' as PptxExportMode, title: '2 Slides + Notes', icon: StickyNote, desc: '2 slides/page + speaker notes' },
              { id: 'handout-4' as PptxExportMode, title: '4-Up Handout', icon: Grid2x2, desc: '4 slides per A4 study page' },
              { id: 'handout-6' as PptxExportMode, title: '6-Up Compact', icon: Grid2x2, desc: '6 slides per A4 page' },
              { id: 'vector' as PptxExportMode, title: 'Vector Text PDF', icon: FileText, desc: 'Copyable text & shapes' },
            ].map((m) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  style={{
                    backgroundColor: mode === m.id ? 'var(--bg-card)' : 'var(--bg-muted)',
                    borderColor: mode === m.id ? 'var(--accent)' : 'var(--border-app)',
                  }}
                  className={`v-card p-2.5 text-left ${mode === m.id ? 'ring-2 ring-[var(--accent)]' : ''}`}
                >
                  <div className="flex items-center gap-1.5 font-black">
                    <Icon className="h-3.5 w-3.5 text-[var(--accent)]" />
                    {m.title}
                  </div>
                  <p style={{ color: 'var(--text-muted)' }} className="mt-0.5 text-[10px]">
                    {m.desc}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Visual Slides Grid */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {deck.slides.map((sl, idx) => {
              const excluded = excludedSlides.has(sl.index);
              return (
                <div
                  key={sl.index}
                  style={{
                    backgroundColor: excluded ? 'rgba(255,255,255,0.92)' : 'var(--bg-card)',
                    borderColor: excluded ? 'rgba(244,63,94,0.6)' : 'var(--border-app)',
                  }}
                  className={`v-card group p-3 space-y-2.5 ${excluded ? 'border-2 border-dashed text-slate-800' : ''}`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono font-black">
                      Slide {sl.index}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {sl.notes && (
                        <span
                          style={{ backgroundColor: 'var(--bg-muted)' }}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold"
                          title={sl.notes}
                        >
                          <StickyNote className="h-2.5 w-2.5 text-amber-500" /> Notes
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleExcludeSlide(sl.index)}
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10.5px] font-extrabold ${
                          excluded
                            ? 'bg-emerald-600 text-white'
                            : 'bg-rose-500/15 text-rose-500 hover:bg-rose-500/25'
                        }`}
                      >
                        {excluded ? (
                          <>
                            <Check className="h-3 w-3" /> Restore
                          </>
                        ) : (
                          <>
                            <Ban className="h-3 w-3" /> Skip
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div
                    onClick={() => setZoomSlideIdx(idx)}
                    className={`relative cursor-pointer ${excluded ? 'opacity-35 grayscale' : ''}`}
                    title="Click to inspect full slide"
                  >
                    <ScaledSlideThumb slide={sl} targetWidthPx={260} />
                    <span className="pointer-events-none absolute bottom-2 right-2 rounded bg-black/65 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100">
                      <ZoomIn className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Slide Lightbox Inspector */}
      {deck &&
        zoomSlideIdx !== null &&
        deck.slides[zoomSlideIdx] &&
        createPortal(
          <div
            onClick={() => setZoomSlideIdx(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="v-card flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-[var(--border-app)] px-4 py-2.5">
                <span className="text-sm font-black">
                  Slide {deck.slides[zoomSlideIdx].index} of {deck.slides.length}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={zoomSlideIdx <= 0}
                    onClick={() => setZoomSlideIdx((v) => (v !== null ? Math.max(0, v - 1) : 0))}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn p-1.5 disabled:opacity-30"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={zoomSlideIdx >= deck.slides.length - 1}
                    onClick={() =>
                      setZoomSlideIdx((v) => (v !== null ? Math.min(deck.slides.length - 1, v + 1) : 0))
                    }
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn p-1.5 disabled:opacity-30"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoomSlideIdx(null)}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn p-1.5"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="flex-1 overflow-auto p-4 space-y-3"
              >
                <ScaledSlideThumb slide={deck.slides[zoomSlideIdx]} targetWidthPx={760} />
                {deck.slides[zoomSlideIdx].notes && (
                  <div className="v-card mx-auto max-w-[760px] p-3 text-xs">
                    <div className="font-extrabold mb-1">Speaker Notes</div>
                    <p style={{ color: 'var(--text-muted)' }}>{deck.slides[zoomSlideIdx].notes}</p>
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

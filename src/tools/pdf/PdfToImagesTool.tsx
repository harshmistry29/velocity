import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PDFDocument } from '@cantoo/pdf-lib';
import JSZip from 'jszip';
import {
  Archive,
  ArrowRight,
  Ban,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crop,
  Download,
  FileCheck2,
  Image as ImageIcon,
  Layers,
  Loader2,
  Minimize2,
  RotateCcw,
  RotateCw,
  Scissors,
  Sparkles,
  Tag,
  Trash2,
  Undo2,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { PrimaryButton } from '../../components/UiPrimitives';
import { useToast } from '../../context/ToastContext';
import { useReceiveHandoffFile, useToolHandoff } from '../../context/ToolHandoffContext';
import { canvasToBlob, downloadBlob, formatBytes, stripExtension } from '../../utils/fileHelpers';
import { parsePageRanges, pdfjsLib } from '../../utils/pdfClient';
import { CropModal } from './CropModal';
import {
  type NormalizedCrop,
  type OrganizePageItem,
  isCropModified,
  rotateNormalizedCrop,
} from './organizePdfHelpers';
import { streamPdfPageThumbnails, yieldToUiFrame } from './pdfThumb';

type ImageExportFmt = 'png' | 'jpeg' | 'webp';

interface RenderedPageOutput {
  url: string;
  blob: Blob;
  file: File;
  pxW: number;
  pxH: number;
  fmt: ImageExportFmt;
}

interface RenderProgress {
  active: boolean;
  percent: number;
  detail: string;
}

const FORMAT_EXT: Record<ImageExportFmt, string> = {
  png: 'png',
  jpeg: 'jpg',
  webp: 'webp',
};

const FORMAT_MIME: Record<ImageExportFmt, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

export const PdfToImagesTool: React.FC = () => {
  const { showToast } = useToast();
  const { handoffFile, handoffFiles } = useToolHandoff();

  const [file, setFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [items, setItems] = useState<OrganizePageItem[]>([]);
  const [history, setHistory] = useState<OrganizePageItem[][]>([]);
  const [namesByUid, setNamesByUid] = useState<Record<string, string>>({});
  const [renderedByUid, setRenderedByUid] = useState<Record<string, RenderedPageOutput>>({});

  const [thumbs, setThumbs] = useState<Record<number, string | null>>({});
  const [thumbsDone, setThumbsDone] = useState(0);
  const [thumbsActive, setThumbsActive] = useState(false);

  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());
  const [lastSelectedIdx, setLastSelectedIdx] = useState<number | null>(null);
  const [rangeInput, setRangeInput] = useState('');

  // Export settings
  const [fmt, setFmt] = useState<ImageExportFmt>('png');
  const [scale, setScale] = useState<number>(2);
  const [qualityPct, setQualityPct] = useState<number>(92);
  const [transparentPng, setTransparentPng] = useState(false);
  const [exportScope, setExportScope] = useState<'active' | 'selected'>('active');
  const [customPrefix, setCustomPrefix] = useState('page');

  // Modals & status
  const [cropTargetUid, setCropTargetUid] = useState<string | null>(null);
  const [zoomUid, setZoomUid] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [renderProgress, setRenderProgress] = useState<RenderProgress>({
    active: false,
    percent: 0,
    detail: '',
  });
  const [zipping, setZipping] = useState(false);
  const [mobileSetupOpen, setMobileSetupOpen] = useState(false);

  const thumbAbortRef = useRef<AbortController | null>(null);
  const changePdfInputRef = useRef<HTMLInputElement>(null);
  const renderCancelRef = useRef(false);
  const uidSeq = useRef(0);
  const renderedUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const urls = renderedUrlsRef.current;
    return () => {
      thumbAbortRef.current?.abort();
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
    };
  }, []);

  useEffect(() => {
    if (!zoomUid) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomUid(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomUid]);

  const loadPdf = async (incoming: File) => {
    setErr('');
    thumbAbortRef.current?.abort();
    renderedUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    renderedUrlsRef.current.clear();
    setRenderedByUid({});

    try {
      const doc = await PDFDocument.load(await incoming.arrayBuffer(), { ignoreEncryption: true });
      const count = doc.getPageCount();
      const pages = doc.getPages();

      const nextItems: OrganizePageItem[] = [];
      const nextNames: Record<string, string> = {};
      for (let i = 0; i < count; i++) {
        const pg = pages[i];
        const box = pg.getCropBox();
        const rot = ((pg.getRotation().angle % 360) + 360) % 360;
        const dims: [number, number] =
          rot === 90 || rot === 270 ? [box.height, box.width] : [box.width, box.height];
        const uid = `pimg-${++uidSeq.current}`;
        nextItems.push({
          uid,
          pageNum: i + 1,
          excluded: false,
          rot: 0,
          crop: null,
          resize: null,
          origDimsPt: dims,
        });
        nextNames[uid] = `page-${i + 1}`;
      }

      setFile(incoming);
      setPageCount(count);
      setItems(nextItems);
      setNamesByUid(nextNames);
      setHistory([]);
      setSelectedUids(new Set());
      setLastSelectedIdx(null);
      setThumbs({});
      setThumbsDone(0);
      setThumbsActive(true);
      setExportScope('active');

      const ctrl = new AbortController();
      thumbAbortRef.current = ctrl;
      void streamPdfPageThumbnails(
        incoming,
        count,
        (pageNum, dataUrl) => {
          setThumbs((prev) => ({ ...prev, [pageNum]: dataUrl }));
          setThumbsDone((c) => c + 1);
        },
        { targetWidth: 210, signal: ctrl.signal }
      ).finally(() => {
        if (!ctrl.signal.aborted) setThumbsActive(false);
      });

      showToast(`Loaded ${incoming.name} (${count} pages)`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not read PDF file.');
    }
  };

  useReceiveHandoffFile('pdf-to-images', (f) => {
    void loadPdf(f);
  });

  const activeItems = useMemo(() => items.filter((it) => !it.excluded), [items]);
  const excludedCount = items.length - activeItems.length;
  const renderedList = useMemo(
    () =>
      activeItems
        .map((it) => ({ item: it, out: renderedByUid[it.uid] }))
        .filter((x): x is { item: OrganizePageItem; out: RenderedPageOutput } => Boolean(x.out)),
    [activeItems, renderedByUid]
  );

  const commitItems = (next: OrganizePageItem[]) => {
    setHistory((prev) => [...prev.slice(-24), items.map((it) => ({ ...it }))]);
    setItems(next);
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setItems(prev);
    showToast('Undid last page change');
  };

  // Selection helpers
  const toggleSelect = (uid: string, idx: number, shiftKey: boolean) => {
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastSelectedIdx !== null) {
        const lo = Math.min(lastSelectedIdx, idx);
        const hi = Math.max(lastSelectedIdx, idx);
        for (let i = lo; i <= hi; i++) {
          if (!items[i].excluded) next.add(items[i].uid);
        }
      } else {
        if (next.has(uid)) next.delete(uid);
        else next.add(uid);
      }
      return next;
    });
    setLastSelectedIdx(idx);
  };

  const selectPreset = (mode: 'all' | 'odd' | 'even' | 'invert' | 'none') => {
    if (mode === 'none') {
      setSelectedUids(new Set());
      setLastSelectedIdx(null);
      return;
    }
    if (mode === 'invert') {
      setSelectedUids((prev) => {
        const next = new Set<string>();
        items.forEach((it) => {
          if (!it.excluded && !prev.has(it.uid)) next.add(it.uid);
        });
        return next;
      });
      return;
    }
    const next = new Set<string>();
    items.forEach((it) => {
      if (it.excluded) return;
      if (mode === 'all') next.add(it.uid);
      else if (mode === 'odd' && it.pageNum % 2 === 1) next.add(it.uid);
      else if (mode === 'even' && it.pageNum % 2 === 0) next.add(it.uid);
    });
    setSelectedUids(next);
  };

  const applyRangeSelect = () => {
    const pages = new Set(parsePageRanges(rangeInput, pageCount));
    if (pages.size === 0) {
      showToast('Enter valid pages like 1-3, 6');
      return;
    }
    const next = new Set<string>();
    items.forEach((it) => {
      if (!it.excluded && pages.has(it.pageNum)) next.add(it.uid);
    });
    setSelectedUids(next);
    if (next.size > 0) setExportScope('selected');
  };

  // Batch naming & transforms
  const applyBatchPrefix = (prefix: string) => {
    const clean = prefix.trim().replace(/[\\/:*?"<>|]/g, '') || 'page';
    let n = 1;
    const next: Record<string, string> = { ...namesByUid };
    items.forEach((it) => {
      if (!it.excluded) next[it.uid] = `${clean}-${n++}`;
    });
    setNamesByUid(next);
    showToast(`Named pages "${clean}-1", "${clean}-2"...`);
  };

  const rotatePages = (uids: string[], delta: number) => {
    const uidSet = new Set(uids);
    commitItems(
      items.map((it) =>
        uidSet.has(it.uid)
          ? {
              ...it,
              rot: (it.rot + delta + 360) % 360,
              crop: rotateNormalizedCrop(it.crop, delta),
            }
          : it
      )
    );
  };

  const excludePages = (uids: string[]) => {
    const uidSet = new Set(uids);
    commitItems(items.map((it) => (uidSet.has(it.uid) ? { ...it, excluded: true } : it)));
    setSelectedUids((prev) => {
      const next = new Set(prev);
      uids.forEach((u) => next.delete(u));
      return next;
    });
  };

  const restorePage = (uid: string) => {
    commitItems(items.map((it) => (it.uid === uid ? { ...it, excluded: false } : it)));
  };

  const removePermanently = (uids: string[]) => {
    const uidSet = new Set(uids);
    commitItems(items.filter((it) => !uidSet.has(it.uid)));
    setSelectedUids((prev) => {
      const next = new Set(prev);
      uids.forEach((u) => next.delete(u));
      return next;
    });
  };

  // Crop modal apply
  const cropTargetItem = useMemo(
    () => items.find((it) => it.uid === cropTargetUid) ?? null,
    [items, cropTargetUid]
  );
  const cropActiveIdx = cropTargetItem
    ? activeItems.findIndex((it) => it.uid === cropTargetItem.uid)
    : -1;

  const handleCropApply = (
    scope: 'single' | 'selected' | 'all',
    crop: NormalizedCrop | null,
    newRot: number
  ) => {
    if (!cropTargetItem) return;
    const targets = new Set<string>();
    if (scope === 'single') targets.add(cropTargetItem.uid);
    else if (scope === 'selected') {
      items.forEach((it) => {
        if (!it.excluded && selectedUids.has(it.uid)) targets.add(it.uid);
      });
    } else {
      items.forEach((it) => {
        if (!it.excluded) targets.add(it.uid);
      });
    }

    commitItems(
      items.map((it) =>
        targets.has(it.uid)
          ? { ...it, rot: newRot, crop: crop ? { ...crop } : null }
          : it
      )
    );
    setCropTargetUid(null);
    showToast(`Applied crop/rotation to ${targets.size} page${targets.size > 1 ? 's' : ''}`);
  };

  // High-DPI Render & Export Engine
  const targetPagesForExport = useMemo(() => {
    if (exportScope === 'selected' && selectedUids.size > 0) {
      return activeItems.filter((it) => selectedUids.has(it.uid));
    }
    return activeItems;
  }, [activeItems, exportScope, selectedUids]);

  const renderImages = async (autoDownloadZip = false) => {
    if (!file || targetPagesForExport.length === 0 || renderProgress.active) return;
    renderCancelRef.current = false;
    setErr('');
    setRenderProgress({
      active: true,
      percent: 4,
      detail: `Loading PDF at ${scale}x (${scale * 72} DPI)...`,
    });

    try {
      const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
      const mime = FORMAT_MIME[fmt];
      const ext = FORMAT_EXT[fmt];
      const q = fmt === 'png' ? 1 : qualityPct / 100;
      const wantTransparent = fmt === 'png' && transparentPng;

      const updatedOutputs: Record<string, RenderedPageOutput> = { ...renderedByUid };
      const freshlyExported: { filename: string; blob: Blob }[] = [];

      for (let i = 0; i < targetPagesForExport.length; i++) {
        if (renderCancelRef.current) {
          throw new Error('Image rendering cancelled.');
        }

        const it = targetPagesForExport[i];
        setRenderProgress({
          active: true,
          percent: Math.min(92, Math.round(((i + 0.5) / targetPagesForExport.length) * 92)),
          detail: `Rendering Page ${it.pageNum} (${i + 1} of ${targetPagesForExport.length}) at ${scale * 72} DPI...`,
        });
        await yieldToUiFrame();

        const page = await pdf.getPage(it.pageNum);
        const totalDeg = (page.rotate + it.rot) % 360;
        const vp = page.getViewport({ scale, rotation: totalDeg });

        const rawCanvas = document.createElement('canvas');
        rawCanvas.width = Math.max(1, Math.round(vp.width));
        rawCanvas.height = Math.max(1, Math.round(vp.height));
        const rCtx = rawCanvas.getContext('2d')!;
        if (!wantTransparent) {
          rCtx.fillStyle = '#ffffff';
          rCtx.fillRect(0, 0, rawCanvas.width, rawCanvas.height);
        }
        await page.render({
          canvasContext: rCtx,
          viewport: vp,
          canvas: rawCanvas,
          background: wantTransparent ? 'rgba(0,0,0,0)' : 'rgb(255,255,255)',
        }).promise;

        let exportCanvas = rawCanvas;
        if (isCropModified(it.crop) && it.crop) {
          const sx = Math.round(it.crop.left * rawCanvas.width);
          const sy = Math.round(it.crop.top * rawCanvas.height);
          const sw = Math.max(2, Math.round((it.crop.right - it.crop.left) * rawCanvas.width));
          const sh = Math.max(2, Math.round((it.crop.bottom - it.crop.top) * rawCanvas.height));
          exportCanvas = document.createElement('canvas');
          exportCanvas.width = sw;
          exportCanvas.height = sh;
          const cCtx = exportCanvas.getContext('2d')!;
          if (!wantTransparent) {
            cCtx.fillStyle = '#ffffff';
            cCtx.fillRect(0, 0, sw, sh);
          }
          cCtx.drawImage(rawCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
        }

        const blob = await canvasToBlob(exportCanvas, mime, q);
        const baseName = (namesByUid[it.uid] || `page-${it.pageNum}`).replace(/[\\/:*?"<>|]/g, '').trim() || `page-${it.pageNum}`;
        const fname = `${baseName}.${ext}`;
        const outFile = new File([blob], fname, { type: mime });
        const url = URL.createObjectURL(blob);

        const prev = updatedOutputs[it.uid];
        if (prev) {
          URL.revokeObjectURL(prev.url);
          renderedUrlsRef.current.delete(prev.url);
        }
        renderedUrlsRef.current.add(url);
        updatedOutputs[it.uid] = {
          url,
          blob,
          file: outFile,
          pxW: exportCanvas.width,
          pxH: exportCanvas.height,
          fmt,
        };
        freshlyExported.push({ filename: fname, blob });
      }

      setRenderedByUid(updatedOutputs);
      if (autoDownloadZip && freshlyExported.length > 0) {
        if (freshlyExported.length === 1) {
          downloadBlob(freshlyExported[0].blob, freshlyExported[0].filename);
        } else {
          setRenderProgress({ active: true, percent: 96, detail: 'Packing ZIP archive...' });
          await yieldToUiFrame();
          const zip = new JSZip();
          const usedNames = new Set<string>();
          freshlyExported.forEach((entry) => {
            let finalName = entry.filename;
            let bump = 2;
            while (usedNames.has(finalName.toLowerCase())) {
              finalName = `${stripExtension(entry.filename)}-${bump++}.${ext}`;
            }
            usedNames.add(finalName.toLowerCase());
            zip.file(finalName, entry.blob);
          });
          const zipBlob = await zip.generateAsync({ type: 'blob' });
          downloadBlob(zipBlob, `${stripExtension(file.name)}-images.zip`);
        }
      }

      showToast(`Rendered ${targetPagesForExport.length} high-res ${ext.toUpperCase()} image${targetPagesForExport.length > 1 ? 's' : ''}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'PDF rendering failed.');
    } finally {
      setRenderProgress({ active: false, percent: 0, detail: '' });
    }
  };

  const downloadZipFromCurrent = async () => {
    if (!file || renderedList.length === 0 || zipping) return;
    setZipping(true);
    try {
      const zip = new JSZip();
      const used = new Set<string>();
      for (const { item, out } of renderedList) {
        const ext = FORMAT_EXT[out.fmt];
        const base = (namesByUid[item.uid] || `page-${item.pageNum}`).replace(/[\\/:*?"<>|]/g, '').trim() || `page-${item.pageNum}`;
        let fname = `${base}.${ext}`;
        let bump = 2;
        while (used.has(fname.toLowerCase())) {
          fname = `${base}-${bump++}.${ext}`;
        }
        used.add(fname.toLowerCase());
        zip.file(fname, out.blob);
      }
      const zBlob = await zip.generateAsync({ type: 'blob' });
      downloadBlob(zBlob, `${stripExtension(file.name)}-images.zip`);
      showToast(`Downloaded ZIP with ${renderedList.length} images`);
    } finally {
      setZipping(false);
    }
  };

  const repackToImagesPdf = () => {
    const filesToSend = renderedList.map(({ item, out }) => {
      const ext = FORMAT_EXT[out.fmt];
      const base = (namesByUid[item.uid] || `page-${item.pageNum}`).replace(/[\\/:*?"<>|]/g, '').trim() || `page-${item.pageNum}`;
      return new File([out.blob], `${base}.${ext}`, { type: FORMAT_MIME[out.fmt] });
    });
    if (filesToSend.length > 0) {
      handoffFiles(filesToSend, 'images-to-pdf');
    }
  };

  const zoomIdx = zoomUid ? activeItems.findIndex((it) => it.uid === zoomUid) : -1;
  const zoomItem = zoomIdx >= 0 ? activeItems[zoomIdx] : null;
  const zoomOut = zoomItem ? renderedByUid[zoomItem.uid] : undefined;

  return (
    <div className="space-y-3.5 sm:space-y-4">
      <input
        ref={changePdfInputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void loadPdf(f);
          e.target.value = '';
        }}
      />

      <div className={file ? 'hidden sm:block' : ''}>
        <Dropzone
          accept=".pdf,application/pdf"
          compact={Boolean(file)}
          onFiles={(fs) => {
            if (fs[0]) void loadPdf(fs[0]);
          }}
          title={file ? 'Load another PDF to convert pages into images' : 'Drop a PDF to extract high-res PNG, JPG, or WebP images'}
          subtitle="Preview pages first • Select ranges • Crop or rotate before export • Custom names & ZIP archive • 100% local"
        />
      </div>

      {err && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-500">
          {err}
        </div>
      )}

      {renderProgress.active && (
        <div className="v-card border-2 border-[var(--accent)] p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold">
            <span className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              {renderProgress.detail}
            </span>
            <div className="flex items-center gap-3">
              <span className="font-mono">{renderProgress.percent}%</span>
              <button
                type="button"
                onClick={() => {
                  renderCancelRef.current = true;
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2 py-1 text-[11px] font-bold text-rose-500 hover:bg-rose-500/25"
              >
                <XCircle className="h-3.5 w-3.5" /> Cancel
              </button>
            </div>
          </div>
          <div style={{ backgroundColor: 'var(--bg-muted)' }} className="h-2 w-full overflow-hidden rounded-full">
            <div style={{ width: `${renderProgress.percent}%`, backgroundColor: 'var(--accent)' }} className="h-full transition-all" />
          </div>
        </div>
      )}

      {/* Rendered Output Banner & Handoffs */}
      {renderedList.length > 0 && !renderProgress.active && (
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
                  {renderedList.length} crisp {FORMAT_EXT[renderedList[0].out.fmt].toUpperCase()} image{renderedList.length > 1 ? 's' : ''} ready!
                </div>
                <p style={{ color: 'var(--text-muted)' }} className="text-xs font-mono">
                  Total {formatBytes(renderedList.reduce((s, r) => s + r.out.blob.size, 0))} • Rename any image card below & ZIP updates automatically
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={repackToImagesPdf}
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="v-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold"
                title="Send these edited/cropped images directly to Images to PDF"
              >
                <ImageIcon className="h-3.5 w-3.5 text-[var(--accent)]" />
                Send to Images-to-PDF <ArrowRight className="h-3 w-3" />
              </button>
              <PrimaryButton disabled={zipping} onClick={() => void downloadZipFromCurrent()}>
                <Archive className="mr-1.5 inline h-3.5 w-3.5" />
                {zipping ? 'Packing ZIP...' : `Download All (${renderedList.length}) ZIP`}
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}

      {file && items.length > 0 && (
        <>
          {/* Toolbar (Sticky on md+ desktop only) */}
          <div
            style={{ backgroundColor: 'var(--bg-card)' }}
            className="md:sticky md:top-2 z-20 v-card p-3 sm:p-4 space-y-2.5 sm:space-y-3 shadow-md"
          >
            {/* Header + Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
                  <FileCheck2 className="h-3.5 w-3.5" />
                  {file.name} ({activeItems.length}/{pageCount} pages)
                </span>
                {thumbsActive && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--accent)]">
                    <Loader2 className="h-3 w-3 animate-spin" /> Previews {thumbsDone}/{pageCount}
                  </span>
                )}
                {excludedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => removePermanently(items.filter((i) => i.excluded).map((i) => i.uid))}
                    className="rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-bold text-rose-500 hover:bg-rose-500/25"
                  >
                    Clear {excludedCount} excluded
                  </button>
                )}
                <div className="flex sm:hidden items-center gap-1.5 ml-auto">
                  <button
                    type="button"
                    onClick={() => changePdfInputRef.current?.click()}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn px-2 py-1 text-[11px] font-bold"
                  >
                    Change
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileSetupOpen((v) => !v)}
                    style={
                      mobileSetupOpen
                        ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--border-strong)' }
                        : { backgroundColor: 'var(--bg-muted)' }
                    }
                    className="v-btn px-2.5 py-1 text-[11px] font-extrabold"
                  >
                    {mobileSetupOpen ? 'Hide' : 'Format & Tools'}
                  </button>
                </div>
              </div>

              <div className="hidden md:flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={renderProgress.active || targetPagesForExport.length === 0}
                  onClick={() => void renderImages(false)}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold disabled:opacity-40"
                >
                  Render Preview ({targetPagesForExport.length})
                </button>
                <PrimaryButton
                  disabled={renderProgress.active || targetPagesForExport.length === 0}
                  onClick={() => void renderImages(true)}
                >
                  Export & Download ({targetPagesForExport.length})
                </PrimaryButton>
              </div>
            </div>

            {/* Format, DPI, Naming & Batch Tools (collapsible on phones) */}
            <div className={`${mobileSetupOpen ? 'block' : 'hidden'} md:block space-y-2.5`}>
              {/* Format, DPI, Quality & Naming Bar */}
              <div
                style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border px-3 py-2 text-xs"
              >
              <label className="flex items-center gap-1.5 font-bold">
                Format:
                <select
                  value={fmt}
                  onChange={(e) => setFmt(e.target.value as ImageExportFmt)}
                  className="rounded-lg px-2 py-1 text-xs font-bold"
                >
                  <option value="png">PNG (Lossless Sharp)</option>
                  <option value="jpeg">JPG (Compact Photo)</option>
                  <option value="webp">WebP (Smallest Web)</option>
                </select>
              </label>

              <label className="flex items-center gap-1.5 font-bold">
                Resolution:
                <select
                  value={scale}
                  onChange={(e) => setScale(Number(e.target.value))}
                  className="rounded-lg px-2 py-1 text-xs font-bold"
                >
                  <option value={1}>1x (72 DPI — Fast)</option>
                  <option value={2}>2x (144 DPI — Crisp)</option>
                  <option value={3}>3x (216 DPI — High)</option>
                  <option value={4}>4x (288 DPI — Ultra Print)</option>
                </select>
              </label>

              {fmt !== 'png' ? (
                <label className="flex items-center gap-1.5 font-bold">
                  Quality: <span className="font-mono">{qualityPct}%</span>
                  <input
                    type="range"
                    min={60}
                    max={100}
                    step={2}
                    value={qualityPct}
                    onChange={(e) => setQualityPct(Number(e.target.value))}
                    className="w-24"
                  />
                </label>
              ) : (
                <label className="flex items-center gap-1.5 font-bold">
                  <input
                    type="checkbox"
                    checked={transparentPng}
                    onChange={(e) => setTransparentPng(e.target.checked)}
                  />
                  Transparent background
                </label>
              )}

              {selectedUids.size > 0 && (
                <label className="flex items-center gap-1.5 font-bold">
                  Scope:
                  <select
                    value={exportScope}
                    onChange={(e) => setExportScope(e.target.value as 'active' | 'selected')}
                    className="rounded-lg px-2 py-1 text-xs font-bold"
                  >
                    <option value="active">All Included ({activeItems.length})</option>
                    <option value="selected">Selected Only ({selectedUids.size})</option>
                  </select>
                </label>
              )}

              <div className="flex flex-wrap items-center gap-1 font-bold sm:ml-auto">
                <Tag className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Name:</span>
                {['page', 'slide', 'figure'].map((pre) => (
                  <button
                    key={pre}
                    type="button"
                    onClick={() => {
                      setCustomPrefix(pre);
                      applyBatchPrefix(pre);
                    }}
                    className="rounded bg-[var(--bg-card)] border border-[var(--border-app)] px-1.5 py-0.5 text-[10.5px] font-bold hover:border-[var(--accent)]"
                  >
                    {pre}-1..
                  </button>
                ))}
                <input
                  type="text"
                  value={customPrefix}
                  onChange={(e) => setCustomPrefix(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') applyBatchPrefix(customPrefix);
                  }}
                  className="w-20 rounded px-1.5 py-0.5 font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={() => applyBatchPrefix(customPrefix)}
                  className="rounded bg-[var(--accent)] px-1.5 py-0.5 text-[10.5px] font-black text-[var(--accent-fg)]"
                >
                  Apply
                </button>
              </div>
            </div>

            {/* Selection, Rotate & Handoff Source Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" onClick={() => selectPreset('all')} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2 py-1 font-bold">All</button>
                <button type="button" onClick={() => selectPreset('odd')} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2 py-1 font-bold">Odd</button>
                <button type="button" onClick={() => selectPreset('even')} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2 py-1 font-bold">Even</button>
                <button type="button" onClick={() => selectPreset('invert')} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2 py-1 font-bold">Invert</button>
                {selectedUids.size > 0 && (
                  <button type="button" onClick={() => selectPreset('none')} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2 py-1 font-bold">
                    Clear ({selectedUids.size})
                  </button>
                )}
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    value={rangeInput}
                    onChange={(e) => setRangeInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') applyRangeSelect();
                    }}
                    placeholder="e.g. 1-3, 7"
                    className="w-24 rounded px-2 py-1 font-mono text-[11px]"
                  />
                  <button type="button" onClick={applyRangeSelect} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2 py-1 font-bold">
                    Pick
                  </button>
                </div>
                <span className="mx-0.5 opacity-30">|</span>
                <button
                  type="button"
                  onClick={() =>
                    rotatePages(
                      selectedUids.size > 0
                        ? Array.from(selectedUids)
                        : activeItems.map((i) => i.uid),
                      -90
                    )
                  }
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn inline-flex items-center gap-1 px-2 py-1 font-bold"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> -90°
                </button>
                <button
                  type="button"
                  onClick={() =>
                    rotatePages(
                      selectedUids.size > 0
                        ? Array.from(selectedUids)
                        : activeItems.map((i) => i.uid),
                      90
                    )
                  }
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn inline-flex items-center gap-1 px-2 py-1 font-bold"
                >
                  <RotateCw className="h-3.5 w-3.5" /> +90°
                </button>
                {selectedUids.size > 0 && (
                  <button
                    type="button"
                    onClick={() => excludePages(Array.from(selectedUids))}
                    className="rounded-lg bg-rose-500/15 px-2.5 py-1 font-bold text-rose-500 hover:bg-rose-500/25"
                  >
                    Exclude ({selectedUids.size})
                  </button>
                )}
                <button
                  type="button"
                  disabled={history.length === 0}
                  onClick={handleUndo}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn inline-flex items-center gap-1 px-2 py-1 font-bold disabled:opacity-35"
                >
                  <Undo2 className="h-3.5 w-3.5" /> Undo
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" onClick={() => handoffFile(file, 'organize-pdf')} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold">
                  <Layers className="h-3 w-3" /> Organize PDF
                </button>
                <button type="button" onClick={() => handoffFile(file, 'split-pdf')} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold">
                  <Scissors className="h-3 w-3" /> Split PDF
                </button>
                <button type="button" onClick={() => handoffFile(file, 'compress-pdf')} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold">
                  <Minimize2 className="h-3 w-3" /> Compress PDF
                </button>
              </div>
            </div>
            </div>
          </div>

          {/* Visual Page Grid */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
            {items.map((item, idx) => {
              const isSelected = selectedUids.has(item.uid);
              const thumbUrl = thumbs[item.pageNum];
              const renderedOut = renderedByUid[item.uid];
              const cropped = isCropModified(item.crop);
              const ext = FORMAT_EXT[renderedOut?.fmt ?? fmt];
              const outName = `${(namesByUid[item.uid] || `page-${item.pageNum}`).trim() || `page-${item.pageNum}`}.${ext}`;

              if (item.excluded) {
                return (
                  <div
                    key={item.uid}
                    className="v-card flex flex-col justify-between gap-3 border-2 border-dashed border-rose-400/70 bg-white/95 p-3 text-slate-900"
                  >
                    <div className="flex items-center justify-between text-xs font-extrabold text-rose-600">
                      <span className="inline-flex items-center gap-1">
                        <Ban className="h-3.5 w-3.5" /> Excluded P.{item.pageNum}
                      </span>
                    </div>
                    <div className="flex h-32 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-2">
                      {thumbUrl ? (
                        <img src={thumbUrl} alt={`Page ${item.pageNum}`} className="max-h-full max-w-full object-contain opacity-30 grayscale" />
                      ) : (
                        <span className="font-mono text-xs text-slate-400">Page {item.pageNum}</span>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 sm:gap-1.5 text-xs">
                      <button
                        type="button"
                        onClick={() => restorePage(item.uid)}
                        className="rounded-lg bg-emerald-600 px-2 py-1.5 font-extrabold text-white hover:bg-emerald-700"
                      >
                        Restore
                      </button>
                      <button
                        type="button"
                        onClick={() => removePermanently([item.uid])}
                        className="rounded-lg bg-rose-600 px-2 py-1.5 font-extrabold text-white hover:bg-rose-700"
                      >
                        Remove<span className="hidden sm:inline"> Now</span>
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={item.uid}
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: renderedOut ? '#10b981' : isSelected ? 'var(--accent)' : 'var(--border-app)',
                  }}
                  className={`v-card group flex flex-col justify-between p-2.5 transition-all ${
                    isSelected ? 'ring-2 ring-[var(--accent)]' : ''
                  }`}
                >
                  {/* Top Header */}
                  <div className="mb-2 flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                        className="rounded px-1.5 py-0.5 font-mono text-[10.5px] font-black"
                      >
                        P.{item.pageNum}
                      </span>
                      {renderedOut && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-black text-emerald-600 dark:text-emerald-400">
                          <Sparkles className="h-2.5 w-2.5" /> {renderedOut.pxW}×{renderedOut.pxH}
                        </span>
                      )}
                      {cropped && (
                        <span className="rounded bg-sky-500/20 px-1 py-0.5 font-mono text-[9px] font-black text-sky-500">
                          CROP
                        </span>
                      )}
                      {item.rot !== 0 && (
                        <span className="rounded bg-amber-500/20 px-1 py-0.5 font-mono text-[9px] font-black text-amber-600 dark:text-amber-400">
                          {item.rot}°
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={(e) => toggleSelect(item.uid, idx, e.shiftKey)}
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                        isSelected
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'border-[var(--border-strong)] bg-[var(--bg-muted)] opacity-75 hover:opacity-100'
                      }`}
                      title="Select page (Shift+Click for range)"
                    >
                      {isSelected && <Check className="h-3 w-3" />}
                    </button>
                  </div>

                  {/* Preview Canvas */}
                  <div
                    onClick={() => setZoomUid(item.uid)}
                    className="relative flex h-44 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-[var(--border-app)] bg-white p-2"
                    title="Click to inspect full page"
                  >
                    {renderedOut ? (
                      <img src={renderedOut.url} alt={outName} className="max-h-full max-w-full object-contain shadow-sm" />
                    ) : thumbUrl ? (
                      <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
                        <img
                          src={thumbUrl}
                          alt={`Page ${item.pageNum}`}
                          style={{ transform: `rotate(${item.rot}deg)` }}
                          className="max-h-full max-w-full object-contain transition-transform"
                        />
                        {cropped && item.crop && (
                          <div
                            style={{
                              left: `${item.crop.left * 100}%`,
                              top: `${item.crop.top * 100}%`,
                              width: `${(item.crop.right - item.crop.left) * 100}%`,
                              height: `${(item.crop.bottom - item.crop.top) * 100}%`,
                            }}
                            className="pointer-events-none absolute border-2 border-amber-400 bg-amber-400/10"
                          />
                        )}
                      </div>
                    ) : (
                      <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
                    )}
                    <span className="pointer-events-none absolute bottom-1.5 right-1.5 rounded bg-black/60 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100">
                      <ZoomIn className="h-3.5 w-3.5" />
                    </span>
                  </div>

                  {/* Editable Output Image Name & Size */}
                  <div className="mt-2 space-y-1.5">
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        value={namesByUid[item.uid] ?? `page-${item.pageNum}`}
                        onChange={(e) =>
                          setNamesByUid((prev) => ({ ...prev, [item.uid]: e.target.value }))
                        }
                        className="w-full rounded px-2 py-1 font-mono text-[10.5px]"
                        aria-label={`Filename for page ${item.pageNum}`}
                      />
                      <span style={{ color: 'var(--text-muted)' }} className="shrink-0 font-mono text-[10px]">
                        .{ext}
                      </span>
                    </div>

                    {/* Action Bar */}
                    <div className="flex items-center justify-between gap-1 border-t border-[var(--border-app)] pt-1.5 text-xs">
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => rotatePages([item.uid], 90)}
                          title="Rotate +90°"
                          className="rounded p-1 hover:bg-[var(--bg-muted)]"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setCropTargetUid(item.uid)}
                          title="Crop region or diagram from page"
                          className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10.5px] font-bold text-[var(--accent)] hover:bg-[var(--bg-muted)]"
                        >
                          <Crop className="h-3.5 w-3.5" /> Crop
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        {renderedOut && (
                          <>
                            <button
                              type="button"
                              onClick={() => handoffFile(renderedOut.file, 'image-editor')}
                              title="Edit this page image in Image Editor Studio"
                              style={{ backgroundColor: 'var(--bg-muted)' }}
                              className="rounded px-1.5 py-1 text-[10.5px] font-bold hover:text-[var(--accent)]"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadBlob(renderedOut.blob, outName)}
                              title={`Download ${outName} (${formatBytes(renderedOut.blob.size)})`}
                              className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-1 text-[10.5px] font-extrabold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25"
                            >
                              <Download className="h-3 w-3" /> {formatBytes(renderedOut.blob.size)}
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => excludePages([item.uid])}
                          title="Exclude page"
                          className="rounded p-1 text-rose-500 hover:bg-rose-500/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Visual Crop Modal (reused from Organize PDF!) */}
      {file && cropTargetItem && (
        <CropModal
          file={file}
          item={cropTargetItem}
          positionLabel={`Page ${cropTargetItem.pageNum}`}
          fallbackThumb={thumbs[cropTargetItem.pageNum]}
          selectedCount={selectedUids.size}
          totalActiveCount={activeItems.length}
          canPrev={cropActiveIdx > 0}
          canNext={cropActiveIdx >= 0 && cropActiveIdx < activeItems.length - 1}
          onStepPage={(dir) => {
            const target = activeItems[cropActiveIdx + dir];
            if (target) setCropTargetUid(target.uid);
          }}
          onClose={() => setCropTargetUid(null)}
          onApply={handleCropApply}
        />
      )}

      {/* Mobile Sticky Export Bottom Dock */}
      {file && items.length > 0 && (
        <div
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)', boxShadow: 'var(--shadow-md)' }}
          className="md:hidden sticky bottom-2.5 z-30 vel-safe-bottom flex items-center justify-between gap-3 rounded-2xl border p-2.5 backdrop-blur-md"
        >
          <div className="min-w-0 text-xs">
            <div className="font-black">{targetPagesForExport.length} pages → {fmt.toUpperCase()}</div>
            <div style={{ color: 'var(--text-muted)' }} className="truncate text-[10.5px]">
              Scale {scale}x • Tap page to zoom
            </div>
          </div>
          <PrimaryButton
            disabled={renderProgress.active || targetPagesForExport.length === 0}
            onClick={() => void renderImages(true)}
            className="shrink-0 py-2.5"
          >
            Export ({targetPagesForExport.length})
          </PrimaryButton>
        </div>
      )}

      {/* High-Res Zoom Inspector Lightbox */}
      {zoomItem &&
        createPortal(
          <div
            onClick={() => setZoomUid(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2.5 sm:p-4 backdrop-blur-xs"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="v-card flex max-h-[94dvh] sm:max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-[var(--border-app)] px-4 py-2.5">
                <div className="flex items-center gap-2 text-sm font-black">
                  <span>Page {zoomItem.pageNum}</span>
                  {zoomOut && (
                    <span style={{ backgroundColor: 'var(--bg-muted)' }} className="rounded px-2 py-0.5 font-mono text-[11px]">
                      {zoomOut.pxW}×{zoomOut.pxH} px • {formatBytes(zoomOut.blob.size)}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={zoomIdx <= 0}
                    onClick={() => setZoomUid(activeItems[zoomIdx - 1]?.uid ?? null)}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn p-1.5 disabled:opacity-30"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={zoomIdx < 0 || zoomIdx >= activeItems.length - 1}
                    onClick={() => setZoomUid(activeItems[zoomIdx + 1]?.uid ?? null)}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn p-1.5 disabled:opacity-30"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                  {zoomOut && (
                    <button
                      type="button"
                      onClick={() =>
                        downloadBlob(
                          zoomOut.blob,
                          `${namesByUid[zoomItem.uid] || `page-${zoomItem.pageNum}`}.${FORMAT_EXT[zoomOut.fmt]}`
                        )
                      }
                      className="v-btn-accent inline-flex items-center gap-1 px-2.5 py-1 text-xs font-extrabold"
                    >
                      <Download className="h-3.5 w-3.5" /> Save
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setZoomUid(null)}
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
                {(zoomOut?.url || thumbs[zoomItem.pageNum]) && (
                  <img
                    src={zoomOut?.url ?? thumbs[zoomItem.pageNum]!}
                    alt={`Page ${zoomItem.pageNum}`}
                    style={!zoomOut && zoomItem.rot ? { transform: `rotate(${zoomItem.rot}deg)` } : undefined}
                    className="max-h-[74vh] max-w-full rounded bg-white shadow-xl"
                  />
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownAZ,
  ArrowLeft,
  ArrowRight,
  ArrowUpAZ,
  Ban,
  Check,
  CheckCircle2,
  CopyPlus,
  Crop,
  Download,
  FilePlus2,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Maximize2,
  Merge,
  Minimize2,
  RotateCcw,
  RotateCw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Stamp,
  Trash2,
  Undo2,
} from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { PrimaryButton } from '../../components/UiPrimitives';
import { useToast } from '../../context/ToastContext';
import { useReceiveHandoffFiles, useToolHandoff } from '../../context/ToolHandoffContext';
import { downloadBlob, formatBytes, loadImageFromFile, stripExtension } from '../../utils/fileHelpers';
import { pdfBytesToBlob } from '../../utils/pdfClient';
import { ImageCropModal } from './ImageCropModal';
import {
  type ImageEnhancePreset,
  type ImagePdfItem,
  type PdfFitMode,
  type PdfMatteTheme,
  type PdfOrientationMode,
  type PdfPageSizePreset,
  type PdfQualityPreset,
  buildImagesToPdfBytes,
  generateItemThumbnailUrl,
  getEffectiveImageDims,
} from './imagePdfHelpers';
import {
  type NormalizedCrop,
  isCropModified,
  rotateNormalizedCrop,
} from './organizePdfHelpers';

interface DropTarget {
  idx: number;
  side: 'before' | 'after';
}

interface ExportProgress {
  stage: 'idle' | 'building' | 'done';
  percent: number;
  detail: string;
}

interface ExportResult {
  blob: Blob;
  file: File;
  filename: string;
  pageCount: number;
  sourceTotalBytes: number;
}

const NEXT_TOOLS: {
  id: string;
  title: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'compress-pdf', title: 'Compress PDF', subtitle: 'Shrink output file size', icon: Minimize2 },
  { id: 'pdf-protect', title: 'Protect with Password', subtitle: 'Lock with AES-256 encryption', icon: Lock },
  { id: 'organize-pdf', title: 'Organize Pages', subtitle: 'Fine-tune order or add blanks', icon: Layers },
  { id: 'watermark-numbers-pdf', title: 'Watermark & Stamps', subtitle: 'Add confidential or custom text', icon: Stamp },
  { id: 'split-pdf', title: 'Split PDF', subtitle: 'Break into separate PDF parts', icon: Scissors },
  { id: 'merge-pdf', title: 'Merge with PDFs', subtitle: 'Combine with other documents', icon: Merge },
];

export const ImagesToPdfTool: React.FC = () => {
  const { showToast } = useToast();
  const { handoffFile } = useToolHandoff();

  const [items, setItems] = useState<ImagePdfItem[]>([]);
  const [history, setHistory] = useState<ImagePdfItem[][]>([]);
  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());
  const [lastSelectedIdx, setLastSelectedIdx] = useState<number | null>(null);

  // Page layout settings
  const [pageSize, setPageSize] = useState<PdfPageSizePreset>('a4');
  const [orientation, setOrientation] = useState<PdfOrientationMode>('auto');
  const [fitMode, setFitMode] = useState<PdfFitMode>('contain');
  const [marginPt, setMarginPt] = useState(24);
  const [qualityPreset, setQualityPreset] = useState<PdfQualityPreset>('balanced');
  const [matte, setMatte] = useState<PdfMatteTheme>('white');
  const [addBorderFrame, setAddBorderFrame] = useState(false);
  const [showPageNumbers, setShowPageNumbers] = useState(false);
  const [showCaptions, setShowCaptions] = useState(false);

  // Studio UI controls
  const [previewInFrame, setPreviewInFrame] = useState(true);
  const [density, setDensity] = useState<'comfort' | 'compact'>('comfort');
  const [mobileSetupOpen, setMobileSetupOpen] = useState(false);
  const [outputName, setOutputName] = useState('velocity-images.pdf');
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [justMovedUid, setJustMovedUid] = useState<string | null>(null);
  const [jumpEditUid, setJumpEditUid] = useState<string | null>(null);
  const [jumpValue, setJumpValue] = useState('');
  const [editingUid, setEditingUid] = useState<string | null>(null);

  const [err, setErr] = useState('');
  const [loadingImages, setLoadingImages] = useState(false);
  const [progress, setProgress] = useState<ExportProgress>({ stage: 'idle', percent: 0, detail: '' });
  const [result, setResult] = useState<ExportResult | null>(null);

  const addInputRef = useRef<HTMLInputElement>(null);
  const uidSeq = useRef(0);
  const ownedUrlsRef = useRef<Set<string>>(new Set());

  // FLIP animation refs
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const shouldFlipRef = useRef(false);

  const busy = progress.stage === 'building';

  useEffect(() => {
    const urls = ownedUrlsRef.current;
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
    };
  }, []);

  const captureCardRects = () => {
    const rects = new Map<string, DOMRect>();
    cardRefs.current.forEach((el, uid) => {
      if (el) rects.set(uid, el.getBoundingClientRect());
    });
    prevRectsRef.current = rects;
    shouldFlipRef.current = true;
  };

  useLayoutEffect(() => {
    if (!shouldFlipRef.current) return;
    shouldFlipRef.current = false;
    const prevRects = prevRectsRef.current;
    if (prevRects.size === 0) return;

    const animatedEls: HTMLDivElement[] = [];
    cardRefs.current.forEach((el, uid) => {
      const prev = prevRects.get(uid);
      if (!el || !prev) return;
      const next = el.getBoundingClientRect();
      const dx = prev.left - next.left;
      const dy = prev.top - next.top;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        el.style.transition = 'none';
        el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
        animatedEls.push(el);
      }
    });

    if (animatedEls.length > 0) {
      void animatedEls[0].offsetWidth;
      requestAnimationFrame(() => {
        animatedEls.forEach((el) => {
          el.style.transition = 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)';
          el.style.transform = '';
        });
        window.setTimeout(() => {
          animatedEls.forEach((el) => {
            el.style.transition = '';
          });
        }, 300);
      });
    }
  }, [items]);

  const flashCard = (uid: string) => {
    setJustMovedUid(uid);
    window.setTimeout(() => {
      setJustMovedUid((curr) => (curr === uid ? null : curr));
    }, 750);
  };

  const commitChange = (nextItems: ImagePdfItem[], animate = true) => {
    if (animate) captureCardRects();
    setHistory((prev) => [...prev.slice(-24), items.map((it) => ({ ...it }))]);
    setItems(nextItems);
    setResult(null);
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    captureCardRects();
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setItems(prev);
    setSelectedUids(new Set());
    setResult(null);
    showToast('Undid last change');
  };

  const addImages = async (incomingFiles: File[]) => {
    const valid = incomingFiles.filter(
      (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(f.name)
    );
    if (valid.length === 0) {
      setErr('Please choose image files (JPG, PNG, WebP, GIF, BMP, or SVG).');
      return;
    }
    setErr('');
    setResult(null);
    setLoadingImages(true);

    try {
      const added: ImagePdfItem[] = [];
      for (const file of valid) {
        const objectUrl = URL.createObjectURL(file);
        ownedUrlsRef.current.add(objectUrl);
        try {
          const img = await loadImageFromFile(file);
          added.push({
            uid: `img-${++uidSeq.current}`,
            file,
            objectUrl,
            previewUrl: objectUrl,
            naturalW: Math.max(1, img.naturalWidth || 800),
            naturalH: Math.max(1, img.naturalHeight || 600),
            rot: 0,
            flipH: false,
            flipV: false,
            crop: null,
            filter: 'original',
            caption: stripExtension(file.name),
            excluded: false,
          });
        } catch {
          URL.revokeObjectURL(objectUrl);
          ownedUrlsRef.current.delete(objectUrl);
        }
      }

      if (added.length > 0) {
        captureCardRects();
        if (items.length === 0) {
          setOutputName(
            added.length === 1 ? `${stripExtension(added[0].file.name)}.pdf` : 'velocity-images.pdf'
          );
        } else {
          setHistory((prev) => [...prev.slice(-24), items.map((it) => ({ ...it }))]);
        }
        setItems((prev) => [...prev, ...added]);
        showToast(`Added ${added.length} image${added.length > 1 ? 's' : ''}`);
      }
    } finally {
      setLoadingImages(false);
    }
  };

  useReceiveHandoffFiles('images-to-pdf', (fs) => {
    void addImages(fs);
  });

  // Active numbering
  const activeCount = useMemo(() => items.filter((it) => !it.excluded).length, [items]);
  const excludedCount = items.length - activeCount;
  const activeBytes = useMemo(
    () => items.reduce((s, it) => (it.excluded ? s : s + it.file.size), 0),
    [items]
  );

  const activeOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    let n = 1;
    items.forEach((it) => {
      if (!it.excluded) map.set(it.uid, n++);
    });
    return map;
  }, [items]);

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

  const selectAll = () => {
    setSelectedUids(new Set(items.filter((it) => !it.excluded).map((it) => it.uid)));
  };

  const clearSelection = () => {
    setSelectedUids(new Set());
    setLastSelectedIdx(null);
  };

  const invertSelection = () => {
    setSelectedUids((prev) => {
      const next = new Set<string>();
      items.forEach((it) => {
        if (!it.excluded && !prev.has(it.uid)) next.add(it.uid);
      });
      return next;
    });
  };

  // Drag-and-drop & reordering
  const moveCardToIndex = (fromIdx: number, targetInsertIdx: number) => {
    if (fromIdx < 0 || fromIdx >= items.length) return;
    let insertAt = targetInsertIdx;
    if (fromIdx < insertAt) insertAt -= 1;
    insertAt = Math.max(0, Math.min(items.length - 1, insertAt));
    if (insertAt === fromIdx) return;

    const next = [...items];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(insertAt, 0, moved);
    commitChange(next, true);
    flashCard(moved.uid);
  };

  const handleCardDrop = (targetIdx: number, side: 'before' | 'after') => {
    if (dragIdx === null) return;
    moveCardToIndex(dragIdx, side === 'before' ? targetIdx : targetIdx + 1);
    setDragIdx(null);
    setDropTarget(null);
  };

  const nudgeCard = (idx: number, dir: -1 | 1) => {
    const dest = idx + dir;
    if (dest < 0 || dest >= items.length) return;
    const next = [...items];
    const [moved] = next.splice(idx, 1);
    next.splice(dest, 0, moved);
    commitChange(next, true);
    flashCard(moved.uid);
  };

  const jumpItemTo = (uid: string, oneBasedPos: number) => {
    const idx = items.findIndex((it) => it.uid === uid);
    if (idx === -1) return;
    const clamped = Math.max(1, Math.min(items.length, Math.round(oneBasedPos)));
    const next = [...items];
    const [moved] = next.splice(idx, 1);
    next.splice(clamped - 1, 0, moved);
    commitChange(next, true);
    flashCard(uid);
    setJumpEditUid(null);
  };

  // Item edits (rotate, duplicate, exclude/restore/remove, filter, crop)
  const refreshThumbnail = async (uid: string, updated: ImagePdfItem) => {
    const thumb = await generateItemThumbnailUrl(updated);
    setItems((curr) => curr.map((it) => (it.uid === uid ? { ...it, previewUrl: thumb } : it)));
  };

  const rotateItems = async (uids: string[], delta: number) => {
    const uidSet = new Set(uids);
    const updatedList: ImagePdfItem[] = [];
    const next = items.map((it) => {
      if (!uidSet.has(it.uid)) return it;
      const upd: ImagePdfItem = {
        ...it,
        rot: (it.rot + delta + 360) % 360,
        crop: rotateNormalizedCrop(it.crop, delta),
      };
      updatedList.push(upd);
      return upd;
    });
    commitChange(next, false);
    for (const u of updatedList) {
      void refreshThumbnail(u.uid, u);
    }
  };

  const applyFilterPresetToTargets = async (preset: ImageEnhancePreset, targets: Set<string>) => {
    const updatedList: ImagePdfItem[] = [];
    const next = items.map((it) => {
      if (!targets.has(it.uid) || it.excluded) return it;
      const upd: ImagePdfItem = { ...it, filter: preset };
      updatedList.push(upd);
      return upd;
    });
    commitChange(next, false);
    showToast(
      `Applied "${preset === 'original' ? 'Original' : preset === 'auto-scan' ? 'Auto Scan' : preset === 'bw-doc' ? 'B&W Doc' : 'Grayscale'}" to ${updatedList.length} image${updatedList.length > 1 ? 's' : ''}`
    );
    for (const u of updatedList) {
      void refreshThumbnail(u.uid, u);
    }
  };

  const duplicateItem = (idx: number) => {
    const src = items[idx];
    const clone: ImagePdfItem = {
      ...src,
      uid: `img-${++uidSeq.current}`,
      excluded: false,
    };
    const next = [...items];
    next.splice(idx + 1, 0, clone);
    commitChange(next, true);
    flashCard(clone.uid);
    showToast(`Duplicated "${src.file.name}"`);
  };

  const excludeItems = (uids: string[]) => {
    const uidSet = new Set(uids);
    commitChange(
      items.map((it) => (uidSet.has(it.uid) ? { ...it, excluded: true } : it)),
      false
    );
    setSelectedUids((prev) => {
      const next = new Set(prev);
      uids.forEach((u) => next.delete(u));
      return next;
    });
  };

  const restoreItem = (uid: string) => {
    commitChange(
      items.map((it) => (it.uid === uid ? { ...it, excluded: false } : it)),
      false
    );
  };

  const removePermanently = (uids: string[]) => {
    const uidSet = new Set(uids);
    commitChange(
      items.filter((it) => !uidSet.has(it.uid)),
      true
    );
    setSelectedUids((prev) => {
      const next = new Set(prev);
      uids.forEach((u) => next.delete(u));
      return next;
    });
  };

  const sortItems = (mode: 'asc' | 'desc' | 'reverse' | 'smallest' | 'largest') => {
    const next = [...items];
    if (mode === 'reverse') next.reverse();
    else if (mode === 'asc') next.sort((a, b) => a.file.name.localeCompare(b.file.name, undefined, { numeric: true }));
    else if (mode === 'desc') next.sort((a, b) => b.file.name.localeCompare(a.file.name, undefined, { numeric: true }));
    else if (mode === 'smallest') next.sort((a, b) => a.file.size - b.file.size);
    else if (mode === 'largest') next.sort((a, b) => b.file.size - a.file.size);
    commitChange(next, true);
    showToast('Reordered images');
  };

  // Crop modal navigation & apply
  const activeItems = useMemo(() => items.filter((it) => !it.excluded), [items]);
  const editingItem = useMemo(
    () => items.find((it) => it.uid === editingUid) ?? null,
    [items, editingUid]
  );
  const editingActiveIdx = editingItem
    ? activeItems.findIndex((it) => it.uid === editingItem.uid)
    : -1;

  const handleApplyCropModal = (
    scope: 'single' | 'selected' | 'all',
    payload: {
      rot: number;
      flipH: boolean;
      flipV: boolean;
      crop: NormalizedCrop | null;
      filter: ImageEnhancePreset;
      caption: string;
    }
  ) => {
    if (!editingItem) return;
    const targets = new Set<string>();
    if (scope === 'single') {
      targets.add(editingItem.uid);
    } else if (scope === 'selected') {
      items.forEach((it) => {
        if (!it.excluded && selectedUids.has(it.uid)) targets.add(it.uid);
      });
    } else {
      items.forEach((it) => {
        if (!it.excluded) targets.add(it.uid);
      });
    }

    const updatedList: ImagePdfItem[] = [];
    const next = items.map((it) => {
      if (!targets.has(it.uid)) return it;
      const upd: ImagePdfItem = {
        ...it,
        rot: payload.rot,
        flipH: payload.flipH,
        flipV: payload.flipV,
        crop: payload.crop ? { ...payload.crop } : null,
        filter: payload.filter,
        caption: scope === 'single' ? payload.caption : it.caption,
      };
      updatedList.push(upd);
      return upd;
    });

    commitChange(next, false);
    setEditingUid(null);
    showToast(`Updated ${updatedList.length} image${updatedList.length > 1 ? 's' : ''}`);
    for (const u of updatedList) {
      void refreshThumbnail(u.uid, u);
    }
  };

  const exportPdf = async () => {
    if (activeCount === 0 || busy) return;
    setErr('');
    setProgress({ stage: 'building', percent: 5, detail: 'Preparing images...' });

    try {
      const title = stripExtension(outputName.trim() || 'velocity-images');
      const bytes = await buildImagesToPdfBytes(
        items,
        {
          title,
          pageSize,
          orientation,
          fitMode,
          marginPt,
          qualityPreset,
          matte,
          addBorderFrame,
          showPageNumbers,
          showCaptions,
        },
        (done, total, detail) => {
          setProgress({
            stage: 'building',
            percent: Math.min(96, Math.round((done / Math.max(1, total)) * 96)),
            detail,
          });
        }
      );

      const finalName = `${title}.pdf`;
      const blob = pdfBytesToBlob(bytes);
      const outFile = new File([blob], finalName, { type: 'application/pdf' });
      downloadBlob(blob, finalName);

      setProgress({ stage: 'done', percent: 100, detail: 'Download started!' });
      setResult({
        blob,
        file: outFile,
        filename: finalName,
        pageCount: activeCount,
        sourceTotalBytes: activeBytes,
      });
      showToast(`Exported ${finalName} (${activeCount} pages, ${formatBytes(blob.size)})`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not build PDF from images.');
      setProgress({ stage: 'idle', percent: 0, detail: '' });
    }
  };

  const gridCols =
    density === 'compact'
      ? 'grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6'
      : 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4';

  const matteBgCss =
    matte === 'dark' ? '#17191e' : matte === 'cream' ? '#f9f6ee' : '#ffffff';

  const targetIdsForBulk =
    selectedUids.size > 0
      ? selectedUids
      : new Set(items.filter((it) => !it.excluded).map((it) => it.uid));

  return (
    <div className="space-y-4">
      <input
        ref={addInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          const fs = Array.from(e.target.files ?? []);
          if (fs.length > 0) void addImages(fs);
          e.target.value = '';
        }}
      />

      {/* Upload Dropzone (hidden on phones once gallery is populated) */}
      <div className={items.length > 0 ? 'hidden sm:block' : ''}>
        <Dropzone
          accept="image/*"
          multiple
          compact={items.length > 0}
          onFiles={(fs) => void addImages(fs)}
          title={
            items.length > 0
              ? 'Drop more photos or click to append images to this PDF'
              : 'Drop JPG, PNG, WebP, GIF, or scan photos to build a studio-grade PDF'
          }
          subtitle="Drag to reorder with sliding cards • Visual crop & scan filters (Auto / B&W Doc) • Page sizes, margins, captions & compression • 100% local"
        />
      </div>

      {loadingImages && (
        <div className="flex items-center gap-2 text-xs font-bold text-[var(--accent)]">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading image gallery & reading dimensions...
        </div>
      )}

      {err && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-500">
          {err}
        </div>
      )}

      {/* Progress Bar */}
      {busy && (
        <div className="v-card border-2 border-[var(--accent)] p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-extrabold">
            <span className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              {progress.detail || 'Converting images to PDF...'}
            </span>
            <span className="font-mono">{progress.percent}%</span>
          </div>
          <div style={{ backgroundColor: 'var(--bg-muted)' }} className="h-2 w-full overflow-hidden rounded-full">
            <div style={{ width: `${progress.percent}%`, backgroundColor: 'var(--accent)' }} className="h-full transition-all" />
          </div>
        </div>
      )}

      {/* Export Result Banner + Next Tool Handoffs */}
      {result && !busy && (
        <div
          style={{ backgroundColor: 'var(--bg-card)', borderColor: '#10b981' }}
          className="v-card border-2 p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-500">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-black">PDF ready & downloaded!</div>
                <p style={{ color: 'var(--text-muted)' }} className="text-xs font-mono">
                  {result.filename} • {result.pageCount} pages • {formatBytes(result.blob.size)} (from {formatBytes(result.sourceTotalBytes)} photos)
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
            className="rounded-xl border p-3.5 space-y-2.5"
          >
            <div className="flex items-center gap-1.5 text-xs font-extrabold">
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              Continue with {result.filename}
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {NEXT_TOOLS.map((rec) => {
                const Icon = rec.icon;
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => handoffFile(result.file, rec.id)}
                    style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)' }}
                    className="v-card v-card-hover group flex items-center justify-between gap-2 p-2.5 text-left"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Icon className="h-4 w-4 shrink-0" />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-extrabold">{rec.title}</div>
                        <div style={{ color: 'var(--text-muted)' }} className="truncate text-[10px]">
                          {rec.subtitle}
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-60 group-hover:translate-x-0.5" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Main Studio Workspace */}
      {items.length > 0 && (
        <>
          {/* Command & Settings Bar (Sticky on md+ desktop, natural scroll on phones) */}
          <div
            style={{ backgroundColor: 'var(--bg-card)' }}
            className="md:sticky md:top-2 z-20 v-card p-3 sm:p-4 space-y-2.5 sm:space-y-3 shadow-md"
          >
            {/* Row 1: Counts, Add, Output Filename & Export CTA */}
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-3">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-muted)] px-2.5 py-1 text-xs font-black">
                  <ImageIcon className="h-3.5 w-3.5 text-[var(--accent)]" />
                  {activeCount} {activeCount === 1 ? 'page' : 'pages'} ({formatBytes(activeBytes)})
                </span>
                {excludedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => removePermanently(items.filter((i) => i.excluded).map((i) => i.uid))}
                    className="rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-bold text-rose-500 hover:bg-rose-500/25"
                    title="Permanently clear excluded images"
                  >
                    Clear {excludedCount} excluded
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => addInputRef.current?.click()}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold"
                >
                  <FilePlus2 className="h-3.5 w-3.5" /> + Add
                </button>
                <button
                  type="button"
                  onClick={() => setMobileSetupOpen((v) => !v)}
                  style={
                    mobileSetupOpen
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--border-strong)' }
                      : { backgroundColor: 'var(--bg-muted)' }
                  }
                  className="v-btn md:hidden ml-auto inline-flex items-center gap-1 px-2.5 py-1 text-xs font-extrabold"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" /> {mobileSetupOpen ? 'Hide Options' : 'Options'}
                </button>
              </div>

              <div className="hidden md:flex items-center gap-2">
                <input
                  type="text"
                  value={outputName}
                  onChange={(e) => setOutputName(e.target.value)}
                  className="min-w-[120px] flex-1 sm:flex-none sm:w-44 rounded-lg px-2.5 py-1.5 font-mono text-xs"
                  placeholder="output.pdf"
                />
                <PrimaryButton
                  disabled={activeCount === 0 || busy}
                  onClick={() => void exportPdf()}
                  icon={busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : undefined}
                  className="shrink-0"
                >
                  {busy ? `${progress.percent}%` : `Create PDF (${activeCount}p)`}
                </PrimaryButton>
              </div>
            </div>

            {/* Page Setup & Batch Tools (Collapsible on < md phones, always visible on desktop) */}
            <div className={`${mobileSetupOpen ? 'block' : 'hidden'} md:block space-y-2.5`}>
              {/* Row 2: Page Setup Bar */}
              <div
                style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border px-3 py-2 text-xs"
              >
              <label className="flex items-center gap-1.5 font-bold">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent)]" />
                Page:
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(e.target.value as PdfPageSizePreset)}
                  className="rounded-lg px-2 py-1 text-xs font-bold"
                >
                  <option value="a4">A4 (210×297 mm)</option>
                  <option value="letter">US Letter</option>
                  <option value="legal">US Legal</option>
                  <option value="square">Square (1:1)</option>
                  <option value="fit">Fit Exact Image</option>
                </select>
              </label>

              {pageSize !== 'fit' && (
                <>
                  <label className="flex items-center gap-1.5 font-bold">
                    Orient:
                    <select
                      value={orientation}
                      onChange={(e) => setOrientation(e.target.value as PdfOrientationMode)}
                      className="rounded-lg px-2 py-1 text-xs font-bold"
                    >
                      <option value="auto">Auto per image</option>
                      <option value="portrait">Portrait</option>
                      <option value="landscape">Landscape</option>
                    </select>
                  </label>

                  <label className="flex items-center gap-1.5 font-bold">
                    Fit:
                    <select
                      value={fitMode}
                      onChange={(e) => setFitMode(e.target.value as PdfFitMode)}
                      className="rounded-lg px-2 py-1 text-xs font-bold"
                    >
                      <option value="contain">Contain (Full Photo)</option>
                      <option value="cover">Cover / Fill Page</option>
                      <option value="original">Center Natural Size</option>
                    </select>
                  </label>
                </>
              )}

              <div className="flex items-center gap-1.5 font-bold">
                <span>Margin:</span>
                {[
                  { label: '0', val: 0 },
                  { label: 'Narrow', val: 14 },
                  { label: 'Normal', val: 24 },
                  { label: 'Wide', val: 44 },
                ].map((m) => (
                  <button
                    key={m.label}
                    type="button"
                    onClick={() => setMarginPt(m.val)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-bold transition-colors ${
                      marginPt === m.val
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'bg-[var(--bg-card)] border border-[var(--border-app)]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
                <span className="font-mono text-[10.5px] opacity-75">({marginPt}pt)</span>
              </div>

              <label className="flex items-center gap-1.5 font-bold">
                Quality:
                <select
                  value={qualityPreset}
                  onChange={(e) => setQualityPreset(e.target.value as PdfQualityPreset)}
                  className="rounded-lg px-2 py-1 text-xs font-bold"
                >
                  <option value="lossless">Original / Lossless</option>
                  <option value="balanced">Balanced (Crisp, Smaller)</option>
                  <option value="compact">Compact (Fast Share)</option>
                </select>
              </label>

              <div className="flex items-center gap-1 font-bold">
                <span>Paper:</span>
                {(['white', 'cream', 'dark'] as PdfMatteTheme[]).map((theme) => (
                  <button
                    key={theme}
                    type="button"
                    onClick={() => setMatte(theme)}
                    title={`Paper color: ${theme}`}
                    style={{
                      backgroundColor:
                        theme === 'dark' ? '#17191e' : theme === 'cream' ? '#f9f6ee' : '#ffffff',
                    }}
                    className={`h-5 w-5 rounded-full border-2 ${
                      matte === theme ? 'border-[var(--accent)] scale-110' : 'border-slate-400/60'
                    }`}
                  />
                ))}
              </div>

              <label className="flex items-center gap-1 font-bold">
                <input type="checkbox" checked={addBorderFrame} onChange={(e) => setAddBorderFrame(e.target.checked)} />
                Frame
              </label>
              <label className="flex items-center gap-1 font-bold">
                <input type="checkbox" checked={showPageNumbers} onChange={(e) => setShowPageNumbers(e.target.checked)} />
                Page #
              </label>
              <label className="flex items-center gap-1 font-bold">
                <input type="checkbox" checked={showCaptions} onChange={(e) => setShowCaptions(e.target.checked)} />
                Captions
              </label>
            </div>

            {/* Row 3: Selection, Bulk Scan Filters, Rotation, Sort & View Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" onClick={selectAll} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2 py-1 font-bold">All</button>
                <button type="button" onClick={invertSelection} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2 py-1 font-bold">Invert</button>
                {selectedUids.size > 0 && (
                  <button type="button" onClick={clearSelection} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2 py-1 font-bold">
                    Clear ({selectedUids.size})
                  </button>
                )}

                <span className="mx-0.5 opacity-30">|</span>

                <button
                  type="button"
                  onClick={() => void rotateItems(Array.from(targetIdsForBulk), -90)}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn inline-flex items-center gap-1 px-2 py-1 font-bold"
                  title={selectedUids.size > 0 ? 'Rotate selected -90°' : 'Rotate all -90°'}
                >
                  <RotateCcw className="h-3.5 w-3.5" /> -90°
                </button>
                <button
                  type="button"
                  onClick={() => void rotateItems(Array.from(targetIdsForBulk), 90)}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn inline-flex items-center gap-1 px-2 py-1 font-bold"
                  title={selectedUids.size > 0 ? 'Rotate selected +90°' : 'Rotate all +90°'}
                >
                  <RotateCw className="h-3.5 w-3.5" /> +90°
                </button>

                {/* Quick Batch Scan Filter */}
                <button
                  type="button"
                  onClick={() => void applyFilterPresetToTargets('auto-scan', targetIdsForBulk)}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn inline-flex items-center gap-1 px-2 py-1 font-bold"
                  title="Apply bright crisp color enhancement"
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-500" /> Auto Scan
                </button>
                <button
                  type="button"
                  onClick={() => void applyFilterPresetToTargets('bw-doc', targetIdsForBulk)}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn px-2 py-1 font-bold"
                  title="Clean high-contrast B&W document look"
                >
                  B&W Doc
                </button>

                {selectedUids.size > 0 && (
                  <button
                    type="button"
                    onClick={() => excludeItems(Array.from(selectedUids))}
                    className="rounded-lg bg-rose-500/15 px-2.5 py-1 font-bold text-rose-500 hover:bg-rose-500/25"
                  >
                    Exclude ({selectedUids.size})
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => sortItems('asc')}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn inline-flex items-center gap-1 px-2 py-1 font-bold"
                  title="Sort filenames A → Z (natural numeric)"
                >
                  <ArrowDownAZ className="h-3.5 w-3.5" /> A–Z
                </button>
                <button
                  type="button"
                  onClick={() => sortItems('desc')}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn inline-flex items-center gap-1 px-2 py-1 font-bold"
                  title="Sort filenames Z → A"
                >
                  <ArrowUpAZ className="h-3.5 w-3.5" /> Z–A
                </button>
                <button
                  type="button"
                  onClick={() => sortItems('reverse')}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn px-2 py-1 font-bold"
                  title="Reverse photo order"
                >
                  Reverse
                </button>
                <button
                  type="button"
                  disabled={history.length === 0}
                  onClick={handleUndo}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn inline-flex items-center gap-1 px-2 py-1 font-bold disabled:opacity-35"
                >
                  <Undo2 className="h-3.5 w-3.5" /> Undo
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewInFrame((v) => !v)}
                  style={{
                    backgroundColor: previewInFrame ? 'var(--accent)' : 'var(--bg-muted)',
                    color: previewInFrame ? 'var(--accent-fg)' : 'var(--text-main)',
                  }}
                  className="v-btn px-2 py-1 font-bold"
                  title="Toggle realistic PDF page frame around image thumbnails"
                >
                  {previewInFrame ? 'Page Frame: ON' : 'Page Frame: OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => setDensity((d) => (d === 'comfort' ? 'compact' : 'comfort'))}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn p-1.5"
                  title={density === 'comfort' ? 'Switch to compact grid' : 'Switch to comfort grid'}
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            </div>
          </div>

          {/* Visual Draggable Image Grid */}
          <div className={`grid gap-2.5 sm:gap-4 ${gridCols}`}>
            {items.map((item, idx) => {
              const isSelected = selectedUids.has(item.uid);
              const isDragging = dragIdx === idx;
              const isDropBefore = dropTarget?.idx === idx && dropTarget.side === 'before';
              const isDropAfter = dropTarget?.idx === idx && dropTarget.side === 'after';
              const activePos = activeOrderMap.get(item.uid);
              const dims = getEffectiveImageDims(item);
              const cropped = isCropModified(item.crop);
              const isLandscapeImg = dims.width > dims.height;
              const pagePortrait =
                pageSize === 'square'
                  ? 'aspect-square'
                  : pageSize === 'fit'
                    ? ''
                    : orientation === 'landscape' || (orientation === 'auto' && isLandscapeImg)
                      ? 'aspect-[1.414/1]'
                      : 'aspect-[1/1.414]';

              const padPx = previewInFrame && pageSize !== 'fit' ? Math.round((marginPt / 72) * 18) : 4;

              if (item.excluded) {
                return (
                  <div
                    key={item.uid}
                    ref={(el) => {
                      if (el) cardRefs.current.set(item.uid, el);
                      else cardRefs.current.delete(item.uid);
                    }}
                    className="v-card flex flex-col justify-between gap-3 border-2 border-dashed border-rose-400/70 bg-white/95 p-3 text-slate-900"
                  >
                    <div className="flex items-center justify-between text-xs font-extrabold text-rose-600">
                      <span className="inline-flex items-center gap-1">
                        <Ban className="h-3.5 w-3.5" /> Excluded
                      </span>
                      <span className="truncate max-w-[120px] font-mono text-[10px] opacity-75">
                        {item.file.name}
                      </span>
                    </div>
                    <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-50 p-2">
                      <img
                        src={item.previewUrl}
                        alt={item.file.name}
                        className="mx-auto h-28 w-full object-contain opacity-35 grayscale"
                      />
                    </div>
                    <p className="text-center text-[11px] font-semibold text-slate-500">
                      Won&apos;t appear in final PDF
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 sm:gap-1.5 text-xs">
                      <button
                        type="button"
                        onClick={() => restoreItem(item.uid)}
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
                  ref={(el) => {
                    if (el) cardRefs.current.set(item.uid, el);
                    else cardRefs.current.delete(item.uid);
                  }}
                  draggable
                  onDragStart={(e) => {
                    setDragIdx(idx);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', item.uid);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    const rect = e.currentTarget.getBoundingClientRect();
                    const side = e.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
                    setDropTarget({ idx, side });
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDropTarget((curr) => (curr?.idx === idx ? null : curr));
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const side = dropTarget?.idx === idx ? dropTarget.side : 'before';
                    handleCardDrop(idx, side);
                  }}
                  onDragEnd={() => {
                    setDragIdx(null);
                    setDropTarget(null);
                  }}
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: isSelected ? 'var(--accent)' : 'var(--border-app)',
                  }}
                  className={`v-card group relative flex flex-col justify-between p-2.5 transition-all select-none ${
                    isSelected ? 'ring-2 ring-[var(--accent)]' : ''
                  } ${isDragging ? 'opacity-40 scale-95' : ''} ${
                    justMovedUid === item.uid ? 'animate-inserted' : ''
                  } ${isDropBefore ? 'translate-x-1.5' : ''} ${isDropAfter ? '-translate-x-1.5' : ''}`}
                >
                  {/* Visual Insertion Beam */}
                  {isDropBefore && (
                    <div className="pointer-events-none absolute -left-2.5 top-2 bottom-2 z-30 w-1.5 rounded-full bg-[var(--accent)] shadow-lg">
                      <span className="absolute -top-2 -left-2 whitespace-nowrap rounded bg-[var(--accent)] px-1 py-0.5 font-mono text-[9px] font-black text-[var(--accent-fg)]">
                        → #{idx + 1}
                      </span>
                    </div>
                  )}
                  {isDropAfter && (
                    <div className="pointer-events-none absolute -right-2.5 top-2 bottom-2 z-30 w-1.5 rounded-full bg-[var(--accent)] shadow-lg">
                      <span className="absolute -top-2 -right-2 whitespace-nowrap rounded bg-[var(--accent)] px-1 py-0.5 font-mono text-[9px] font-black text-[var(--accent-fg)]">
                        → #{idx + 2}
                      </span>
                    </div>
                  )}

                  {/* Card Header: Drag Handle, Order Badge/Jump, Select Checkbox */}
                  <div className="mb-2 flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1 min-w-0">
                      <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab opacity-45 group-hover:opacity-100" />
                      {jumpEditUid === item.uid ? (
                        <input
                          type="number"
                          autoFocus
                          min={1}
                          max={items.length}
                          value={jumpValue}
                          onChange={(e) => setJumpValue(e.target.value)}
                          onBlur={() => setJumpEditUid(null)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') jumpItemTo(item.uid, Number(jumpValue) || 1);
                            if (e.key === 'Escape') setJumpEditUid(null);
                          }}
                          className="w-12 rounded px-1 py-0.5 font-mono text-[11px] font-bold"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setJumpEditUid(item.uid);
                            setJumpValue(String(idx + 1));
                          }}
                          title="Click to jump image to exact page number"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                          className="rounded px-1.5 py-0.5 font-mono text-[10.5px] font-black"
                        >
                          Page {activePos ?? idx + 1}
                        </button>
                      )}
                      {item.filter !== 'original' && (
                        <span className="rounded bg-amber-500/20 px-1 py-0.5 font-mono text-[9px] font-black text-amber-600 dark:text-amber-400">
                          {item.filter === 'auto-scan' ? 'SCAN' : item.filter === 'bw-doc' ? 'B&W' : 'GRAY'}
                        </span>
                      )}
                      {cropped && (
                        <span className="rounded bg-sky-500/20 px-1 py-0.5 font-mono text-[9px] font-black text-sky-500">
                          CROP
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={(e) => toggleSelect(item.uid, idx, e.shiftKey)}
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border text-[10px] font-black transition-colors ${
                        isSelected
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'border-[var(--border-strong)] bg-[var(--bg-muted)] opacity-75 hover:opacity-100'
                      }`}
                      title="Select card (Shift+Click for range)"
                    >
                      {isSelected && <Check className="h-3 w-3" />}
                    </button>
                  </div>

                  {/* Preview Canvas Area (Realistic PDF Paper Frame or Tight Image) */}
                  <div
                    onClick={() => setEditingUid(item.uid)}
                    className="relative flex flex-1 cursor-pointer items-center justify-center rounded-xl bg-[var(--bg-muted)]/70 p-2 overflow-hidden"
                    title="Click to crop, rotate, or apply scan filter"
                  >
                    <div
                      style={{
                        backgroundColor: previewInFrame ? matteBgCss : 'transparent',
                        padding: `${padPx}px`,
                      }}
                      className={`relative flex w-full items-center justify-center overflow-hidden transition-all ${
                        previewInFrame
                          ? `max-h-52 ${pagePortrait} rounded shadow-md border border-black/15`
                          : 'h-40'
                      }`}
                    >
                      <img
                        src={item.previewUrl}
                        alt={item.file.name}
                        draggable={false}
                        className={`max-h-full max-w-full ${
                          previewInFrame && fitMode === 'cover' && pageSize !== 'fit'
                            ? 'h-full w-full object-cover'
                            : 'object-contain'
                        } ${addBorderFrame && previewInFrame ? 'border border-slate-400/70' : ''}`}
                      />
                      {previewInFrame && showPageNumbers && activePos != null && (
                        <span
                          style={{ color: matte === 'dark' ? '#cbd5e1' : '#64748b' }}
                          className="pointer-events-none absolute bottom-1 right-1.5 font-mono text-[8px] font-bold"
                        >
                          {activePos}/{activeCount}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* File Name + Dims */}
                  <div className="mt-2 space-y-1">
                    <div className="flex items-center justify-between gap-1 text-[10.5px]">
                      <span className="truncate font-bold" title={item.file.name}>
                        {item.file.name}
                      </span>
                      <span style={{ color: 'var(--text-muted)' }} className="shrink-0 font-mono text-[10px]">
                        {dims.width}×{dims.height}
                      </span>
                    </div>

                    {/* Action Toolbar Row */}
                    <div className="flex items-center justify-between gap-1 border-t border-[var(--border-app)] pt-1.5">
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => nudgeCard(idx, -1)}
                          title="Move earlier"
                          className="rounded p-1 hover:bg-[var(--bg-muted)] disabled:opacity-25"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === items.length - 1}
                          onClick={() => nudgeCard(idx, 1)}
                          title="Move later"
                          className="rounded p-1 hover:bg-[var(--bg-muted)] disabled:opacity-25"
                        >
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void rotateItems([item.uid], 90)}
                          title="Rotate +90°"
                          className="rounded p-1 hover:bg-[var(--bg-muted)]"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => setEditingUid(item.uid)}
                          title="Crop, Enhance & Caption"
                          className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10.5px] font-bold hover:bg-[var(--bg-muted)] text-[var(--accent)]"
                        >
                          <Crop className="h-3.5 w-3.5" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => duplicateItem(idx)}
                          title="Duplicate image"
                          className="rounded p-1 hover:bg-[var(--bg-muted)]"
                        >
                          <CopyPlus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => excludeItems([item.uid])}
                          title="Exclude from PDF"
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

          {/* Mobile Sticky Create PDF Bottom Dock */}
          <div
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)', boxShadow: 'var(--shadow-md)' }}
            className="md:hidden sticky bottom-2.5 z-30 vel-safe-bottom flex items-center justify-between gap-3 rounded-2xl border p-2.5 backdrop-blur-md"
          >
            <div className="min-w-0 text-xs">
              <div className="font-black">{activeCount} photo{activeCount === 1 ? '' : 's'} ready</div>
              <div style={{ color: 'var(--text-muted)' }} className="truncate font-mono text-[10.5px]">
                {outputName || 'output.pdf'}
              </div>
            </div>
            <PrimaryButton
              disabled={activeCount === 0 || busy}
              onClick={() => void exportPdf()}
              icon={busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : undefined}
              className="shrink-0 py-2.5"
            >
              {busy ? `${progress.percent}%` : `Create PDF (${activeCount}p)`}
            </PrimaryButton>
          </div>
        </>
      )}

      {/* Visual Crop, Rotate & Scan Enhancement Modal */}
      {editingItem && (
        <ImageCropModal
          item={editingItem}
          positionLabel={`#${activeOrderMap.get(editingItem.uid) ?? 1} — ${editingItem.file.name}`}
          selectedCount={selectedUids.size}
          totalActiveCount={activeCount}
          canPrev={editingActiveIdx > 0}
          canNext={editingActiveIdx >= 0 && editingActiveIdx < activeItems.length - 1}
          onStepItem={(dir) => {
            const target = activeItems[editingActiveIdx + dir];
            if (target) setEditingUid(target.uid);
          }}
          onClose={() => setEditingUid(null)}
          onApply={handleApplyCropModal}
        />
      )}
    </div>
  );
};

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PDFDocument } from '@cantoo/pdf-lib';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Ban,
  Check,
  CheckCircle2,
  CopyPlus,
  Crop,
  Download,
  FileCheck2,
  FileOutput,
  FilePlus2,
  FileText,
  GripVertical,
  Loader2,
  Lock,
  Maximize2,
  Merge,
  Minimize2,
  MoreHorizontal,
  RotateCcw,
  RotateCw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Stamp,
  Trash2,
  Undo2,
  X,
  ZoomIn,
} from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { PrimaryButton } from '../../components/UiPrimitives';
import { useToast } from '../../context/ToastContext';
import { useReceiveHandoffFile, useToolHandoff } from '../../context/ToolHandoffContext';
import { downloadBlob, formatBytes, stripExtension } from '../../utils/fileHelpers';
import { parsePageRanges, pdfBytesToBlob } from '../../utils/pdfClient';
import { CropModal } from './CropModal';
import { ResizeModal } from './ResizeModal';
import {
  type NormalizedCrop,
  type OrganizePageItem,
  type PageResizeSpec,
  buildOrganizedPdfBytes,
  isCropModified,
  rotateNormalizedCrop,
} from './organizePdfHelpers';
import { streamPdfPageThumbnails, yieldToUiFrame } from './pdfThumb';

interface ExportProgress {
  stage: 'idle' | 'building' | 'saving' | 'done';
  percent: number;
  headline: string;
  detail: string;
}

interface OrganizedResult {
  blob: Blob;
  file: File;
  filename: string;
  pageCount: number;
  mode: 'organized' | 'extracted';
}

interface DropTarget {
  idx: number;
  side: 'before' | 'after';
}

const NEXT_TOOLS: {
  id: string;
  title: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'compress-pdf', title: 'Compress PDF', subtitle: 'Shrink size of this PDF', icon: Minimize2 },
  { id: 'pdf-protect', title: 'Protect with Password', subtitle: 'Lock with AES-256 encryption', icon: Lock },
  { id: 'watermark-numbers-pdf', title: 'Page Numbers & Watermark', subtitle: 'Add stamps or Page 1..N', icon: Stamp },
  { id: 'pdf-to-word', title: 'PDF to Word (DOCX)', subtitle: 'Convert pages to editable Word', icon: FileText },
  { id: 'merge-pdf', title: 'Merge with Other PDFs', subtitle: 'Combine with more documents', icon: Merge },
  { id: 'split-pdf', title: 'Split / Extract Pages', subtitle: 'Split every page to ZIP', icon: Scissors },
];

export const OrganizePdfTool: React.FC = () => {
  const { showToast } = useToast();
  const { handoffFile } = useToolHandoff();

  const [file, setFile] = useState<File | null>(null);
  const [originalPageCount, setOriginalPageCount] = useState(0);
  const [items, setItems] = useState<OrganizePageItem[]>([]);
  const [history, setHistory] = useState<OrganizePageItem[][]>([]);

  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());
  const [lastSelectedIdx, setLastSelectedIdx] = useState<number | null>(null);
  const [rangeInput, setRangeInput] = useState('');

  const [thumbs, setThumbs] = useState<Record<number, string | null>>({});
  const [thumbsDone, setThumbsDone] = useState(0);
  const [thumbsActive, setThumbsActive] = useState(false);

  const [outputName, setOutputName] = useState('');
  const [density, setDensity] = useState<'comfort' | 'compact'>('comfort');

  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [justMovedUid, setJustMovedUid] = useState<string | null>(null);
  const [movingUid, setMovingUid] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [mobileMode, setMobileMode] = useState<'crop' | 'reorder' | 'rotate' | 'delete' | 'select'>('crop');

  const [jumpEditUid, setJumpEditUid] = useState<string | null>(null);
  const [jumpValue, setJumpValue] = useState('');

  const [cropTargetUid, setCropTargetUid] = useState<string | null>(null);
  const [resizeOpen, setResizeOpen] = useState(false);

  const [err, setErr] = useState('');
  const [progress, setProgress] = useState<ExportProgress>({
    stage: 'idle',
    percent: 0,
    headline: '',
    detail: '',
  });
  const [result, setResult] = useState<OrganizedResult | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const uidSeq = useRef(0);

  // FLIP animation refs
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const shouldFlipRef = useRef(false);

  const busy = progress.stage === 'building' || progress.stage === 'saving';

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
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
      // Force layout before animating back to natural grid positions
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

  const commitChange = (nextItems: OrganizePageItem[], animate = true) => {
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
    setMovingUid(null);
    setResult(null);
    showToast('Undid last change');
  };

  const loadFile = async (incoming: File) => {
    setErr('');
    setResult(null);
    setProgress({ stage: 'idle', percent: 0, headline: '', detail: '' });
    abortRef.current?.abort();

    try {
      const doc = await PDFDocument.load(await incoming.arrayBuffer(), { ignoreEncryption: true });
      const count = doc.getPageCount();
      const pages = doc.getPages();

      const initialItems: OrganizePageItem[] = Array.from({ length: count }, (_, i) => {
        const pg = pages[i];
        const box = pg.getCropBox();
        const rot = ((pg.getRotation().angle % 360) + 360) % 360;
        const dims: [number, number] =
          rot === 90 || rot === 270 ? [box.height, box.width] : [box.width, box.height];
        return {
          uid: `pg-${++uidSeq.current}`,
          pageNum: i + 1,
          excluded: false,
          rot: 0,
          crop: null,
          resize: null,
          origDimsPt: dims,
        };
      });

      setFile(incoming);
      setOriginalPageCount(count);
      setOutputName(`${stripExtension(incoming.name)}-organized.pdf`);
      setItems(initialItems);
      setHistory([]);
      setSelectedUids(new Set());
      setMovingUid(null);
      setMoreOpen(false);
      setLastSelectedIdx(null);
      setThumbs({});
      setThumbsDone(0);
      setThumbsActive(true);
      showToast(`Loaded ${incoming.name} (${count} pages)`);

      const controller = new AbortController();
      abortRef.current = controller;
      void streamPdfPageThumbnails(
        incoming,
        count,
        (pageNumber, thumbUrl) => {
          setThumbs((prev) => ({ ...prev, [pageNumber]: thumbUrl }));
          setThumbsDone((c) => c + 1);
        },
        { targetWidth: 260, signal: controller.signal }
      ).finally(() => {
        if (!controller.signal.aborted) {
          setThumbsActive(false);
        }
      });
    } catch {
      setThumbsActive(false);
      setErr(`Could not open "${incoming.name}". It may be corrupted or password-locked.`);
    }
  };

  useReceiveHandoffFile('organize-pdf', (f) => {
    void loadFile(f);
  });

  // Active (non-excluded) items & position lookup
  const activeItems = useMemo(() => items.filter((it) => !it.excluded), [items]);
  const excludedItems = useMemo(() => items.filter((it) => it.excluded), [items]);

  const activePosMap = useMemo(() => {
    const map = new Map<string, number>();
    let n = 0;
    items.forEach((it) => {
      if (!it.excluded) {
        n += 1;
        map.set(it.uid, n);
      }
    });
    return map;
  }, [items]);

  // Selection helpers (selects active pages)
  const toggleSelect = (uid: string, idx: number, shiftKey: boolean) => {
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastSelectedIdx !== null) {
        const start = Math.min(lastSelectedIdx, idx);
        const end = Math.max(lastSelectedIdx, idx);
        for (let i = start; i <= end; i++) {
          if (!items[i].excluded) next.add(items[i].uid);
        }
      } else if (next.has(uid)) {
        next.delete(uid);
      } else {
        next.add(uid);
      }
      return next;
    });
    setLastSelectedIdx(idx);
  };

  const selectAllActive = () => setSelectedUids(new Set(activeItems.map((it) => it.uid)));
  const clearSelection = () => {
    setSelectedUids(new Set());
    setLastSelectedIdx(null);
  };
  const selectOddEven = (parity: 'odd' | 'even') => {
    const next = new Set<string>();
    activeItems.forEach((it, i) => {
      const pos = i + 1;
      if ((parity === 'odd' && pos % 2 === 1) || (parity === 'even' && pos % 2 === 0)) {
        next.add(it.uid);
      }
    });
    setSelectedUids(next);
  };
  const applyRangeSelect = () => {
    const nums = parsePageRanges(rangeInput, activeItems.length);
    if (nums.length === 0) return;
    const next = new Set<string>();
    nums.forEach((p) => {
      if (activeItems[p - 1]) next.add(activeItems[p - 1].uid);
    });
    setSelectedUids(next);
  };

  // Arrange operations with FLIP sliding
  const moveItem = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    const movedUid = next[idx].uid;
    [next[idx], next[target]] = [next[target], next[idx]];
    commitChange(next);
    flashCard(movedUid);
  };

  const moveItemToActivePosition = (fromIdx: number, targetActivePos: number) => {
    const clampedPos = Math.max(1, Math.min(activeItems.length, targetActivePos));
    const targetActiveItem = activeItems[clampedPos - 1];
    if (!targetActiveItem) {
      setJumpEditUid(null);
      return;
    }
    const rawTargetIdx = items.findIndex((it) => it.uid === targetActiveItem.uid);
    if (rawTargetIdx === -1 || rawTargetIdx === fromIdx) {
      setJumpEditUid(null);
      return;
    }
    const next = [...items];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(rawTargetIdx, 0, moved);
    commitChange(next);
    setJumpEditUid(null);
    flashCard(moved.uid);
    showToast(`Moved page to Page ${clampedPos}`);
  };

  const getAdjustedDropIndex = (fromIdx: number, target: DropTarget): number => {
    const rawInsert = target.side === 'before' ? target.idx : target.idx + 1;
    return fromIdx < rawInsert ? rawInsert - 1 : rawInsert;
  };

  const reorderByDrop = (fromIdx: number, target: DropTarget) => {
    const adjustedIdx = getAdjustedDropIndex(fromIdx, target);
    if (adjustedIdx === fromIdx) return;
    const next = [...items];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(adjustedIdx, 0, moved);
    commitChange(next);
    flashCard(moved.uid);
    const landedPos = next.slice(0, adjustedIdx + 1).filter((it) => !it.excluded).length;
    if (!moved.excluded && landedPos > 0) {
      showToast(`Inserted at Page ${landedPos}`);
    }
  };

  const moveItemToIndex = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) {
      setMovingUid(null);
      return;
    }
    const next = [...items];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    commitChange(next);
    flashCard(moved.uid);
    setMovingUid(null);
    const landedPos = next.slice(0, toIdx + 1).filter((it) => !it.excluded).length;
    showToast(landedPos > 0 ? `Moved page to Page ${landedPos}` : 'Moved card');
  };

  // 2-step delete: Dustbin -> Excluded in-place white card (Restore OR Remove Now)
  const excludeSingle = (uid: string) => {
    setErr('');
    const nextSel = new Set(selectedUids);
    nextSel.delete(uid);
    setSelectedUids(nextSel);
    commitChange(
      items.map((it) => (it.uid === uid ? { ...it, excluded: true } : it)),
      false
    );
  };

  const restoreSingle = (uid: string) => {
    setErr('');
    commitChange(
      items.map((it) => (it.uid === uid ? { ...it, excluded: false } : it)),
      false
    );
    flashCard(uid);
    showToast('Restored page to final PDF');
  };

  const removeNowSingle = (uid: string) => {
    if (items.length <= 1) {
      setErr('Keep at least 1 card in the document.');
      return;
    }
    setErr('');
    const nextSel = new Set(selectedUids);
    nextSel.delete(uid);
    setSelectedUids(nextSel);
    commitChange(items.filter((it) => it.uid !== uid));
    showToast('Removed page permanently (Undo available)');
  };

  const excludeSelected = () => {
    if (selectedUids.size === 0) return;
    setErr('');
    const count = selectedUids.size;
    commitChange(
      items.map((it) => (selectedUids.has(it.uid) ? { ...it, excluded: true } : it)),
      false
    );
    setSelectedUids(new Set());
    showToast(`Marked ${count} page${count === 1 ? '' : 's'} as excluded (Restore or Remove Now)`);
  };

  const restoreAllExcluded = () => {
    commitChange(
      items.map((it) => ({ ...it, excluded: false })),
      false
    );
    showToast('Restored all excluded pages');
  };

  const removeAllExcluded = () => {
    const remaining = items.filter((it) => !it.excluded);
    if (remaining.length === 0) {
      setErr('Keep at least 1 active page in the document.');
      return;
    }
    setErr('');
    commitChange(remaining);
    showToast(`Removed ${excludedItems.length} excluded card${excludedItems.length === 1 ? '' : 's'}`);
  };

  // Duplicate & Blank page
  const duplicateItem = (idx: number) => {
    const src = items[idx];
    const newUid = `pg-${++uidSeq.current}`;
    const next = [...items];
    next.splice(idx + 1, 0, {
      ...src,
      uid: newUid,
      excluded: false,
      crop: src.crop ? { ...src.crop } : null,
      resize: src.resize ? { ...src.resize } : null,
    });
    commitChange(next);
    flashCard(newUid);
    showToast('Duplicated page');
  };

  const insertBlankPage = (afterIdx?: number) => {
    const newUid = `pg-${++uidSeq.current}`;
    const blank: OrganizePageItem = {
      uid: newUid,
      pageNum: 0,
      isBlank: true,
      excluded: false,
      rot: 0,
      crop: null,
      resize: null,
      origDimsPt: activeItems[0]?.origDimsPt ?? [595.28, 841.89],
    };
    const next = [...items];
    const pos = afterIdx !== undefined ? afterIdx + 1 : next.length;
    next.splice(pos, 0, blank);
    commitChange(next);
    flashCard(newUid);
    showToast('Inserted blank page');
  };

  // Rotate (single, selected, or all active)
  const rotateSingle = (uid: string, delta: number) => {
    commitChange(
      items.map((it) =>
        it.uid === uid
          ? {
              ...it,
              rot: (it.rot + delta + 360) % 360,
              crop: rotateNormalizedCrop(it.crop, delta),
            }
          : it
      ),
      false
    );
  };

  const rotateTargetPages = (delta: number) => {
    const hasSel = selectedUids.size > 0;
    const next = items.map((it) => {
      if (it.excluded) return it;
      if (hasSel && !selectedUids.has(it.uid)) return it;
      return {
        ...it,
        rot: (it.rot + delta + 360) % 360,
        crop: rotateNormalizedCrop(it.crop, delta),
      };
    });
    commitChange(next, false);
    showToast(
      `Rotated ${hasSel ? `${selectedUids.size} selected` : 'all active'} page${
        hasSel && selectedUids.size === 1 ? '' : 's'
      } ${delta > 0 ? `+${delta}°` : `${delta}°`}`
    );
  };

  // Crop apply
  const handleApplyCrop = (
    scope: 'single' | 'selected' | 'all',
    crop: NormalizedCrop | null,
    newRot: number
  ) => {
    const targetItem = items.find((it) => it.uid === cropTargetUid);
    if (!targetItem) return;
    const next = items.map((it) => {
      if (scope === 'single' && it.uid === targetItem.uid) {
        return { ...it, crop, rot: newRot };
      }
      if (scope === 'selected' && !it.excluded && selectedUids.has(it.uid) && !it.isBlank) {
        return { ...it, crop: crop ? { ...crop } : null, ...(it.uid === targetItem.uid ? { rot: newRot } : {}) };
      }
      if (scope === 'all' && !it.excluded && !it.isBlank) {
        return { ...it, crop: crop ? { ...crop } : null, ...(it.uid === targetItem.uid ? { rot: newRot } : {}) };
      }
      return it;
    });
    commitChange(next, false);
    setCropTargetUid(null);
    showToast(
      crop
        ? scope === 'single'
          ? 'Applied crop to page'
          : scope === 'selected'
            ? `Applied crop to ${selectedUids.size} selected pages`
            : 'Applied crop to all active pages'
        : 'Cleared crop'
    );
  };

  // Resize apply
  const handleApplyResize = (scope: 'selected' | 'all', spec: PageResizeSpec | null) => {
    const next = items.map((it) => {
      if (it.excluded) return it;
      if (scope === 'selected' && !selectedUids.has(it.uid)) return it;
      return { ...it, resize: spec ? { ...spec } : null };
    });
    commitChange(next, false);
    setResizeOpen(false);
    showToast(
      spec
        ? `Set size to ${spec.label} (${scope === 'selected' ? `${selectedUids.size} pages` : 'all pages'})`
        : 'Restored original page dimensions'
    );
  };

  const resetAll = () => {
    if (!file || !originalPageCount) return;
    const restored: OrganizePageItem[] = Array.from({ length: originalPageCount }, (_, i) => {
      const prevMatch = items.find((x) => x.pageNum === i + 1);
      return {
        uid: `pg-${++uidSeq.current}`,
        pageNum: i + 1,
        excluded: false,
        rot: 0,
        crop: null,
        resize: null,
        origDimsPt: prevMatch?.origDimsPt,
      };
    });
    commitChange(restored);
    setSelectedUids(new Set());
    setMovingUid(null);
    showToast('Reset document to original pages');
  };

  const clearFile = () => {
    abortRef.current?.abort();
    setFile(null);
    setItems([]);
    setHistory([]);
    setSelectedUids(new Set());
    setMovingUid(null);
    setMoreOpen(false);
    setThumbs({});
    setThumbsDone(0);
    setThumbsActive(false);
    setResult(null);
    setErr('');
    setProgress({ stage: 'idle', percent: 0, headline: '', detail: '' });
  };

  // Export (Full Organized PDF OR Extract Selected Pages PDF)
  const runExport = async (mode: 'organized' | 'extracted') => {
    if (!file || busy) return;
    const exportList =
      mode === 'extracted'
        ? activeItems.filter((it) => selectedUids.has(it.uid))
        : activeItems;

    if (exportList.length === 0) {
      setErr(
        mode === 'extracted'
          ? 'Select at least 1 active page to extract.'
          : 'Restore or keep at least 1 active page before saving.'
      );
      return;
    }

    setErr('');
    setResult(null);

    try {
      setProgress({
        stage: 'building',
        percent: 6,
        headline:
          mode === 'extracted'
            ? `Extracting ${exportList.length} selected page${exportList.length === 1 ? '' : 's'}...`
            : `Building organized PDF (${exportList.length} pages)...`,
        detail: 'Applying page order, rotations, crops, and sizing',
      });
      await yieldToUiFrame();

      const bytes = await buildOrganizedPdfBytes(file, exportList, (done, total) => {
        const pct = Math.min(86, Math.max(10, Math.round((done / Math.max(1, total)) * 86)));
        setProgress({
          stage: 'building',
          percent: pct,
          headline:
            mode === 'extracted'
              ? `Extracting pages (${done}/${total})...`
              : `Processing page ${done} of ${total}...`,
          detail: 'Keeping crisp vector text and graphics',
        });
      });

      setProgress({
        stage: 'saving',
        percent: 94,
        headline: 'Preparing download...',
        detail: `Saving ${exportList.length}-page PDF (${formatBytes(bytes.length)})`,
      });
      await yieldToUiFrame();

      const base = outputName.trim()
        ? outputName.trim().toLowerCase().endsWith('.pdf')
          ? outputName.trim()
          : `${outputName.trim()}.pdf`
        : `${stripExtension(file.name)}-organized.pdf`;

      const finalName =
        mode === 'extracted'
          ? `${stripExtension(file.name)}-extracted-${exportList.length}p.pdf`
          : base;

      const blob = pdfBytesToBlob(bytes);
      const outFile = new File([blob], finalName, { type: 'application/pdf' });

      downloadBlob(blob, finalName);

      setProgress({
        stage: 'done',
        percent: 100,
        headline:
          mode === 'extracted'
            ? `Extracted ${exportList.length} page${exportList.length === 1 ? '' : 's'} & started download!`
            : 'Organized PDF ready & download started!',
        detail: `${finalName} • ${exportList.length} pages • ${formatBytes(blob.size)}`,
      });

      setResult({
        blob,
        file: outFile,
        filename: finalName,
        pageCount: exportList.length,
        mode,
      });

      showToast(`Downloading ${finalName} (${formatBytes(blob.size)})`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Export failed');
      setProgress({ stage: 'idle', percent: 0, headline: '', detail: '' });
    }
  };

  const stats = useMemo(() => {
    const rotated = activeItems.filter((it) => it.rot !== 0).length;
    const cropped = activeItems.filter((it) => isCropModified(it.crop)).length;
    const resized = activeItems.filter((it) => it.resize && it.resize.preset !== 'original').length;
    const blanks = activeItems.filter((it) => it.isBlank).length;
    return { rotated, cropped, resized, blanks };
  }, [activeItems]);

  // Step through non-blank pages inside CropModal
  const cropEligibleList = useMemo(() => items.filter((it) => !it.isBlank && !it.excluded), [items]);
  const cropTargetItem = cropTargetUid ? items.find((it) => it.uid === cropTargetUid) ?? null : null;
  const cropEligibleIdx = cropTargetItem
    ? cropEligibleList.findIndex((it) => it.uid === cropTargetItem.uid)
    : -1;

  const stepCropModalPage = (dir: -1 | 1) => {
    if (cropEligibleIdx === -1) return;
    const next = cropEligibleList[cropEligibleIdx + dir];
    if (next) setCropTargetUid(next.uid);
  };

  // Drag insertion preview & touch move lookup
  const dragSourceItem = dragIdx !== null ? items[dragIdx] : null;
  const movingIdx = movingUid ? items.findIndex((it) => it.uid === movingUid) : -1;
  const movingSourceItem = movingIdx !== -1 ? items[movingIdx] : null;
  const activeInsertPreviewPos = useMemo(() => {
    if (dragIdx === null || !dropTarget) return null;
    const adj = getAdjustedDropIndex(dragIdx, dropTarget);
    if (adj === dragIdx) return null;
    // Count how many non-excluded pages sit before adj (excluding dragIdx itself)
    const withoutSource = items.filter((_, i) => i !== dragIdx);
    const activeBefore = withoutSource.slice(0, adj).filter((it) => !it.excluded).length;
    return activeBefore + 1;
  }, [dragIdx, dropTarget, items]);

  return (
    <div className="space-y-3 sm:space-y-5">
      {/* Workflow steps (desktop / before file loaded on mobile) */}
      <div className={`${file ? 'hidden sm:flex' : 'flex'} vel-rail-hide-scroll items-center gap-1.5 sm:gap-2 overflow-x-auto pb-0.5 text-[11px] font-bold`}>
        {[
          { step: '1', label: 'Load PDF', short: 'Load', active: !file, done: !!file },
          {
            step: '2',
            label: 'Arrange, Rotate, Crop, Resize, Exclude or Extract',
            short: 'Edit Pages',
            active: !!file && !result,
            done: !!result,
          },
          { step: '3', label: 'Download or Continue', short: 'Save', active: !!result, done: !!result },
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
              className="shrink-0 inline-flex items-center gap-1.5 rounded-full border px-2.5 sm:px-3 py-1"
            >
              <span className="font-mono text-[10px] font-black">{s.done ? '✓' : s.step}</span>
              <span className="sm:hidden">{s.short}</span>
              <span className="hidden sm:inline">{s.label}</span>
            </div>
            {idx < 2 && <ArrowRight style={{ color: 'var(--text-muted)' }} className="h-3 w-3 shrink-0 opacity-50" />}
          </React.Fragment>
        ))}
      </div>

      <div className={file ? 'hidden sm:block' : ''}>
        <Dropzone
          accept=".pdf,application/pdf"
          compact={!!file}
          onFiles={(fs) => void loadFile(fs[0])}
          title={
            file
              ? 'Load a different PDF to organize'
              : 'Drop a PDF to arrange, delete, extract, rotate, crop & resize pages'
          }
          subtitle="Drag cards between pages to slide & insert • Click dustbin to mark excluded (Restore or Remove Now) • 100% local"
        />
      </div>

      {err && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-500">
          {err}
        </div>
      )}

      {/* Live Export Progress & Post-Export Handoff */}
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

          {result && progress.stage === 'done' && (
            <div className="space-y-4 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[var(--border-app)] pt-3">
                <span style={{ color: 'var(--text-muted)' }} className="text-[11px] font-mono">
                  {result.mode === 'extracted' ? 'Extracted' : 'Saved'} {result.pageCount} page
                  {result.pageCount === 1 ? '' : 's'} • {formatBytes(result.blob.size)}
                </span>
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
              </div>

              <div
                style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
                className="rounded-xl border p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold">
                    <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                    Continue with {result.filename} in another tool
                  </div>
                  <span style={{ color: 'var(--text-muted)' }} className="text-[10px] font-mono">
                    1-click direct transfer
                  </span>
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
            </div>
          )}
        </div>
      )}

      {/* Main Organize Workspace */}
      {file && (
        <div className="v-card p-2.5 sm:p-5 space-y-2.5 sm:space-y-4">
          {/* Mobile Ultra-Simple Studio Header (< md) */}
          <div className="md:hidden space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex items-center gap-1.5">
                <span className="truncate text-xs font-black">{file.name}</span>
                <span
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="shrink-0 rounded-full border border-[var(--border-app)] px-2 py-0.5 font-mono text-[10px] font-bold"
                >
                  {activeItems.length}p
                </span>
                {excludedItems.length > 0 && (
                  <span className="shrink-0 rounded-full bg-rose-500/12 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-500">
                    -{excludedItems.length}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {history.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleUndo}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn p-1.5"
                    aria-label="Undo"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setMoreOpen((v) => !v)}
                  style={
                    moreOpen
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--border-strong)' }
                      : { backgroundColor: 'var(--bg-muted)' }
                  }
                  className="v-btn inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-extrabold"
                >
                  <SlidersHorizontal className="h-3 w-3" /> Tools
                </button>
              </div>
            </div>

            {/* Clean Tap-Action Mode Strip */}
            <div className="vel-rail-hide-scroll flex items-center gap-1 overflow-x-auto pb-0.5 text-[11px]">
              {(
                [
                  ['crop', 'Tap: Crop', Crop],
                  ['reorder', 'Move', ArrowLeftRight],
                  ['rotate', 'Rotate', RotateCw],
                  ['delete', 'Delete', Trash2],
                  ['select', 'Select', Check],
                ] as const
              ).map(([mId, mLabel, Icon]) => {
                const active = mobileMode === mId;
                return (
                  <button
                    key={mId}
                    type="button"
                    onClick={() => {
                      setMobileMode(mId);
                      if (mId !== 'reorder') setMovingUid(null);
                    }}
                    style={
                      active
                        ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--border-strong)' }
                        : { backgroundColor: 'var(--bg-muted)' }
                    }
                    className="v-btn shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 font-extrabold"
                  >
                    <Icon className="h-3 w-3" />
                    <span>{mLabel}</span>
                  </button>
                );
              })}
            </div>

            {/* Quick Select Bar when in Select Mode */}
            {mobileMode === 'select' && (
              <div className="vel-rail-hide-scroll flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px] animate-enter">
                <button type="button" onClick={selectAllActive} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn shrink-0 px-2.5 py-1 font-bold">All ({activeItems.length})</button>
                <button type="button" onClick={() => selectOddEven('odd')} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn shrink-0 px-2.5 py-1 font-bold">Odd</button>
                <button type="button" onClick={() => selectOddEven('even')} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn shrink-0 px-2.5 py-1 font-bold">Even</button>
                {selectedUids.size > 0 && (
                  <button type="button" onClick={clearSelection} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn shrink-0 px-2.5 py-1 font-bold text-rose-500">Clear</button>
                )}
              </div>
            )}

            {/* Collapsible Mobile Tools & Output Drawer */}
            {moreOpen && (
              <div className="rounded-xl border border-[var(--border-app)] bg-[var(--bg-muted)]/60 p-2.5 space-y-2.5 text-xs animate-enter">
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={outputName}
                    onChange={(e) => setOutputName(e.target.value)}
                    aria-label="Output filename"
                    placeholder="output.pdf"
                    className="flex-1 min-w-0 px-2.5 py-1.5 font-mono text-xs"
                  />
                  <div className="flex items-center gap-0.5 rounded-lg border border-[var(--border-app)] bg-[var(--bg-card)] p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setDensity('comfort')}
                      style={density === 'comfort' ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' } : {}}
                      className="rounded-md px-2 py-1 text-[10.5px] font-bold"
                    >
                      2×
                    </button>
                    <button
                      type="button"
                      onClick={() => setDensity('compact')}
                      style={density === 'compact' ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' } : {}}
                      className="rounded-md px-2 py-1 text-[10.5px] font-bold"
                    >
                      3×
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" disabled={busy || activeItems.length === 0} onClick={() => { setMoreOpen(false); setResizeOpen(true); }} style={{ backgroundColor: 'var(--bg-card)' }} className="v-btn inline-flex items-center gap-1 px-2.5 py-1.5 font-bold">
                    <Maximize2 className="h-3.5 w-3.5" /> Resize Pages
                  </button>
                  <button type="button" disabled={busy} onClick={() => insertBlankPage()} style={{ backgroundColor: 'var(--bg-card)' }} className="v-btn inline-flex items-center gap-1 px-2.5 py-1.5 font-bold">
                    <FilePlus2 className="h-3.5 w-3.5" /> + Blank Page
                  </button>
                  <button type="button" disabled={busy || items.length < 2} onClick={() => commitChange([...items].reverse())} style={{ backgroundColor: 'var(--bg-card)' }} className="v-btn px-2.5 py-1.5 font-bold disabled:opacity-40">
                    Reverse All
                  </button>
                  {excludedItems.length > 0 && (
                    <>
                      <button type="button" disabled={busy} onClick={restoreAllExcluded} style={{ backgroundColor: 'var(--bg-card)' }} className="v-btn px-2.5 py-1.5 font-bold text-emerald-600 dark:text-emerald-400">
                        Restore ({excludedItems.length})
                      </button>
                      <button type="button" disabled={busy || activeItems.length === 0} onClick={removeAllExcluded} style={{ backgroundColor: 'var(--bg-card)' }} className="v-btn px-2.5 py-1.5 font-bold text-rose-500">
                        Purge Excluded
                      </button>
                    </>
                  )}
                  <button type="button" disabled={busy} onClick={resetAll} style={{ backgroundColor: 'var(--bg-card)' }} className="v-btn px-2.5 py-1.5 font-bold">
                    Reset
                  </button>
                  <button type="button" disabled={busy} onClick={clearFile} style={{ backgroundColor: 'var(--bg-card)' }} className="v-btn px-2.5 py-1.5 font-bold text-rose-500">
                    Change PDF
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Desktop File Status & Export Row */}
          <div className="hidden md:flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-app)] pb-3.5">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
              <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400">
                <FileCheck2 className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{file.name}</span>
              </span>
              <span
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="rounded-full border border-[var(--border-app)] px-2 sm:px-2.5 py-0.5 font-mono text-[10.5px] sm:text-[11px] font-bold"
              >
                {activeItems.length} pages
              </span>
              {excludedItems.length > 0 && (
                <span className="rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 font-mono text-[10.5px] font-bold text-rose-500">
                  {excludedItems.length} excluded
                </span>
              )}
              {stats.rotated > 0 && (
                <span className="rounded-full bg-sky-500/15 px-2 py-0.5 font-mono text-[10.5px] font-bold text-sky-500">
                  {stats.rotated} rot
                </span>
              )}
              {stats.cropped > 0 && (
                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10.5px] font-bold text-amber-600 dark:text-amber-400">
                  {stats.cropped} crop
                </span>
              )}
              {stats.resized > 0 && (
                <span className="rounded-full bg-violet-500/15 px-2 py-0.5 font-mono text-[10.5px] font-bold text-violet-500">
                  {stats.resized} resized
                </span>
              )}
              {thumbsActive && thumbsDone < originalPageCount && (
                <span style={{ color: 'var(--text-muted)' }} className="inline-flex items-center gap-1 font-mono text-[10.5px]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  {thumbsDone}/{originalPageCount}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <input
                type="text"
                value={outputName}
                onChange={(e) => setOutputName(e.target.value)}
                aria-label="Organized output filename"
                className="min-w-0 flex-1 sm:flex-none sm:w-52 px-2.5 py-1.5 font-mono text-xs"
              />
              <PrimaryButton
                disabled={activeItems.length === 0 || busy}
                onClick={() => void runExport('organized')}
                icon={busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : undefined}
                className="shrink-0"
              >
                {busy ? `${progress.percent}%` : <><span className="sm:hidden">Save PDF</span><span className="hidden sm:inline">Save Organized PDF</span></>}
              </PrimaryButton>
            </div>
          </div>

          {/* Desktop Selection Row */}
          <div className="hidden md:flex items-center justify-between gap-2 text-[11px]">
            <div className="vel-rail-hide-scroll flex flex-1 min-w-0 items-center gap-1.5 overflow-x-auto flex-nowrap sm:flex-wrap py-0.5">
              <span style={{ color: 'var(--text-muted)' }} className="hidden sm:inline font-mono font-bold uppercase mr-1 shrink-0">
                Select:
              </span>
              <button
                type="button"
                onClick={selectAllActive}
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="v-btn shrink-0 px-2.5 sm:px-2 py-1 font-bold"
              >
                All ({activeItems.length})
              </button>
              <button
                type="button"
                onClick={() => selectOddEven('odd')}
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="v-btn shrink-0 px-2.5 sm:px-2 py-1 font-bold"
              >
                Odd
              </button>
              <button
                type="button"
                onClick={() => selectOddEven('even')}
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="v-btn shrink-0 px-2.5 sm:px-2 py-1 font-bold"
              >
                Even
              </button>
              {selectedUids.size > 0 && (
                <button
                  type="button"
                  onClick={clearSelection}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn shrink-0 px-2.5 sm:px-2 py-1 font-bold text-rose-500"
                >
                  Clear ({selectedUids.size})
                </button>
              )}
              <div className="hidden sm:flex items-center gap-1 ml-1 shrink-0">
                <input
                  type="text"
                  value={rangeInput}
                  onChange={(e) => setRangeInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && applyRangeSelect()}
                  placeholder="e.g. 1-3, 5"
                  className="w-24 px-2 py-1 font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={applyRangeSelect}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn px-2 py-1 font-bold"
                >
                  Pick
                </button>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {history.length > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleUndo}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn inline-flex items-center gap-1 px-2.5 py-1 font-bold"
                >
                  <Undo2 className="h-3 w-3" /> <span className="hidden sm:inline">Undo</span>
                </button>
              )}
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
            </div>
          </div>

          {/* Desktop Sticky Power Action Bar */}
          <div
            style={{
              backgroundColor:
                selectedUids.size > 0
                  ? 'color-mix(in srgb, var(--accent) 12%, var(--bg-card))'
                  : 'var(--bg-card)',
              borderColor: selectedUids.size > 0 ? 'var(--accent)' : 'var(--border-strong)',
              boxShadow: 'var(--shadow-sm)',
            }}
            className="hidden md:block md:sticky md:top-[64px] z-20 rounded-xl border p-2.5 text-xs backdrop-blur-md space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="vel-rail-hide-scroll flex flex-1 min-w-0 items-center gap-1.5 overflow-x-auto flex-nowrap md:flex-wrap py-0.5">
                <span className="hidden md:inline font-extrabold mr-1 shrink-0">
                  {selectedUids.size > 0 ? `${selectedUids.size} Selected:` : 'All Active:'}
                </span>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => rotateTargetPages(-90)}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 font-bold"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> -90°
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => rotateTargetPages(90)}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 font-bold"
                >
                  <RotateCw className="h-3.5 w-3.5" /> +90°
                </button>

                <button
                  type="button"
                  disabled={busy || cropEligibleList.length === 0}
                  onClick={() => {
                    const target =
                      cropEligibleList.find((it) => selectedUids.has(it.uid)) ?? cropEligibleList[0];
                    if (target) setCropTargetUid(target.uid);
                  }}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 font-bold disabled:opacity-40"
                >
                  <Crop className="h-3.5 w-3.5" /> Crop
                </button>

                <button
                  type="button"
                  disabled={busy || activeItems.length === 0}
                  onClick={() => setResizeOpen(true)}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 font-bold disabled:opacity-40"
                >
                  <Maximize2 className="h-3.5 w-3.5" /> Resize
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => insertBlankPage()}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 font-bold"
                >
                  <FilePlus2 className="h-3.5 w-3.5" /> + Blank
                </button>

                {/* Mobile More toggle */}
                <button
                  type="button"
                  onClick={() => setMoreOpen((v) => !v)}
                  style={
                    moreOpen
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--border-strong)' }
                      : { backgroundColor: 'var(--bg-muted)' }
                  }
                  className="v-btn md:hidden shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 font-bold"
                >
                  <MoreHorizontal className="h-3.5 w-3.5" /> More
                </button>

                {selectedUids.size > 0 && (
                  <div className="hidden md:flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runExport('extracted')}
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                      className="v-btn inline-flex items-center gap-1 px-2.5 py-1.5 font-extrabold"
                    >
                      <FileOutput className="h-3.5 w-3.5" /> Extract ({selectedUids.size})
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={excludeSelected}
                      style={{ backgroundColor: 'var(--bg-muted)' }}
                      className="v-btn inline-flex items-center gap-1 px-2.5 py-1.5 font-bold text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Exclude ({selectedUids.size})
                    </button>
                  </div>
                )}
              </div>

              <div className="hidden md:flex flex-wrap items-center gap-1.5">
                {excludedItems.length > 0 && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={restoreAllExcluded}
                      style={{ backgroundColor: 'var(--bg-muted)' }}
                      className="v-btn inline-flex items-center gap-1 px-2.5 py-1.5 font-bold text-emerald-600 dark:text-emerald-400"
                    >
                      <Undo2 className="h-3.5 w-3.5" /> Restore Excluded ({excludedItems.length})
                    </button>
                    <button
                      type="button"
                      disabled={busy || activeItems.length === 0}
                      onClick={removeAllExcluded}
                      style={{ backgroundColor: 'var(--bg-muted)' }}
                      className="v-btn px-2.5 py-1.5 font-bold text-rose-500 disabled:opacity-40"
                    >
                      Remove Excluded Now
                    </button>
                  </>
                )}
                <button
                  type="button"
                  disabled={busy || items.length < 2}
                  onClick={() => commitChange([...items].reverse())}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn px-2.5 py-1.5 font-bold disabled:opacity-40"
                >
                  Reverse
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={resetAll}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn px-2.5 py-1.5 font-bold"
                >
                  Reset
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={clearFile}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn px-2.5 py-1.5 font-bold text-rose-500"
                >
                  Change PDF
                </button>
              </div>
            </div>
          </div>

          {/* Touch Pick-up & Move Guidance Banner */}
          {movingSourceItem && (
            <div
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent) 14%, var(--bg-card))',
                borderColor: 'var(--accent)',
              }}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 px-3 py-2 text-xs font-bold animate-enter"
            >
              <span>
                Picked up{' '}
                <strong>
                  {movingSourceItem.isBlank
                    ? 'Blank Page'
                    : `Page ${activePosMap.get(movingSourceItem.uid) ?? movingSourceItem.pageNum}`}
                </strong>{' '}
                — tap any card below to place it there
              </span>
              <button
                type="button"
                onClick={() => setMovingUid(null)}
                style={{ backgroundColor: 'var(--bg-card)' }}
                className="v-btn inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-extrabold"
              >
                <X className="h-3 w-3" /> Cancel
              </button>
            </div>
          )}

          {/* Live Drag Status Banner (Desktop) */}
          {dragSourceItem && (
            <div
              style={{
                backgroundColor: 'color-mix(in srgb, var(--accent) 12%, var(--bg-muted))',
                borderColor: 'var(--accent)',
              }}
              className="hidden sm:flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed px-3.5 py-2 text-xs font-bold"
            >
              <span>
                Dragging{' '}
                <strong>
                  {dragSourceItem.isBlank
                    ? 'Blank Page'
                    : `Orig Page ${dragSourceItem.pageNum}`}
                </strong>
                {activeInsertPreviewPos
                  ? ` — drop to insert as Page ${activeInsertPreviewPos}`
                  : ' — hover the left or right half of any card to choose insertion slot'}
              </span>
              <span style={{ color: 'var(--text-muted)' }} className="font-mono text-[10.5px]">
                Pages will slide smoothly on drop
              </span>
            </div>
          )}

          {/* Page Grid with FLIP Sliding + Touch Move + Desktop Drag Preview */}
          <div
            className={`grid gap-2.5 sm:gap-3.5 ${
              density === 'compact'
                ? 'grid-cols-3 md:grid-cols-4 lg:grid-cols-6'
                : 'grid-cols-2 md:grid-cols-3 lg:grid-cols-4'
            }`}
          >
            {items.map((it, idx) => {
              const thumb = !it.isBlank ? thumbs[it.pageNum] : null;
              const thumbLoaded =
                it.isBlank || Object.prototype.hasOwnProperty.call(thumbs, it.pageNum);
              const activePos = activePosMap.get(it.uid);
              const moved = !it.isBlank && !it.excluded && activePos !== it.pageNum;
              const isSelected = !it.excluded && selectedUids.has(it.uid);
              const isDragging = dragIdx === idx;
              const isJustMoved = justMovedUid === it.uid;

              // Determine left/right insertion indicator on this card
              const isDropHere =
                dragIdx !== null &&
                dropTarget?.idx === idx &&
                getAdjustedDropIndex(dragIdx, dropTarget) !== dragIdx;
              const dropSide = isDropHere ? dropTarget?.side : null;

              const hasCrop = isCropModified(it.crop);
              const clipStyle =
                hasCrop && it.crop
                  ? {
                      clipPath: `inset(${it.crop.top * 100}% ${(1 - it.crop.right) * 100}% ${
                        (1 - it.crop.bottom) * 100
                      }% ${it.crop.left * 100}%)`,
                    }
                  : undefined;

              // Excluded Card View (clean white/light card staying in place with Restore + Remove Now!)
              if (it.excluded) {
                return (
                  <div
                    key={it.uid}
                    ref={(el) => {
                      if (el) cardRefs.current.set(it.uid, el);
                      else cardRefs.current.delete(it.uid);
                    }}
                    draggable={!busy}
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', it.uid);
                      e.dataTransfer.effectAllowed = 'move';
                      setDragIdx(idx);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      const rect = e.currentTarget.getBoundingClientRect();
                      const side: 'before' | 'after' =
                        e.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
                      setDropTarget((prev) =>
                        prev?.idx === idx && prev?.side === side ? prev : { idx, side }
                      );
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                        setDropTarget((prev) => (prev?.idx === idx ? null : prev));
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragIdx !== null && dropTarget) reorderByDrop(dragIdx, dropTarget);
                      setDragIdx(null);
                      setDropTarget(null);
                    }}
                    onDragEnd={() => {
                      setDragIdx(null);
                      setDropTarget(null);
                    }}
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-strong)',
                    }}
                    className={`v-card relative flex flex-col justify-between gap-2.5 border-2 border-dashed p-2.5 select-none ${
                      isDragging ? 'opacity-40 scale-[0.97]' : ''
                    } ${dropSide === 'before' ? 'translate-x-1.5' : dropSide === 'after' ? '-translate-x-1.5' : ''}`}
                  >
                    {dropSide && (
                      <div
                        style={{ backgroundColor: 'var(--accent)' }}
                        className={`pointer-events-none absolute top-1 bottom-1 z-20 w-1.5 rounded-full shadow-md ${
                          dropSide === 'before' ? '-left-2.5' : '-right-2.5'
                        }`}
                      />
                    )}

                    <div className="flex items-center justify-between gap-1">
                      <span className="inline-flex items-center gap-1 rounded bg-rose-500/12 px-1.5 py-0.5 font-mono text-[10px] font-black text-rose-500">
                        <Ban className="h-3 w-3" /> Excluded
                      </span>
                      <span style={{ color: 'var(--text-muted)' }} className="font-mono text-[10px] font-bold">
                        {it.isBlank ? 'Blank' : `Orig P.${it.pageNum}`}
                      </span>
                    </div>

                    <div
                      style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
                      className="relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-lg border"
                    >
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={`Excluded Page ${it.pageNum}`}
                          draggable={false}
                          style={{
                            transform: `rotate(${it.rot}deg) ${
                              it.rot % 180 !== 0 ? 'scale(0.75)' : 'scale(1)'
                            }`,
                          }}
                          className="max-h-full max-w-full object-contain opacity-30 grayscale pointer-events-none"
                        />
                      ) : (
                        <FileText style={{ color: 'var(--text-muted)' }} className="h-7 w-7 opacity-30" />
                      )}
                      <div className="pointer-events-none absolute inset-x-2 flex flex-col items-center text-center gap-1 rounded-lg bg-[var(--bg-card)]/90 px-2 py-2 border border-[var(--border-app)] shadow-xs">
                        <span className="text-[11px] font-extrabold">Won&apos;t appear in final PDF</span>
                        <span style={{ color: 'var(--text-muted)' }} className="text-[10px]">
                          Restore to keep or remove permanently
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 sm:gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => restoreSingle(it.uid)}
                        className="v-btn inline-flex items-center justify-center gap-1 border-emerald-500/40 bg-emerald-500/12 px-2 py-1.5 text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400"
                      >
                        <Undo2 className="h-3 w-3" /> Restore
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => removeNowSingle(it.uid)}
                        className="v-btn inline-flex items-center justify-center gap-1 border-rose-500/40 bg-rose-500/12 px-2 py-1.5 text-[11px] font-extrabold text-rose-600 dark:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" /> Remove<span className="hidden sm:inline"> Now</span>
                      </button>
                    </div>
                  </div>
                );
              }

              // Active Page Card View
              return (
                <div
                  key={it.uid}
                  ref={(el) => {
                    if (el) cardRefs.current.set(it.uid, el);
                    else cardRefs.current.delete(it.uid);
                  }}
                  draggable={!busy}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', it.uid);
                    e.dataTransfer.effectAllowed = 'move';
                    setDragIdx(idx);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    const rect = e.currentTarget.getBoundingClientRect();
                    const side: 'before' | 'after' =
                      e.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
                    setDropTarget((prev) =>
                      prev?.idx === idx && prev?.side === side ? prev : { idx, side }
                    );
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDropTarget((prev) => (prev?.idx === idx ? null : prev));
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragIdx !== null && dropTarget) reorderByDrop(dragIdx, dropTarget);
                    setDragIdx(null);
                    setDropTarget(null);
                  }}
                  onDragEnd={() => {
                    setDragIdx(null);
                    setDropTarget(null);
                  }}
                  onClick={() => {
                    if (movingUid) {
                      if (movingUid === it.uid) setMovingUid(null);
                      else if (movingIdx !== -1) moveItemToIndex(movingIdx, idx);
                    }
                  }}
                  style={{
                    backgroundColor: isSelected
                      ? 'color-mix(in srgb, var(--accent) 10%, var(--bg-muted))'
                      : 'var(--bg-muted)',
                    borderColor: movingUid === it.uid || isSelected ? 'var(--accent)' : 'var(--border-app)',
                  }}
                  className={`v-card relative flex flex-col justify-between gap-1.5 sm:gap-2 p-2 sm:p-2.5 select-none ${
                    isDragging ? 'opacity-40 scale-[0.96]' : ''
                  } ${movingUid === it.uid ? 'ring-2 ring-[var(--accent)] ring-offset-1' : isSelected ? 'ring-2 ring-[var(--accent)]/60' : ''} ${
                    movingUid && movingUid !== it.uid ? 'cursor-pointer ring-1 ring-dashed ring-[var(--accent)]/60' : ''
                  } ${
                    isJustMoved ? 'animate-inserted' : ''
                  } ${
                    dropSide === 'before'
                      ? 'translate-x-1.5'
                      : dropSide === 'after'
                        ? '-translate-x-1.5'
                        : ''
                  }`}
                >
                  {/* Visual Insertion Beam & Pill right between cards */}
                  {dropSide && (
                    <>
                      <div
                        style={{ backgroundColor: 'var(--accent)' }}
                        className={`pointer-events-none absolute top-0 bottom-0 z-20 w-1.5 rounded-full shadow-lg ${
                          dropSide === 'before' ? '-left-2.5' : '-right-2.5'
                        }`}
                      />
                      {activeInsertPreviewPos && (
                        <div
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 z-30 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[9.5px] font-black shadow-md ${
                            dropSide === 'before' ? '-left-8' : '-right-8'
                          }`}
                        >
                          → P.{activeInsertPreviewPos}
                        </div>
                      )}
                    </>
                  )}

                  {/* Card Top Header */}
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelect(it.uid, idx, e.shiftKey);
                        }}
                        title="Select page (Shift+Click for range)"
                        style={
                          isSelected
                            ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--accent)' }
                            : { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }
                        }
                        className={`${mobileMode === 'select' || selectedUids.size > 0 ? 'flex' : 'hidden md:flex'} h-5 w-5 shrink-0 items-center justify-center rounded border text-[10px] font-black`}
                      >
                        {isSelected && <Check className="h-3 w-3" />}
                      </button>

                      {/* Clickable position badge to jump directly to another slot */}
                      {jumpEditUid === it.uid ? (
                        <input
                          type="number"
                          min={1}
                          max={activeItems.length}
                          autoFocus
                          value={jumpValue}
                          onChange={(e) => setJumpValue(e.target.value)}
                          onBlur={() => setJumpEditUid(null)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              moveItemToActivePosition(idx, parseInt(jumpValue, 10) || (activePos ?? 1));
                            } else if (e.key === 'Escape') {
                              setJumpEditUid(null);
                            }
                          }}
                          className="w-12 px-1.5 py-0.5 font-mono text-[10px] font-black"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setJumpEditUid(it.uid);
                            setJumpValue(String(activePos ?? 1));
                          }}
                          title="Click to jump directly to any page number"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                          className="rounded px-1.5 py-0.5 font-mono text-[10px] font-black hover:brightness-110 whitespace-nowrap"
                        >
                          <span className="sm:hidden">P.{activePos}</span>
                          <span className="hidden sm:inline">Page {activePos}</span>
                        </button>
                      )}

                      {it.isBlank ? (
                        <span style={{ color: 'var(--text-muted)' }} className="hidden sm:inline truncate font-mono text-[9.5px] font-bold">
                          Blank
                        </span>
                      ) : moved ? (
                        <span
                          style={{ color: 'var(--text-muted)' }}
                          className="hidden sm:inline truncate font-mono text-[9.5px] font-bold"
                          title={`Originally Page ${it.pageNum}`}
                        >
                          (was P.{it.pageNum})
                        </span>
                      ) : null}
                    </div>

                    <div className="hidden md:flex items-center gap-1 shrink-0">
                      <span
                        style={{ color: 'var(--text-muted)' }}
                        className="cursor-grab active:cursor-grabbing p-0.5"
                        title="Drag card between pages to reorder"
                      >
                        <GripVertical className="h-3.5 w-3.5" />
                      </span>
                      {!it.isBlank && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCropTargetUid(it.uid);
                          }}
                          title="Inspect & Crop Page"
                          style={{ backgroundColor: 'var(--bg-card)' }}
                          className="v-btn p-1"
                        >
                          <ZoomIn className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Page Thumbnail Preview */}
                  <div
                    onClick={() => {
                      if (window.innerWidth < 768) {
                        if (movingUid) {
                          if (movingUid === it.uid) setMovingUid(null);
                          else if (movingIdx !== -1) moveItemToIndex(movingIdx, idx);
                          return;
                        }
                        if (mobileMode === 'reorder') {
                          setMovingUid(it.uid);
                          return;
                        }
                        if (mobileMode === 'rotate') {
                          if (!it.isBlank) rotateSingle(it.uid, 90);
                          return;
                        }
                        if (mobileMode === 'delete') {
                          excludeSingle(it.uid);
                          return;
                        }
                        if (mobileMode === 'select') {
                          toggleSelect(it.uid, idx, false);
                          return;
                        }
                      } else if (movingUid) {
                        if (movingUid === it.uid) setMovingUid(null);
                        else if (movingIdx !== -1) moveItemToIndex(movingIdx, idx);
                        return;
                      }
                      if (!it.isBlank) setCropTargetUid(it.uid);
                    }}
                    style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)' }}
                    className={`group/thumb relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden rounded-lg border ${
                      !it.isBlank ? 'cursor-pointer' : ''
                    }`}
                  >
                    {it.isBlank ? (
                      <div className="flex flex-col items-center gap-1.5 p-2 text-center">
                        <FilePlus2 style={{ color: 'var(--text-muted)' }} className="h-6 w-6 opacity-60" />
                        <span style={{ color: 'var(--text-muted)' }} className="font-mono text-[10px] font-bold">
                          Blank Page
                        </span>
                      </div>
                    ) : thumb ? (
                      <div
                        style={clipStyle}
                        className="flex h-full w-full items-center justify-center transition-all duration-150 pointer-events-none"
                      >
                        <img
                          src={thumb}
                          alt={`Page ${activePos}`}
                          draggable={false}
                          style={{
                            transform: `rotate(${it.rot}deg) ${
                              it.rot % 180 !== 0 ? 'scale(0.75)' : 'scale(1)'
                            }`,
                          }}
                          className="max-h-full max-w-full object-contain transition-transform duration-200 pointer-events-none"
                        />
                      </div>
                    ) : !thumbLoaded ? (
                      <div className="flex flex-col items-center gap-1.5">
                        <Loader2 style={{ color: 'var(--text-muted)' }} className="h-5 w-5 animate-spin" />
                        <span style={{ color: 'var(--text-muted)' }} className="font-mono text-[10px]">
                          P.{it.pageNum}
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-1">
                        <FileText className="h-7 w-7 text-rose-400" />
                        <span className="font-mono text-[10px] font-bold">Page {it.pageNum}</span>
                      </div>
                    )}

                    {!it.isBlank && !movingUid && (
                      <div className="hidden sm:block pointer-events-none absolute top-1.5 right-1.5 rounded-md bg-black/65 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white opacity-0 transition-opacity group-hover/thumb:opacity-100">
                        Inspect / Crop
                      </div>
                    )}

                    {movingUid && movingUid !== it.uid && (
                      <div
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                        className="pointer-events-none absolute inset-x-2 top-1/2 -translate-y-1/2 rounded-lg py-1.5 text-center font-mono text-[10px] font-black shadow-md"
                      >
                        Tap to Place Here
                      </div>
                    )}

                    {/* Floating Modification Pills */}
                    {(it.rot > 0 || hasCrop || (it.resize && it.resize.preset !== 'original')) && (
                      <div className="pointer-events-none absolute bottom-1.5 left-1.5 right-1.5 flex flex-wrap gap-1">
                        {it.rot > 0 && (
                          <span className="rounded bg-sky-600/90 px-1.5 py-0.5 font-mono text-[9px] font-black text-white shadow-xs">
                            +{it.rot}°
                          </span>
                        )}
                        {hasCrop && (
                          <span className="rounded bg-amber-500/95 px-1.5 py-0.5 font-mono text-[9px] font-black text-slate-950 shadow-xs">
                            Cropped
                          </span>
                        )}
                        {it.resize && it.resize.preset !== 'original' && (
                          <span className="rounded bg-violet-600/90 px-1.5 py-0.5 font-mono text-[9px] font-black text-white shadow-xs">
                            {it.resize.label}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Card Bottom Controls: Roomy 3-button row on mobile, full row on md+ */}
                  <div className="md:hidden grid grid-cols-3 gap-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={(e) => {
                        e.stopPropagation();
                        setMovingUid((curr) => (curr === it.uid ? null : it.uid));
                      }}
                      title="Reorder page"
                      style={
                        movingUid === it.uid
                          ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }
                          : { backgroundColor: 'var(--bg-card)' }
                      }
                      className="v-btn flex h-8 items-center justify-center"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busy || it.isBlank}
                      onClick={(e) => {
                        e.stopPropagation();
                        rotateSingle(it.uid, 90);
                      }}
                      title="Rotate +90°"
                      style={{ backgroundColor: 'var(--bg-card)' }}
                      className="v-btn flex h-8 items-center justify-center disabled:opacity-30"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={(e) => {
                        e.stopPropagation();
                        excludeSingle(it.uid);
                      }}
                      title="Exclude page"
                      style={{ backgroundColor: 'var(--bg-card)' }}
                      className="v-btn flex h-8 items-center justify-center text-rose-500 disabled:opacity-30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="hidden md:flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0 || busy}
                        onClick={(e) => {
                          e.stopPropagation();
                          moveItem(idx, -1);
                        }}
                        title="Move left"
                        style={{ backgroundColor: 'var(--bg-card)' }}
                        className="v-btn p-1 disabled:opacity-30"
                      >
                        <ArrowLeft className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === items.length - 1 || busy}
                        onClick={(e) => {
                          e.stopPropagation();
                          moveItem(idx, 1);
                        }}
                        title="Move right"
                        style={{ backgroundColor: 'var(--bg-card)' }}
                        className="v-btn p-1 disabled:opacity-30"
                      >
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={busy || it.isBlank}
                        onClick={(e) => {
                          e.stopPropagation();
                          rotateSingle(it.uid, 90);
                        }}
                        title="Rotate +90°"
                        style={{ backgroundColor: 'var(--bg-card)' }}
                        className="v-btn p-1 disabled:opacity-30"
                      >
                        <RotateCw className="h-3 w-3" />
                      </button>
                      {density === 'comfort' && !it.isBlank && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={(e) => {
                            e.stopPropagation();
                            setCropTargetUid(it.uid);
                          }}
                          title="Crop & Inspect"
                          style={{ backgroundColor: 'var(--bg-card)' }}
                          className="v-btn p-1 disabled:opacity-30"
                        >
                          <Crop className="h-3 w-3" />
                        </button>
                      )}
                      {density === 'comfort' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={(e) => {
                            e.stopPropagation();
                            duplicateItem(idx);
                          }}
                          title="Duplicate page"
                          style={{ backgroundColor: 'var(--bg-card)' }}
                          className="v-btn p-1 disabled:opacity-30"
                        >
                          <CopyPlus className="h-3 w-3" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={(e) => {
                          e.stopPropagation();
                          excludeSingle(it.uid);
                        }}
                        title="Exclude page from PDF"
                        style={{ backgroundColor: 'var(--bg-card)' }}
                        className="v-btn p-1 text-rose-500 disabled:opacity-30"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Thumb-Zone Mobile Sticky Bottom Action Bar */}
      {file && (
        <div
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)', boxShadow: 'var(--shadow-md)' }}
          className="md:hidden sticky bottom-2.5 z-30 vel-safe-bottom rounded-2xl border p-2.5 backdrop-blur-md"
        >
          {movingSourceItem ? (
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={movingIdx <= 0 || busy}
                  onClick={() => moveItemToIndex(movingIdx, movingIdx - 1)}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn flex h-8 w-8 items-center justify-center disabled:opacity-30"
                  aria-label="Move earlier"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={movingIdx === -1 || movingIdx >= items.length - 1 || busy}
                  onClick={() => moveItemToIndex(movingIdx, movingIdx + 1)}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn flex h-8 w-8 items-center justify-center disabled:opacity-30"
                  aria-label="Move later"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <span className="font-extrabold truncate text-[11px]">
                Tap target page to drop {movingSourceItem.isBlank ? 'Blank' : `P.${activePosMap.get(movingSourceItem.uid) ?? movingSourceItem.pageNum}`}
              </span>
              <button
                type="button"
                onClick={() => setMovingUid(null)}
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="v-btn shrink-0 px-3 py-1.5 font-extrabold"
              >
                Done
              </button>
            </div>
          ) : selectedUids.size > 0 ? (
            <div className="flex items-center justify-between gap-1.5 text-xs">
              <span className="font-black px-1 shrink-0">{selectedUids.size} sel</span>
              <div className="flex items-center gap-1.5 overflow-x-auto vel-rail-hide-scroll">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runExport('extracted')}
                  className="v-btn-accent shrink-0 inline-flex items-center gap-1 px-3 py-1.5 font-extrabold"
                >
                  <FileOutput className="h-3.5 w-3.5" /> Extract
                </button>
                <button
                  type="button"
                  disabled={busy || cropEligibleList.length === 0}
                  onClick={() => {
                    const target = cropEligibleList.find((it) => selectedUids.has(it.uid)) ?? cropEligibleList[0];
                    if (target) setCropTargetUid(target.uid);
                  }}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 font-bold"
                >
                  <Crop className="h-3.5 w-3.5" /> Crop
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => rotateTargetPages(90)}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 font-bold"
                >
                  <RotateCw className="h-3.5 w-3.5" /> +90°
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={excludeSelected}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 font-bold text-rose-500"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Exclude
                </button>
                <button
                  type="button"
                  onClick={clearSelection}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn shrink-0 px-2.5 py-1.5 font-bold"
                >
                  Clear
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 text-xs">
                <div className="font-black">{activeItems.length} pages ready</div>
                <div style={{ color: 'var(--text-muted)' }} className="truncate text-[10.5px]">
                  {mobileMode === 'crop'
                    ? 'Tap any page to crop & inspect'
                    : mobileMode === 'reorder'
                      ? 'Tap a page to pick up & reorder'
                      : mobileMode === 'rotate'
                        ? 'Tap any page to rotate +90°'
                        : mobileMode === 'delete'
                          ? 'Tap any page to remove/restore'
                          : 'Tap pages to select for batch action'}
                </div>
              </div>
              <PrimaryButton
                disabled={activeItems.length === 0 || busy}
                onClick={() => void runExport('organized')}
                icon={busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : undefined}
                className="shrink-0 py-2.5"
              >
                {busy ? `${progress.percent}%` : 'Save PDF'}
              </PrimaryButton>
            </div>
          )}
        </div>
      )}

      {/* Visual Crop & High-Res Preview Modal (Portal-mounted in viewport) */}
      {file && cropTargetItem && !cropTargetItem.isBlank && (
        <CropModal
          file={file}
          item={cropTargetItem}
          positionLabel={`Page ${activePosMap.get(cropTargetItem.uid) ?? '—'} (Orig P.${cropTargetItem.pageNum})`}
          fallbackThumb={thumbs[cropTargetItem.pageNum]}
          selectedCount={selectedUids.size}
          totalActiveCount={cropEligibleList.length}
          canPrev={cropEligibleIdx > 0}
          canNext={cropEligibleIdx !== -1 && cropEligibleIdx < cropEligibleList.length - 1}
          onStepPage={stepCropModalPage}
          onClose={() => setCropTargetUid(null)}
          onApply={handleApplyCrop}
        />
      )}

      {/* Resize / Normalize Page Size Modal (Portal-mounted in viewport) */}
      {resizeOpen && (
        <ResizeModal
          selectedCount={selectedUids.size}
          totalActiveCount={activeItems.length}
          onClose={() => setResizeOpen(false)}
          onApply={handleApplyResize}
        />
      )}
    </div>
  );
};

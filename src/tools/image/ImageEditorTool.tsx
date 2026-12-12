import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bold,
  Circle,
  Copy,
  Crop,
  Download,
  Eraser,
  Eye,
  FileImage,
  FlipHorizontal2,
  FlipVertical2,
  Frame,
  Highlighter,
  Italic,
  Layers,
  Loader2,
  Lock,
  Minus,
  MoveUpRight,
  Palette,
  PenTool,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Sliders,
  Sparkles,
  Square,
  Sticker,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Upload,
} from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { PrimaryButton } from '../../components/UiPrimitives';
import { useToast } from '../../context/ToastContext';
import { useReceiveHandoffFile, useToolHandoff } from '../../context/ToolHandoffContext';
import { canvasToBlob, downloadBlob, formatBytes, loadImageFromFile, loadImageFromUrl, stripExtension } from '../../utils/fileHelpers';
import {
  type ColorAdjustments,
  DEFAULT_ADJUSTMENTS,
  type EditorDocumentState,
  type EditorStickerLayer,
  type EditorStrokeItem,
  type EditorTextLayer,
  FILTER_PRESETS,
  type FilterPresetId,
  FULL_IMG_CROP,
  type FrameAspectTarget,
  type FrameBackdrop,
  type NormalizedBox,
  type StrokeKind,
  createInitialEditorState,
  renderFullEditorCanvas,
} from './imageEditorEngine';

type StudioTab = 'transform' | 'adjust' | 'filters' | 'draw' | 'text' | 'frame';
type CropDragMode = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e' | null;

const PALETTE_SWATCHES = ['#ffffff', '#0f172a', '#ef4444', '#f59e0b', '#10b981', '#2563eb', '#8b5cf6', '#ec4899'];
const QUICK_EMOJIS = ['⭐', '✅', '🔥', '❤️', '📌', '👉', '⚠️', '🔒', '🎉', '✨'];
const FONT_CHOICES = [
  { label: 'Modern Sans', value: '"Inter", "Segoe UI", Arial, sans-serif' },
  { label: 'Editorial Serif', value: 'Georgia, "Times New Roman", serif' },
  { label: 'Bold Impact', value: 'Impact, "Arial Black", sans-serif' },
  { label: 'Tech Mono', value: '"Consolas", "Courier New", monospace' },
];

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const SliderControl: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (val: number) => void;
  onCommit?: () => void;
  onReset?: () => void;
}> = ({ label, value, min, max, step = 1, suffix = '', onChange, onCommit, onReset }) => (
  <label className="block space-y-1 text-xs">
    <div className="flex items-center justify-between">
      <span className="font-bold">{label}</span>
      <button
        type="button"
        onClick={onReset}
        title="Double click or click to reset"
        className={`font-mono text-[10.5px] font-bold ${value !== 0 ? 'text-[var(--accent)] hover:underline' : 'opacity-65'}`}
      >
        {value > 0 && min < 0 ? `+${value}` : value}{suffix}
      </button>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      onPointerUp={onCommit}
      onKeyUp={onCommit}
      className="w-full"
    />
  </label>
);

export const ImageEditorTool: React.FC = () => {
  const { showToast } = useToast();
  const { handoffFile } = useToolHandoff();

  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceImg, setSourceImg] = useState<HTMLImageElement | null>(null);
  const [state, setState] = useState<EditorDocumentState | null>(null);
  const [undoStack, setUndoStack] = useState<EditorDocumentState[]>([]);
  const [redoStack, setRedoStack] = useState<EditorDocumentState[]>([]);

  const [activeTab, setActiveTab] = useState<StudioTab>('adjust');
  const [cropEditing, setCropEditing] = useState(false);
  const [draftCrop, setDraftCrop] = useState<NormalizedBox>(FULL_IMG_CROP);
  const [aspectLock, setAspectLock] = useState(true);

  // Split compare slider (0..100 or null when off)
  const [compareSplit, setCompareSplit] = useState<number | null>(null);
  const [holdOriginal, setHoldOriginal] = useState(false);
  const [origPreviewUrl, setOrigPreviewUrl] = useState<string>('');
  const [editedPreviewUrl, setEditedPreviewUrl] = useState<string>('');
  const [previewDims, setPreviewDims] = useState<[number, number]>([0, 0]);
  const [filterThumbs, setFilterThumbs] = useState<Record<FilterPresetId, string>>({} as Record<FilterPresetId, string>);

  // Draw controls
  const [brushKind, setBrushKind] = useState<StrokeKind>('pen');
  const [brushColor, setBrushColor] = useState('#ef4444');
  const [brushSize, setBrushSize] = useState(8);
  const [brushOpacity, setBrushOpacity] = useState(1);
  const [liveStroke, setLiveStroke] = useState<EditorStrokeItem | null>(null);

  // Selected overlay item
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const [selectedStickerId, setSelectedStickerId] = useState<string | null>(null);

  // Export options
  const [exportFmt, setExportFmt] = useState<'image/png' | 'image/jpeg' | 'image/webp'>('image/png');
  const [exportQuality, setExportQuality] = useState(92);
  const [exporting, setExporting] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const stickerImgMapRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const ownedStickerUrlsRef = useRef<Set<string>>(new Set());
  const watermarkInputRef = useRef<HTMLInputElement>(null);
  const snapshotBeforeSlideRef = useRef<EditorDocumentState | null>(null);
  const idSeq = useRef(0);

  useEffect(() => {
    const urls = ownedStickerUrlsRef.current;
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
    };
  }, []);

  const pointerCtxRef = useRef<
    | { type: 'crop'; mode: CropDragMode; startX: number; startY: number; startCrop: NormalizedBox }
    | { type: 'draw'; stroke: EditorStrokeItem }
    | { type: 'drag-text'; id: string; startX: number; startY: number; origX: number; origY: number }
    | { type: 'drag-sticker'; id: string; startX: number; startY: number; origX: number; origY: number }
    | null
  >(null);

  const loadPhoto = useCallback(async (f: File) => {
    try {
      const img = await loadImageFromFile(f);
      const init = createInitialEditorState(img.naturalWidth, img.naturalHeight);
      setSourceFile(f);
      setSourceImg(img);
      setState(init);
      setUndoStack([]);
      setRedoStack([]);
      setCropEditing(false);
      setDraftCrop(FULL_IMG_CROP);
      setSelectedTextId(null);
      setSelectedStickerId(null);
      setCompareSplit(null);

      const origCanvas = renderFullEditorCanvas(img, init, { maxPreviewEdge: 1050, skipCrop: true });
      setOrigPreviewUrl(origCanvas.toDataURL('image/jpeg', 0.9));

      // Generate small filter thumbnail previews once
      const thumbs = {} as Record<FilterPresetId, string>;
      for (const fp of FILTER_PRESETS) {
        const c = renderFullEditorCanvas(
          img,
          { ...init, filterPreset: fp.id, filterStrength: 100 },
          { maxPreviewEdge: 110, skipCrop: true }
        );
        thumbs[fp.id] = c.toDataURL('image/jpeg', 0.78);
      }
      setFilterThumbs(thumbs);
      showToast(`Loaded "${f.name}" (${img.naturalWidth}×${img.naturalHeight})`);
    } catch {
      showToast('Could not read image file');
    }
  }, [showToast]);

  useReceiveHandoffFile('image-editor', (f) => {
    void loadPhoto(f);
  });

  // Push discrete state change onto Undo history
  const updateState = (updater: (prev: EditorDocumentState) => EditorDocumentState, recordHistory = true) => {
    setState((prev) => {
      if (!prev) return prev;
      if (recordHistory) {
        setUndoStack((u) => [...u.slice(-24), prev]);
        setRedoStack([]);
      }
      return updater(prev);
    });
  };

  // Used during slider scrubbing; call commitSlideHistory on pointerUp
  const scrubState = (updater: (prev: EditorDocumentState) => EditorDocumentState) => {
    setState((prev) => {
      if (!prev) return prev;
      if (!snapshotBeforeSlideRef.current) {
        snapshotBeforeSlideRef.current = prev;
      }
      return updater(prev);
    });
  };

  const commitSlideHistory = () => {
    const snap = snapshotBeforeSlideRef.current;
    snapshotBeforeSlideRef.current = null;
    if (snap) {
      setUndoStack((u) => [...u.slice(-24), snap]);
      setRedoStack([]);
    }
  };

  const handleUndo = useCallback(() => {
    setUndoStack((u) => {
      if (u.length === 0 || !state) return u;
      const last = u[u.length - 1];
      setRedoStack((r) => [...r, state]);
      setState(last);
      return u.slice(0, -1);
    });
  }, [state]);

  const handleRedo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0 || !state) return r;
      const next = r[r.length - 1];
      setUndoStack((u) => [...u, state]);
      setState(next);
      return r.slice(0, -1);
    });
  }, [state]);

  // Keyboard Undo / Redo shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo, handleRedo]);

  // Re-render live preview image cleanly whenever state or liveStroke updates
  useEffect(() => {
    if (!sourceImg || !state) return;
    const renderDoc: EditorDocumentState = liveStroke
      ? { ...state, strokes: [...state.strokes, liveStroke] }
      : state;

    const canvas = renderFullEditorCanvas(sourceImg, renderDoc, {
      maxPreviewEdge: 1050,
      stickerImages: stickerImgMapRef.current,
      skipCrop: cropEditing,
    });

    // PNG preview keeps transparent rounded corners if cornerRadiusPct or transparent backdrop active
    const needsAlpha =
      renderDoc.cornerRadiusPct > 0 || renderDoc.frameBackdrop === 'transparent';
    setEditedPreviewUrl(canvas.toDataURL(needsAlpha ? 'image/png' : 'image/jpeg', 0.9));
    setPreviewDims([canvas.width, canvas.height]);
  }, [sourceImg, state, liveStroke, cropEditing]);

  // Recompute original preview when rot/crop matches so Before/After split aligns cleanly
  useEffect(() => {
    if (!sourceImg || !state) return;
    const baseState: EditorDocumentState = {
      ...createInitialEditorState(sourceImg.naturalWidth, sourceImg.naturalHeight),
      rotDeg: state.rotDeg,
      straightenDeg: state.straightenDeg,
      flipH: state.flipH,
      flipV: state.flipV,
      crop: state.crop,
      resizeW: state.resizeW,
      resizeH: state.resizeH,
      framePaddingPct: state.framePaddingPct,
      frameBackdrop: state.frameBackdrop,
      frameAspect: state.frameAspect,
    };
    const origC = renderFullEditorCanvas(sourceImg, baseState, {
      maxPreviewEdge: 1050,
      skipCrop: cropEditing,
    });
    setOrigPreviewUrl(origC.toDataURL('image/jpeg', 0.88));
  }, [
    sourceImg,
    state?.rotDeg,
    state?.straightenDeg,
    state?.flipH,
    state?.flipV,
    state?.crop,
    state?.resizeW,
    state?.resizeH,
    state?.framePaddingPct,
    state?.frameBackdrop,
    state?.frameAspect,
    cropEditing,
  ]);

  // Helper: normalized pointer coords on stage
  const getNormPos = (clientX: number, clientY: number) => {
    const r = stageRef.current!.getBoundingClientRect();
    return {
      x: clamp((clientX - r.left) / Math.max(1, r.width), 0, 1),
      y: clamp((clientY - r.top) / Math.max(1, r.height), 0, 1),
    };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!stageRef.current || !state) return;
    if (cropEditing) return;

    if (activeTab === 'draw') {
      e.preventDefault();
      stageRef.current.setPointerCapture(e.pointerId);
      const pt = getNormPos(e.clientX, e.clientY);
      const stroke: EditorStrokeItem = {
        id: `stk-${++idSeq.current}`,
        kind: brushKind,
        color: brushColor,
        sizeNorm: brushSize / 1000,
        opacity: brushOpacity,
        points: [pt],
      };
      pointerCtxRef.current = { type: 'draw', stroke };
      setLiveStroke(stroke);
    } else if (activeTab === 'text') {
      setSelectedTextId(null);
      setSelectedStickerId(null);
    }
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const ctx = pointerCtxRef.current;
      const stage = stageRef.current;
      if (!ctx || !stage) return;
      const r = stage.getBoundingClientRect();
      const nx = clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1);
      const ny = clamp((e.clientY - r.top) / Math.max(1, r.height), 0, 1);

      if (ctx.type === 'crop') {
        const dx = (e.clientX - ctx.startX) / Math.max(1, r.width);
        const dy = (e.clientY - ctx.startY) / Math.max(1, r.height);
        const sc = ctx.startCrop;
        let { left, top, right, bottom } = sc;
        const minSpan = 0.08;
        if (ctx.mode === 'move') {
          const w = sc.right - sc.left;
          const h = sc.bottom - sc.top;
          left = clamp(sc.left + dx, 0, 1 - w);
          top = clamp(sc.top + dy, 0, 1 - h);
          right = left + w;
          bottom = top + h;
        } else if (ctx.mode) {
          if (ctx.mode.includes('w')) left = clamp(sc.left + dx, 0, sc.right - minSpan);
          if (ctx.mode.includes('e')) right = clamp(sc.right + dx, sc.left + minSpan, 1);
          if (ctx.mode.includes('n')) top = clamp(sc.top + dy, 0, sc.bottom - minSpan);
          if (ctx.mode.includes('s')) bottom = clamp(sc.bottom + dy, sc.top + minSpan, 1);
        }
        setDraftCrop({ left, top, right, bottom });
      } else if (ctx.type === 'draw') {
        const isFreehand = ctx.stroke.kind === 'pen' || ctx.stroke.kind === 'highlighter';
        const nextPoints = isFreehand ? [...ctx.stroke.points, { x: nx, y: ny }] : [ctx.stroke.points[0], { x: nx, y: ny }];
        ctx.stroke = { ...ctx.stroke, points: nextPoints };
        setLiveStroke(ctx.stroke);
      } else if (ctx.type === 'drag-text') {
        const dx = (e.clientX - ctx.startX) / Math.max(1, r.width);
        const dy = (e.clientY - ctx.startY) / Math.max(1, r.height);
        setState((prev) =>
          prev
            ? {
                ...prev,
                texts: prev.texts.map((t) =>
                  t.id === ctx.id ? { ...t, x: clamp(ctx.origX + dx, 0.02, 0.98), y: clamp(ctx.origY + dy, 0.02, 0.98) } : t
                ),
              }
            : prev
        );
      } else if (ctx.type === 'drag-sticker') {
        const dx = (e.clientX - ctx.startX) / Math.max(1, r.width);
        const dy = (e.clientY - ctx.startY) / Math.max(1, r.height);
        setState((prev) =>
          prev
            ? {
                ...prev,
                stickers: prev.stickers.map((st) =>
                  st.id === ctx.id ? { ...st, x: clamp(ctx.origX + dx, 0.02, 0.98), y: clamp(ctx.origY + dy, 0.02, 0.98) } : st
                ),
              }
            : prev
        );
      }
    };

    const onUp = () => {
      const ctx = pointerCtxRef.current;
      pointerCtxRef.current = null;
      if (!ctx) return;
      if (ctx.type === 'draw') {
        const finalStroke = ctx.stroke;
        setLiveStroke(null);
        if (finalStroke.points.length >= 2 || finalStroke.kind === 'pen' || finalStroke.kind === 'highlighter') {
          updateState((prev) => ({ ...prev, strokes: [...prev.strokes, finalStroke] }));
        }
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  });

  // Transform helpers
  const rotatedNaturalDims = useMemo(() => {
    if (!sourceImg || !state) return [800, 600] as const;
    const swap = (state.rotDeg % 180 + 180) % 180 !== 0;
    const rw = swap ? sourceImg.naturalHeight : sourceImg.naturalWidth;
    const rh = swap ? sourceImg.naturalWidth : sourceImg.naturalHeight;
    return [rw, rh] as const;
  }, [sourceImg, state?.rotDeg]);

  const applyCropFromDraft = () => {
    if (!state) return;
    const [rw, rh] = rotatedNaturalDims;
    const newW = Math.max(20, Math.round(rw * (draftCrop.right - draftCrop.left)));
    const newH = Math.max(20, Math.round(rh * (draftCrop.bottom - draftCrop.top)));
    updateState((prev) => ({
      ...prev,
      crop: { ...draftCrop },
      resizeW: newW,
      resizeH: newH,
    }));
    setCropEditing(false);
    showToast(`Cropped to ${newW}×${newH} px`);
  };

  const snapCropRatio = (aw: number, ah: number) => {
    const [rw, rh] = rotatedNaturalDims;
    const imgRatio = rw / Math.max(1, rh);
    const target = aw / ah;
    let sw = 1, sh = 1;
    if (imgRatio > target) sw = target / imgRatio;
    else sh = imgRatio / target;
    setDraftCrop({ left: (1 - sw) / 2, top: (1 - sh) / 2, right: (1 + sw) / 2, bottom: (1 + sh) / 2 });
  };

  const rotatePhoto = (delta: number) => {
    if (!state) return;
    updateState((prev) => ({
      ...prev,
      rotDeg: (prev.rotDeg + delta + 360) % 360,
      crop: FULL_IMG_CROP,
      resizeW: prev.resizeH,
      resizeH: prev.resizeW,
    }));
    setDraftCrop(FULL_IMG_CROP);
  };

  const setAdjustment = <K extends keyof ColorAdjustments>(key: K, val: number) => {
    scrubState((prev) => ({
      ...prev,
      adjustments: { ...prev.adjustments, [key]: val },
    }));
  };

  const resetAdjustment = <K extends keyof ColorAdjustments>(key: K) => {
    updateState((prev) => ({
      ...prev,
      adjustments: { ...prev.adjustments, [key]: 0 },
    }));
  };

  const applyAutoEnhance = () => {
    updateState((prev) => ({
      ...prev,
      adjustments: {
        ...prev.adjustments,
        exposure: 6,
        contrast: 16,
        highlights: -10,
        shadows: 14,
        vibrance: 18,
        sharpen: 15,
      },
    }));
    showToast('Applied Auto Enhance');
  };

  // Text & sticker actions
  const addTextLayer = () => {
    const newT: EditorTextLayer = {
      id: `txt-${++idSeq.current}`,
      text: 'Your Text Here',
      x: 0.5,
      y: 0.5,
      fontSizeNorm: 0.07,
      fontFamily: FONT_CHOICES[0].value,
      color: '#ffffff',
      bgColor: '#0f172a',
      bold: true,
      italic: false,
      rotation: 0,
      opacity: 1,
      shadow: true,
    };
    updateState((prev) => ({ ...prev, texts: [...prev.texts, newT] }));
    setSelectedTextId(newT.id);
    setSelectedStickerId(null);
  };

  const addEmojiSticker = (emoji: string) => {
    const newS: EditorStickerLayer = {
      id: `st-${++idSeq.current}`,
      kind: 'emoji',
      content: emoji,
      x: 0.5,
      y: 0.5,
      sizeNorm: 0.14,
      rotation: 0,
      opacity: 1,
    };
    updateState((prev) => ({ ...prev, stickers: [...prev.stickers, newS] }));
    setSelectedStickerId(newS.id);
    setSelectedTextId(null);
  };

  const addLogoOverlay = async (files: File[]) => {
    const f = files[0];
    if (!f || !f.type.startsWith('image/')) return;
    const url = URL.createObjectURL(f);
    ownedStickerUrlsRef.current.add(url);
    const im = await loadImageFromUrl(url);
    const id = `st-${++idSeq.current}`;
    stickerImgMapRef.current.set(id, im);
    const newS: EditorStickerLayer = {
      id,
      kind: 'image',
      content: url,
      x: 0.82,
      y: 0.84,
      sizeNorm: 0.22,
      rotation: 0,
      opacity: 0.9,
      aspect: im.naturalWidth / Math.max(1, im.naturalHeight),
    };
    updateState((prev) => ({ ...prev, stickers: [...prev.stickers, newS] }));
    setSelectedStickerId(newS.id);
    setSelectedTextId(null);
  };

  // Final full-resolution Export / Copy / Handoff
  const buildOutputBlob = async (forcedMime?: 'image/png' | 'image/jpeg' | 'image/webp'): Promise<Blob | null> => {
    if (!sourceImg || !state) return null;
    const mime = forcedMime ?? exportFmt;
    const finalCanvas = renderFullEditorCanvas(sourceImg, state, {
      stickerImages: stickerImgMapRef.current,
    });
    if (mime === 'image/jpeg' && (state.cornerRadiusPct > 0 || state.frameBackdrop === 'transparent')) {
      const solid = document.createElement('canvas');
      solid.width = finalCanvas.width;
      solid.height = finalCanvas.height;
      const ctx = solid.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, solid.width, solid.height);
      ctx.drawImage(finalCanvas, 0, 0);
      return canvasToBlob(solid, mime, exportQuality / 100);
    }
    return canvasToBlob(finalCanvas, mime, exportQuality / 100);
  };

  const handleDownload = async () => {
    if (!sourceFile || exporting) return;
    setExporting(true);
    try {
      const blob = await buildOutputBlob();
      if (!blob) return;
      const ext = exportFmt === 'image/png' ? 'png' : exportFmt === 'image/webp' ? 'webp' : 'jpg';
      const outName = `${stripExtension(sourceFile.name)}-edited.${ext}`;
      downloadBlob(blob, outName);
      showToast(`Exported ${outName} (${formatBytes(blob.size)})`);
    } finally {
      setExporting(false);
    }
  };

  const handleCopyClipboard = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const blob = await buildOutputBlob('image/png');
      if (!blob) return;
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast('Copied edited PNG to clipboard');
    } catch {
      showToast('Clipboard copy blocked by browser — use Download instead');
    } finally {
      setExporting(false);
    }
  };

  const handleSendToImagesPdf = async () => {
    if (!sourceFile || exporting) return;
    setExporting(true);
    try {
      const blob = await buildOutputBlob('image/jpeg');
      if (!blob) return;
      const outFile = new File([blob], `${stripExtension(sourceFile.name)}-edited.jpg`, { type: 'image/jpeg' });
      handoffFile(outFile, 'images-to-pdf');
    } finally {
      setExporting(false);
    }
  };

  const selectedText = state?.texts.find((t) => t.id === selectedTextId) ?? null;
  const selectedSticker = state?.stickers.find((s) => s.id === selectedStickerId) ?? null;

  return (
    <div className="space-y-4">
      <input
        ref={watermarkInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const fs = Array.from(e.target.files ?? []);
          if (fs.length) void addLogoOverlay(fs);
          e.target.value = '';
        }}
      />

      <div className={sourceFile ? 'hidden sm:block' : ''}>
        <Dropzone
          accept="image/*"
          compact={Boolean(sourceFile)}
          onFiles={(fs) => {
            if (fs[0]) void loadPhoto(fs[0]);
          }}
          title={
            sourceFile
              ? 'Drop another photo to open inside Image Editor Studio'
              : 'Drop any JPG, PNG, WebP, or screenshot to edit with full studio tools'
          }
          subtitle="Crop, straighten, resize • Exposure/Highlights/Shadows/HSL • 14 Filters • Draw, Arrows & Privacy Blur • Text, Logos & Frames"
        />
      </div>

      {sourceFile && state && (
        <>
          {/* Studio Command Bar */}
          <div className="v-card p-2.5 sm:p-3 sm:px-4 flex flex-col lg:flex-row lg:flex-wrap lg:items-center lg:justify-between gap-2 sm:gap-3 text-xs">
            <div className="vel-rail-hide-scroll flex items-center gap-1.5 sm:gap-2 overflow-x-auto flex-nowrap sm:flex-wrap py-0.5">
              <span className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-muted)] px-2.5 py-1 font-extrabold max-w-[175px] sm:max-w-none">
                <FileImage className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                <span className="truncate">{sourceFile.name}</span>
              </span>

              <button
                type="button"
                disabled={undoStack.length === 0}
                onClick={handleUndo}
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="v-btn shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 font-bold disabled:opacity-35"
                title="Undo (Ctrl+Z)"
              >
                <Undo2 className="h-3.5 w-3.5" /> Undo
              </button>
              <button
                type="button"
                disabled={redoStack.length === 0}
                onClick={handleRedo}
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="v-btn shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 font-bold disabled:opacity-35"
                title="Redo (Ctrl+Y)"
              >
                <Redo2 className="h-3.5 w-3.5" /> Redo
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!sourceImg) return;
                  updateState(() => createInitialEditorState(sourceImg.naturalWidth, sourceImg.naturalHeight));
                  setCropEditing(false);
                  showToast('Reset image to original');
                }}
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="v-btn shrink-0 px-2.5 py-1.5 font-bold text-rose-500"
              >
                Reset
              </button>

              <span className="hidden sm:inline mx-0.5 opacity-30">|</span>

              <button
                type="button"
                onPointerDown={() => setHoldOriginal(true)}
                onPointerUp={() => setHoldOriginal(false)}
                onPointerLeave={() => setHoldOriginal(false)}
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="v-btn shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 font-bold select-none"
                title="Hold to view original image"
              >
                <Eye className="h-3.5 w-3.5" /> Hold
              </button>
              <button
                type="button"
                onClick={() => setCompareSplit((v) => (v === null ? 50 : null))}
                style={{
                  backgroundColor: compareSplit !== null ? 'var(--accent)' : 'var(--bg-muted)',
                  color: compareSplit !== null ? 'var(--accent-fg)' : 'var(--text-main)',
                }}
                className="v-btn shrink-0 px-2.5 py-1.5 font-bold"
              >
                {compareSplit !== null ? 'Exit Split' : 'Split'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={exportFmt}
                onChange={(e) => setExportFmt(e.target.value as typeof exportFmt)}
                className="rounded-lg px-2 py-1.5 font-bold"
              >
                <option value="image/png">PNG</option>
                <option value="image/jpeg">JPG</option>
                <option value="image/webp">WebP</option>
              </select>
              {exportFmt !== 'image/png' && (
                <label className="flex items-center gap-1 font-mono font-bold">
                  {exportQuality}%
                  <input
                    type="range"
                    min={50}
                    max={100}
                    value={exportQuality}
                    onChange={(e) => setExportQuality(Number(e.target.value))}
                    className="w-16"
                  />
                </label>
              )}
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleCopyClipboard()}
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="v-btn inline-flex items-center gap-1 px-2.5 py-1.5 font-bold"
                title="Copy edited image to clipboard"
              >
                <Copy className="h-3.5 w-3.5" /> Copy
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleSendToImagesPdf()}
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="v-btn inline-flex items-center gap-1 px-2.5 py-1.5 font-bold"
                title="Send directly to Images to PDF"
              >
                To PDF <ArrowRight className="h-3 w-3" />
              </button>
              <PrimaryButton
                disabled={exporting}
                onClick={() => void handleDownload()}
                icon={exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                className="w-full sm:w-auto"
              >
                Export Image
              </PrimaryButton>
            </div>
          </div>

          {/* Main Workspace: Interactive Canvas + Multi-Tab Studio Panel */}
          <div className="grid gap-3.5 sm:gap-4 lg:grid-cols-[1fr_340px]">
            {/* Left Canvas Stage */}
            <div className="v-card flex flex-col justify-between p-2.5 sm:p-4 space-y-2.5">
              <div
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="relative flex min-h-[250px] sm:min-h-[420px] items-center justify-center rounded-xl border border-[var(--border-app)] p-5 sm:p-4 overflow-hidden"
              >
                {editedPreviewUrl && (
                  <div
                    ref={stageRef}
                    onPointerDown={handleStagePointerDown}
                    className={`relative inline-block select-none rounded shadow-xl touch-none ${
                      cropEditing ? '' : 'overflow-hidden'
                    } ${
                      activeTab === 'draw' && !cropEditing ? 'cursor-crosshair' : ''
                    }`}
                  >
                    <img
                      src={holdOriginal ? origPreviewUrl : editedPreviewUrl}
                      alt="Edited photo preview"
                      draggable={false}
                      className="block max-h-[44dvh] sm:max-h-[600px] w-auto max-w-[78vw] sm:max-w-full rounded pointer-events-none"
                    />

                    {/* Split Before / After Original Overlay */}
                    {compareSplit !== null && !holdOriginal && !cropEditing && (
                      <>
                        <div
                          style={{ clipPath: `inset(0 ${100 - compareSplit}% 0 0)` }}
                          className="pointer-events-none absolute inset-0"
                        >
                          <img
                            src={origPreviewUrl}
                            alt="Original comparison"
                            className="h-full w-full object-fill"
                          />
                        </div>
                        <div
                          style={{ left: `${compareSplit}%` }}
                          className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_8px_rgba(0,0,0,0.8)] z-30"
                        >
                          <span className="absolute top-2 -left-12 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[9px] font-black text-white">
                            BEFORE
                          </span>
                          <span className="absolute top-2 left-2 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[9px] font-black text-white">
                            AFTER
                          </span>
                        </div>
                      </>
                    )}

                    {/* Draggable Text Layer Handles (Active when in Text tab & not cropping) */}
                    {!cropEditing && activeTab === 'text' && state.texts.map((t) => (
                      <div
                        key={t.id}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setSelectedTextId(t.id);
                          setSelectedStickerId(null);
                          pointerCtxRef.current = {
                            type: 'drag-text',
                            id: t.id,
                            startX: e.clientX,
                            startY: e.clientY,
                            origX: t.x,
                            origY: t.y,
                          };
                        }}
                        style={{
                          left: `${t.x * 100}%`,
                          top: `${t.y * 100}%`,
                          transform: 'translate(-50%, -50%)',
                        }}
                        className={`absolute cursor-move rounded border-2 px-2 py-1 text-[10px] font-black transition-opacity ${
                          selectedTextId === t.id
                            ? 'border-amber-400 bg-amber-400/20 text-white shadow'
                            : 'border-white/60 bg-black/25 text-white/90 hover:border-amber-300'
                        }`}
                      >
                        Drag Text
                      </div>
                    ))}

                    {/* Draggable Sticker / Watermark Handles */}
                    {!cropEditing && activeTab === 'text' && state.stickers.map((st) => (
                      <div
                        key={st.id}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setSelectedStickerId(st.id);
                          setSelectedTextId(null);
                          pointerCtxRef.current = {
                            type: 'drag-sticker',
                            id: st.id,
                            startX: e.clientX,
                            startY: e.clientY,
                            origX: st.x,
                            origY: st.y,
                          };
                        }}
                        style={{
                          left: `${st.x * 100}%`,
                          top: `${st.y * 100}%`,
                          transform: 'translate(-50%, -50%)',
                        }}
                        className={`absolute cursor-move rounded border-2 px-1.5 py-0.5 text-[10px] font-black ${
                          selectedStickerId === st.id
                            ? 'border-amber-400 bg-amber-400/25 text-white'
                            : 'border-white/60 bg-black/25 text-white/85'
                        }`}
                      >
                        Drag {st.kind === 'emoji' ? st.content : 'Logo'}
                      </div>
                    ))}

                    {/* Interactive Crop Box */}
                    {cropEditing && (
                      <>
                        <div className="pointer-events-none absolute inset-0 overflow-hidden rounded">
                          <div
                            style={{
                              left: `${draftCrop.left * 100}%`,
                              top: `${draftCrop.top * 100}%`,
                              width: `${(draftCrop.right - draftCrop.left) * 100}%`,
                              height: `${(draftCrop.bottom - draftCrop.top) * 100}%`,
                              boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.56)',
                            }}
                            className="absolute"
                          />
                        </div>
                        <div
                          onPointerDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            pointerCtxRef.current = {
                              type: 'crop',
                              mode: 'move',
                              startX: e.clientX,
                              startY: e.clientY,
                              startCrop: { ...draftCrop },
                            };
                          }}
                          style={{
                            left: `${draftCrop.left * 100}%`,
                            top: `${draftCrop.top * 100}%`,
                            width: `${(draftCrop.right - draftCrop.left) * 100}%`,
                            height: `${(draftCrop.bottom - draftCrop.top) * 100}%`,
                          }}
                          className="absolute cursor-move border-2 border-amber-400 z-20 touch-none"
                        >
                          <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-35">
                            {Array.from({ length: 9 }).map((_, idx) => (
                              <div key={idx} className="border border-white/55" />
                            ))}
                          </div>
                          {(
                            [
                              ['nw', '-top-4 -left-4 cursor-nwse-resize'],
                              ['ne', '-top-4 -right-4 cursor-nesw-resize'],
                              ['sw', '-bottom-4 -left-4 cursor-nesw-resize'],
                              ['se', '-bottom-4 -right-4 cursor-nwse-resize'],
                              ['n', '-top-4 left-1/2 -translate-x-1/2 cursor-ns-resize'],
                              ['s', '-bottom-4 left-1/2 -translate-x-1/2 cursor-ns-resize'],
                              ['w', 'top-1/2 -left-4 -translate-y-1/2 cursor-ew-resize'],
                              ['e', 'top-1/2 -right-4 -translate-y-1/2 cursor-ew-resize'],
                            ] as [CropDragMode, string][]
                          ).map(([mode, cls]) => (
                            <div
                              key={mode}
                              onPointerDown={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                pointerCtxRef.current = {
                                  type: 'crop',
                                  mode,
                                  startX: e.clientX,
                                  startY: e.clientY,
                                  startCrop: { ...draftCrop },
                                };
                              }}
                              className={`absolute flex h-8 w-8 items-center justify-center touch-none ${cls}`}
                            >
                              <span className="h-4 w-4 sm:h-3.5 sm:w-3.5 rounded-full border-2 border-slate-900 bg-amber-400 shadow-md" />
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                <span style={{ color: 'var(--text-muted)' }}>
                  Preview: {previewDims[0]}×{previewDims[1]} px • Export Size: {state.resizeW}×{state.resizeH} px
                </span>
                {compareSplit !== null && (
                  <label className="flex items-center gap-2 font-sans font-bold">
                    Before / After Split:
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={compareSplit}
                      onChange={(e) => setCompareSplit(Number(e.target.value))}
                      className="w-32"
                    />
                  </label>
                )}
              </div>
            </div>

            {/* Right Sidebar Tool Inspector */}
            <div className="v-card flex flex-col overflow-hidden">
              {/* Tool Category Icon Strip */}
              <div className="grid grid-cols-6 border-b border-[var(--border-app)] bg-[var(--bg-muted)]/60 p-1 text-[10px] font-extrabold">
                {(
                  [
                    { id: 'transform' as StudioTab, icon: Crop, label: 'Crop' },
                    { id: 'adjust' as StudioTab, icon: Sliders, label: 'Adjust' },
                    { id: 'filters' as StudioTab, icon: Palette, label: 'Filters' },
                    { id: 'draw' as StudioTab, icon: PenTool, label: 'Draw' },
                    { id: 'text' as StudioTab, icon: Type, label: 'Text' },
                    { id: 'frame' as StudioTab, icon: Frame, label: 'Frame' },
                  ]
                ).map((t) => {
                  const Icon = t.icon;
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActiveTab(t.id)}
                      className={`flex flex-col items-center gap-0.5 rounded-lg py-1.5 transition-colors ${
                        active ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm' : 'opacity-75 hover:opacity-100'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Tab Content Body */}
              <div className="lg:max-h-[610px] lg:overflow-y-auto p-3.5 space-y-4 text-xs">
                {/* TAB 1: TRANSFORM, CROP, ROTATE, RESIZE */}
                {activeTab === 'transform' && (
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <div className="font-black">Rotate & Flip</div>
                      <div className="grid grid-cols-4 gap-1.5">
                        <button type="button" onClick={() => rotatePhoto(-90)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn py-1.5 font-bold flex items-center justify-center gap-1"><RotateCcw className="h-3.5 w-3.5" /> -90°</button>
                        <button type="button" onClick={() => rotatePhoto(90)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn py-1.5 font-bold flex items-center justify-center gap-1"><RotateCw className="h-3.5 w-3.5" /> +90°</button>
                        <button type="button" onClick={() => updateState((p) => ({ ...p, flipH: !p.flipH }))} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn py-1.5 font-bold flex items-center justify-center"><FlipHorizontal2 className="h-3.5 w-3.5" /></button>
                        <button type="button" onClick={() => updateState((p) => ({ ...p, flipV: !p.flipV }))} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn py-1.5 font-bold flex items-center justify-center"><FlipVertical2 className="h-3.5 w-3.5" /></button>
                      </div>
                      <SliderControl
                        label="Straighten Tilt"
                        value={state.straightenDeg}
                        min={-45}
                        max={45}
                        step={0.5}
                        suffix="°"
                        onChange={(v) => scrubState((p) => ({ ...p, straightenDeg: v }))}
                        onCommit={commitSlideHistory}
                        onReset={() => updateState((p) => ({ ...p, straightenDeg: 0 }))}
                      />
                    </div>

                    <div className="space-y-2 border-t border-[var(--border-app)] pt-3">
                      <div className="flex items-center justify-between">
                        <span className="font-black">Interactive Crop</span>
                        {!cropEditing ? (
                          <button
                            type="button"
                            onClick={() => {
                              setDraftCrop({ ...state.crop });
                              setCropEditing(true);
                            }}
                            className="v-btn-accent px-2.5 py-1 text-[11px] font-extrabold"
                          >
                            Start Crop Box
                          </button>
                        ) : (
                          <div className="flex gap-1">
                            <button type="button" onClick={() => setCropEditing(false)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2 py-1 text-[11px]">Cancel</button>
                            <button type="button" onClick={applyCropFromDraft} className="v-btn-accent px-2.5 py-1 text-[11px]">Apply</button>
                          </div>
                        )}
                      </div>

                      {cropEditing && (
                        <div className="grid grid-cols-3 gap-1.5">
                          <button type="button" onClick={() => setDraftCrop(FULL_IMG_CROP)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn py-1 font-bold">Full</button>
                          <button type="button" onClick={() => snapCropRatio(1, 1)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn py-1 font-bold">1:1</button>
                          <button type="button" onClick={() => snapCropRatio(4, 5)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn py-1 font-bold">4:5</button>
                          <button type="button" onClick={() => snapCropRatio(16, 9)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn py-1 font-bold">16:9</button>
                          <button type="button" onClick={() => snapCropRatio(4, 3)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn py-1 font-bold">4:3</button>
                          <button type="button" onClick={() => snapCropRatio(9, 16)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn py-1 font-bold">9:16</button>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2 border-t border-[var(--border-app)] pt-3">
                      <SliderControl
                        label="Rounded Corners"
                        value={state.cornerRadiusPct}
                        min={0}
                        max={50}
                        suffix="%"
                        onChange={(v) => scrubState((p) => ({ ...p, cornerRadiusPct: v }))}
                        onCommit={commitSlideHistory}
                        onReset={() => updateState((p) => ({ ...p, cornerRadiusPct: 0 }))}
                      />
                    </div>

                    <div className="space-y-2 border-t border-[var(--border-app)] pt-3">
                      <div className="flex items-center justify-between">
                        <span className="font-black">Resize Output (px)</span>
                        <button
                          type="button"
                          onClick={() => setAspectLock((v) => !v)}
                          style={{ backgroundColor: 'var(--bg-muted)' }}
                          className="v-btn inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-bold"
                        >
                          {aspectLock ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                          {aspectLock ? 'Locked' : 'Free'}
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-0.5 font-bold">
                          <span style={{ color: 'var(--text-muted)' }} className="text-[10px]">Width</span>
                          <input
                            type="number"
                            min={16}
                            max={8000}
                            value={state.resizeW}
                            onChange={(e) => {
                              const w = Math.max(16, Number(e.target.value) || 16);
                              updateState((p) => ({
                                ...p,
                                resizeW: w,
                                resizeH: aspectLock ? Math.max(16, Math.round((w * p.resizeH) / Math.max(1, p.resizeW))) : p.resizeH,
                              }));
                            }}
                            className="w-full rounded-lg px-2 py-1.5 font-mono text-xs"
                          />
                        </label>
                        <label className="space-y-0.5 font-bold">
                          <span style={{ color: 'var(--text-muted)' }} className="text-[10px]">Height</span>
                          <input
                            type="number"
                            min={16}
                            max={8000}
                            value={state.resizeH}
                            onChange={(e) => {
                              const h = Math.max(16, Number(e.target.value) || 16);
                              updateState((p) => ({
                                ...p,
                                resizeH: h,
                                resizeW: aspectLock ? Math.max(16, Math.round((h * p.resizeW) / Math.max(1, p.resizeH))) : p.resizeW,
                              }));
                            }}
                            className="w-full rounded-lg px-2 py-1.5 font-mono text-xs"
                          />
                        </label>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { label: '50%', mul: 0.5 },
                          { label: '75%', mul: 0.75 },
                          { label: 'Native', mul: 1 },
                        ].map((sc) => (
                          <button
                            key={sc.label}
                            type="button"
                            onClick={() => {
                              const [rw, rh] = rotatedNaturalDims;
                              const cw = Math.round(rw * (state.crop.right - state.crop.left));
                              const ch = Math.round(rh * (state.crop.bottom - state.crop.top));
                              updateState((p) => ({
                                ...p,
                                resizeW: Math.max(16, Math.round(cw * sc.mul)),
                                resizeH: Math.max(16, Math.round(ch * sc.mul)),
                              }));
                            }}
                            style={{ backgroundColor: 'var(--bg-muted)' }}
                            className="v-btn px-2 py-1 text-[10.5px] font-bold"
                          >
                            {sc.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 2: PRO LIGHT, COLOR & DETAIL SLIDERS */}
                {activeTab === 'adjust' && (
                  <div className="space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={applyAutoEnhance}
                        className="v-btn-accent flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-extrabold"
                      >
                        <Sparkles className="h-3.5 w-3.5" /> Auto Enhance
                      </button>
                      <button
                        type="button"
                        onClick={() => updateState((p) => ({ ...p, adjustments: { ...DEFAULT_ADJUSTMENTS } }))}
                        style={{ backgroundColor: 'var(--bg-muted)' }}
                        className="v-btn px-2.5 py-1.5 font-bold"
                      >
                        Reset
                      </button>
                    </div>

                    <div className="space-y-2.5 border-t border-[var(--border-app)] pt-2.5">
                      <div style={{ color: 'var(--text-muted)' }} className="text-[10.5px] font-black uppercase">Light</div>
                      <SliderControl label="Exposure" value={state.adjustments.exposure} min={-100} max={100} onChange={(v) => setAdjustment('exposure', v)} onCommit={commitSlideHistory} onReset={() => resetAdjustment('exposure')} />
                      <SliderControl label="Brightness" value={state.adjustments.brightness} min={-100} max={100} onChange={(v) => setAdjustment('brightness', v)} onCommit={commitSlideHistory} onReset={() => resetAdjustment('brightness')} />
                      <SliderControl label="Contrast" value={state.adjustments.contrast} min={-100} max={100} onChange={(v) => setAdjustment('contrast', v)} onCommit={commitSlideHistory} onReset={() => resetAdjustment('contrast')} />
                      <SliderControl label="Highlights" value={state.adjustments.highlights} min={-100} max={100} onChange={(v) => setAdjustment('highlights', v)} onCommit={commitSlideHistory} onReset={() => resetAdjustment('highlights')} />
                      <SliderControl label="Shadows" value={state.adjustments.shadows} min={-100} max={100} onChange={(v) => setAdjustment('shadows', v)} onCommit={commitSlideHistory} onReset={() => resetAdjustment('shadows')} />
                    </div>

                    <div className="space-y-2.5 border-t border-[var(--border-app)] pt-2.5">
                      <div style={{ color: 'var(--text-muted)' }} className="text-[10.5px] font-black uppercase">Color</div>
                      <SliderControl label="Saturation" value={state.adjustments.saturation} min={-100} max={100} onChange={(v) => setAdjustment('saturation', v)} onCommit={commitSlideHistory} onReset={() => resetAdjustment('saturation')} />
                      <SliderControl label="Vibrance" value={state.adjustments.vibrance} min={-100} max={100} onChange={(v) => setAdjustment('vibrance', v)} onCommit={commitSlideHistory} onReset={() => resetAdjustment('vibrance')} />
                      <SliderControl label="Temperature (Warm)" value={state.adjustments.temperature} min={-100} max={100} onChange={(v) => setAdjustment('temperature', v)} onCommit={commitSlideHistory} onReset={() => resetAdjustment('temperature')} />
                      <SliderControl label="Tint (Green / Magenta)" value={state.adjustments.tint} min={-100} max={100} onChange={(v) => setAdjustment('tint', v)} onCommit={commitSlideHistory} onReset={() => resetAdjustment('tint')} />
                      <SliderControl label="Hue Rotate" value={state.adjustments.hue} min={-180} max={180} suffix="°" onChange={(v) => setAdjustment('hue', v)} onCommit={commitSlideHistory} onReset={() => resetAdjustment('hue')} />
                    </div>

                    <div className="space-y-2.5 border-t border-[var(--border-app)] pt-2.5">
                      <div style={{ color: 'var(--text-muted)' }} className="text-[10.5px] font-black uppercase">Detail & Effects</div>
                      <SliderControl label="Sharpen" value={state.adjustments.sharpen} min={0} max={100} onChange={(v) => setAdjustment('sharpen', v)} onCommit={commitSlideHistory} onReset={() => resetAdjustment('sharpen')} />
                      <SliderControl label="Soft Blur" value={state.adjustments.blur} min={0} max={20} onChange={(v) => setAdjustment('blur', v)} onCommit={commitSlideHistory} onReset={() => resetAdjustment('blur')} />
                      <SliderControl label="Vignette" value={state.adjustments.vignette} min={-100} max={100} onChange={(v) => setAdjustment('vignette', v)} onCommit={commitSlideHistory} onReset={() => resetAdjustment('vignette')} />
                      <SliderControl label="Matte Fade" value={state.adjustments.fade} min={0} max={80} onChange={(v) => setAdjustment('fade', v)} onCommit={commitSlideHistory} onReset={() => resetAdjustment('fade')} />
                      <SliderControl label="Film Grain" value={state.adjustments.grain} min={0} max={60} onChange={(v) => setAdjustment('grain', v)} onCommit={commitSlideHistory} onReset={() => resetAdjustment('grain')} />
                    </div>
                  </div>
                )}

                {/* TAB 3: LIVE FILTER THUMBNAIL PRESETS */}
                {activeTab === 'filters' && (
                  <div className="space-y-3">
                    <SliderControl
                      label="Filter Strength"
                      value={state.filterStrength}
                      min={0}
                      max={100}
                      suffix="%"
                      onChange={(v) => scrubState((p) => ({ ...p, filterStrength: v }))}
                      onCommit={commitSlideHistory}
                    />
                    <div className="grid grid-cols-2 gap-2">
                      {FILTER_PRESETS.map((fp) => {
                        const active = state.filterPreset === fp.id;
                        return (
                          <button
                            key={fp.id}
                            type="button"
                            onClick={() => updateState((p) => ({ ...p, filterPreset: fp.id }))}
                            style={{
                              borderColor: active ? 'var(--accent)' : 'var(--border-app)',
                              backgroundColor: active ? 'var(--bg-card)' : 'var(--bg-muted)',
                            }}
                            className={`v-card overflow-hidden p-1.5 text-center transition-all ${active ? 'ring-2 ring-[var(--accent)]' : ''}`}
                          >
                            {filterThumbs[fp.id] && (
                              <img
                                src={filterThumbs[fp.id]}
                                alt={fp.label}
                                className="h-16 w-full rounded object-cover"
                              />
                            )}
                            <div className="mt-1 text-[10.5px] font-extrabold">{fp.label}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* TAB 4: DRAW, SHAPES, ARROWS & PIXELATE BLUR */}
                {activeTab === 'draw' && (
                  <div className="space-y-3">
                    <p style={{ color: 'var(--text-muted)' }} className="text-[11px]">
                      Click and drag directly on the photo canvas to draw, annotate, or blur private details.
                    </p>
                    <div className="grid grid-cols-4 gap-1.5">
                      {(
                        [
                          { id: 'pen' as StrokeKind, icon: PenTool, label: 'Pen' },
                          { id: 'highlighter' as StrokeKind, icon: Highlighter, label: 'Mark' },
                          { id: 'arrow' as StrokeKind, icon: MoveUpRight, label: 'Arrow' },
                          { id: 'line' as StrokeKind, icon: Minus, label: 'Line' },
                          { id: 'rect' as StrokeKind, icon: Square, label: 'Box' },
                          { id: 'rect-fill' as StrokeKind, icon: Layers, label: 'Fill' },
                          { id: 'ellipse' as StrokeKind, icon: Circle, label: 'Circle' },
                          { id: 'pixelate' as StrokeKind, icon: Eraser, label: 'Blur' },
                        ]
                      ).map((b) => {
                        const Icon = b.icon;
                        const active = brushKind === b.id;
                        return (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => setBrushKind(b.id)}
                            className={`flex flex-col items-center gap-1 rounded-lg py-2 text-[10px] font-bold ${
                              active ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-muted)]'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                            <span>{b.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {brushKind !== 'pixelate' && (
                      <div className="space-y-1.5">
                        <span className="font-bold">Color</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {PALETTE_SWATCHES.map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => setBrushColor(hex)}
                              style={{ backgroundColor: hex }}
                              className={`h-6 w-6 rounded-full border-2 ${
                                brushColor.toLowerCase() === hex ? 'border-[var(--accent)] scale-110' : 'border-slate-400/50'
                              }`}
                            />
                          ))}
                          <input type="color" value={brushColor} onChange={(e) => setBrushColor(e.target.value)} className="h-6 w-8 rounded" />
                        </div>
                      </div>
                    )}

                    <SliderControl label="Stroke / Brush Size" value={brushSize} min={2} max={48} onChange={setBrushSize} />
                    <SliderControl label="Opacity" value={Math.round(brushOpacity * 100)} min={10} max={100} suffix="%" onChange={(v) => setBrushOpacity(v / 100)} />

                    <div className="flex gap-2 border-t border-[var(--border-app)] pt-3">
                      <button
                        type="button"
                        disabled={state.strokes.length === 0}
                        onClick={() => updateState((p) => ({ ...p, strokes: p.strokes.slice(0, -1) }))}
                        style={{ backgroundColor: 'var(--bg-muted)' }}
                        className="v-btn flex-1 py-1.5 font-bold disabled:opacity-40"
                      >
                        Undo Stroke
                      </button>
                      <button
                        type="button"
                        disabled={state.strokes.length === 0}
                        onClick={() => updateState((p) => ({ ...p, strokes: [] }))}
                        className="flex-1 rounded-lg bg-rose-500/15 py-1.5 font-bold text-rose-500 disabled:opacity-40"
                      >
                        Clear All ({state.strokes.length})
                      </button>
                    </div>
                  </div>
                )}

                {/* TAB 5: TEXT LAYERS & STICKERS / WATERMARK LOGO */}
                {activeTab === 'text' && (
                  <div className="space-y-3.5">
                    <div className="flex gap-2">
                      <button type="button" onClick={addTextLayer} className="v-btn-accent flex-1 inline-flex items-center justify-center gap-1 py-2 font-extrabold">
                        <Plus className="h-3.5 w-3.5" /> Add Text
                      </button>
                      <button
                        type="button"
                        onClick={() => watermarkInputRef.current?.click()}
                        style={{ backgroundColor: 'var(--bg-muted)' }}
                        className="v-btn flex-1 inline-flex items-center justify-center gap-1 py-2 font-bold"
                      >
                        <Upload className="h-3.5 w-3.5" /> Logo / PNG
                      </button>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center gap-1 font-bold">
                        <Sticker className="h-3.5 w-3.5 text-amber-500" /> Quick Emoji Stickers
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {QUICK_EMOJIS.map((em) => (
                          <button
                            key={em}
                            type="button"
                            onClick={() => addEmojiSticker(em)}
                            style={{ backgroundColor: 'var(--bg-muted)' }}
                            className="v-btn px-2 py-1 text-sm"
                          >
                            {em}
                          </button>
                        ))}
                      </div>
                    </div>

                    {selectedText && (
                      <div className="space-y-2.5 rounded-xl border border-[var(--accent)] bg-[var(--bg-muted)]/60 p-3">
                        <div className="flex items-center justify-between font-black">
                          <span>Selected Text Layer</span>
                          <button
                            type="button"
                            onClick={() => {
                              updateState((p) => ({ ...p, texts: p.texts.filter((t) => t.id !== selectedText.id) }));
                              setSelectedTextId(null);
                            }}
                            className="text-rose-500 hover:underline inline-flex items-center gap-1"
                          >
                            <Trash2 className="h-3 w-3" /> Delete
                          </button>
                        </div>
                        <textarea
                          rows={2}
                          value={selectedText.text}
                          onChange={(e) => {
                            const val = e.target.value;
                            scrubState((p) => ({
                              ...p,
                              texts: p.texts.map((t) => (t.id === selectedText.id ? { ...t, text: val } : t)),
                            }));
                          }}
                          className="w-full rounded-lg p-2 text-xs font-bold"
                        />
                        <div className="grid grid-cols-[1fr_auto_auto] gap-1.5 items-center">
                          <select
                            value={selectedText.fontFamily}
                            onChange={(e) =>
                              updateState((p) => ({
                                ...p,
                                texts: p.texts.map((t) => (t.id === selectedText.id ? { ...t, fontFamily: e.target.value } : t)),
                              }))
                            }
                            className="rounded-lg px-2 py-1 text-xs font-bold"
                          >
                            {FONT_CHOICES.map((f) => (
                              <option key={f.label} value={f.value}>{f.label}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => updateState((p) => ({ ...p, texts: p.texts.map((t) => (t.id === selectedText.id ? { ...t, bold: !t.bold } : t)) }))}
                            className={`rounded-lg p-1.5 ${selectedText.bold ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-card)]'}`}
                          >
                            <Bold className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => updateState((p) => ({ ...p, texts: p.texts.map((t) => (t.id === selectedText.id ? { ...t, italic: !t.italic } : t)) }))}
                            className={`rounded-lg p-1.5 ${selectedText.italic ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-[var(--bg-card)]'}`}
                          >
                            <Italic className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <label className="flex items-center justify-between font-bold">
                            Text Color
                            <input
                              type="color"
                              value={selectedText.color}
                              onChange={(e) => scrubState((p) => ({ ...p, texts: p.texts.map((t) => (t.id === selectedText.id ? { ...t, color: e.target.value } : t)) }))}
                              className="h-6 w-9 rounded"
                            />
                          </label>
                          <div className="flex items-center justify-between font-bold">
                            <span>Pill Bg</span>
                            <div className="flex items-center gap-1">
                              <input
                                type="color"
                                value={selectedText.bgColor || '#0f172a'}
                                onChange={(e) => scrubState((p) => ({ ...p, texts: p.texts.map((t) => (t.id === selectedText.id ? { ...t, bgColor: e.target.value } : t)) }))}
                                className="h-6 w-8 rounded"
                              />
                              <button
                                type="button"
                                onClick={() => updateState((p) => ({ ...p, texts: p.texts.map((t) => (t.id === selectedText.id ? { ...t, bgColor: t.bgColor ? '' : '#0f172a' } : t)) }))}
                                className="rounded bg-[var(--bg-card)] px-1.5 py-0.5 text-[10px] font-bold"
                              >
                                {selectedText.bgColor ? 'Off' : 'On'}
                              </button>
                            </div>
                          </div>
                        </div>

                        <SliderControl
                          label="Font Size"
                          value={Math.round(selectedText.fontSizeNorm * 100)}
                          min={2}
                          max={24}
                          suffix="%"
                          onChange={(v) => scrubState((p) => ({ ...p, texts: p.texts.map((t) => (t.id === selectedText.id ? { ...t, fontSizeNorm: v / 100 } : t)) }))}
                          onCommit={commitSlideHistory}
                        />
                        <SliderControl
                          label="Rotation"
                          value={selectedText.rotation}
                          min={-45}
                          max={45}
                          suffix="°"
                          onChange={(v) => scrubState((p) => ({ ...p, texts: p.texts.map((t) => (t.id === selectedText.id ? { ...t, rotation: v } : t)) }))}
                          onCommit={commitSlideHistory}
                        />
                      </div>
                    )}

                    {selectedSticker && (
                      <div className="space-y-2 rounded-xl border border-[var(--accent)] bg-[var(--bg-muted)]/60 p-3">
                        <div className="flex items-center justify-between font-black">
                          <span>Selected Sticker / Logo</span>
                          <button
                            type="button"
                            onClick={() => {
                              updateState((p) => ({ ...p, stickers: p.stickers.filter((s) => s.id !== selectedSticker.id) }));
                              setSelectedStickerId(null);
                            }}
                            className="text-rose-500 hover:underline inline-flex items-center gap-1"
                          >
                            <Trash2 className="h-3 w-3" /> Delete
                          </button>
                        </div>
                        <SliderControl
                          label="Size"
                          value={Math.round(selectedSticker.sizeNorm * 100)}
                          min={5}
                          max={60}
                          suffix="%"
                          onChange={(v) => scrubState((p) => ({ ...p, stickers: p.stickers.map((s) => (s.id === selectedSticker.id ? { ...s, sizeNorm: v / 100 } : s)) }))}
                          onCommit={commitSlideHistory}
                        />
                        <SliderControl
                          label="Opacity"
                          value={Math.round(selectedSticker.opacity * 100)}
                          min={10}
                          max={100}
                          suffix="%"
                          onChange={(v) => scrubState((p) => ({ ...p, stickers: p.stickers.map((s) => (s.id === selectedSticker.id ? { ...s, opacity: v / 100 } : s)) }))}
                          onCommit={commitSlideHistory}
                        />
                        <SliderControl
                          label="Rotation"
                          value={selectedSticker.rotation}
                          min={-180}
                          max={180}
                          suffix="°"
                          onChange={(v) => scrubState((p) => ({ ...p, stickers: p.stickers.map((s) => (s.id === selectedSticker.id ? { ...s, rotation: v } : s)) }))}
                          onCommit={commitSlideHistory}
                        />
                      </div>
                    )}

                    {!selectedText && !selectedSticker && (state.texts.length > 0 || state.stickers.length > 0) && (
                      <p style={{ color: 'var(--text-muted)' }} className="text-[11px]">
                        Click or drag any label on the canvas to select and customize it.
                      </p>
                    )}
                  </div>
                )}

                {/* TAB 6: FRAMES, BACKDROP & ASPECT PAD */}
                {activeTab === 'frame' && (
                  <div className="space-y-3.5">
                    <SliderControl
                      label="Outer Border Padding"
                      value={state.framePaddingPct}
                      min={0}
                      max={25}
                      suffix="%"
                      onChange={(v) => scrubState((p) => ({ ...p, framePaddingPct: v }))}
                      onCommit={commitSlideHistory}
                      onReset={() => updateState((p) => ({ ...p, framePaddingPct: 0 }))}
                    />

                    <div className="space-y-1.5">
                      <span className="font-bold">Aspect Canvas Pad</span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(['free', '1:1', '4:5', '16:9', '9:16', '4:3'] as FrameAspectTarget[]).map((asp) => (
                          <button
                            key={asp}
                            type="button"
                            onClick={() => updateState((p) => ({ ...p, frameAspect: asp }))}
                            className={`rounded-lg py-1.5 font-mono font-bold ${
                              state.frameAspect === asp
                                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                                : 'bg-[var(--bg-muted)]'
                            }`}
                          >
                            {asp === 'free' ? 'Original' : asp}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="font-bold">Backdrop Style</span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            { id: 'white' as FrameBackdrop, label: 'Crisp White' },
                            { id: 'cream' as FrameBackdrop, label: 'Warm Cream' },
                            { id: 'black' as FrameBackdrop, label: 'Dark Slate' },
                            { id: 'blur-photo' as FrameBackdrop, label: 'Blurred Photo' },
                            { id: 'gradient-sunset' as FrameBackdrop, label: 'Sunset Gradient' },
                            { id: 'gradient-ocean' as FrameBackdrop, label: 'Ocean Gradient' },
                            { id: 'transparent' as FrameBackdrop, label: 'Transparent (PNG)' },
                          ]
                        ).map((bk) => (
                          <button
                            key={bk.id}
                            type="button"
                            onClick={() => updateState((p) => ({ ...p, frameBackdrop: bk.id }))}
                            className={`rounded-lg px-2 py-1.5 text-left font-bold ${
                              state.frameBackdrop === bk.id
                                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                                : 'bg-[var(--bg-muted)]'
                            }`}
                          >
                            {bk.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="flex items-center gap-2 font-bold">
                      <input
                        type="checkbox"
                        checked={state.frameShadow}
                        onChange={(e) => updateState((p) => ({ ...p, frameShadow: e.target.checked }))}
                      />
                      Add Drop Shadow Around Photo
                    </label>
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

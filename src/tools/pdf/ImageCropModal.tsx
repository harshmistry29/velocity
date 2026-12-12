import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Crop,
  FlipHorizontal2,
  FlipVertical2,
  Loader2,
  RotateCcw,
  RotateCw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  type ImageEnhancePreset,
  type ImagePdfItem,
  renderEditedImageToCanvas,
} from './imagePdfHelpers';
import {
  FULL_CROP,
  type NormalizedCrop,
  isCropModified,
  rotateNormalizedCrop,
} from './organizePdfHelpers';

interface ImageCropModalProps {
  item: ImagePdfItem;
  positionLabel: string;
  selectedCount: number;
  totalActiveCount: number;
  canPrev?: boolean;
  canNext?: boolean;
  onStepItem?: (dir: -1 | 1) => void;
  onClose: () => void;
  onApply: (
    scope: 'single' | 'selected' | 'all',
    payload: {
      rot: number;
      flipH: boolean;
      flipV: boolean;
      crop: NormalizedCrop | null;
      filter: ImageEnhancePreset;
      caption: string;
    }
  ) => void;
}

type DragMode = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e' | null;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const FILTER_OPTIONS: { id: ImageEnhancePreset; label: string; desc: string }[] = [
  { id: 'original', label: 'Original', desc: 'Untouched photo' },
  { id: 'auto-scan', label: 'Auto Scan', desc: 'Crisp bright color' },
  { id: 'bw-doc', label: 'B&W Doc', desc: 'Clean white paper' },
  { id: 'grayscale', label: 'Grayscale', desc: 'Tonal monochrome' },
];

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
  item,
  positionLabel,
  selectedCount,
  totalActiveCount,
  canPrev = false,
  canNext = false,
  onStepItem,
  onClose,
  onApply,
}) => {
  const [rot, setRot] = useState(item.rot);
  const [flipH, setFlipH] = useState(item.flipH);
  const [flipV, setFlipV] = useState(item.flipV);
  const [crop, setCrop] = useState<NormalizedCrop>(item.crop ?? { ...FULL_CROP });
  const [filter, setFilter] = useState<ImageEnhancePreset>(item.filter);
  const [caption, setCaption] = useState(item.caption);

  const [displayUrl, setDisplayUrl] = useState<string>(item.objectUrl);
  const [rendering, setRendering] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{
    mode: DragMode;
    startX: number;
    startY: number;
    startCrop: NormalizedCrop;
  } | null>(null);

  useEffect(() => {
    setRot(item.rot);
    setFlipH(item.flipH);
    setFlipV(item.flipV);
    setCrop(item.crop ?? { ...FULL_CROP });
    setFilter(item.filter);
    setCaption(item.caption);
  }, [item.uid, item.rot, item.flipH, item.flipV, item.crop, item.filter, item.caption]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Re-render live preview stage when rot/flip/filter changes (crop box sits interactively on top)
  useEffect(() => {
    let active = true;
    const isNative = rot % 360 === 0 && !flipH && !flipV && filter === 'original';
    if (isNative) {
      setDisplayUrl(item.objectUrl);
      setRendering(false);
      return;
    }
    setRendering(true);
    void renderEditedImageToCanvas(item.objectUrl, {
      rot,
      flipH,
      flipV,
      crop: null,
      filter,
      maxEdgePx: 960,
      whiteBg: true,
    }).then((canvas) => {
      if (!active) return;
      setDisplayUrl(canvas.toDataURL('image/jpeg', 0.9));
      setRendering(false);
    });
    return () => {
      active = false;
    };
  }, [item.objectUrl, rot, flipH, flipV, filter]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      const stage = stageRef.current;
      if (!ds || !stage || !ds.mode) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dx = (e.clientX - ds.startX) / rect.width;
      const dy = (e.clientY - ds.startY) / rect.height;
      const sc = ds.startCrop;
      const minSpan = 0.07;

      let { left, top, right, bottom } = sc;
      if (ds.mode === 'move') {
        const w = sc.right - sc.left;
        const h = sc.bottom - sc.top;
        left = clamp(sc.left + dx, 0, 1 - w);
        top = clamp(sc.top + dy, 0, 1 - h);
        right = left + w;
        bottom = top + h;
      } else {
        if (ds.mode.includes('w')) left = clamp(sc.left + dx, 0, sc.right - minSpan);
        if (ds.mode.includes('e')) right = clamp(sc.right + dx, sc.left + minSpan, 1);
        if (ds.mode.includes('n')) top = clamp(sc.top + dy, 0, sc.bottom - minSpan);
        if (ds.mode.includes('s')) bottom = clamp(sc.bottom + dy, sc.top + minSpan, 1);
      }
      setCrop({ left, top, right, bottom });
    };

    const onUp = () => {
      dragStateRef.current = null;
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  const startDrag = (mode: DragMode, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragStateRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      startCrop: { ...crop },
    };
  };

  const handleRotate = (delta: number) => {
    setRot((r) => (r + delta + 360) % 360);
    setCrop((c) => rotateNormalizedCrop(c, delta) ?? { ...FULL_CROP });
  };

  const handleFlipH = () => {
    setFlipH((f) => !f);
    setCrop((c) => ({ left: 1 - c.right, top: c.top, right: 1 - c.left, bottom: c.bottom }));
  };

  const handleFlipV = () => {
    setFlipV((f) => !f);
    setCrop((c) => ({ left: c.left, top: 1 - c.bottom, right: c.right, bottom: 1 - c.top }));
  };

  const swap = rot % 180 !== 0;
  const curW = swap ? item.naturalH : item.naturalW;
  const curH = swap ? item.naturalW : item.naturalH;
  const croppedW = Math.max(1, Math.round(curW * (crop.right - crop.left)));
  const croppedH = Math.max(1, Math.round(curH * (crop.bottom - crop.top)));

  const applyAspectRatio = (targetW: number, targetH: number) => {
    const imgRatio = curW / Math.max(1, curH);
    const targetRatio = targetW / targetH;
    let spanW = 1;
    let spanH = 1;
    if (imgRatio > targetRatio) {
      spanW = targetRatio / imgRatio;
    } else {
      spanH = imgRatio / targetRatio;
    }
    const left = (1 - spanW) / 2;
    const top = (1 - spanH) / 2;
    setCrop({ left, top, right: left + spanW, bottom: top + spanH });
  };

  const applyTrim = (pct: number) => {
    const m = pct / 100;
    setCrop({ left: m, top: m, right: 1 - m, bottom: 1 - m });
  };

  const buildPayload = () => ({
    rot,
    flipH,
    flipV,
    crop: isCropModified(crop) ? crop : null,
    filter,
    caption,
  });

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-0 sm:p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="v-card flex h-[100dvh] sm:h-auto sm:max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-none! sm:rounded-[var(--radius-card)]! shadow-2xl"
      >
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-app)] px-3 sm:px-4 py-2.5 shrink-0">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={onClose}
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="v-btn sm:hidden p-1.5 shrink-0"
              aria-label="Close editor"
            >
              <X className="h-4 w-4" />
            </button>
            <Crop className="hidden sm:block h-4 w-4 shrink-0 text-[var(--accent)]" />
            <span className="truncate text-xs sm:text-sm font-black">{positionLabel}</span>
            <span
              style={{ backgroundColor: 'var(--bg-muted)', color: 'var(--text-muted)' }}
              className="hidden sm:inline shrink-0 rounded px-2 py-0.5 font-mono text-[10.5px] font-bold"
            >
              {croppedW} × {croppedH} px
            </span>
            {rendering && (
              <Loader2 style={{ color: 'var(--text-muted)' }} className="h-3.5 w-3.5 animate-spin shrink-0" />
            )}
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {onStepItem && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!canPrev}
                  onClick={() => onStepItem(-1)}
                  title="Previous image"
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn p-1.5 disabled:opacity-30"
                >
                  <ChevronLeft className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!canNext}
                  onClick={() => onStepItem(1)}
                  title="Next image"
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn p-1.5 disabled:opacity-30"
                >
                  <ChevronRight className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => handleRotate(-90)}
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="v-btn inline-flex items-center gap-1 px-2 py-1.5 sm:py-1 text-xs font-bold"
              title="Rotate -90°"
            >
              <RotateCcw className="h-3.5 w-3.5" /> <span className="hidden sm:inline">-90°</span>
            </button>
            <button
              type="button"
              onClick={() => handleRotate(90)}
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="v-btn inline-flex items-center gap-1 px-2 py-1.5 sm:py-1 text-xs font-bold"
              title="Rotate +90°"
            >
              <RotateCw className="h-3.5 w-3.5" /> <span className="hidden sm:inline">+90°</span>
            </button>
            <button
              type="button"
              onClick={handleFlipH}
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="v-btn hidden sm:inline-flex p-1.5"
              title="Flip Horizontal"
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleFlipV}
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="v-btn hidden sm:inline-flex p-1.5"
              title="Flip Vertical"
            >
              <FlipVertical2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="v-btn hidden sm:inline-flex p-1.5"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Main Workspace */}
        <div className="flex flex-col md:grid flex-1 min-h-0 gap-0 md:gap-4 md:overflow-y-auto md:p-4 md:grid-cols-[1fr_275px]">
          <div
            style={{ backgroundColor: 'var(--bg-muted)' }}
            className="flex flex-1 min-h-0 md:min-h-[300px] items-center justify-center md:rounded-xl md:border border-[var(--border-app)] p-6 sm:p-5 overflow-hidden"
          >
            <div
              ref={stageRef}
              className="relative inline-block select-none rounded shadow-lg touch-none"
            >
              <img
                src={displayUrl}
                alt={item.file.name}
                draggable={false}
                className="block max-h-[50dvh] md:max-h-[58vh] w-auto max-w-[78vw] md:max-w-full rounded pointer-events-none"
              />

              {/* Inner clipped backdrop scrim so handles outside edge never clip! */}
              <div className="pointer-events-none absolute inset-0 overflow-hidden rounded">
                <div
                  style={{
                    left: `${crop.left * 100}%`,
                    top: `${crop.top * 100}%`,
                    width: `${(crop.right - crop.left) * 100}%`,
                    height: `${(crop.bottom - crop.top) * 100}%`,
                    boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.54)',
                  }}
                  className="absolute"
                />
              </div>

              <div
                onPointerDown={(e) => startDrag('move', e)}
                style={{
                  left: `${crop.left * 100}%`,
                  top: `${crop.top * 100}%`,
                  width: `${(crop.right - crop.left) * 100}%`,
                  height: `${(crop.bottom - crop.top) * 100}%`,
                }}
                className="absolute cursor-move border-2 border-amber-400 touch-none"
              >
                <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-35">
                  {Array.from({ length: 9 }).map((_, idx) => (
                    <div key={idx} className="border border-white/50" />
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
                  ] as [DragMode, string][]
                ).map(([handleMode, posCls]) => (
                  <div
                    key={handleMode}
                    onPointerDown={(e) => startDrag(handleMode, e)}
                    className={`absolute flex h-8 w-8 items-center justify-center touch-none ${posCls}`}
                  >
                    <span className="h-4 w-4 sm:h-3.5 sm:w-3.5 rounded-full border-2 border-slate-900 bg-amber-400 shadow-md" />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Mobile Compact Quick Strip + Pinned Apply Dock */}
          <div className="md:hidden shrink-0 border-t border-[var(--border-app)] bg-[var(--bg-card)] px-3 py-2.5 space-y-2 vel-safe-bottom">
            <div className="vel-rail-hide-scroll flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px]">
              {FILTER_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilter(opt.id)}
                  style={
                    filter === opt.id
                      ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)', borderColor: 'var(--border-strong)' }
                      : { backgroundColor: 'var(--bg-muted)' }
                  }
                  className="v-btn shrink-0 px-2.5 py-1 font-extrabold"
                >
                  {opt.label}
                </button>
              ))}
              <button type="button" onClick={() => setCrop({ ...FULL_CROP })} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn shrink-0 px-2.5 py-1 font-bold">Full</button>
              <button type="button" onClick={() => applyAspectRatio(1, 1.4142)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn shrink-0 px-2.5 py-1 font-bold">A4</button>
              <button type="button" onClick={() => applyAspectRatio(1, 1)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn shrink-0 px-2.5 py-1 font-bold">1:1</button>
              <button type="button" onClick={() => applyTrim(5)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn shrink-0 px-2.5 py-1 font-bold">Trim 5%</button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onApply('single', buildPayload())}
                className="v-btn-accent flex-1 px-3 py-2.5 text-xs font-extrabold"
              >
                Apply This Image
              </button>
              {selectedCount > 1 && (
                <button
                  type="button"
                  onClick={() => onApply('selected', buildPayload())}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn shrink-0 px-3 py-2.5 text-xs font-bold"
                >
                  Sel ({selectedCount})
                </button>
              )}
              {totalActiveCount > 1 && (
                <button
                  type="button"
                  onClick={() => onApply('all', buildPayload())}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn shrink-0 px-3 py-2.5 text-xs font-bold"
                >
                  All ({totalActiveCount})
                </button>
              )}
            </div>
          </div>

          {/* Desktop Right Sidebar */}
          <div className="hidden md:flex flex-col justify-between gap-3 text-xs">
            <div className="space-y-3">
              {/* Scan Filter Presets */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 font-extrabold">
                  <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                  Document Scan Filter
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {FILTER_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setFilter(opt.id)}
                      style={{
                        backgroundColor: filter === opt.id ? 'var(--bg-card)' : 'var(--bg-muted)',
                        borderColor: filter === opt.id ? 'var(--accent)' : 'var(--border-app)',
                      }}
                      className={`v-card p-2 text-left ${filter === opt.id ? 'ring-2 ring-[var(--accent)]' : ''}`}
                    >
                      <div className="font-extrabold">{opt.label}</div>
                      <div style={{ color: 'var(--text-muted)' }} className="text-[10px]">
                        {opt.desc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Aspect Ratio & Trim Presets */}
              <div className="space-y-1.5 border-t border-[var(--border-app)] pt-2.5">
                <div className="font-extrabold">Crop Ratio & Margin Presets</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button type="button" onClick={() => setCrop({ ...FULL_CROP })} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2 py-1.5 font-bold">Full Image</button>
                  <button type="button" onClick={() => applyAspectRatio(1, 1.4142)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2 py-1.5 font-bold">A4 (1:1.41)</button>
                  <button type="button" onClick={() => applyAspectRatio(8.5, 11)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2 py-1.5 font-bold">US Letter</button>
                  <button type="button" onClick={() => applyAspectRatio(1, 1)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2 py-1.5 font-bold">1:1 Square</button>
                  <button type="button" onClick={() => applyAspectRatio(4, 3)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2 py-1.5 font-bold">4:3 Photo</button>
                  <button type="button" onClick={() => applyAspectRatio(16, 9)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2 py-1.5 font-bold">16:9 Wide</button>
                  <button type="button" onClick={() => applyTrim(5)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2 py-1.5 font-bold">Trim 5%</button>
                  <button type="button" onClick={() => applyTrim(10)} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-2 py-1.5 font-bold">Trim 10%</button>
                </div>
              </div>

              {/* Margin Sliders */}
              <div className="space-y-1.5 border-t border-[var(--border-app)] pt-2.5">
                <div className="font-extrabold">Edge Trim (%)</div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5">
                    <span style={{ color: 'var(--text-muted)' }} className="text-[10.5px] font-bold">
                      Top ({Math.round(crop.top * 100)}%)
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={45}
                      value={Math.round(crop.top * 100)}
                      onChange={(e) => setCrop((c) => ({ ...c, top: clamp(Number(e.target.value) / 100, 0, c.bottom - 0.1) }))}
                      className="w-full"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span style={{ color: 'var(--text-muted)' }} className="text-[10.5px] font-bold">
                      Bottom ({Math.round((1 - crop.bottom) * 100)}%)
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={45}
                      value={Math.round((1 - crop.bottom) * 100)}
                      onChange={(e) => setCrop((c) => ({ ...c, bottom: clamp(1 - Number(e.target.value) / 100, c.top + 0.1, 1) }))}
                      className="w-full"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span style={{ color: 'var(--text-muted)' }} className="text-[10.5px] font-bold">
                      Left ({Math.round(crop.left * 100)}%)
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={45}
                      value={Math.round(crop.left * 100)}
                      onChange={(e) => setCrop((c) => ({ ...c, left: clamp(Number(e.target.value) / 100, 0, c.right - 0.1) }))}
                      className="w-full"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span style={{ color: 'var(--text-muted)' }} className="text-[10.5px] font-bold">
                      Right ({Math.round((1 - crop.right) * 100)}%)
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={45}
                      value={Math.round((1 - crop.right) * 100)}
                      onChange={(e) => setCrop((c) => ({ ...c, right: clamp(1 - Number(e.target.value) / 100, c.left + 0.1, 1) }))}
                      className="w-full"
                    />
                  </label>
                </div>
              </div>

              {/* Caption */}
              <div className="space-y-1 border-t border-[var(--border-app)] pt-2.5">
                <span style={{ color: 'var(--text-muted)' }} className="text-[10.5px] font-bold">
                  Optional Page Caption
                </span>
                <input
                  type="text"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Caption shown when footer captions enabled"
                  className="w-full rounded-lg px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            {/* Footer Apply Actions */}
            <div className="space-y-1.5 border-t border-[var(--border-app)] pt-3">
              <button
                type="button"
                onClick={() => onApply('single', buildPayload())}
                className="v-btn-accent w-full px-3 py-2 text-xs font-extrabold"
              >
                Apply to This Image
              </button>
              {selectedCount > 1 && (
                <button
                  type="button"
                  onClick={() => onApply('selected', buildPayload())}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn w-full px-3 py-1.5 text-xs font-bold"
                >
                  Apply Settings to Selected ({selectedCount})
                </button>
              )}
              {totalActiveCount > 1 && (
                <button
                  type="button"
                  onClick={() => onApply('all', buildPayload())}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn w-full px-3 py-1.5 text-xs font-bold"
                >
                  Apply to All Active Images ({totalActiveCount})
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setRot(0);
                  setFlipH(false);
                  setFlipV(false);
                  setCrop({ ...FULL_CROP });
                  setFilter('original');
                }}
                className="w-full py-1 text-[11px] font-bold text-rose-500 hover:underline"
              >
                Reset Crop, Rotation & Filter
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

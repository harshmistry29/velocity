import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Crop, Loader2, RotateCcw, RotateCw, X } from 'lucide-react';
import {
  FULL_CROP,
  type NormalizedCrop,
  type OrganizePageItem,
  isCropModified,
  rotateNormalizedCrop,
} from './organizePdfHelpers';
import { renderHighResPagePreview } from './pdfThumb';

interface CropModalProps {
  file: File;
  item: OrganizePageItem;
  positionLabel: string;
  fallbackThumb?: string | null;
  selectedCount: number;
  totalActiveCount: number;
  canPrev?: boolean;
  canNext?: boolean;
  onStepPage?: (dir: -1 | 1) => void;
  onClose: () => void;
  onApply: (
    scope: 'single' | 'selected' | 'all',
    crop: NormalizedCrop | null,
    newRot: number
  ) => void;
}

type DragMode =
  | 'move'
  | 'nw'
  | 'ne'
  | 'sw'
  | 'se'
  | 'n'
  | 's'
  | 'w'
  | 'e'
  | null;

async function rotateImageDataUrl(srcUrl: string, rotDeg: number): Promise<string> {
  const norm = ((rotDeg % 360) + 360) % 360;
  if (norm === 0) return srcUrl;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const swap = norm === 90 || norm === 270;
      canvas.width = swap ? img.height : img.width;
      canvas.height = swap ? img.width : img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(srcUrl);
        return;
      }
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((norm * Math.PI) / 180);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);
      resolve(canvas.toDataURL('image/jpeg', 0.88));
    };
    img.onerror = () => resolve(srcUrl);
    img.src = srcUrl;
  });
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

export const CropModal: React.FC<CropModalProps> = ({
  file,
  item,
  positionLabel,
  fallbackThumb,
  selectedCount,
  totalActiveCount,
  canPrev = false,
  canNext = false,
  onStepPage,
  onClose,
  onApply,
}) => {
  const [baseUrl, setBaseUrl] = useState<string | null>(fallbackThumb ?? null);
  const [displayUrl, setDisplayUrl] = useState<string | null>(null);
  const [loadingHiRes, setLoadingHiRes] = useState(true);
  const [rot, setRot] = useState(item.rot);
  const [crop, setCrop] = useState<NormalizedCrop>(item.crop ?? { ...FULL_CROP });

  const stageRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{
    mode: DragMode;
    startX: number;
    startY: number;
    startCrop: NormalizedCrop;
  } | null>(null);

  // Sync draft when switching pages inside modal
  useEffect(() => {
    setRot(item.rot);
    setCrop(item.crop ?? { ...FULL_CROP });
    setBaseUrl(fallbackThumb ?? null);
  }, [item.uid, item.rot, item.crop, fallbackThumb]);

  // Escape key close
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Load high-res page preview on open or page switch
  useEffect(() => {
    let active = true;
    setLoadingHiRes(true);
    renderHighResPagePreview(file, item.pageNum, 860).then((url) => {
      if (!active) return;
      if (url) setBaseUrl(url);
      setLoadingHiRes(false);
    });
    return () => {
      active = false;
    };
  }, [file, item.pageNum]);

  // Keep rotated image upright so crop overlay matches pointer 1:1
  useEffect(() => {
    let active = true;
    if (!baseUrl) {
      setDisplayUrl(null);
      return;
    }
    void rotateImageDataUrl(baseUrl, rot).then((u) => {
      if (active) setDisplayUrl(u);
    });
    return () => {
      active = false;
    };
  }, [baseUrl, rot]);

  // Pointer drag handling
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
      const minSpan = 0.08;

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

  const applyPresetMargin = (pct: number) => {
    const m = pct / 100;
    setCrop({ left: m, top: m, right: 1 - m, bottom: 1 - m });
  };

  const normalizedResult = isCropModified(crop) ? crop : null;

  const baseDims = item.origDimsPt ?? [595, 842];
  const curW = rot % 180 !== 0 ? baseDims[1] : baseDims[0];
  const curH = rot % 180 !== 0 ? baseDims[0] : baseDims[1];
  const croppedPtW = Math.round(curW * (crop.right - crop.left));
  const croppedPtH = Math.round(curH * (crop.bottom - crop.top));

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2 sm:p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="v-card flex max-h-[94dvh] sm:max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden shadow-2xl"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-app)] px-3 sm:px-4 py-2 sm:py-2.5">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
            <Crop className="h-4 w-4 shrink-0 text-[var(--accent)]" />
            <span className="truncate text-xs sm:text-sm font-black">{positionLabel}</span>
            <span
              style={{ backgroundColor: 'var(--bg-muted)', color: 'var(--text-muted)' }}
              className="rounded px-2 py-0.5 font-mono text-[10.5px] font-bold"
            >
              {croppedPtW} × {croppedPtH} pt
            </span>
            {loadingHiRes && (
              <span style={{ color: 'var(--text-muted)' }} className="inline-flex items-center gap-1 text-[10.5px]">
                <Loader2 className="h-3 w-3 animate-spin" /> Enhancing...
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {onStepPage && (
              <div className="flex items-center gap-1 mr-1">
                <button
                  type="button"
                  disabled={!canPrev}
                  onClick={() => onStepPage(-1)}
                  title="Previous page"
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn p-1.5 disabled:opacity-30"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!canNext}
                  onClick={() => onStepPage(1)}
                  title="Next page"
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn p-1.5 disabled:opacity-30"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => handleRotate(-90)}
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="v-btn inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold"
            >
              <RotateCcw className="h-3.5 w-3.5" /> -90°
            </button>
            <button
              type="button"
              onClick={() => handleRotate(90)}
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="v-btn inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold"
            >
              <RotateCw className="h-3.5 w-3.5" /> +90°
            </button>
            <button
              type="button"
              onClick={onClose}
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="v-btn p-1.5"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Main body */}
        <div className="grid flex-1 gap-3 sm:gap-4 overflow-y-auto p-3 sm:p-4 md:grid-cols-[1fr_255px]">
          {/* Interactive visual crop canvas */}
          <div
            style={{ backgroundColor: 'var(--bg-muted)' }}
            className="flex min-h-[220px] sm:min-h-[280px] items-center justify-center rounded-xl border border-[var(--border-app)] p-2.5 sm:p-3 overflow-hidden"
          >
            {displayUrl ? (
              <div
                ref={stageRef}
                className="relative inline-block max-h-[44vh] sm:max-h-[56vh] select-none overflow-hidden rounded shadow-lg touch-none"
              >
                <img
                  src={displayUrl}
                  alt={positionLabel}
                  draggable={false}
                  className="block max-h-[44vh] sm:max-h-[56vh] w-auto max-w-full pointer-events-none"
                />

                {/* Crop selection overlay */}
                <div
                  onPointerDown={(e) => startDrag('move', e)}
                  style={{
                    left: `${crop.left * 100}%`,
                    top: `${crop.top * 100}%`,
                    width: `${(crop.right - crop.left) * 100}%`,
                    height: `${(crop.bottom - crop.top) * 100}%`,
                    boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.52)',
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
                      ['nw', '-top-2.5 -left-2.5 sm:-top-1.5 sm:-left-1.5 cursor-nwse-resize'],
                      ['ne', '-top-2.5 -right-2.5 sm:-top-1.5 sm:-right-1.5 cursor-nesw-resize'],
                      ['sw', '-bottom-2.5 -left-2.5 sm:-bottom-1.5 sm:-left-1.5 cursor-nesw-resize'],
                      ['se', '-bottom-2.5 -right-2.5 sm:-bottom-1.5 sm:-right-1.5 cursor-nwse-resize'],
                      ['n', '-top-2.5 sm:-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize'],
                      ['s', '-bottom-2.5 sm:-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize'],
                      ['w', 'top-1/2 -left-2.5 sm:-left-1.5 -translate-y-1/2 cursor-ew-resize'],
                      ['e', 'top-1/2 -right-2.5 sm:-right-1.5 -translate-y-1/2 cursor-ew-resize'],
                    ] as [DragMode, string][]
                  ).map(([handleMode, posCls]) => (
                    <div
                      key={handleMode}
                      onPointerDown={(e) => startDrag(handleMode, e)}
                      className={`absolute h-5 w-5 sm:h-3.5 sm:w-3.5 rounded-full border-2 border-slate-900 bg-amber-400 shadow touch-none ${posCls}`}
                    />
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2 py-12">
                <Loader2 className="h-6 w-6 animate-spin" />
                <span className="text-xs font-semibold">Loading page preview...</span>
              </div>
            )}
          </div>

          {/* Right sidebar: presets & apply */}
          <div className="flex flex-col justify-between gap-3 text-xs">
            <div className="space-y-3">
              <div className="space-y-1.5">
                <div className="font-extrabold">Quick Crop Presets</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCrop({ ...FULL_CROP })}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn px-2 py-1.5 font-bold"
                  >
                    Full Page
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPresetMargin(5)}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn px-2 py-1.5 font-bold"
                  >
                    Trim 5%
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPresetMargin(10)}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn px-2 py-1.5 font-bold"
                  >
                    Trim 10%
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPresetMargin(15)}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn px-2 py-1.5 font-bold"
                  >
                    Trim 15%
                  </button>
                  <button
                    type="button"
                    onClick={() => setCrop({ left: 0, top: 0, right: 0.5, bottom: 1 })}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn px-2 py-1.5 font-bold"
                  >
                    Left Half
                  </button>
                  <button
                    type="button"
                    onClick={() => setCrop({ left: 0.5, top: 0, right: 1, bottom: 1 })}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn px-2 py-1.5 font-bold"
                  >
                    Right Half
                  </button>
                  <button
                    type="button"
                    onClick={() => setCrop({ left: 0, top: 0, right: 1, bottom: 0.5 })}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn px-2 py-1.5 font-bold"
                  >
                    Top Half
                  </button>
                  <button
                    type="button"
                    onClick={() => setCrop({ left: 0, top: 0.5, right: 1, bottom: 1 })}
                    style={{ backgroundColor: 'var(--bg-muted)' }}
                    className="v-btn px-2 py-1.5 font-bold"
                  >
                    Bottom Half
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 border-t border-[var(--border-app)] pt-2.5">
                <div className="font-extrabold">Margins Removed (%)</div>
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
                      onChange={(e) => {
                        const val = clamp(Number(e.target.value) / 100, 0, crop.bottom - 0.1);
                        setCrop((c) => ({ ...c, top: val }));
                      }}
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
                      onChange={(e) => {
                        const b = clamp(1 - Number(e.target.value) / 100, crop.top + 0.1, 1);
                        setCrop((c) => ({ ...c, bottom: b }));
                      }}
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
                      onChange={(e) => {
                        const val = clamp(Number(e.target.value) / 100, 0, crop.right - 0.1);
                        setCrop((c) => ({ ...c, left: val }));
                      }}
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
                      onChange={(e) => {
                        const r = clamp(1 - Number(e.target.value) / 100, crop.left + 0.1, 1);
                        setCrop((c) => ({ ...c, right: r }));
                      }}
                      className="w-full"
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="space-y-1.5 border-t border-[var(--border-app)] pt-2.5">
              <button
                type="button"
                onClick={() => onApply('single', normalizedResult, rot)}
                className="v-btn-accent w-full px-3 py-2 text-xs font-extrabold"
              >
                Apply to This Page
              </button>
              {selectedCount > 0 && (
                <button
                  type="button"
                  onClick={() => onApply('selected', normalizedResult, rot)}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn w-full px-3 py-1.5 text-xs font-bold"
                >
                  Apply to Selected ({selectedCount})
                </button>
              )}
              {totalActiveCount > 1 && (
                <button
                  type="button"
                  onClick={() => onApply('all', normalizedResult, rot)}
                  style={{ backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn w-full px-3 py-1.5 text-xs font-bold"
                >
                  Apply to All {totalActiveCount} Pages
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

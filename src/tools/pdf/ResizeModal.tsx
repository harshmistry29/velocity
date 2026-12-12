import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, X } from 'lucide-react';
import {
  PAGE_SIZE_PRESETS,
  type PageResizeSpec,
  type PageSizePresetId,
} from './organizePdfHelpers';

interface ResizeModalProps {
  selectedCount: number;
  totalActiveCount: number;
  initialSpec?: PageResizeSpec | null;
  onClose: () => void;
  onApply: (scope: 'selected' | 'all', spec: PageResizeSpec | null) => void;
}

type Unit = 'mm' | 'in' | 'pt';

const toPt = (val: number, unit: Unit) => {
  if (unit === 'mm') return (val * 72) / 25.4;
  if (unit === 'in') return val * 72;
  return val;
};

export const ResizeModal: React.FC<ResizeModalProps> = ({
  selectedCount,
  totalActiveCount,
  initialSpec,
  onClose,
  onApply,
}) => {
  const [preset, setPreset] = useState<PageSizePresetId>(initialSpec?.preset ?? 'a4-portrait');
  const [fit, setFit] = useState<'fit' | 'fill'>(initialSpec?.fit ?? 'fit');
  const [unit, setUnit] = useState<Unit>('mm');
  const [customW, setCustomW] = useState(210);
  const [customH, setCustomH] = useState(297);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const buildSpec = (): PageResizeSpec | null => {
    if (preset === 'original') return null;
    const found = PAGE_SIZE_PRESETS.find((p) => p.id === preset);
    if (preset === 'custom') {
      const wPt = Math.max(36, toPt(Number(customW) || 210, unit));
      const hPt = Math.max(36, toPt(Number(customH) || 297, unit));
      return {
        preset: 'custom',
        label: `${Math.round(customW)}×${Math.round(customH)}${unit}`,
        widthPt: wPt,
        heightPt: hPt,
        fit,
      };
    }
    return {
      preset,
      label: found?.shortLabel ?? preset,
      widthPt: found?.dimsPt?.[0],
      heightPt: found?.dimsPt?.[1],
      fit,
    };
  };

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2.5 sm:p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="v-card max-h-[92dvh] sm:max-h-[90vh] w-full max-w-lg overflow-y-auto shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-app)] px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-black">
            <Maximize2 className="h-4 w-4 text-[var(--accent)]" />
            Resize & Normalize Page Size
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ backgroundColor: 'var(--bg-muted)' }}
            className="v-btn p-1.5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4 text-xs">
          <div className="grid grid-cols-2 gap-2">
            {PAGE_SIZE_PRESETS.map((p) => {
              const active = preset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPreset(p.id)}
                  style={{
                    backgroundColor: active ? 'var(--bg-card)' : 'var(--bg-muted)',
                    borderColor: active ? 'var(--accent)' : 'var(--border-app)',
                  }}
                  className={`v-card p-2.5 text-left transition-all ${
                    active ? 'ring-2 ring-[var(--accent)]' : ''
                  }`}
                >
                  <div className="font-extrabold">{p.label}</div>
                  <div style={{ color: 'var(--text-muted)' }} className="mt-0.5 text-[10.5px]">
                    {p.desc}
                  </div>
                </button>
              );
            })}
          </div>

          {preset === 'custom' && (
            <div
              style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
              className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-xl border p-3"
            >
              <label className="space-y-1">
                <span className="font-bold">Width</span>
                <input
                  type="number"
                  min={10}
                  value={customW}
                  onChange={(e) => setCustomW(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 font-mono text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold">Height</span>
                <input
                  type="number"
                  min={10}
                  value={customH}
                  onChange={(e) => setCustomH(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 font-mono text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="font-bold">Unit</span>
                <select
                  value={unit}
                  onChange={(e) => setUnit(e.target.value as Unit)}
                  className="w-full px-2 py-1.5 font-mono text-xs"
                >
                  <option value="mm">mm</option>
                  <option value="in">inches</option>
                  <option value="pt">points (pt)</option>
                </select>
              </label>
            </div>
          )}

          {preset !== 'original' && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-[var(--border-app)] p-2.5">
              <span className="font-bold">Scaling Mode</span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setFit('fit')}
                  style={fit === 'fit' ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' } : { backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn px-2.5 py-1 text-[11px] font-bold"
                >
                  Fit (No Cropping)
                </button>
                <button
                  type="button"
                  onClick={() => setFit('fill')}
                  style={fit === 'fill' ? { backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' } : { backgroundColor: 'var(--bg-muted)' }}
                  className="v-btn px-2.5 py-1 text-[11px] font-bold"
                >
                  Fill Page
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center justify-end gap-2 border-t border-[var(--border-app)] pt-3">
            {selectedCount > 0 && (
              <button
                type="button"
                onClick={() => onApply('selected', buildSpec())}
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="v-btn px-3.5 py-2 text-xs font-extrabold"
              >
                Apply to Selected ({selectedCount})
              </button>
            )}
            <button
              type="button"
              onClick={() => onApply('all', buildSpec())}
              className="v-btn-accent px-4 py-2 text-xs font-extrabold"
            >
              Apply to All {totalActiveCount} Pages
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

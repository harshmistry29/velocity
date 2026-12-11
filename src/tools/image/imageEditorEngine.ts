export interface NormalizedBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const FULL_IMG_CROP: NormalizedBox = { left: 0, top: 0, right: 1, bottom: 1 };

export interface ColorAdjustments {
  exposure: number; // -100..100
  brightness: number; // -100..100
  contrast: number; // -100..100
  highlights: number; // -100..100
  shadows: number; // -100..100
  saturation: number; // -100..100
  vibrance: number; // -100..100
  temperature: number; // -100..100
  tint: number; // -100..100
  hue: number; // -180..180
  sharpen: number; // 0..100
  blur: number; // 0..20
  vignette: number; // -100..100 (positive=dark, negative=white)
  fade: number; // 0..80
  grain: number; // 0..60
}

export const DEFAULT_ADJUSTMENTS: ColorAdjustments = {
  exposure: 0,
  brightness: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  saturation: 0,
  vibrance: 0,
  temperature: 0,
  tint: 0,
  hue: 0,
  sharpen: 0,
  blur: 0,
  vignette: 0,
  fade: 0,
  grain: 0,
};

export type FilterPresetId =
  | 'none'
  | 'auto'
  | 'vivid'
  | 'warm'
  | 'cool'
  | 'vintage'
  | 'matte'
  | 'bw'
  | 'noir'
  | 'sepia'
  | 'cyber'
  | 'pastel'
  | 'doc-clean'
  | 'hdr';

export const FILTER_PRESETS: { id: FilterPresetId; label: string }[] = [
  { id: 'none', label: 'Original' },
  { id: 'auto', label: 'Auto Punch' },
  { id: 'vivid', label: 'Vivid' },
  { id: 'warm', label: 'Golden Warm' },
  { id: 'cool', label: 'Cool Nordic' },
  { id: 'vintage', label: 'Vintage 70s' },
  { id: 'matte', label: 'Matte Film' },
  { id: 'bw', label: 'B&W Classic' },
  { id: 'noir', label: 'Noir Bold' },
  { id: 'sepia', label: 'Sepia' },
  { id: 'cyber', label: 'Neon Split' },
  { id: 'pastel', label: 'Soft Pastel' },
  { id: 'doc-clean', label: 'Doc Clean' },
  { id: 'hdr', label: 'Crisp HDR' },
];

export type StrokeKind = 'pen' | 'highlighter' | 'line' | 'arrow' | 'rect' | 'rect-fill' | 'ellipse' | 'pixelate';

export interface EditorStrokeItem {
  id: string;
  kind: StrokeKind;
  color: string;
  sizeNorm: number; // stroke thickness normalized relative to image width
  opacity: number;
  points: { x: number; y: number }[]; // normalized 0..1 on cropped image
}

export interface EditorTextLayer {
  id: string;
  text: string;
  x: number; // center normalized 0..1
  y: number;
  fontSizeNorm: number; // height normalized relative to image height (e.g. 0.06)
  fontFamily: string;
  color: string;
  bgColor: string; // '' = transparent pill off
  bold: boolean;
  italic: boolean;
  rotation: number;
  opacity: number;
  shadow: boolean;
}

export interface EditorStickerLayer {
  id: string;
  kind: 'emoji' | 'image';
  content: string; // emoji char or object/data URL
  x: number;
  y: number;
  sizeNorm: number; // relative to min(w, h)
  rotation: number;
  opacity: number;
  aspect?: number;
}

export type FrameBackdrop = 'transparent' | 'white' | 'black' | 'cream' | 'gradient-sunset' | 'gradient-ocean' | 'blur-photo';
export type FrameAspectTarget = 'free' | '1:1' | '4:5' | '16:9' | '9:16' | '4:3';

export interface EditorDocumentState {
  rotDeg: number; // 0, 90, 180, 270
  straightenDeg: number; // -45..45
  flipH: boolean;
  flipV: boolean;
  crop: NormalizedBox;
  resizeW: number;
  resizeH: number;
  cornerRadiusPct: number; // 0..50
  adjustments: ColorAdjustments;
  filterPreset: FilterPresetId;
  filterStrength: number; // 0..100
  strokes: EditorStrokeItem[];
  texts: EditorTextLayer[];
  stickers: EditorStickerLayer[];
  framePaddingPct: number; // 0..25
  frameBackdrop: FrameBackdrop;
  frameShadow: boolean;
  frameAspect: FrameAspectTarget;
}

export function createInitialEditorState(naturalW: number, naturalH: number): EditorDocumentState {
  return {
    rotDeg: 0,
    straightenDeg: 0,
    flipH: false,
    flipV: false,
    crop: { ...FULL_IMG_CROP },
    resizeW: Math.max(1, naturalW),
    resizeH: Math.max(1, naturalH),
    cornerRadiusPct: 0,
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    filterPreset: 'none',
    filterStrength: 100,
    strokes: [],
    texts: [],
    stickers: [],
    framePaddingPct: 0,
    frameBackdrop: 'white',
    frameShadow: false,
    frameAspect: 'free',
  };
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

function getPresetAdjust(preset: FilterPresetId): {
  rMul: number; gMul: number; bMul: number;
  rOff: number; gOff: number; bOff: number;
  contrast: number; sat: number; fade: number; mono?: 'bw' | 'noir' | 'sepia'; docClean?: boolean;
} {
  switch (preset) {
    case 'auto': return { rMul: 1.03, gMul: 1.02, bMul: 1.01, rOff: 4, gOff: 4, bOff: 4, contrast: 18, sat: 16, fade: 0 };
    case 'vivid': return { rMul: 1.04, gMul: 1.03, bMul: 1.05, rOff: 0, gOff: 0, bOff: 0, contrast: 20, sat: 42, fade: 0 };
    case 'warm': return { rMul: 1.12, gMul: 1.03, bMul: 0.88, rOff: 8, gOff: 2, bOff: -6, contrast: 10, sat: 18, fade: 4 };
    case 'cool': return { rMul: 0.9, gMul: 1.0, bMul: 1.14, rOff: -4, gOff: 2, bOff: 10, contrast: 12, sat: -8, fade: 2 };
    case 'vintage': return { rMul: 1.1, gMul: 1.02, bMul: 0.84, rOff: 14, gOff: 10, bOff: 16, contrast: -8, sat: -18, fade: 24 };
    case 'matte': return { rMul: 1, gMul: 1, bMul: 1, rOff: 8, gOff: 8, bOff: 10, contrast: 6, sat: -14, fade: 34 };
    case 'bw': return { rMul: 1, gMul: 1, bMul: 1, rOff: 0, gOff: 0, bOff: 0, contrast: 16, sat: 0, fade: 0, mono: 'bw' };
    case 'noir': return { rMul: 1, gMul: 1, bMul: 1, rOff: -4, gOff: -4, bOff: -4, contrast: 48, sat: 0, fade: 0, mono: 'noir' };
    case 'sepia': return { rMul: 1, gMul: 1, bMul: 1, rOff: 0, gOff: 0, bOff: 0, contrast: 8, sat: 0, fade: 10, mono: 'sepia' };
    case 'cyber': return { rMul: 1.08, gMul: 0.92, bMul: 1.18, rOff: 6, gOff: -6, bOff: 14, contrast: 28, sat: 36, fade: 4 };
    case 'pastel': return { rMul: 1.04, gMul: 1.02, bMul: 1.06, rOff: 18, gOff: 16, bOff: 20, contrast: -14, sat: -10, fade: 18 };
    case 'doc-clean': return { rMul: 1, gMul: 1, bMul: 1, rOff: 0, gOff: 0, bOff: 0, contrast: 32, sat: -35, fade: 0, docClean: true };
    case 'hdr': return { rMul: 1.02, gMul: 1.02, bMul: 1.02, rOff: 2, gOff: 2, bOff: 2, contrast: 34, sat: 28, fade: 0 };
    default: return { rMul: 1, gMul: 1, bMul: 1, rOff: 0, gOff: 0, bOff: 0, contrast: 0, sat: 0, fade: 0 };
  }
}

function applyPixelPipeline(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  adj: ColorAdjustments,
  preset: FilterPresetId,
  strengthPct: number
): void {
  const hasAdj =
    Object.values(adj).some((v) => v !== 0) || (preset !== 'none' && strengthPct > 0);
  if (!hasAdj) return;

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  const pBlend = preset === 'none' ? 0 : Math.max(0, Math.min(1, strengthPct / 100));
  const p = getPresetAdjust(preset);

  const expFactor = Math.pow(2, adj.exposure / 65);
  const brightOff = adj.brightness * 1.15 + (p.rOff + p.gOff + p.bOff) * (pBlend / 3);
  const totalContrast = adj.contrast + p.contrast * pBlend;
  const cFactor = (259 * (totalContrast * 1.45 + 255)) / (255 * (259 - totalContrast * 1.45));
  const satScale = Math.max(0, 1 + (adj.saturation + p.sat * pBlend) / 100);
  const vibAmt = adj.vibrance / 100;
  const tempOff = adj.temperature * 0.7;
  const tintOff = adj.tint * 0.65;
  const hueShift = (adj.hue / 360 + 1) % 1;
  const fadeLevel = Math.min(95, adj.fade + p.fade * pBlend);
  const grainAmt = adj.grain * 1.1;

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const origR = d[i], origG = d[i + 1], origB = d[i + 2];
    let r = origR * expFactor;
    let g = origG * expFactor;
    let b = origB * expFactor;

    // Brightness + Temperature + Tint
    r += brightOff + tempOff + tintOff * 0.35;
    g += brightOff - tintOff * 0.55;
    b += brightOff - tempOff + tintOff * 0.35;

    // Filter color tint blend
    if (pBlend > 0) {
      r = r * (1 - pBlend + p.rMul * pBlend) + p.rOff * pBlend * 0.5;
      g = g * (1 - pBlend + p.gMul * pBlend) + p.gOff * pBlend * 0.5;
      b = b * (1 - pBlend + p.bMul * pBlend) + p.bOff * pBlend * 0.5;
    }

    // Shadows & Highlights recovery
    const lum0 = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    if (adj.shadows !== 0 && lum0 < 0.55) {
      const wShadow = Math.pow(1 - lum0 / 0.55, 1.5);
      const lift = adj.shadows * 0.75 * wShadow;
      r += lift; g += lift; b += lift;
    }
    if (adj.highlights !== 0 && lum0 > 0.45) {
      const wHigh = Math.pow((lum0 - 0.45) / 0.55, 1.5);
      const pull = adj.highlights * 0.75 * wHigh;
      r += pull; g += pull; b += pull;
    }

    // Contrast curve
    r = cFactor * (r - 128) + 128;
    g = cFactor * (g - 128) + 128;
    b = cFactor * (b - 128) + 128;

    // Saturation & Vibrance
    if (satScale !== 1 || vibAmt !== 0) {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const localSat = mx > 0 ? (mx - mn) / mx : 0;
      const effSat = satScale + vibAmt * (1 - localSat);
      r = gray + (r - gray) * effSat;
      g = gray + (g - gray) * effSat;
      b = gray + (b - gray) * effSat;
    }

    // Hue shift when non-zero
    if (adj.hue !== 0) {
      const [hh, ss, ll] = rgbToHsl(clampByte(r), clampByte(g), clampByte(b));
      const [nr, ng, nb] = hslToRgb((hh + hueShift) % 1, ss, ll);
      r = nr; g = ng; b = nb;
    }

    // Monochrome / Sepia / Doc-Clean filter passes
    if (p.mono && pBlend > 0) {
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      if (p.mono === 'sepia') {
        const sr = l * 1.07 + 22;
        const sg = l * 0.94 + 8;
        const sb = l * 0.72 - 8;
        r = r * (1 - pBlend) + sr * pBlend;
        g = g * (1 - pBlend) + sg * pBlend;
        b = b * (1 - pBlend) + sb * pBlend;
      } else {
        r = r * (1 - pBlend) + l * pBlend;
        g = g * (1 - pBlend) + l * pBlend;
        b = b * (1 - pBlend) + l * pBlend;
      }
    }
    if (p.docClean && pBlend > 0) {
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      if (l > 185) {
        r = r * (1 - pBlend) + 255 * pBlend;
        g = g * (1 - pBlend) + 255 * pBlend;
        b = b * (1 - pBlend) + 255 * pBlend;
      }
    }

    // Matte Fade (lift black floor)
    if (fadeLevel > 0) {
      const lift = fadeLevel * 0.75;
      const comp = (255 - lift) / 255;
      r = lift + r * comp;
      g = lift + g * comp;
      b = lift + b * comp;
    }

    // Deterministic fast film grain
    if (grainAmt > 0) {
      const n = ((((i * 1103515245 + 12345) >> 16) & 255) - 128) / 128;
      const gOff = n * grainAmt;
      r += gOff; g += gOff; b += gOff;
    }

    d[i] = clampByte(r);
    d[i + 1] = clampByte(g);
    d[i + 2] = clampByte(b);
  }

  // Fast 3x3 unsharp mask sharpen
  if (adj.sharpen > 0) {
    const src = new Uint8ClampedArray(d);
    const amt = (adj.sharpen / 100) * 1.25;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) {
          const center = src[idx + c];
          const avg =
            (src[((y - 1) * w + x) * 4 + c] +
              src[((y + 1) * w + x) * 4 + c] +
              src[(y * w + x - 1) * 4 + c] +
              src[(y * w + x + 1) * 4 + c]) *
            0.25;
          d[idx + c] = clampByte(center + (center - avg) * amt);
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

function drawVignette(ctx: CanvasRenderingContext2D, w: number, h: number, vignette: number): void {
  if (vignette === 0) return;
  const cx = w / 2;
  const cy = h / 2;
  const maxR = Math.hypot(cx, cy);
  const grad = ctx.createRadialGradient(cx, cy, maxR * 0.32, cx, cy, maxR * 0.98);
  const alpha = Math.min(0.88, Math.abs(vignette) / 110);
  const col = vignette > 0 ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha})`;
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, col);
  ctx.save();
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function drawStrokesLayer(ctx: CanvasRenderingContext2D, w: number, h: number, strokes: EditorStrokeItem[]): void {
  for (const st of strokes) {
    if (st.points.length === 0) continue;
    const lw = Math.max(1.5, st.sizeNorm * w);
    ctx.save();
    ctx.globalAlpha = st.opacity;
    ctx.strokeStyle = st.color;
    ctx.fillStyle = st.color;
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const p0 = st.points[0];
    const pLast = st.points[st.points.length - 1];

    if (st.kind === 'pen' || st.kind === 'highlighter') {
      if (st.kind === 'highlighter') {
        ctx.globalAlpha = Math.min(0.42, st.opacity);
        ctx.lineWidth = lw * 2.4;
      }
      ctx.beginPath();
      ctx.moveTo(p0.x * w, p0.y * h);
      for (let i = 1; i < st.points.length; i++) {
        ctx.lineTo(st.points[i].x * w, st.points[i].y * h);
      }
      ctx.stroke();
    } else if (st.kind === 'line' || st.kind === 'arrow') {
      const x1 = p0.x * w, y1 = p0.y * h;
      const x2 = pLast.x * w, y2 = pLast.y * h;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      if (st.kind === 'arrow') {
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const headLen = Math.max(10, lw * 3.4);
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
        ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
        ctx.closePath();
        ctx.fill();
      }
    } else if (st.kind === 'rect' || st.kind === 'rect-fill') {
      const rx = Math.min(p0.x, pLast.x) * w;
      const ry = Math.min(p0.y, pLast.y) * h;
      const rw = Math.abs(pLast.x - p0.x) * w;
      const rh = Math.abs(pLast.y - p0.y) * h;
      if (st.kind === 'rect-fill') ctx.fillRect(rx, ry, rw, rh);
      else ctx.strokeRect(rx, ry, rw, rh);
    } else if (st.kind === 'ellipse') {
      const cx = ((p0.x + pLast.x) / 2) * w;
      const cy = ((p0.y + pLast.y) / 2) * h;
      const rx = Math.max(1, (Math.abs(pLast.x - p0.x) * w) / 2);
      const ry = Math.max(1, (Math.abs(pLast.y - p0.y) * h) / 2);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (st.kind === 'pixelate') {
      const px = Math.max(0, Math.round(Math.min(p0.x, pLast.x) * w));
      const py = Math.max(0, Math.round(Math.min(p0.y, pLast.y) * h));
      const pw = Math.min(w - px, Math.max(4, Math.round(Math.abs(pLast.x - p0.x) * w)));
      const ph = Math.min(h - py, Math.max(4, Math.round(Math.abs(pLast.y - p0.y) * h)));
      const tiny = document.createElement('canvas');
      tiny.width = Math.max(3, Math.round(pw / 16));
      tiny.height = Math.max(3, Math.round(ph / 16));
      const tCtx = tiny.getContext('2d');
      if (tCtx && pw > 2 && ph > 2) {
        tCtx.drawImage(ctx.canvas, px, py, pw, ph, 0, 0, tiny.width, tiny.height);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tiny, 0, 0, tiny.width, tiny.height, px, py, pw, ph);
      }
    }
    ctx.restore();
  }
}

function drawStickersLayer(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  stickers: EditorStickerLayer[],
  loadedImgMap?: Map<string, HTMLImageElement>
): void {
  const minEdge = Math.min(w, h);
  for (const st of stickers) {
    ctx.save();
    ctx.globalAlpha = st.opacity;
    ctx.translate(st.x * w, st.y * h);
    ctx.rotate((st.rotation * Math.PI) / 180);
    const sz = Math.max(14, st.sizeNorm * minEdge);

    if (st.kind === 'emoji') {
      ctx.font = `${sz}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(st.content, 0, 0);
    } else {
      const im = loadedImgMap?.get(st.id);
      if (im) {
        const aspect = im.naturalWidth / Math.max(1, im.naturalHeight);
        const dw = aspect >= 1 ? sz : sz * aspect;
        const dh = aspect >= 1 ? sz / aspect : sz;
        ctx.drawImage(im, -dw / 2, -dh / 2, dw, dh);
      }
    }
    ctx.restore();
  }
}

function drawTextLayers(ctx: CanvasRenderingContext2D, w: number, h: number, texts: EditorTextLayer[]): void {
  for (const t of texts) {
    if (!t.text.trim()) continue;
    const fontPx = Math.max(10, t.fontSizeNorm * h);
    ctx.save();
    ctx.globalAlpha = t.opacity;
    ctx.translate(t.x * w, t.y * h);
    ctx.rotate((t.rotation * Math.PI) / 180);
    ctx.font = `${t.italic ? 'italic ' : ''}${t.bold ? '800 ' : '500 '}${fontPx}px ${t.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const lines = t.text.split('\n');
    const lineH = fontPx * 1.2;
    const maxW = lines.reduce((m, ln) => Math.max(m, ctx.measureText(ln).width), 0);
    const totalH = lines.length * lineH;

    if (t.bgColor) {
      const px = fontPx * 0.45;
      const py = fontPx * 0.25;
      ctx.fillStyle = t.bgColor;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(-maxW / 2 - px, -totalH / 2 - py, maxW + px * 2, totalH + py * 2, Math.min(12, fontPx * 0.25));
      } else {
        ctx.rect(-maxW / 2 - px, -totalH / 2 - py, maxW + px * 2, totalH + py * 2);
      }
      ctx.fill();
    }

    if (t.shadow) {
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = Math.max(3, fontPx * 0.14);
      ctx.shadowOffsetY = Math.max(1, fontPx * 0.06);
    }

    ctx.fillStyle = t.color;
    lines.forEach((ln, idx) => {
      const ly = -totalH / 2 + (idx + 0.5) * lineH;
      ctx.fillText(ln, 0, ly);
    });
    ctx.restore();
  }
}

/**
 * Renders the full non-destructive editor pipeline onto a returned Canvas.
 * Pass `maxPreviewEdge` (e.g. 1100) for fast 60fps interactive scrubbing, or omit for full-resolution export.
 */
export function renderFullEditorCanvas(
  sourceImg: HTMLImageElement,
  state: EditorDocumentState,
  options?: {
    maxPreviewEdge?: number;
    stickerImages?: Map<string, HTMLImageElement>;
    skipCrop?: boolean;
  }
): HTMLCanvasElement {
  const nw = Math.max(1, sourceImg.naturalWidth);
  const nh = Math.max(1, sourceImg.naturalHeight);
  const swap = (state.rotDeg % 180 + 180) % 180 !== 0;
  const rotW = swap ? nh : nw;
  const rotH = swap ? nw : nh;

  const activeCrop = options?.skipCrop ? FULL_IMG_CROP : state.crop;
  const cropSpanW = Math.max(0.04, activeCrop.right - activeCrop.left);
  const cropSpanH = Math.max(0.04, activeCrop.bottom - activeCrop.top);

  let innerW = options?.skipCrop
    ? Math.max(2, Math.round(rotW))
    : Math.max(2, Math.round(state.resizeW > 0 ? state.resizeW : rotW * cropSpanW));
  let innerH = options?.skipCrop
    ? Math.max(2, Math.round(rotH))
    : Math.max(2, Math.round(state.resizeH > 0 ? state.resizeH : rotH * cropSpanH));

  if (options?.maxPreviewEdge && Math.max(innerW, innerH) > options.maxPreviewEdge) {
    const sc = options.maxPreviewEdge / Math.max(innerW, innerH);
    innerW = Math.max(2, Math.round(innerW * sc));
    innerH = Math.max(2, Math.round(innerH * sc));
  }

  // 1. Render base geometry + blur onto inner canvas
  const inner = document.createElement('canvas');
  inner.width = innerW;
  inner.height = innerH;
  const iCtx = inner.getContext('2d', { willReadFrequently: true })!;

  iCtx.save();
  if (state.adjustments.blur > 0) {
    const blurPx = (state.adjustments.blur * Math.max(innerW, innerH)) / 1000;
    iCtx.filter = `blur(${Math.max(0.5, blurPx).toFixed(1)}px)`;
  }

  const sx = innerW / (rotW * cropSpanW);
  const sy = innerH / (rotH * cropSpanH);
  iCtx.scale(sx, sy);
  iCtx.translate(-activeCrop.left * rotW, -activeCrop.top * rotH);
  iCtx.translate(rotW / 2, rotH / 2);
  const totalRad = ((state.rotDeg + state.straightenDeg) * Math.PI) / 180;
  iCtx.rotate(totalRad);
  if (state.straightenDeg !== 0) {
    // Auto-scale slightly to prevent white triangle corners when straightening
    const absA = Math.abs((state.straightenDeg * Math.PI) / 180);
    const zoomFix = Math.cos(absA) + Math.sin(absA) * Math.max(rotW / Math.max(1, rotH), rotH / Math.max(1, rotW));
    const clampedZoom = Math.min(1.65, zoomFix);
    iCtx.scale(clampedZoom, clampedZoom);
  }
  iCtx.scale(state.flipH ? -1 : 1, state.flipV ? -1 : 1);
  iCtx.drawImage(sourceImg, -nw / 2, -nh / 2, nw, nh);
  iCtx.restore();

  // 2. Pixel adjustments & color preset filters + vignette
  applyPixelPipeline(iCtx, innerW, innerH, state.adjustments, state.filterPreset, state.filterStrength);
  drawVignette(iCtx, innerW, innerH, state.adjustments.vignette);

  // 3. Draw annotations, pixelate blur boxes, stickers & text layers
  if (!options?.skipCrop) {
    drawStrokesLayer(iCtx, innerW, innerH, state.strokes);
    drawStickersLayer(iCtx, innerW, innerH, state.stickers, options?.stickerImages);
    drawTextLayers(iCtx, innerW, innerH, state.texts);
  }

  // 4. Optional rounded corners & outer frame/aspect backdrop
  const needsOuterCanvas =
    !options?.skipCrop &&
    (state.framePaddingPct > 0 || state.frameAspect !== 'free' || state.cornerRadiusPct > 0);
  if (!needsOuterCanvas) return inner;

  const padPx = Math.round(Math.min(innerW, innerH) * (state.framePaddingPct / 100));
  let outW = innerW + padPx * 2;
  let outH = innerH + padPx * 2;

  if (state.frameAspect !== 'free') {
    const [aw, ah] = state.frameAspect.split(':').map(Number);
    const ratio = aw / ah;
    if (outW / outH < ratio) outW = Math.round(outH * ratio);
    else outH = Math.round(outW / ratio);
  }

  const outer = document.createElement('canvas');
  outer.width = outW;
  outer.height = outH;
  const oCtx = outer.getContext('2d')!;

  if (state.frameBackdrop === 'white') {
    oCtx.fillStyle = '#ffffff';
    oCtx.fillRect(0, 0, outW, outH);
  } else if (state.frameBackdrop === 'black') {
    oCtx.fillStyle = '#0f172a';
    oCtx.fillRect(0, 0, outW, outH);
  } else if (state.frameBackdrop === 'cream') {
    oCtx.fillStyle = '#f8f4e8';
    oCtx.fillRect(0, 0, outW, outH);
  } else if (state.frameBackdrop === 'gradient-sunset') {
    const g = oCtx.createLinearGradient(0, 0, outW, outH);
    g.addColorStop(0, '#f43f5e');
    g.addColorStop(0.5, '#f59e0b');
    g.addColorStop(1, '#8b5cf6');
    oCtx.fillStyle = g;
    oCtx.fillRect(0, 0, outW, outH);
  } else if (state.frameBackdrop === 'gradient-ocean') {
    const g = oCtx.createLinearGradient(0, 0, outW, outH);
    g.addColorStop(0, '#0ea5e9');
    g.addColorStop(1, '#6366f1');
    oCtx.fillStyle = g;
    oCtx.fillRect(0, 0, outW, outH);
  } else if (state.frameBackdrop === 'blur-photo') {
    oCtx.save();
    const coverScale = Math.max(outW / innerW, outH / innerH) * 1.15;
    oCtx.filter = `blur(${Math.max(14, Math.round(Math.max(outW, outH) * 0.03))}px) brightness(0.88)`;
    const bw = innerW * coverScale;
    const bh = innerH * coverScale;
    oCtx.drawImage(inner, (outW - bw) / 2, (outH - bh) / 2, bw, bh);
    oCtx.restore();
  }

  const drawX = Math.round((outW - innerW) / 2);
  const drawY = Math.round((outH - innerH) / 2);
  const radiusPx = Math.round(Math.min(innerW, innerH) * (state.cornerRadiusPct / 100));

  oCtx.save();
  if (state.frameShadow && (state.framePaddingPct > 0 || state.frameAspect !== 'free')) {
    oCtx.shadowColor = 'rgba(0,0,0,0.34)';
    oCtx.shadowBlur = Math.max(12, Math.round(Math.min(innerW, innerH) * 0.04));
    oCtx.shadowOffsetY = Math.max(4, Math.round(Math.min(innerW, innerH) * 0.015));
  }
  if (radiusPx > 0 && typeof oCtx.roundRect === 'function') {
    oCtx.beginPath();
    oCtx.roundRect(drawX, drawY, innerW, innerH, radiusPx);
    oCtx.fillStyle = '#000';
    if (state.frameShadow) oCtx.fill();
    oCtx.shadowColor = 'transparent';
    oCtx.clip();
  }
  oCtx.drawImage(inner, drawX, drawY, innerW, innerH);
  oCtx.restore();

  return outer;
}

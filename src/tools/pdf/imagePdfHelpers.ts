import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib';
import {
  type NormalizedCrop,
  isCropModified,
} from './organizePdfHelpers';
import { canvasToBlob, loadImageFromUrl } from '../../utils/fileHelpers';
import { yieldToUiFrame } from './pdfThumb';

export type ImageEnhancePreset = 'original' | 'auto-scan' | 'bw-doc' | 'grayscale';

export type PdfPageSizePreset = 'a4' | 'letter' | 'legal' | 'square' | 'fit';
export type PdfOrientationMode = 'auto' | 'portrait' | 'landscape';
export type PdfFitMode = 'contain' | 'cover' | 'original';
export type PdfQualityPreset = 'lossless' | 'balanced' | 'compact';
export type PdfMatteTheme = 'white' | 'cream' | 'dark';

export interface ImagePdfItem {
  uid: string;
  file: File;
  objectUrl: string;
  previewUrl: string;
  naturalW: number;
  naturalH: number;
  rot: number;
  flipH: boolean;
  flipV: boolean;
  crop: NormalizedCrop | null;
  filter: ImageEnhancePreset;
  caption: string;
  excluded?: boolean;
}

export interface ImagesToPdfConfig {
  title?: string;
  pageSize: PdfPageSizePreset;
  orientation: PdfOrientationMode;
  fitMode: PdfFitMode;
  marginPt: number;
  qualityPreset: PdfQualityPreset;
  matte: PdfMatteTheme;
  addBorderFrame: boolean;
  showPageNumbers: boolean;
  showCaptions: boolean;
}

const MATTE_RGB: Record<PdfMatteTheme, [number, number, number]> = {
  white: [1, 1, 1],
  cream: [0.976, 0.965, 0.935],
  dark: [0.09, 0.1, 0.12],
};

const PAGE_DIMS_PT: Record<Exclude<PdfPageSizePreset, 'fit'>, [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
  legal: [612, 1008],
  square: [640, 640],
};

/** Returns transformed output pixel dimensions after rotation & crop. */
export function getEffectiveImageDims(item: Pick<ImagePdfItem, 'naturalW' | 'naturalH' | 'rot' | 'crop'>): {
  width: number;
  height: number;
} {
  const norm = ((item.rot % 360) + 360) % 360;
  const swap = norm === 90 || norm === 270;
  const rw = swap ? item.naturalH : item.naturalW;
  const rh = swap ? item.naturalW : item.naturalH;
  const c = item.crop ?? { left: 0, top: 0, right: 1, bottom: 1 };
  return {
    width: Math.max(1, Math.round(rw * Math.max(0.05, c.right - c.left))),
    height: Math.max(1, Math.round(rh * Math.max(0.05, c.bottom - c.top))),
  };
}

function applyScanFilterToCanvas(ctx: CanvasRenderingContext2D, w: number, h: number, preset: ImageEnhancePreset): void {
  if (preset === 'original') return;
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  if (preset === 'grayscale') {
    for (let i = 0; i < d.length; i += 4) {
      const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      d[i] = d[i + 1] = d[i + 2] = lum;
    }
  } else if (preset === 'bw-doc') {
    // Document scanner curve: lift gray paper shadows toward crisp white while darkening ink
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      let out: number;
      if (lum > 188) {
        out = 255;
      } else {
        out = Math.max(0, Math.min(255, Math.round((lum - 32) * 1.48)));
      }
      d[i] = d[i + 1] = d[i + 2] = out;
    }
  } else if (preset === 'auto-scan') {
    // Crisp white balance + gentle contrast boost while preserving color photos/stamps
    const factor = 1.18;
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const lift = lum > 195 ? (lum - 195) * 0.45 : 0;
      for (let c = 0; c < 3; c++) {
        const centered = (d[i + c] - 128) * factor + 128 + 8 + lift;
        d[i + c] = Math.max(0, Math.min(255, Math.round(centered)));
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Renders an image with rotation, flips, normalized crop, and enhancement filter onto an offscreen canvas.
 */
export async function renderEditedImageToCanvas(
  srcUrl: string,
  opts: {
    rot: number;
    flipH: boolean;
    flipV: boolean;
    crop: NormalizedCrop | null;
    filter: ImageEnhancePreset;
    maxEdgePx?: number;
    whiteBg?: boolean;
  }
): Promise<HTMLCanvasElement> {
  const img = await loadImageFromUrl(srcUrl);
  const nw = Math.max(1, img.naturalWidth || img.width);
  const nh = Math.max(1, img.naturalHeight || img.height);
  const norm = ((opts.rot % 360) + 360) % 360;
  const swap = norm === 90 || norm === 270;

  const rotW = swap ? nh : nw;
  const rotH = swap ? nw : nh;
  const c = opts.crop ?? { left: 0, top: 0, right: 1, bottom: 1 };

  const rawOutW = Math.max(2, Math.round(rotW * Math.max(0.05, c.right - c.left)));
  const rawOutH = Math.max(2, Math.round(rotH * Math.max(0.05, c.bottom - c.top)));
  const scale = opts.maxEdgePx && Math.max(rawOutW, rawOutH) > opts.maxEdgePx
    ? opts.maxEdgePx / Math.max(rawOutW, rawOutH)
    : 1;

  const outW = Math.max(2, Math.round(rawOutW * scale));
  const outH = Math.max(2, Math.round(rawOutH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: opts.filter !== 'original' });
  if (!ctx) return canvas;

  if (opts.whiteBg) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
  }

  // Transform coordinates so rotated + flipped full image is clipped cleanly to [crop.left..right, top..bottom]
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-c.left * rotW, -c.top * rotH);
  ctx.translate(rotW / 2, rotH / 2);
  ctx.rotate((norm * Math.PI) / 180);
  ctx.scale(opts.flipH ? -1 : 1, opts.flipV ? -1 : 1);
  ctx.drawImage(img, -nw / 2, -nh / 2, nw, nh);
  ctx.restore();

  if (opts.filter !== 'original') {
    applyScanFilterToCanvas(ctx, outW, outH, opts.filter);
  }
  return canvas;
}

/** Generates a compact card thumbnail reflecting rotation, flip, crop, and scan filter. */
export async function generateItemThumbnailUrl(item: {
  objectUrl: string;
  rot: number;
  flipH: boolean;
  flipV: boolean;
  crop: NormalizedCrop | null;
  filter: ImageEnhancePreset;
}): Promise<string> {
  if (
    item.rot % 360 === 0 &&
    !item.flipH &&
    !item.flipV &&
    !isCropModified(item.crop) &&
    item.filter === 'original'
  ) {
    return item.objectUrl;
  }
  const canvas = await renderEditedImageToCanvas(item.objectUrl, {
    rot: item.rot,
    flipH: item.flipH,
    flipV: item.flipV,
    crop: item.crop,
    filter: item.filter,
    maxEdgePx: 420,
    whiteBg: false,
  });
  return canvas.toDataURL('image/jpeg', 0.86);
}

/**
 * Builds the multi-page PDF from edited, ordered image cards with progress reporting.
 */
export async function buildImagesToPdfBytes(
  items: ImagePdfItem[],
  config: ImagesToPdfConfig,
  onProgress?: (idx: number, total: number, detail: string) => void
): Promise<Uint8Array> {
  const active = items.filter((it) => !it.excluded);
  const doc = await PDFDocument.create();
  if (config.title) doc.setTitle(config.title);

  const font = (config.showPageNumbers || config.showCaptions)
    ? await doc.embedFont(StandardFonts.Helvetica)
    : null;

  const matteColor = MATTE_RGB[config.matte] ?? MATTE_RGB.white;
  const isDarkMatte = config.matte === 'dark';

  for (let i = 0; i < active.length; i++) {
    const it = active[i];
    onProgress?.(i + 1, active.length, `Processing image ${i + 1} of ${active.length} (${it.file.name})...`);
    await yieldToUiFrame();

    const untouched =
      it.rot % 360 === 0 &&
      !it.flipH &&
      !it.flipV &&
      !isCropModified(it.crop) &&
      it.filter === 'original';

    let embedded;
    if (
      untouched &&
      config.qualityPreset === 'lossless' &&
      (it.file.type === 'image/jpeg' || it.file.type === 'image/jpg' || it.file.type === 'image/png')
    ) {
      const raw = await it.file.arrayBuffer();
      embedded = it.file.type === 'image/png' ? await doc.embedPng(raw) : await doc.embedJpg(raw);
    } else {
      const maxEdge =
        config.qualityPreset === 'compact'
          ? 1600
          : config.qualityPreset === 'balanced'
            ? 2400
            : undefined;
      const encodeAsPng = untouched || it.file.type === 'image/png';
      const wantLosslessPng = config.qualityPreset === 'lossless' && encodeAsPng && it.filter === 'original';
      const canvas = await renderEditedImageToCanvas(it.objectUrl, {
        rot: it.rot,
        flipH: it.flipH,
        flipV: it.flipV,
        crop: it.crop,
        filter: it.filter,
        maxEdgePx: maxEdge,
        whiteBg: !wantLosslessPng,
      });

      if (wantLosslessPng) {
        const blob = await canvasToBlob(canvas, 'image/png', 1);
        embedded = await doc.embedPng(await blob.arrayBuffer());
      } else {
        const q = config.qualityPreset === 'compact' ? 0.72 : config.qualityPreset === 'balanced' ? 0.88 : 0.94;
        const blob = await canvasToBlob(canvas, 'image/jpeg', q);
        embedded = await doc.embedJpg(await blob.arrayBuffer());
      }
    }

    const iw = embedded.width;
    const ih = embedded.height;
    const margin = Math.max(0, config.marginPt);
    const footerReserve = config.showPageNumbers || config.showCaptions ? 20 : 0;

    let pw: number;
    let ph: number;
    if (config.pageSize === 'fit') {
      // Scale pixel count reasonably so massive 4000px phone photos become legible ~792-1200pt pages instead of giant 4000pt posters
      const maxFitPt = 1100;
      const fitScale = Math.max(iw, ih) > maxFitPt ? maxFitPt / Math.max(iw, ih) : 1;
      pw = iw * fitScale + margin * 2;
      ph = ih * fitScale + margin * 2 + footerReserve;
    } else {
      const [baseW, baseH] = PAGE_DIMS_PT[config.pageSize];
      const wantLandscape =
        config.orientation === 'landscape' ||
        (config.orientation === 'auto' && iw > ih && config.pageSize !== 'square');
      pw = wantLandscape ? Math.max(baseW, baseH) : Math.min(baseW, baseH);
      ph = wantLandscape ? Math.min(baseW, baseH) : Math.max(baseW, baseH);
    }

    const page = doc.addPage([pw, ph]);

    // Page matte fill when non-white
    if (config.matte !== 'white') {
      page.drawRectangle({
        x: 0,
        y: 0,
        width: pw,
        height: ph,
        color: rgb(matteColor[0], matteColor[1], matteColor[2]),
      });
    }

    const boxW = Math.max(20, pw - margin * 2);
    const boxH = Math.max(20, ph - margin * 2 - footerReserve);
    const boxX = margin;
    const boxY = margin + footerReserve;

    let drawW: number;
    let drawH: number;
    if (config.pageSize === 'fit') {
      drawW = boxW;
      drawH = boxH;
    } else if (config.fitMode === 'cover') {
      const sc = Math.max(boxW / iw, boxH / ih);
      drawW = iw * sc;
      drawH = ih * sc;
    } else if (config.fitMode === 'original') {
      const ptScale = Math.min(1, boxW / iw, boxH / ih);
      drawW = iw * ptScale;
      drawH = ih * ptScale;
    } else {
      const sc = Math.min(boxW / iw, boxH / ih);
      drawW = iw * sc;
      drawH = ih * sc;
    }

    const drawX = boxX + (boxW - drawW) / 2;
    const drawY = boxY + (boxH - drawH) / 2;

    page.drawImage(embedded, {
      x: drawX,
      y: drawY,
      width: drawW,
      height: drawH,
    });

    if (config.addBorderFrame) {
      page.drawRectangle({
        x: Math.max(0.5, drawX),
        y: Math.max(0.5, drawY),
        width: Math.min(pw - 1, drawW),
        height: Math.min(ph - 1, drawH),
        borderWidth: 1,
        borderColor: isDarkMatte ? rgb(0.32, 0.35, 0.42) : rgb(0.75, 0.78, 0.84),
      });
    }

    if (font && (config.showCaptions || config.showPageNumbers)) {
      const textCol = isDarkMatte ? rgb(0.75, 0.78, 0.84) : rgb(0.42, 0.46, 0.52);
      if (config.showCaptions && it.caption.trim()) {
        const cap = it.caption.trim().replace(/[^\x20-\x7E]/g, '?').slice(0, 80);
        page.drawText(cap, {
          x: margin,
          y: Math.max(8, margin * 0.45),
          size: 8.5,
          font,
          color: textCol,
        });
      }
      if (config.showPageNumbers) {
        const lbl = `${i + 1} / ${active.length}`;
        const lw = font.widthOfTextAtSize(lbl, 8.5);
        page.drawText(lbl, {
          x: config.showCaptions && it.caption.trim() ? pw - margin - lw : (pw - lw) / 2,
          y: Math.max(8, margin * 0.45),
          size: 8.5,
          font,
          color: textCol,
        });
      }
    }
  }

  onProgress?.(active.length, active.length, 'Saving optimized PDF document...');
  await yieldToUiFrame();
  return doc.save({ useObjectStreams: true });
}

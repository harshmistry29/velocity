import { PDFDocument, type PDFPage, degrees } from '@cantoo/pdf-lib';
import { yieldToUiFrame } from './pdfThumb';

/** Normalized visual crop box in current visual screen orientation (0..1 from top-left). */
export interface NormalizedCrop {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const FULL_CROP: NormalizedCrop = { left: 0, top: 0, right: 1, bottom: 1 };

export type PageSizePresetId =
  | 'original'
  | 'a4-portrait'
  | 'a4-landscape'
  | 'letter-portrait'
  | 'letter-landscape'
  | 'legal-portrait'
  | 'match-first'
  | 'custom';

export interface PageResizeSpec {
  preset: PageSizePresetId;
  label: string;
  widthPt?: number;
  heightPt?: number;
  fit: 'fit' | 'fill';
}

export const PAGE_SIZE_PRESETS: {
  id: PageSizePresetId;
  label: string;
  shortLabel: string;
  dimsPt?: [number, number];
  desc: string;
}[] = [
  { id: 'original', label: 'Original Size', shortLabel: 'Orig', desc: 'Keep original (or cropped) size' },
  { id: 'a4-portrait', label: 'A4 Portrait', shortLabel: 'A4', dimsPt: [595.28, 841.89], desc: '210 × 297 mm' },
  { id: 'a4-landscape', label: 'A4 Landscape', shortLabel: 'A4-L', dimsPt: [841.89, 595.28], desc: '297 × 210 mm' },
  { id: 'letter-portrait', label: 'US Letter', shortLabel: 'Letter', dimsPt: [612, 792], desc: '8.5 × 11 in' },
  { id: 'letter-landscape', label: 'US Letter Landscape', shortLabel: 'Letter-L', dimsPt: [792, 612], desc: '11 × 8.5 in' },
  { id: 'legal-portrait', label: 'US Legal', shortLabel: 'Legal', dimsPt: [612, 1008], desc: '8.5 × 14 in' },
  { id: 'match-first', label: 'Match Page 1', shortLabel: 'Match P1', desc: 'Normalize to Page 1 size' },
  { id: 'custom', label: 'Custom Dimensions', shortLabel: 'Custom', desc: 'Enter exact width × height' },
];

export interface OrganizePageItem {
  uid: string;
  /** 1-based original page number, or 0 for an inserted blank page */
  pageNum: number;
  isBlank?: boolean;
  /** Soft-deleted in-place: stays visible as excluded card until restored or permanently removed */
  excluded?: boolean;
  /** Additional clockwise rotation in degrees (0, 90, 180, 270) */
  rot: number;
  /** Normalized crop in current visual orientation (0..1) */
  crop: NormalizedCrop | null;
  /** Target resize spec (null = original) */
  resize: PageResizeSpec | null;
  /** Original page width x height in points (already accounting for source rotation) */
  origDimsPt?: [number, number];
}

export function isCropModified(crop: NormalizedCrop | null): boolean {
  if (!crop) return false;
  return (
    crop.left > 0.002 ||
    crop.top > 0.002 ||
    crop.right < 0.998 ||
    crop.bottom < 0.998
  );
}

/** Rotates a visual NormalizedCrop clockwise by +90° or -90° so it stays aligned with the card preview. */
export function rotateNormalizedCrop(
  crop: NormalizedCrop | null,
  deltaDeg: number
): NormalizedCrop | null {
  if (!crop) return null;
  const norm = ((deltaDeg % 360) + 360) % 360;
  let c = { ...crop };
  const steps = Math.round(norm / 90) % 4;
  for (let i = 0; i < steps; i++) {
    c = {
      left: 1 - c.bottom,
      right: 1 - c.top,
      top: c.left,
      bottom: c.right,
    };
  }
  return c;
}

/**
 * Maps a visual screen NormalizedCrop (with totalDeg clockwise rotation) into
 * the source PDF page's unrotated user-space bounding box { left, bottom, right, top }.
 */
export function mapVisualCropToPdfBox(
  cropBox: { x: number; y: number; width: number; height: number },
  totalDegCW: number,
  crop: NormalizedCrop
): { left: number; bottom: number; right: number; top: number } {
  const rot = ((totalDegCW % 360) + 360) % 360;

  const mapPt = (vx: number, vy: number): [number, number] => {
    switch (rot) {
      case 90:
        return [vy, vx];
      case 180:
        return [1 - vx, vy];
      case 270:
        return [1 - vy, 1 - vx];
      default:
        return [vx, 1 - vy];
    }
  };

  const [ux1, uy1] = mapPt(crop.left, crop.top);
  const [ux2, uy2] = mapPt(crop.right, crop.bottom);

  const uMinX = Math.min(ux1, ux2);
  const uMaxX = Math.max(ux1, ux2);
  const uMinY = Math.min(uy1, uy2);
  const uMaxY = Math.max(uy1, uy2);

  return {
    left: cropBox.x + uMinX * cropBox.width,
    right: cropBox.x + uMaxX * cropBox.width,
    bottom: cropBox.y + uMinY * cropBox.height,
    top: cropBox.y + uMaxY * cropBox.height,
  };
}

function drawRotatedEmbeddedPage(
  targetPage: PDFPage,
  embedded: Awaited<ReturnType<PDFDocument['embedPage']>>,
  targetW: number,
  targetH: number,
  totalDegCW: number,
  fit: 'fit' | 'fill'
) {
  const rot = ((totalDegCW % 360) + 360) % 360;
  const ew = Math.max(1, embedded.width);
  const eh = Math.max(1, embedded.height);

  const visualW = rot === 90 || rot === 270 ? eh : ew;
  const visualH = rot === 90 || rot === 270 ? ew : eh;

  const scale =
    fit === 'fill'
      ? Math.max(targetW / visualW, targetH / visualH)
      : Math.min(targetW / visualW, targetH / visualH);

  const drawnW = visualW * scale;
  const drawnH = visualH * scale;
  const dx = (targetW - drawnW) / 2;
  const dy = (targetH - drawnH) / 2;

  let x = dx;
  let y = dy;
  let pdfDrawRot = 0;

  if (rot === 90) {
    x = dx;
    y = dy + ew * scale;
    pdfDrawRot = -90;
  } else if (rot === 180) {
    x = dx + ew * scale;
    y = dy + eh * scale;
    pdfDrawRot = -180;
  } else if (rot === 270) {
    x = dx + eh * scale;
    y = dy;
    pdfDrawRot = -270;
  }

  targetPage.drawPage(embedded, {
    x,
    y,
    xScale: scale,
    yScale: scale,
    rotate: degrees(pdfDrawRot),
  });
}

export async function buildOrganizedPdfBytes(
  sourceFile: File,
  items: OrganizePageItem[],
  onProgress?: (done: number, total: number) => void
): Promise<Uint8Array> {
  const src = await PDFDocument.load(await sourceFile.arrayBuffer(), { ignoreEncryption: true });
  const out = await PDFDocument.create();
  const srcPages = src.getPages();

  // Compute "Match Page 1" target dimensions if any page uses it
  const firstNonBlank = items.find((it) => !it.isBlank && it.pageNum >= 1);
  let matchFirstDims: [number, number] = [595.28, 841.89];
  if (firstNonBlank && srcPages[firstNonBlank.pageNum - 1]) {
    const p1 = srcPages[firstNonBlank.pageNum - 1];
    const box = p1.getCropBox();
    const rot = ((p1.getRotation().angle + firstNonBlank.rot) % 360 + 360) % 360;
    matchFirstDims = rot === 90 || rot === 270 ? [box.height, box.width] : [box.width, box.height];
  }

  for (let i = 0; i < items.length; i++) {
    const item = items[i];

    // Resolve target page size if resize requested
    let targetDims: [number, number] | null = null;
    if (item.resize && item.resize.preset !== 'original') {
      if (item.resize.preset === 'match-first') {
        targetDims = matchFirstDims;
      } else if (item.resize.widthPt && item.resize.heightPt) {
        targetDims = [item.resize.widthPt, item.resize.heightPt];
      }
    }

    if (item.isBlank || item.pageNum < 1) {
      const [bw, bh] = targetDims ?? matchFirstDims;
      out.addPage([bw, bh]);
    } else {
      const srcPage = srcPages[item.pageNum - 1];
      const baseRot = ((srcPage.getRotation().angle % 360) + 360) % 360;
      const totalRot = (baseRot + item.rot) % 360;
      const hasCrop = isCropModified(item.crop);

      if (!targetDims && !hasCrop) {
        // Fast lossless copy preserving annotations & links
        const [copied] = await out.copyPages(src, [item.pageNum - 1]);
        if (item.rot !== 0) {
          copied.setRotation(degrees(totalRot));
        }
        out.addPage(copied);
      } else if (!targetDims && hasCrop && item.crop) {
        // Lossless crop + rotation via CropBox & MediaBox
        const [copied] = await out.copyPages(src, [item.pageNum - 1]);
        const box = copied.getCropBox();
        const mapped = mapVisualCropToPdfBox(box, totalRot, item.crop);
        const cw = Math.max(10, mapped.right - mapped.left);
        const ch = Math.max(10, mapped.top - mapped.bottom);
        copied.setCropBox(mapped.left, mapped.bottom, cw, ch);
        copied.setMediaBox(mapped.left, mapped.bottom, cw, ch);
        if (item.rot !== 0) {
          copied.setRotation(degrees(totalRot));
        }
        out.addPage(copied);
      } else if (targetDims) {
        // Resize (with optional crop & rotation) using lossless vector Form XObject embedding
        const [tw, th] = targetDims;
        const box = srcPage.getCropBox();
        const bb =
          hasCrop && item.crop
            ? mapVisualCropToPdfBox(box, totalRot, item.crop)
            : {
                left: box.x,
                bottom: box.y,
                right: box.x + box.width,
                top: box.y + box.height,
              };

        try {
          const embedded = await out.embedPage(srcPage, bb);
          const page = out.addPage([tw, th]);
          drawRotatedEmbeddedPage(page, embedded, tw, th, totalRot, item.resize?.fit ?? 'fit');
        } catch {
          // Empty/blank source pages throw MissingPageContentsEmbeddingError in embedPage
          out.addPage([tw, th]);
        }
      }
    }

    if (onProgress && ((i + 1) % 5 === 0 || i === items.length - 1)) {
      onProgress(i + 1, items.length);
      await yieldToUiFrame();
    }
  }

  return out.save({ useObjectStreams: true });
}

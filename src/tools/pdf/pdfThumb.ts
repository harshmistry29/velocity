import { pdfjsLib } from '../../utils/pdfClient';

type PdfDocProxy = Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>;

export const yieldToUiFrame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 0));
  });

export async function renderPageThumbFromProxy(
  pdf: PdfDocProxy,
  pageNumber: number,
  targetWidth = 180,
  maxScale = 1.6
): Promise<string | null> {
  try {
    const page = await pdf.getPage(pageNumber);
    const vp0 = page.getViewport({ scale: 1 });
    const scale = Math.min(maxScale, targetWidth / Math.max(1, vp0.width));
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
    return canvas.toDataURL('image/jpeg', 0.8);
  } catch {
    return null;
  }
}

/**
 * Renders the first page of a PDF file to a compact JPEG data URL for card previews.
 */
export async function renderPdfFirstPageThumbnail(
  file: File,
  targetWidth = 180
): Promise<string | null> {
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    const pdf = await pdfjsLib.getDocument({ data }).promise;
    const url = await renderPageThumbFromProxy(pdf, 1, targetWidth);
    void pdf.cleanup();
    return url;
  } catch {
    return null;
  }
}

/**
 * Renders a crisp high-resolution preview of a single PDF page for zoom and visual cropping.
 */
export async function renderHighResPagePreview(
  file: File,
  pageNumber: number,
  targetWidth = 820
): Promise<string | null> {
  let pdf: PdfDocProxy | null = null;
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    pdf = await pdfjsLib.getDocument({ data }).promise;
    return await renderPageThumbFromProxy(pdf, pageNumber, targetWidth, 2.5);
  } catch {
    return null;
  } finally {
    if (pdf) void pdf.cleanup();
  }
}

/**
 * Streams rendered page thumbnails from a single PDF load without blocking UI frames.
 */
export async function streamPdfPageThumbnails(
  file: File,
  totalPages: number,
  onPageThumb: (pageNumber: number, thumbUrl: string | null) => void,
  options?: { targetWidth?: number; signal?: AbortSignal }
): Promise<void> {
  let pdf: PdfDocProxy | null = null;
  let lastDone = 0;
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    if (options?.signal?.aborted) return;
    pdf = await pdfjsLib.getDocument({ data }).promise;
    const width = options?.targetWidth ?? 240;

    for (let p = 1; p <= Math.min(totalPages, pdf.numPages); p++) {
      if (options?.signal?.aborted) return;
      const url = await renderPageThumbFromProxy(pdf, p, width);
      if (options?.signal?.aborted) return;
      lastDone = p;
      onPageThumb(p, url);
      await yieldToUiFrame();
    }
  } catch {
    // Ensure remaining pages mark as null instead of spinning forever
    for (let p = lastDone + 1; p <= totalPages; p++) {
      if (options?.signal?.aborted) return;
      onPageThumb(p, null);
    }
  } finally {
    if (pdf) void pdf.cleanup();
  }
}

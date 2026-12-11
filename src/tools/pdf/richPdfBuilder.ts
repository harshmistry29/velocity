import { PDFDocument, type PDFFont, type PDFImage, type PDFPage, StandardFonts, rgb } from '@cantoo/pdf-lib';
import { toJpeg } from 'html-to-image';
import { yieldToUiFrame } from './pdfThumb';

export interface RichPdfOptions {
  title?: string;
  pageSize?: 'a4' | 'letter';
  landscape?: boolean;
  baseFontSize?: number;
  marginPt?: number;
  showPageNumbers?: boolean;
}

interface TextStyle {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  code: boolean;
  link: boolean;
  color?: [number, number, number];
}

interface TextRun {
  text: string;
  style: TextStyle;
}

type AlignMode = 'left' | 'center' | 'right';

const DEFAULT_STYLE: TextStyle = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  code: false,
  link: false,
};

const UNICODE_REPLACEMENTS: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u2013': '-',
  '\u2014': '--',
  '\u2026': '...',
  '\u2192': '->',
  '\u2190': '<-',
  '\u2194': '<->',
  '\u2713': '[x]',
  '\u2714': '[x]',
  '\u2717': '[ ]',
  '\u20B9': 'Rs.',
  '\u2248': '~=',
  '\u2264': '<=',
  '\u2265': '>=',
  '\u00A0': ' ',
  '\u200B': '',
};

function sanitizeForFont(text: string, font: PDFFont): string {
  let out = '';
  for (const ch of text) {
    const mapped = UNICODE_REPLACEMENTS[ch] ?? ch;
    for (const sub of mapped) {
      try {
        font.encodeText(sub);
        out += sub;
      } catch {
        // Fallback replacement for characters outside WinAnsi range
        out += '?';
      }
    }
  }
  return out;
}

function parseCssColor(raw: string | null | undefined): [number, number, number] | undefined {
  if (!raw) return undefined;
  const s = raw.trim().toLowerCase();
  if (s === 'transparent' || s === 'none') return undefined;
  if (s.startsWith('#')) {
    const clean = s.slice(1);
    const hex = clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean;
    const n = parseInt(hex, 16);
    if (!Number.isNaN(n) && hex.length === 6) {
      return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    }
  }
  const m = s.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\)/);
  if (m) {
    const alpha = m[4] !== undefined ? parseFloat(m[4]) : 1;
    if (alpha <= 0.02) return undefined;
    return [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255];
  }
  return undefined;
}

async function embedImageSrc(doc: PDFDocument, src: string): Promise<PDFImage | null> {
  try {
    if (src.startsWith('data:image/jpeg') || src.startsWith('data:image/jpg')) {
      const res = await fetch(src);
      return await doc.embedJpg(await res.arrayBuffer());
    }
    if (src.startsWith('data:image/png')) {
      const res = await fetch(src);
      return await doc.embedPng(await res.arrayBuffer());
    }
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Image load failed'));
      img.src = src;
    });
    const c = document.createElement('canvas');
    c.width = Math.max(1, img.naturalWidth);
    c.height = Math.max(1, img.naturalHeight);
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
    if (!blob) return null;
    return await doc.embedPng(await blob.arrayBuffer());
  } catch {
    return null;
  }
}

function getAlignment(el: Element): AlignMode {
  const inline = (el as HTMLElement).style?.textAlign;
  const attr = el.getAttribute('align');
  const cls = el.getAttribute('class') ?? '';
  const val = (inline || attr || '').toLowerCase();
  if (val === 'center' || cls.includes('vel-center')) return 'center';
  if (val === 'right' || cls.includes('vel-right')) return 'right';
  return 'left';
}

function collectInlineRuns(node: Node, inherited: TextStyle): TextRun[] {
  if (node.nodeType === Node.TEXT_NODE) {
    const raw = (node.textContent ?? '').replace(/\s+/g, ' ');
    if (!raw) return [];
    return [{ text: raw, style: inherited }];
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return [];
  const el = node as Element;
  const tag = el.tagName.toLowerCase();

  if (tag === 'br') {
    return [{ text: '\n', style: inherited }];
  }
  if (tag === 'img') {
    return [];
  }

  const nextStyle: TextStyle = { ...inherited };
  if (tag === 'strong' || tag === 'b' || tag === 'th') nextStyle.bold = true;
  if (tag === 'em' || tag === 'i') nextStyle.italic = true;
  if (tag === 'u') nextStyle.underline = true;
  if (tag === 's' || tag === 'del' || tag === 'strike') nextStyle.strike = true;
  if (tag === 'code' || tag === 'kbd') nextStyle.code = true;
  if (tag === 'a') {
    nextStyle.link = true;
    nextStyle.underline = true;
    nextStyle.color = [0.12, 0.36, 0.82];
  }

  const inlineStyle = (el as HTMLElement).style;
  if (inlineStyle) {
    if (inlineStyle.fontWeight === 'bold' || Number(inlineStyle.fontWeight) >= 600) {
      nextStyle.bold = true;
    }
    if (inlineStyle.fontStyle === 'italic') nextStyle.italic = true;
    if (inlineStyle.textDecoration?.includes('underline')) nextStyle.underline = true;
    const c = parseCssColor(inlineStyle.color);
    if (c) nextStyle.color = c;
  }

  const runs: TextRun[] = [];
  el.childNodes.forEach((child) => {
    runs.push(...collectInlineRuns(child, nextStyle));
  });
  return runs;
}

interface WrappedToken {
  text: string;
  style: TextStyle;
  width: number;
}

interface WrappedLine {
  tokens: WrappedToken[];
  width: number;
}

export async function buildRichPdfFromHtml(
  html: string,
  options?: RichPdfOptions
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  if (options?.title) doc.setTitle(options.title);

  const fReg = await doc.embedFont(StandardFonts.Helvetica);
  const fBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fItalic = await doc.embedFont(StandardFonts.HelveticaOblique);
  const fBoldItalic = await doc.embedFont(StandardFonts.HelveticaBoldOblique);
  const fMono = await doc.embedFont(StandardFonts.Courier);

  const pickFont = (s: TextStyle) => {
    if (s.code) return fMono;
    if (s.bold && s.italic) return fBoldItalic;
    if (s.bold) return fBold;
    if (s.italic) return fItalic;
    return fReg;
  };

  const baseSize = options?.baseFontSize ?? 10.5;
  const margin = options?.marginPt ?? 46;
  const rawSize: [number, number] =
    options?.pageSize === 'letter' ? [612, 792] : [595.28, 841.89];
  const [pw, ph] = options?.landscape ? [rawSize[1], rawSize[0]] : rawSize;
  const contentW = pw - margin * 2;
  const footerReserve = options?.showPageNumbers === false ? 0 : 22;
  const bottomLimit = margin + footerReserve;

  let page: PDFPage = doc.addPage([pw, ph]);
  let y = ph - margin;

  const newPage = () => {
    page = doc.addPage([pw, ph]);
    y = ph - margin;
  };

  const ensureSpace = (neededH: number) => {
    if (y - neededH < bottomLimit) {
      newPage();
    }
  };

  const wrapRuns = (runs: TextRun[], fontSize: number, maxWidth: number): WrappedLine[] => {
    const lines: WrappedLine[] = [];
    let currTokens: WrappedToken[] = [];
    let currW = 0;

    const pushLine = () => {
      // Trim trailing space on line
      if (currTokens.length > 0) {
        const last = currTokens[currTokens.length - 1];
        if (last.text === ' ') {
          currW -= last.width;
          currTokens.pop();
        }
      }
      lines.push({ tokens: currTokens, width: currW });
      currTokens = [];
      currW = 0;
    };

    for (const run of runs) {
      const font = pickFont(run.style);
      const safe = sanitizeForFont(run.text, font);
      const segments = safe.split('\n');

      segments.forEach((seg, segIdx) => {
        if (segIdx > 0) pushLine();
        const words = seg.split(/(\s+)/).filter((w) => w.length > 0);
        for (const piece of words) {
          const isSpace = /^\s+$/.test(piece);
          const tokenText = isSpace ? ' ' : piece;
          if (isSpace && currTokens.length === 0) continue;
          const w = font.widthOfTextAtSize(tokenText, fontSize);

          if (!isSpace && currW + w > maxWidth && currTokens.length > 0) {
            pushLine();
          }

          // Handle single ultra-long word/URL wider than maxWidth
          if (!isSpace && w > maxWidth && currTokens.length === 0) {
            let chunk = '';
            for (const ch of tokenText) {
              const cw = font.widthOfTextAtSize(chunk + ch, fontSize);
              if (cw > maxWidth && chunk.length > 0) {
                currTokens.push({
                  text: chunk,
                  style: run.style,
                  width: font.widthOfTextAtSize(chunk, fontSize),
                });
                currW = font.widthOfTextAtSize(chunk, fontSize);
                pushLine();
                chunk = ch;
              } else {
                chunk += ch;
              }
            }
            if (chunk) {
              const cw = font.widthOfTextAtSize(chunk, fontSize);
              currTokens.push({ text: chunk, style: run.style, width: cw });
              currW += cw;
            }
          } else {
            currTokens.push({ text: tokenText, style: run.style, width: w });
            currW += w;
          }
        }
      });
    }

    if (currTokens.length > 0 || lines.length === 0) {
      pushLine();
    }
    return lines;
  };

  const drawWrappedLines = (
    lines: WrappedLine[],
    xStart: number,
    maxWidth: number,
    fontSize: number,
    lineHeight: number,
    align: AlignMode,
    defaultColor: [number, number, number] = [0.13, 0.15, 0.19]
  ) => {
    for (const line of lines) {
      ensureSpace(lineHeight);
      let cursorX = xStart;
      if (align === 'center') {
        cursorX = xStart + Math.max(0, (maxWidth - line.width) / 2);
      } else if (align === 'right') {
        cursorX = xStart + Math.max(0, maxWidth - line.width);
      }

      const baselineY = y - fontSize;
      for (const tok of line.tokens) {
        const font = pickFont(tok.style);
        const col = tok.style.color ?? defaultColor;
        if (tok.style.code && tok.text.trim()) {
          page.drawRectangle({
            x: cursorX - 1.5,
            y: baselineY - 2.5,
            width: tok.width + 3,
            height: fontSize + 3.5,
            color: rgb(0.94, 0.95, 0.97),
          });
        }
        page.drawText(tok.text, {
          x: cursorX,
          y: baselineY,
          size: fontSize,
          font,
          color: rgb(col[0], col[1], col[2]),
        });
        if (tok.style.underline && tok.text.trim()) {
          page.drawLine({
            start: { x: cursorX, y: baselineY - 1.5 },
            end: { x: cursorX + tok.width, y: baselineY - 1.5 },
            thickness: 0.65,
            color: rgb(col[0], col[1], col[2]),
          });
        }
        if (tok.style.strike && tok.text.trim()) {
          page.drawLine({
            start: { x: cursorX, y: baselineY + fontSize * 0.34 },
            end: { x: cursorX + tok.width, y: baselineY + fontSize * 0.34 },
            thickness: 0.65,
            color: rgb(col[0], col[1], col[2]),
          });
        }
        cursorX += tok.width;
      }
      y -= lineHeight;
    }
  };

  const embedDataImage = async (src: string) => {
    try {
      if (src.startsWith('data:image/jpeg') || src.startsWith('data:image/jpg')) {
        const res = await fetch(src);
        return await doc.embedJpg(await res.arrayBuffer());
      }
      if (src.startsWith('data:image/png')) {
        const res = await fetch(src);
        return await doc.embedPng(await res.arrayBuffer());
      }
      // Convert WebP / GIF / SVG / BMP cleanly to PNG via offscreen canvas
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Image load failed'));
        img.src = src;
      });
      const c = document.createElement('canvas');
      c.width = Math.max(1, img.naturalWidth);
      c.height = Math.max(1, img.naturalHeight);
      const ctx = c.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0);
      const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
      if (!blob) return null;
      return await doc.embedPng(await blob.arrayBuffer());
    } catch {
      return null;
    }
  };

  const drawImageElement = async (imgEl: Element) => {
    const src = imgEl.getAttribute('src');
    if (!src) return;
    const embedded = await embedDataImage(src);
    if (!embedded) return;

    const maxImgW = contentW;
    const maxImgH = ph - margin * 2 - footerReserve - 20;
    const scale = Math.min(1, maxImgW / embedded.width, maxImgH / embedded.height);
    const drawW = embedded.width * scale;
    const drawH = embedded.height * scale;

    ensureSpace(drawH + 8);
    page.drawImage(embedded, {
      x: margin + (contentW - drawW) / 2,
      y: y - drawH,
      width: drawW,
      height: drawH,
    });
    y -= drawH + 10;
  };

  const renderTable = (tableEl: Element) => {
    const rowEls = Array.from(tableEl.querySelectorAll('tr'));
    if (rowEls.length === 0) return;

    interface CellData {
      runs: TextRun[];
      isHeader: boolean;
      align: AlignMode;
    }

    const matrix: CellData[][] = rowEls.map((tr) =>
      Array.from(tr.children)
        .filter((c) => c.tagName.toLowerCase() === 'td' || c.tagName.toLowerCase() === 'th')
        .map((cell) => {
          const isHeader =
            cell.tagName.toLowerCase() === 'th' ||
            tr.parentElement?.tagName.toLowerCase() === 'thead';
          return {
            runs: collectInlineRuns(cell, { ...DEFAULT_STYLE, bold: isHeader }),
            isHeader,
            align: getAlignment(cell),
          };
        })
    );

    const colCount = Math.max(1, ...matrix.map((r) => r.length));
    const tableFontSize = Math.max(8, baseSize - 1);
    const cellLineH = tableFontSize * 1.38;
    const padX = 6;
    const padY = 5;

    // Estimate natural column widths based on cell text lengths
    const colMaxLens = Array.from({ length: colCount }, (_, cIdx) => {
      let maxLen = 4;
      matrix.forEach((row) => {
        const cell = row[cIdx];
        if (cell) {
          const txt = cell.runs.map((r) => r.text).join('');
          maxLen = Math.max(maxLen, Math.min(36, txt.length));
        }
      });
      return maxLen;
    });
    const totalWeight = colMaxLens.reduce((a, b) => a + b, 0) || colCount;
    const colWidths = colMaxLens.map((w) => Math.max(36, (w / totalWeight) * contentW));
    const widthSum = colWidths.reduce((a, b) => a + b, 0);
    const normalizedWidths = colWidths.map((w) => (w / widthSum) * contentW);

    for (let rIdx = 0; rIdx < matrix.length; rIdx++) {
      const row = matrix[rIdx];
      const wrappedCells = normalizedWidths.map((cw, cIdx) => {
        const cell = row[cIdx];
        if (!cell) return [];
        return wrapRuns(cell.runs, tableFontSize, Math.max(16, cw - padX * 2));
      });
      const maxLines = Math.max(1, ...wrappedCells.map((l) => l.length));
      const rowH = maxLines * cellLineH + padY * 2;
      const isHeaderRow = row.some((c) => c.isHeader);

      ensureSpace(rowH + 4);

      const rowTopY = y;
      let cellX = margin;

      for (let cIdx = 0; cIdx < colCount; cIdx++) {
        const cw = normalizedWidths[cIdx];
        const cell = row[cIdx];
        const cellLines = wrappedCells[cIdx];

        // Fill header or zebra striping
        if (isHeaderRow) {
          page.drawRectangle({
            x: cellX,
            y: rowTopY - rowH,
            width: cw,
            height: rowH,
            color: rgb(0.92, 0.94, 0.97),
          });
        } else if (rIdx % 2 === 1) {
          page.drawRectangle({
            x: cellX,
            y: rowTopY - rowH,
            width: cw,
            height: rowH,
            color: rgb(0.98, 0.985, 0.99),
          });
        }

        // Border
        page.drawRectangle({
          x: cellX,
          y: rowTopY - rowH,
          width: cw,
          height: rowH,
          borderColor: rgb(0.78, 0.81, 0.86),
          borderWidth: 0.65,
        });

        // Draw cell lines
        let lineY = rowTopY - padY;
        for (const line of cellLines) {
          let tx = cellX + padX;
          if (cell?.align === 'center') {
            tx = cellX + Math.max(padX, (cw - line.width) / 2);
          } else if (cell?.align === 'right') {
            tx = cellX + Math.max(padX, cw - padX - line.width);
          }
          const baselineY = lineY - tableFontSize;
          for (const tok of line.tokens) {
            const f = pickFont(tok.style);
            const col = tok.style.color ?? [0.13, 0.15, 0.19];
            page.drawText(tok.text, {
              x: tx,
              y: baselineY,
              size: tableFontSize,
              font: f,
              color: rgb(col[0], col[1], col[2]),
            });
            tx += tok.width;
          }
          lineY -= cellLineH;
        }
        cellX += cw;
      }

      y -= rowH;
    }
    y -= 8;
  };

  const renderNode = async (el: Element, listIndent = 0): Promise<void> => {
    const tag = el.tagName.toLowerCase();

    if (tag === 'hr') {
      if (el.classList.contains('vel-pagebreak') || el.getAttribute('data-pagebreak') === 'true') {
        newPage();
      } else {
        ensureSpace(14);
        page.drawLine({
          start: { x: margin, y: y - 5 },
          end: { x: pw - margin, y: y - 5 },
          thickness: 0.75,
          color: rgb(0.8, 0.82, 0.86),
        });
        y -= 12;
      }
      return;
    }

    if (tag === 'img') {
      await drawImageElement(el);
      return;
    }

    if (tag === 'table') {
      renderTable(el);
      return;
    }

    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
      const level = Number(tag[1]);
      const sizes = [0, 20, 15.5, 13, 11.5, 10.5, 10];
      const fSize = sizes[level] ?? 11;
      const lineH = fSize * 1.32;
      const runs = collectInlineRuns(el, { ...DEFAULT_STYLE, bold: true });
      const lines = wrapRuns(runs, fSize, contentW - listIndent);
      const topGap = level === 1 ? 8 : 6;
      ensureSpace(lineH * Math.min(2, lines.length) + topGap + 6);
      if (y < ph - margin - 4) y -= topGap;
      drawWrappedLines(lines, margin + listIndent, contentW - listIndent, fSize, lineH, getAlignment(el), [0.09, 0.11, 0.16]);
      if (level <= 2) {
        page.drawLine({
          start: { x: margin, y: y + 2 },
          end: { x: pw - margin, y: y + 2 },
          thickness: level === 1 ? 1 : 0.5,
          color: rgb(0.84, 0.86, 0.9),
        });
        y -= 4;
      }
      y -= 4;
      return;
    }

    if (tag === 'blockquote') {
      const runs = collectInlineRuns(el, { ...DEFAULT_STYLE, italic: true, color: [0.3, 0.34, 0.42] });
      const lines = wrapRuns(runs, baseSize, contentW - 18);
      const blockH = lines.length * baseSize * 1.45;
      ensureSpace(Math.min(blockH, baseSize * 3));
      const startY = y;
      drawWrappedLines(lines, margin + 14, contentW - 14, baseSize, baseSize * 1.45, 'left', [0.3, 0.34, 0.42]);
      if (startY > y) {
        page.drawRectangle({
          x: margin + 2,
          y: y + 3,
          width: 2.5,
          height: startY - y - 3,
          color: rgb(0.22, 0.44, 0.85),
        });
      }
      y -= 6;
      return;
    }

    if (tag === 'pre') {
      const raw = (el.textContent ?? '').replace(/\r\n/g, '\n');
      const codeSize = Math.max(8, baseSize - 1.5);
      const lineH = codeSize * 1.42;
      const runs: TextRun[] = [{ text: raw, style: { ...DEFAULT_STYLE, code: true } }];
      const lines = wrapRuns(runs, codeSize, contentW - 16);
      for (const ln of lines) {
        ensureSpace(lineH + 6);
        page.drawRectangle({
          x: margin,
          y: y - lineH - 2,
          width: contentW,
          height: lineH + 2,
          color: rgb(0.95, 0.96, 0.98),
        });
        let cx = margin + 8;
        const baselineY = y - codeSize - 1;
        for (const tok of ln.tokens) {
          const f = pickFont(tok.style);
          page.drawText(tok.text, {
            x: cx,
            y: baselineY,
            size: codeSize,
            font: f,
            color: rgb(0.15, 0.17, 0.22),
          });
          cx += tok.width;
        }
        y -= lineH;
      }
      y -= 8;
      return;
    }

    if (tag === 'ul' || tag === 'ol') {
      const isOrdered = tag === 'ol';
      const children = Array.from(el.children).filter((c) => c.tagName.toLowerCase() === 'li');
      for (let idx = 0; idx < children.length; idx++) {
        const li = children[idx];
        const marker = isOrdered ? `${idx + 1}.` : '-';
        const markerStr = sanitizeForFont(marker, fBold);

        // Separate inline content of this <li> from nested <ul>/<ol>/<table>
        const inlineRuns: TextRun[] = [];
        const nestedBlocks: Element[] = [];
        li.childNodes.forEach((ch) => {
          if (ch.nodeType === Node.ELEMENT_NODE) {
            const cTag = (ch as Element).tagName.toLowerCase();
            if (cTag === 'ul' || cTag === 'ol' || cTag === 'table') {
              nestedBlocks.push(ch as Element);
              return;
            }
          }
          inlineRuns.push(...collectInlineRuns(ch, DEFAULT_STYLE));
        });

        const lineH = baseSize * 1.45;
        const textX = margin + listIndent + 16;
        const availW = contentW - listIndent - 16;
        const lines = wrapRuns(inlineRuns, baseSize, availW);

        if (lines.length > 0) {
          ensureSpace(lineH);
          page.drawText(markerStr, {
            x: margin + listIndent + 2,
            y: y - baseSize,
            size: baseSize,
            font: fBold,
            color: rgb(0.2, 0.25, 0.35),
          });
          drawWrappedLines(lines, textX, availW, baseSize, lineH, 'left');
        }
        for (const nb of nestedBlocks) {
          await renderNode(nb, listIndent + 16);
        }
      }
      y -= 4;
      return;
    }

    if (tag === 'p' || tag === 'div' || tag === 'section' || tag === 'article' || tag === 'header' || tag === 'footer') {
      // Check if block has nested block elements or images
      const hasBlocksOrImgs = Array.from(el.children).some((c) =>
        ['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'table', 'pre', 'blockquote', 'hr', 'img'].includes(
          c.tagName.toLowerCase()
        )
      );

      if (hasBlocksOrImgs && tag !== 'p') {
        for (const child of Array.from(el.children)) {
          await renderNode(child, listIndent);
        }
        return;
      }

      // Render any inline <img> inside <p> cleanly
      const imgs = Array.from(el.querySelectorAll('img'));
      const runs = collectInlineRuns(el, DEFAULT_STYLE);
      const hasText = runs.some((r) => r.text.trim().length > 0);

      if (hasText) {
        const lineH = baseSize * 1.48;
        const lines = wrapRuns(runs, baseSize, contentW - listIndent);
        drawWrappedLines(lines, margin + listIndent, contentW - listIndent, baseSize, lineH, getAlignment(el));
        y -= 4;
      }

      for (const im of imgs) {
        await drawImageElement(im);
      }
      return;
    }

    // Fallback for any other element
    const runs = collectInlineRuns(el, DEFAULT_STYLE);
    if (runs.some((r) => r.text.trim())) {
      const lines = wrapRuns(runs, baseSize, contentW - listIndent);
      drawWrappedLines(lines, margin + listIndent, contentW - listIndent, baseSize, baseSize * 1.48, getAlignment(el));
      y -= 4;
    }
  };

  const parser = new DOMParser();
  const parsedDoc = parser.parseFromString(html, 'text/html');
  for (const child of Array.from(parsedDoc.body.children)) {
    await renderNode(child, 0);
  }

  // Handle loose top-level text if HTML had no block tags
  if (parsedDoc.body.children.length === 0 && (parsedDoc.body.textContent ?? '').trim()) {
    const lines = wrapRuns(
      [{ text: parsedDoc.body.textContent ?? '', style: DEFAULT_STYLE }],
      baseSize,
      contentW
    );
    drawWrappedLines(lines, margin, contentW, baseSize, baseSize * 1.48, 'left');
  }

  // Footer page numbers
  if (options?.showPageNumbers !== false) {
    const allPages = doc.getPages();
    allPages.forEach((pg, idx) => {
      const lbl = `Page ${idx + 1} of ${allPages.length}`;
      const lw = fReg.widthOfTextAtSize(lbl, 8.5);
      pg.drawText(lbl, {
        x: (pw - lw) / 2,
        y: Math.max(14, margin * 0.45),
        size: 8.5,
        font: fReg,
        color: rgb(0.48, 0.52, 0.58),
      });
    });
  }

  return doc.save({ useObjectStreams: true });
}

/**
 * Exact Visual PDF: captures each paginated docx-preview <section> at 2x resolution into a pixel-faithful PDF.
 */
export async function buildExactVisualPdfFromDom(
  sections: HTMLElement[],
  options?: { title?: string; onProgress?: (page: number, total: number) => void }
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  if (options?.title) doc.setTitle(options.title);

  for (let i = 0; i < sections.length; i++) {
    options?.onProgress?.(i + 1, sections.length);
    await yieldToUiFrame();

    const sec = sections[i];
    const wPx = Math.max(100, Math.round(sec.offsetWidth || sec.getBoundingClientRect().width || 794));
    const hPx = Math.max(100, Math.round(sec.offsetHeight || sec.getBoundingClientRect().height || 1123));

    const dataUrl = await toJpeg(sec, {
      pixelRatio: 2,
      quality: 0.94,
      backgroundColor: '#ffffff',
      skipFonts: true,
      width: wPx,
      height: hPx,
      style: {
        margin: '0',
        boxShadow: 'none',
        transform: 'none',
      },
    });

    const imgBytes = await (await fetch(dataUrl)).arrayBuffer();
    const embedded = await doc.embedJpg(imgBytes);
    const ptW = wPx * 0.75;
    const ptH = hPx * 0.75;
    const page = doc.addPage([ptW, ptH]);
    page.drawImage(embedded, { x: 0, y: 0, width: ptW, height: ptH });
  }

  return doc.save({ useObjectStreams: true });
}

/**
 * Selectable Vector PDF from docx-preview's live DOM: preserves computed font sizes, colors,
 * background fills, paragraph border lines, margins, alignment, list markers, merged table colSpans, and images.
 */
export async function buildRichPdfFromRenderedDom(
  sections: HTMLElement[],
  options?: RichPdfOptions & { onProgress?: (page: number, total: number) => void }
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  if (options?.title) doc.setTitle(options.title);

  const fReg = await doc.embedFont(StandardFonts.Helvetica);
  const fBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fItalic = await doc.embedFont(StandardFonts.HelveticaOblique);
  const fBoldItalic = await doc.embedFont(StandardFonts.HelveticaBoldOblique);
  const fMono = await doc.embedFont(StandardFonts.Courier);

  interface DomRun {
    text: string;
    sizePt: number;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strike: boolean;
    mono: boolean;
    color: [number, number, number];
    bg?: [number, number, number];
  }

  interface DomToken {
    text: string;
    run: DomRun;
    width: number;
  }

  interface DomLine {
    tokens: DomToken[];
    width: number;
    maxSizePt: number;
  }

  const pickFont = (r: { bold: boolean; italic: boolean; mono: boolean }) => {
    if (r.mono) return fMono;
    if (r.bold && r.italic) return fBoldItalic;
    if (r.bold) return fBold;
    if (r.italic) return fItalic;
    return fReg;
  };

  const pxToPt = (px: number) => px * 0.75;
  const isVisibleFill = (c: [number, number, number] | undefined) =>
    Boolean(c && !(c[0] > 0.97 && c[1] > 0.97 && c[2] > 0.97));

  const readStyle = (el: Element): Omit<DomRun, 'text'> => {
    const cs = window.getComputedStyle(el);
    const fw = parseInt(cs.fontWeight, 10);
    const bold = cs.fontWeight === 'bold' || cs.fontWeight === 'bolder' || (!Number.isNaN(fw) && fw >= 600);
    const italic = cs.fontStyle === 'italic' || cs.fontStyle === 'oblique';
    const deco = cs.textDecorationLine || cs.textDecoration || '';
    const underline = deco.includes('underline');
    const strike = deco.includes('line-through');
    const mono = /courier|consolas|monaco|menlo|monospace/i.test(cs.fontFamily);
    const sizePt = Math.max(6.5, Math.min(48, pxToPt(parseFloat(cs.fontSize) || 14)));
    const color = parseCssColor(cs.color) ?? [0.1, 0.12, 0.16];
    const bg = parseCssColor(cs.backgroundColor);
    return {
      sizePt,
      bold,
      italic,
      underline,
      strike,
      mono,
      color,
      bg: isVisibleFill(bg) ? bg : undefined,
    };
  };

  const collectDomRuns = (node: Node, inheritedStyle: Omit<DomRun, 'text'>): DomRun[] => {
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = (node.textContent ?? '').replace(/\s+/g, ' ');
      if (!txt) return [];
      return [{ text: txt, ...inheritedStyle }];
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return [];
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'img') return [];
    if (tag === 'br') return [{ text: '\n', ...inheritedStyle }];

    const cs = window.getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return [];

    const own = readStyle(el);
    const out: DomRun[] = [];

    // Capture CSS ::before list bullets or numbering generated by docx-preview
    try {
      const beforeCs = window.getComputedStyle(el, '::before');
      const rawBefore = beforeCs.content;
      if (rawBefore && rawBefore !== 'none' && rawBefore !== 'normal' && rawBefore !== '""') {
        const cleaned = rawBefore.replace(/^["']|["']$/g, '').replace(/\\00a0/gi, ' ');
        if (cleaned.trim()) {
          out.push({ text: `${cleaned.trim()} `, ...own, bold: true });
        }
      }
    } catch {
      // Ignore pseudo-element errors
    }

    el.childNodes.forEach((child) => {
      out.push(...collectDomRuns(child, own));
    });
    return out;
  };

  const wrapDomRuns = (runs: DomRun[], maxWidth: number): DomLine[] => {
    const lines: DomLine[] = [];
    let currTokens: DomToken[] = [];
    let currW = 0;
    let maxSize = runs[0]?.sizePt ?? 10.5;

    const pushLine = () => {
      if (currTokens.length > 0 && currTokens[currTokens.length - 1].text === ' ') {
        currW -= currTokens[currTokens.length - 1].width;
        currTokens.pop();
      }
      lines.push({ tokens: currTokens, width: currW, maxSizePt: maxSize });
      currTokens = [];
      currW = 0;
      maxSize = 9.5;
    };

    for (const run of runs) {
      const font = pickFont(run);
      const safe = sanitizeForFont(run.text, font);
      const segs = safe.split('\n');

      segs.forEach((seg, sIdx) => {
        if (sIdx > 0) pushLine();
        const pieces = seg.split(/(\s+)/).filter((p) => p.length > 0);
        for (const piece of pieces) {
          const isSpace = /^\s+$/.test(piece);
          const tokText = isSpace ? ' ' : piece;
          if (isSpace && currTokens.length === 0) continue;
          const w = font.widthOfTextAtSize(tokText, run.sizePt);
          if (!isSpace && currW + w > maxWidth && currTokens.length > 0) {
            pushLine();
          }
          if (!isSpace && w > maxWidth && currTokens.length === 0) {
            let chunk = '';
            for (const ch of tokText) {
              const cw = font.widthOfTextAtSize(chunk + ch, run.sizePt);
              if (cw > maxWidth && chunk.length > 0) {
                const finW = font.widthOfTextAtSize(chunk, run.sizePt);
                currTokens.push({ text: chunk, run, width: finW });
                currW = finW;
                maxSize = Math.max(maxSize, run.sizePt);
                pushLine();
                chunk = ch;
              } else {
                chunk += ch;
              }
            }
            if (chunk) {
              const finW = font.widthOfTextAtSize(chunk, run.sizePt);
              currTokens.push({ text: chunk, run, width: finW });
              currW += finW;
              maxSize = Math.max(maxSize, run.sizePt);
            }
          } else {
            currTokens.push({ text: tokText, run, width: w });
            currW += w;
            maxSize = Math.max(maxSize, run.sizePt);
          }
        }
      });
    }
    if (currTokens.length > 0) pushLine();
    return lines;
  };

  for (let secIdx = 0; secIdx < sections.length; secIdx++) {
    options?.onProgress?.(secIdx + 1, sections.length);
    await yieldToUiFrame();

    const sec = sections[secIdx];
    const secCs = window.getComputedStyle(sec);
    const pw = Math.max(200, pxToPt(sec.offsetWidth || parseFloat(secCs.width) || 794));
    const ph = Math.max(200, pxToPt(sec.offsetHeight || parseFloat(secCs.height) || 1123));
    const padL = Math.max(20, Math.min(110, pxToPt(parseFloat(secCs.paddingLeft) || 64)));
    const padR = Math.max(20, Math.min(110, pxToPt(parseFloat(secCs.paddingRight) || 64)));
    const padT = Math.max(20, Math.min(110, pxToPt(parseFloat(secCs.paddingTop) || 56)));
    const padB = Math.max(20, Math.min(110, pxToPt(parseFloat(secCs.paddingBottom) || 56)));
    const contentW = Math.max(100, pw - padL - padR);
    const bottomLimit = padB;

    let page = doc.addPage([pw, ph]);
    let y = ph - padT;

    const ensureSpace = (h: number) => {
      if (y - h < bottomLimit) {
        page = doc.addPage([pw, ph]);
        y = ph - padT;
      }
    };

    const drawLines = (lines: DomLine[], xLeft: number, maxW: number, align: AlignMode) => {
      for (const line of lines) {
        const lineH = Math.max(11, line.maxSizePt * 1.38);
        ensureSpace(lineH);
        let cx = xLeft;
        if (align === 'center') cx = xLeft + Math.max(0, (maxW - line.width) / 2);
        else if (align === 'right') cx = xLeft + Math.max(0, maxW - line.width);

        const baseY = y - line.maxSizePt;
        for (const tok of line.tokens) {
          const f = pickFont(tok.run);
          if (tok.run.bg && tok.text.trim()) {
            page.drawRectangle({
              x: cx,
              y: baseY - 2,
              width: tok.width,
              height: tok.run.sizePt + 3,
              color: rgb(tok.run.bg[0], tok.run.bg[1], tok.run.bg[2]),
            });
          }
          page.drawText(tok.text, {
            x: cx,
            y: baseY,
            size: tok.run.sizePt,
            font: f,
            color: rgb(tok.run.color[0], tok.run.color[1], tok.run.color[2]),
          });
          if (tok.run.underline && tok.text.trim()) {
            page.drawLine({
              start: { x: cx, y: baseY - 1.5 },
              end: { x: cx + tok.width, y: baseY - 1.5 },
              thickness: 0.65,
              color: rgb(tok.run.color[0], tok.run.color[1], tok.run.color[2]),
            });
          }
          if (tok.run.strike && tok.text.trim()) {
            page.drawLine({
              start: { x: cx, y: baseY + tok.run.sizePt * 0.34 },
              end: { x: cx + tok.width, y: baseY + tok.run.sizePt * 0.34 },
              thickness: 0.65,
              color: rgb(tok.run.color[0], tok.run.color[1], tok.run.color[2]),
            });
          }
          cx += tok.width;
        }
        y -= lineH;
      }
    };

    const drawImg = async (imgEl: HTMLImageElement, maxAvailW: number, xOffset: number) => {
      const src = imgEl.currentSrc || imgEl.getAttribute('src');
      if (!src) return;
      const emb = await embedImageSrc(doc, src);
      if (!emb) return;
      const rect = imgEl.getBoundingClientRect();
      const targetW = rect.width > 8 ? Math.min(maxAvailW, pxToPt(rect.width)) : Math.min(maxAvailW, emb.width);
      const scale = targetW / Math.max(1, emb.width);
      let drawW = emb.width * scale;
      let drawH = emb.height * scale;
      const maxH = ph - padT - padB - 12;
      if (drawH > maxH) {
        const s2 = maxH / drawH;
        drawW *= s2;
        drawH *= s2;
      }
      ensureSpace(drawH + 6);
      page.drawImage(emb, {
        x: xOffset + Math.max(0, (maxAvailW - drawW) / 2),
        y: y - drawH,
        width: drawW,
        height: drawH,
      });
      y -= drawH + 6;
    };

    const renderDomTable = async (tableEl: Element) => {
      const trs = Array.from(tableEl.querySelectorAll('tr')).filter(
        (tr) => tr.closest('table') === tableEl
      );
      if (trs.length === 0) return;

      // Determine grid columns taking colSpan into account
      const colCount = Math.max(
        1,
        ...trs.map((tr) =>
          Array.from(tr.children).reduce(
            (sum, td) => sum + Math.max(1, (td as HTMLTableCellElement).colSpan || 1),
            0
          )
        )
      );

      // Measure visual column widths from first row or rendered cell widths
      const rawColWidths = new Array<number>(colCount).fill(contentW / colCount);
      const firstRowCells = Array.from(trs[0].children) as HTMLTableCellElement[];
      if (firstRowCells.length === colCount) {
        const measured = firstRowCells.map((c) => Math.max(24, pxToPt(c.getBoundingClientRect().width)));
        const sum = measured.reduce((a, b) => a + b, 0);
        if (sum > 0) {
          measured.forEach((m, idx) => {
            rawColWidths[idx] = (m / sum) * contentW;
          });
        }
      }

      for (const tr of trs) {
        const cells = Array.from(tr.children).filter(
          (c) => c.tagName.toLowerCase() === 'td' || c.tagName.toLowerCase() === 'th'
        ) as HTMLTableCellElement[];

        interface CellRender {
          x: number;
          w: number;
          lines: DomLine[];
          bg?: [number, number, number];
          borderCol?: [number, number, number];
          align: AlignMode;
          imgs: HTMLImageElement[];
        }

        const prepared: CellRender[] = [];
        let colCursor = 0;
        let maxCellH = 16;

        for (const cell of cells) {
          const span = Math.max(1, cell.colSpan || 1);
          const cw = rawColWidths.slice(colCursor, colCursor + span).reduce((a, b) => a + b, 0) || 40;
          const cx = padL + rawColWidths.slice(0, colCursor).reduce((a, b) => a + b, 0);
          colCursor += span;

          const cCs = window.getComputedStyle(cell);
          const bg = parseCssColor(cCs.backgroundColor);
          const hasBorder =
            parseFloat(cCs.borderTopWidth) > 0.2 ||
            parseFloat(cCs.borderBottomWidth) > 0.2 ||
            parseFloat(cCs.borderLeftWidth) > 0.2 ||
            parseFloat(cCs.borderRightWidth) > 0.2;
          const borderCol = hasBorder
            ? parseCssColor(cCs.borderTopColor || cCs.borderBottomColor) ?? [0.75, 0.78, 0.84]
            : undefined;
          const alignRaw = (cCs.textAlign || '').toLowerCase();
          const align: AlignMode =
            alignRaw === 'center' ? 'center' : alignRaw === 'right' ? 'right' : 'left';

          const runs = collectDomRuns(cell, readStyle(cell));
          const lines = wrapDomRuns(runs, Math.max(16, cw - 10));
          const textH = lines.reduce((sum, l) => sum + Math.max(11, l.maxSizePt * 1.35), 0);
          const imgs = Array.from(cell.querySelectorAll('img'));
          maxCellH = Math.max(maxCellH, textH + 10);

          prepared.push({
            x: cx,
            w: cw,
            lines,
            bg: isVisibleFill(bg) ? bg : undefined,
            borderCol,
            align,
            imgs,
          });
        }

        ensureSpace(maxCellH + 2);
        const rowTop = y;

        for (const pc of prepared) {
          if (pc.bg) {
            page.drawRectangle({
              x: pc.x,
              y: rowTop - maxCellH,
              width: pc.w,
              height: maxCellH,
              color: rgb(pc.bg[0], pc.bg[1], pc.bg[2]),
            });
          }
          if (pc.borderCol) {
            page.drawRectangle({
              x: pc.x,
              y: rowTop - maxCellH,
              width: pc.w,
              height: maxCellH,
              borderColor: rgb(pc.borderCol[0], pc.borderCol[1], pc.borderCol[2]),
              borderWidth: 0.6,
            });
          }

          let cellY = rowTop - 5;
          for (const ln of pc.lines) {
            const lh = Math.max(11, ln.maxSizePt * 1.35);
            let tx = pc.x + 5;
            if (pc.align === 'center') tx = pc.x + Math.max(5, (pc.w - ln.width) / 2);
            else if (pc.align === 'right') tx = pc.x + Math.max(5, pc.w - 5 - ln.width);
            const baseY = cellY - ln.maxSizePt;
            for (const tok of ln.tokens) {
              const f = pickFont(tok.run);
              page.drawText(tok.text, {
                x: tx,
                y: baseY,
                size: tok.run.sizePt,
                font: f,
                color: rgb(tok.run.color[0], tok.run.color[1], tok.run.color[2]),
              });
              tx += tok.width;
            }
            cellY -= lh;
          }

          for (const im of pc.imgs) {
            const savedY = y;
            y = cellY;
            await drawImg(im, pc.w - 10, pc.x + 5);
            y = savedY;
          }
        }
        y -= maxCellH;
      }
      y -= 6;
    };

    const walkSectionNode = async (el: Element): Promise<void> => {
      const tag = el.tagName.toLowerCase();
      const cs = window.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;

      if (tag === 'table') {
        await renderDomTable(el);
        return;
      }

      if (tag === 'img') {
        await drawImg(el as HTMLImageElement, contentW, padL);
        return;
      }

      const hasNestedBlock = Array.from(el.children).some((c) => {
        const ct = c.tagName.toLowerCase();
        const cDisplay = window.getComputedStyle(c).display;
        return ct === 'table' || ct === 'p' || ct === 'div' || ct === 'article' || ct === 'header' || ct === 'footer' || ct === 'ul' || ct === 'ol' || ct === 'h1' || ct === 'h2' || ct === 'h3' || cDisplay === 'block' || cDisplay === 'flex' || cDisplay === 'grid';
      });

      if (hasNestedBlock && tag !== 'p' && tag !== 'li') {
        for (const ch of Array.from(el.children)) {
          await walkSectionNode(ch);
        }
        return;
      }

      const indentPt = Math.max(
        0,
        Math.min(contentW * 0.45, pxToPt((parseFloat(cs.marginLeft) || 0) + (parseFloat(cs.paddingLeft) || 0)))
      );
      const topBorderW = parseFloat(cs.borderTopWidth) || 0;
      const botBorderW = parseFloat(cs.borderBottomWidth) || 0;
      const bg = parseCssColor(cs.backgroundColor);
      const blockFill = isVisibleFill(bg) ? bg : undefined;
      const alignRaw = (cs.textAlign || '').toLowerCase();
      const align: AlignMode =
        alignRaw === 'center' ? 'center' : alignRaw === 'right' ? 'right' : 'left';

      const runs = collectDomRuns(el, readStyle(el));
      const hasText = runs.some((r) => r.text.trim().length > 0);
      const imgs = Array.from(el.querySelectorAll('img'));

      if (topBorderW > 0.3) {
        ensureSpace(4);
        const bc = parseCssColor(cs.borderTopColor) ?? [0.7, 0.72, 0.76];
        page.drawLine({
          start: { x: padL + indentPt, y },
          end: { x: pw - padR, y },
          thickness: Math.min(3, pxToPt(topBorderW)),
          color: rgb(bc[0], bc[1], bc[2]),
        });
        y -= 4;
      }

      if (hasText) {
        const availW = Math.max(40, contentW - indentPt);
        const lines = wrapDomRuns(runs, availW);
        const blockH = lines.reduce((s, l) => s + Math.max(11, l.maxSizePt * 1.38), 0);
        if (blockFill) {
          ensureSpace(blockH + 4);
          page.drawRectangle({
            x: padL + indentPt - 3,
            y: y - blockH - 1,
            width: availW + 6,
            height: blockH + 4,
            color: rgb(blockFill[0], blockFill[1], blockFill[2]),
          });
        }
        drawLines(lines, padL + indentPt, availW, align);
      }

      for (const im of imgs) {
        await drawImg(im, Math.max(40, contentW - indentPt), padL + indentPt);
      }

      if (botBorderW > 0.3) {
        ensureSpace(5);
        const bc = parseCssColor(cs.borderBottomColor) ?? [0.7, 0.72, 0.76];
        page.drawLine({
          start: { x: padL + indentPt, y: y - 1 },
          end: { x: pw - padR, y: y - 1 },
          thickness: Math.min(3, pxToPt(botBorderW)),
          color: rgb(bc[0], bc[1], bc[2]),
        });
        y -= 5;
      }

      const mBottom = Math.min(18, Math.max(hasText ? 3 : 0, pxToPt(parseFloat(cs.marginBottom) || 0)));
      y -= mBottom;
    };

    for (const child of Array.from(sec.children)) {
      await walkSectionNode(child);
    }
  }

  return doc.save({ useObjectStreams: true });
}

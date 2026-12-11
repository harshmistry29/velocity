import { PDFDocument, type PDFFont, type PDFImage, type PDFPage, StandardFonts, rgb } from '@cantoo/pdf-lib';
import { toCanvas } from 'html-to-image';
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

/** Parses CSS length values in pt or px to px for target page height estimation. */
function parseMinHeightPx(sec: HTMLElement): number {
  const inline = (sec.style.minHeight || sec.style.height || '').trim();
  const ptMatch = inline.match(/^([\d.]+)\s*pt$/i);
  if (ptMatch) return parseFloat(ptMatch[1]) * (96 / 72);
  const inMatch = inline.match(/^([\d.]+)\s*in$/i);
  if (inMatch) return parseFloat(inMatch[1]) * 96;
  const cmMatch = inline.match(/^([\d.]+)\s*cm$/i);
  if (cmMatch) return (parseFloat(cmMatch[1]) / 2.54) * 96;
  const pxMatch = inline.match(/^([\d.]+)\s*px$/i);
  if (pxMatch) return parseFloat(pxMatch[1]);
  return Math.round((sec.offsetWidth || 794) * (11 / 8.5));
}

/** Finds the cleanest nearly-blank horizontal pixel row near targetY so pages don't slice lines in half. */
function findCleanRowCut(canvas: HTMLCanvasElement, targetY: number, minY: number, searchPx = 68): number {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return targetY;
  const w = canvas.width;
  const h = canvas.height;
  const startY = Math.max(minY + 40, targetY - searchPx);
  const endY = Math.min(h - 20, targetY + Math.round(searchPx * 0.45));
  if (endY <= startY) return targetY;

  let bestY = targetY;
  let bestScore = Number.POSITIVE_INFINITY;
  const stripH = endY - startY;
  const imgData = ctx.getImageData(0, startY, w, stripH).data;
  const stepX = Math.max(1, Math.floor(w / 180));

  for (let row = 0; row < stripH; row++) {
    let darkPixels = 0;
    const rowBase = row * w * 4;
    for (let x = 0; x < w; x += stepX) {
      const idx = rowBase + x * 4;
      const lum = (imgData[idx] + imgData[idx + 1] + imgData[idx + 2]) / 3;
      if (lum < 245) darkPixels++;
    }
    const distPenalty = Math.abs(startY + row - targetY) * 0.015;
    const score = darkPixels + distPenalty;
    if (score < bestScore) {
      bestScore = score;
      bestY = startY + row;
      if (darkPixels === 0 && Math.abs(bestY - targetY) <= 18) break;
    }
  }
  return bestY;
}

/**
 * Exact Visual PDF: captures each docx-preview <section> at 2x resolution with embedded document
 * CSS/fonts and automatically slices overly tall un-broken sections across clean PDF pages.
 */
export async function buildExactVisualPdfFromDom(
  sections: HTMLElement[],
  options?: {
    title?: string;
    fontEmbedCSS?: string;
    onProgress?: (page: number, total: number) => void;
  }
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  if (options?.title) doc.setTitle(options.title);

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready.catch(() => {});
  }

  for (let i = 0; i < sections.length; i++) {
    options?.onProgress?.(i + 1, sections.length);
    await yieldToUiFrame();

    const sec = sections[i];
    const wPx = Math.max(
      100,
      Math.round(sec.offsetWidth || sec.scrollWidth || sec.getBoundingClientRect().width || 794)
    );
    const hPx = Math.max(
      100,
      Math.round(Math.max(sec.offsetHeight, sec.scrollHeight) || sec.getBoundingClientRect().height || 1123)
    );
    const safePixelRatio = hPx * 2 > 14000 ? Math.max(1.25, 14000 / hPx) : 2;

    const canvas = await toCanvas(sec, {
      pixelRatio: safePixelRatio,
      backgroundColor: '#ffffff',
      fontEmbedCSS: options?.fontEmbedCSS ?? '',
      skipFonts: !options?.fontEmbedCSS,
      width: wPx,
      height: hPx,
      style: {
        margin: '0',
        boxShadow: 'none',
        transform: 'none',
        overflow: 'visible',
      },
    });

    const ratio = canvas.width / wPx;
    const targetSliceCssH = Math.max(300, parseMinHeightPx(sec));
    const sliceH = Math.round(targetSliceCssH * ratio);

    if (canvas.height <= sliceH * 1.15) {
      const jpgDataUrl = canvas.toDataURL('image/jpeg', 0.94);
      const imgBytes = await (await fetch(jpgDataUrl)).arrayBuffer();
      const embedded = await doc.embedJpg(imgBytes);
      const ptW = wPx * 0.75;
      const ptH = hPx * 0.75;
      const page = doc.addPage([ptW, ptH]);
      page.drawImage(embedded, { x: 0, y: 0, width: ptW, height: ptH });
    } else {
      let yCursor = 0;
      const sliceCanvas = document.createElement('canvas');
      sliceCanvas.width = canvas.width;
      const sCtx = sliceCanvas.getContext('2d');

      while (yCursor < canvas.height - 8) {
        const rawEnd = Math.min(canvas.height, yCursor + sliceH);
        const cutY =
          rawEnd >= canvas.height - 16
            ? canvas.height
            : findCleanRowCut(canvas, rawEnd, yCursor, Math.round(64 * ratio));
        const chunkH = Math.max(40, cutY - yCursor);
        sliceCanvas.height = chunkH;
        if (sCtx) {
          sCtx.fillStyle = '#ffffff';
          sCtx.fillRect(0, 0, sliceCanvas.width, chunkH);
          sCtx.drawImage(canvas, 0, yCursor, canvas.width, chunkH, 0, 0, canvas.width, chunkH);
        }
        const jpgDataUrl = sliceCanvas.toDataURL('image/jpeg', 0.94);
        const imgBytes = await (await fetch(jpgDataUrl)).arrayBuffer();
        const embedded = await doc.embedJpg(imgBytes);
        const ptW = wPx * 0.75;
        const ptH = (chunkH / ratio) * 0.75;
        const page = doc.addPage([ptW, ptH]);
        page.drawImage(embedded, { x: 0, y: 0, width: ptW, height: ptH });
        yCursor = cutY;
        await yieldToUiFrame();
      }
    }
  }

  return doc.save({ useObjectStreams: true });
}

/**
 * Coordinate-Accurate Selectable Vector PDF from docx-preview's live DOM:
 * Reads real rendered bounding rects & Range line rects for headings, paragraphs, borders, divider lines,
 * SVG shapes, multi-column sections, lists, merged table cells, shading, and images while keeping
 * crisp selectable serif / sans-serif / monospace vector text.
 */
export async function buildRichPdfFromRenderedDom(
  sections: HTMLElement[],
  options?: RichPdfOptions & { onProgress?: (page: number, total: number) => void }
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  if (options?.title) doc.setTitle(options.title);

  const fontCache = new Map<string, PDFFont>();
  const getFont = async (family: 'sans' | 'serif' | 'mono', bold: boolean, italic: boolean): Promise<PDFFont> => {
    const key = `${family}:${bold ? 'b' : 'r'}:${italic ? 'i' : 'n'}`;
    const cached = fontCache.get(key);
    if (cached) return cached;

    let std: StandardFonts;
    if (family === 'mono') {
      if (bold && italic) std = StandardFonts.CourierBoldOblique;
      else if (bold) std = StandardFonts.CourierBold;
      else if (italic) std = StandardFonts.CourierOblique;
      else std = StandardFonts.Courier;
    } else if (family === 'serif') {
      if (bold && italic) std = StandardFonts.TimesRomanBoldItalic;
      else if (bold) std = StandardFonts.TimesRomanBold;
      else if (italic) std = StandardFonts.TimesRomanItalic;
      else std = StandardFonts.TimesRoman;
    } else {
      if (bold && italic) std = StandardFonts.HelveticaBoldOblique;
      else if (bold) std = StandardFonts.HelveticaBold;
      else if (italic) std = StandardFonts.HelveticaOblique;
      else std = StandardFonts.Helvetica;
    }

    const f = await doc.embedFont(std);
    fontCache.set(key, f);
    return f;
  };

  const detectFontFamily = (cssFont: string): 'sans' | 'serif' | 'mono' => {
    const low = cssFont.toLowerCase();
    if (/(courier|consolas|monaco|menlo|monospace)/.test(low)) return 'mono';
    if (/(times|georgia|cambria|garamond|palatino|caladea|\bserif\b)/.test(low) && !/sans-serif/.test(low)) {
      return 'serif';
    }
    return 'sans';
  };

  const pxToPt = (px: number) => px * 0.75;
  const imgEmbedCache = new Map<string, PDFImage | null>();
  const getEmbeddedImg = async (src: string) => {
    if (imgEmbedCache.has(src)) return imgEmbedCache.get(src) ?? null;
    const emb = await embedImageSrc(doc, src);
    imgEmbedCache.set(src, emb);
    return emb;
  };

  // Preload regular sans font as baseline
  await getFont('sans', false, false);

  for (let secIdx = 0; secIdx < sections.length; secIdx++) {
    options?.onProgress?.(secIdx + 1, sections.length);
    await yieldToUiFrame();

    const sec = sections[secIdx];
    const secRect = sec.getBoundingClientRect();
    const wPx = Math.max(100, sec.offsetWidth || secRect.width || 794);
    const totalHPx = Math.max(100, sec.offsetHeight, sec.scrollHeight, secRect.height || 1123);
    const slicePx = Math.max(300, parseMinHeightPx(sec));
    const numSlices = totalHPx <= slicePx * 1.15 ? 1 : Math.ceil(totalHPx / slicePx);
    const perPagePx = numSlices === 1 ? totalHPx : slicePx;

    const ptW = pxToPt(wPx);
    const pages: PDFPage[] = [];
    for (let s = 0; s < numSlices; s++) {
      const sh = s === numSlices - 1 ? Math.max(120, totalHPx - s * perPagePx) : perPagePx;
      pages.push(doc.addPage([ptW, pxToPt(sh)]));
    }

    const resolvePageCoords = (xPx: number, topYPx: number, hPx = 0): { page: PDFPage; xPt: number; topYPt: number; botYPt: number } | null => {
      const pageIdx = Math.max(0, Math.min(pages.length - 1, Math.floor((topYPx + Math.min(hPx * 0.35, 6)) / perPagePx)));
      const page = pages[pageIdx];
      const pageTopPx = pageIdx * perPagePx;
      const pageHeightPt = page.getHeight();
      const localTopPt = pxToPt(topYPx - pageTopPx);
      const topYPt = pageHeightPt - localTopPt;
      const botYPt = topYPt - pxToPt(hPx);
      return { page, xPt: pxToPt(xPx), topYPt, botYPt };
    };

    const isTransparentOrPageWhite = (col: [number, number, number] | undefined, el: Element): boolean => {
      if (!col) return true;
      if (el === sec) return true;
      return col[0] > 0.988 && col[1] > 0.988 && col[2] > 0.988;
    };

    // Pass 1: Draw box backgrounds & CSS borders (tables, cells, paragraphs, shapes)
    const boxEls = [sec, ...Array.from(sec.querySelectorAll('*'))];
    for (const el of boxEls) {
      const tag = el.tagName.toLowerCase();
      if (tag === 'style' || tag === 'script' || tag === 'svg' || el.closest('svg')) continue;
      if (tag === 'img') continue;

      const cs = window.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;

      const r = el.getBoundingClientRect();
      if (r.width <= 0.5 || r.height <= 0.5) continue;
      const xPx = r.left - secRect.left;
      const yPx = r.top - secRect.top;
      const coords = resolvePageCoords(xPx, yPx, r.height);
      if (!coords) continue;
      const { page, xPt, topYPt, botYPt } = coords;
      const wPt = pxToPt(r.width);
      const hPt = pxToPt(r.height);

      // Background shading (cells, blocks, spans with highlight handled per-box)
      const bg = parseCssColor(cs.backgroundColor);
      if (bg && !isTransparentOrPageWhite(bg, el) && tag !== 'span' && tag !== 'a') {
        page.drawRectangle({
          x: xPt,
          y: botYPt,
          width: wPt,
          height: hPt,
          color: rgb(bg[0], bg[1], bg[2]),
        });
      }

      // Draw each visible border edge independently
      const drawEdge = (
        bwRaw: string,
        styleRaw: string,
        colorRaw: string,
        x1: number,
        y1: number,
        x2: number,
        y2: number
      ) => {
        if (!styleRaw || styleRaw === 'none' || styleRaw === 'hidden') return;
        const bw = parseFloat(bwRaw);
        if (!Number.isFinite(bw) || bw < 0.25) return;
        const col = parseCssColor(colorRaw);
        if (!col) return;
        page.drawLine({
          start: { x: x1, y: y1 },
          end: { x: x2, y: y2 },
          thickness: Math.min(6, Math.max(0.45, pxToPt(bw))),
          color: rgb(col[0], col[1], col[2]),
        });
      };

      drawEdge(cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor, xPt, topYPt, xPt + wPt, topYPt);
      drawEdge(cs.borderBottomWidth, cs.borderBottomStyle, cs.borderBottomColor, xPt, botYPt, xPt + wPt, botYPt);
      drawEdge(cs.borderLeftWidth, cs.borderLeftStyle, cs.borderLeftColor, xPt, topYPt, xPt, botYPt);
      drawEdge(cs.borderRightWidth, cs.borderRightStyle, cs.borderRightColor, xPt + wPt, topYPt, xPt + wPt, botYPt);
    }

    // Pass 2: Draw SVG shapes (VML & DrawingML lines, rects, ellipses, embedded images)
    const svgs = Array.from(sec.querySelectorAll('svg'));
    for (const svg of svgs) {
      const cs = window.getComputedStyle(svg);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const svgRect = svg.getBoundingClientRect();
      if (svgRect.width <= 0.5 && svgRect.height <= 0.5) continue;

      for (const shapeEl of Array.from(svg.querySelectorAll('line, rect, ellipse, circle, image'))) {
        const sTag = shapeEl.tagName.toLowerCase();
        const sr = shapeEl.getBoundingClientRect();
        const targetRect = sr.width > 0.2 || sr.height > 0.2 ? sr : svgRect;
        const sxPx = targetRect.left - secRect.left;
        const syPx = targetRect.top - secRect.top;
        const coords = resolvePageCoords(sxPx, syPx, targetRect.height);
        if (!coords) continue;

        if (sTag === 'line') {
          const vb = svg.viewBox?.baseVal;
          const x1Attr = parseFloat(shapeEl.getAttribute('x1') || '0');
          const y1Attr = parseFloat(shapeEl.getAttribute('y1') || '0');
          const x2Attr = parseFloat(shapeEl.getAttribute('x2') || '0');
          const y2Attr = parseFloat(shapeEl.getAttribute('y2') || '0');
          const stroke = parseCssColor(shapeEl.getAttribute('stroke') || window.getComputedStyle(shapeEl).stroke) ?? [0.2, 0.24, 0.3];
          const sw = Math.max(0.5, pxToPt(parseFloat(shapeEl.getAttribute('stroke-width') || '1') || 1));

          const baseLeft = svgRect.left - secRect.left;
          const baseTop = svgRect.top - secRect.top;
          const scaleX = vb && vb.width > 0 ? svgRect.width / vb.width : 1;
          const scaleY = vb && vb.height > 0 ? svgRect.height / vb.height : 1;
          const p1 = resolvePageCoords(baseLeft + x1Attr * scaleX, baseTop + y1Attr * scaleY, 0);
          const p2 = resolvePageCoords(baseLeft + x2Attr * scaleX, baseTop + y2Attr * scaleY, 0);
          if (p1 && p2) {
            p1.page.drawLine({
              start: { x: p1.xPt, y: p1.topYPt },
              end: { x: p2.xPt, y: p2.topYPt },
              thickness: sw,
              color: rgb(stroke[0], stroke[1], stroke[2]),
            });
          }
        } else if (sTag === 'rect') {
          const fill = parseCssColor(shapeEl.getAttribute('fill'));
          const stroke = parseCssColor(shapeEl.getAttribute('stroke'));
          const sw = parseFloat(shapeEl.getAttribute('stroke-width') || '1') || 0;
          coords.page.drawRectangle({
            x: coords.xPt,
            y: coords.botYPt,
            width: Math.max(1, pxToPt(targetRect.width)),
            height: Math.max(1, pxToPt(targetRect.height)),
            ...(fill ? { color: rgb(fill[0], fill[1], fill[2]) } : {}),
            ...(stroke && sw > 0 ? { borderColor: rgb(stroke[0], stroke[1], stroke[2]), borderWidth: pxToPt(sw) } : {}),
          });
        } else if (sTag === 'ellipse' || sTag === 'circle') {
          const fill = parseCssColor(shapeEl.getAttribute('fill'));
          const stroke = parseCssColor(shapeEl.getAttribute('stroke'));
          const sw = parseFloat(shapeEl.getAttribute('stroke-width') || '1') || 0;
          const rx = Math.max(1, pxToPt(targetRect.width) / 2);
          const ry = Math.max(1, pxToPt(targetRect.height) / 2);
          coords.page.drawEllipse({
            x: coords.xPt + rx,
            y: coords.botYPt + ry,
            xScale: rx,
            yScale: ry,
            ...(fill ? { color: rgb(fill[0], fill[1], fill[2]) } : {}),
            ...(stroke && sw > 0 ? { borderColor: rgb(stroke[0], stroke[1], stroke[2]), borderWidth: pxToPt(sw) } : {}),
          });
        } else if (sTag === 'image') {
          const href = shapeEl.getAttribute('href') || shapeEl.getAttribute('xlink:href');
          if (href) {
            const emb = await getEmbeddedImg(href);
            if (emb) {
              coords.page.drawImage(emb, {
                x: coords.xPt,
                y: coords.botYPt,
                width: pxToPt(targetRect.width),
                height: pxToPt(targetRect.height),
              });
            }
          }
        }
      }
    }

    // Pass 3: Draw HTML <img> images at exact visual bounding boxes
    for (const imgEl of Array.from(sec.querySelectorAll('img'))) {
      const cs = window.getComputedStyle(imgEl);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = imgEl.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const src = imgEl.currentSrc || imgEl.getAttribute('src');
      if (!src) continue;
      const emb = await getEmbeddedImg(src);
      if (!emb) continue;
      const coords = resolvePageCoords(r.left - secRect.left, r.top - secRect.top, r.height);
      if (!coords) continue;
      coords.page.drawImage(emb, {
        x: coords.xPt,
        y: coords.botYPt,
        width: pxToPt(r.width),
        height: pxToPt(r.height),
      });
    }

    // Pass 4: Collect & draw every visible text run via DOM Range client rects at exact coordinates
    interface VisualLineSeg {
      text: string;
      rect: DOMRect;
      el: HTMLElement;
    }

    const extractSegmentsFromTextNode = (tn: Text, el: HTMLElement): VisualLineSeg[] => {
      const full = tn.nodeValue ?? '';
      if (!full || !full.trim()) return [];
      const range = document.createRange();
      range.selectNodeContents(tn);
      const rects = Array.from(range.getClientRects()).filter((rt) => rt.width > 0.2 && rt.height > 0.5);
      if (rects.length === 0) return [];
      if (rects.length === 1) {
        return [{ text: full, rect: rects[0], el }];
      }

      // Text wraps across multiple visual lines: split cleanly at exact line transitions
      const out: VisualLineSeg[] = [];
      let lineStart = 0;
      while (lineStart < full.length) {
        // Binary search longest prefix from lineStart that stays on 1 visual line
        let lo = lineStart + 1;
        let hi = full.length;
        let bestEnd = lineStart + 1;
        let bestRect: DOMRect | null = null;

        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          range.setStart(tn, lineStart);
          range.setEnd(tn, mid);
          const rList = Array.from(range.getClientRects()).filter((rt) => rt.width > 0.2 && rt.height > 0.5);
          if (rList.length <= 1) {
            bestEnd = mid;
            if (rList.length === 1) bestRect = rList[0];
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }

        const chunk = full.slice(lineStart, bestEnd);
        if (!bestRect) {
          range.setStart(tn, lineStart);
          range.setEnd(tn, bestEnd);
          bestRect = range.getBoundingClientRect();
        }
        if (chunk.trim() && bestRect.height > 0.5) {
          out.push({ text: chunk, rect: bestRect, el });
        }
        lineStart = bestEnd;
      }
      return out;
    };

    const walker = document.createTreeWalker(sec, NodeFilter.SHOW_TEXT);
    const lineSegs: VisualLineSeg[] = [];
    let tNode = walker.nextNode();
    while (tNode) {
      const parentEl = tNode.parentElement;
      if (parentEl && !parentEl.closest('svg, style, script')) {
        const pcs = window.getComputedStyle(parentEl);
        if (pcs.display !== 'none' && pcs.visibility !== 'hidden') {
          lineSegs.push(...extractSegmentsFromTextNode(tNode as Text, parentEl));
        }
      }
      tNode = walker.nextNode();
    }

    for (const seg of lineSegs) {
      const cs = window.getComputedStyle(seg.el);
      const fw = parseInt(cs.fontWeight, 10);
      const bold = cs.fontWeight === 'bold' || cs.fontWeight === 'bolder' || (!Number.isNaN(fw) && fw >= 600);
      const italic = cs.fontStyle === 'italic' || cs.fontStyle === 'oblique';
      const family = detectFontFamily(cs.fontFamily || '');
      const font = await getFont(family, bold, italic);

      const sizePt = Math.max(5.5, Math.min(72, pxToPt(parseFloat(cs.fontSize) || 14)));
      const color = parseCssColor(cs.color) ?? [0.06, 0.08, 0.1];
      const bg = parseCssColor(cs.backgroundColor);
      const deco = cs.textDecorationLine || cs.textDecoration || '';
      const underline = deco.includes('underline');
      const strike = deco.includes('line-through');

      const xPx = seg.rect.left - secRect.left;
      const yPx = seg.rect.top - secRect.top;
      const coords = resolvePageCoords(xPx, yPx, seg.rect.height);
      if (!coords) continue;
      const { page, xPt, topYPt, botYPt } = coords;

      let rawTxt = seg.text.replace(/\s+/g, ' ');
      const tt = (cs.textTransform || '').toLowerCase();
      if (tt === 'uppercase') rawTxt = rawTxt.toUpperCase();
      else if (tt === 'lowercase') rawTxt = rawTxt.toLowerCase();
      else if (tt === 'capitalize') rawTxt = rawTxt.replace(/\b\w/g, (ch) => ch.toUpperCase());

      const cleanText = sanitizeForFont(rawTxt, font);
      if (!cleanText.trim()) continue;

      if (bg && seg.el.tagName.toLowerCase() === 'span' && !(bg[0] > 0.985 && bg[1] > 0.985 && bg[2] > 0.985)) {
        page.drawRectangle({
          x: xPt,
          y: botYPt,
          width: pxToPt(seg.rect.width),
          height: pxToPt(seg.rect.height),
          color: rgb(bg[0], bg[1], bg[2]),
        });
      }

      // Baseline roughly 79% down from line box top
      const baselineY = topYPt - Math.max(sizePt * 0.92, pxToPt(seg.rect.height) * 0.78);
      page.drawText(cleanText, {
        x: xPt,
        y: baselineY,
        size: sizePt,
        font,
        color: rgb(color[0], color[1], color[2]),
      });

      const drawW = Math.min(pxToPt(seg.rect.width) + 1, font.widthOfTextAtSize(cleanText, sizePt));
      if (underline) {
        page.drawLine({
          start: { x: xPt, y: baselineY - 1.5 },
          end: { x: xPt + drawW, y: baselineY - 1.5 },
          thickness: Math.max(0.55, sizePt * 0.065),
          color: rgb(color[0], color[1], color[2]),
        });
      }
      if (strike) {
        page.drawLine({
          start: { x: xPt, y: baselineY + sizePt * 0.34 },
          end: { x: xPt + drawW, y: baselineY + sizePt * 0.34 },
          thickness: Math.max(0.55, sizePt * 0.065),
          color: rgb(color[0], color[1], color[2]),
        });
      }
    }

    // Pass 5: Draw CSS ::before markers & list bullets
    for (const listEl of Array.from(sec.querySelectorAll('p, li'))) {
      const lcs = window.getComputedStyle(listEl);
      if (lcs.display === 'none' || lcs.visibility === 'hidden') continue;
      let markerText = '';
      try {
        const beforeCs = window.getComputedStyle(listEl, '::before');
        const raw = beforeCs.content;
        if (raw && raw !== 'none' && raw !== 'normal' && raw !== '""') {
          markerText = raw.replace(/^["']|["']$/g, '').replace(/\\00a0|\\9/gi, ' ').trim();
        }
      } catch {
        // Ignore pseudo-element errors
      }
      if (!markerText && lcs.display === 'list-item') {
        markerText = '•';
      }
      if (!markerText) continue;

      const lr = listEl.getBoundingClientRect();
      if (lr.height < 4) continue;
      const sizePt = Math.max(6, Math.min(36, pxToPt(parseFloat(lcs.fontSize) || 14)));
      const coords = resolvePageCoords(Math.max(4, lr.left - secRect.left - 14), lr.top - secRect.top, lr.height);
      if (!coords) continue;
      const color = parseCssColor(lcs.color) ?? [0.1, 0.12, 0.16];
      const baseY = coords.topYPt - sizePt * 0.95;

      if (markerText === '•' || markerText === '◦' || markerText === '▪' || markerText === '\uf0b7') {
        coords.page.drawCircle({
          x: coords.xPt + 4,
          y: baseY + sizePt * 0.32,
          size: Math.max(1.5, sizePt * 0.18),
          color: rgb(color[0], color[1], color[2]),
        });
      } else {
        const f = await getFont(detectFontFamily(lcs.fontFamily || ''), false, false);
        const safe = sanitizeForFont(markerText, f);
        if (safe.trim()) {
          coords.page.drawText(safe, {
            x: coords.xPt,
            y: baseY,
            size: sizePt,
            font: f,
            color: rgb(color[0], color[1], color[2]),
          });
        }
      }
    }
  }

  return doc.save({ useObjectStreams: true });
}

export type SpreadsheetPdfMode = 'split-columns' | 'wide-canvas' | 'fit-single';

export interface SpreadsheetPdfOptions {
  title?: string;
  sheetName?: string;
  mode?: SpreadsheetPdfMode;
  landscape?: boolean;
  repeatHeaderRow?: boolean;
  repeatFirstCol?: boolean;
  maxCellChars?: number;
  baseFontSize?: number;
  onProgress?: (pct: number, label: string) => void;
  shouldCancel?: () => boolean;
}

/**
 * Dedicated Spreadsheet-to-PDF renderer built for real Excel & CSV files (both compact tables and
 * wide datasets with 50-300+ columns). Never squishes columns below readable widths in split-band or
 * wide-canvas mode, and yields smoothly to keep the UI responsive.
 */
export async function buildSpreadsheetPdf(
  rows: string[][],
  options?: SpreadsheetPdfOptions
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  if (options?.title) doc.setTitle(options.title);

  const fReg = await doc.embedFont(StandardFonts.Helvetica);
  const fBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const landscape = options?.landscape !== false;
  const stdW = landscape ? 841.89 : 595.28;
  const stdH = landscape ? 595.28 : 841.89;
  const margin = 24;
  const bodySize = options?.baseFontSize ?? 8;
  const headSize = Math.max(7.2, bodySize * 0.95);
  const lineH = bodySize * 1.32;
  const padX = 5;
  const padY = 4;
  const maxChars = options?.maxCellChars ?? 160;
  const repeatHeader = options?.repeatHeaderRow !== false;
  const repeatFirstCol = Boolean(options?.repeatFirstCol);

  const cleanRows = rows.filter((r) => r.some((c) => (c ?? '').trim() !== ''));
  if (cleanRows.length === 0) {
    doc.addPage([stdW, stdH]);
    return doc.save({ useObjectStreams: true });
  }

  const colCount = Math.max(1, ...cleanRows.map((r) => r.length));
  const mode: SpreadsheetPdfMode =
    options?.mode ?? (colCount > 10 ? 'split-columns' : 'fit-single');

  const wrapCell = (rawText: string, font: PDFFont, size: number, maxW: number, maxLines = 6): string[] => {
    const truncated = rawText.length > maxChars ? `${rawText.slice(0, maxChars - 1)}...` : rawText;
    const safe = sanitizeForFont(truncated.replace(/\s+/g, ' ').trim(), font);
    if (!safe) return [''];
    const words = safe.split(' ');
    const lines: string[] = [];
    let cur = '';
    for (const w of words) {
      const test = cur ? `${cur} ${w}` : w;
      if (font.widthOfTextAtSize(test, size) <= maxW) {
        cur = test;
      } else {
        if (cur) {
          lines.push(cur);
          cur = w;
        } else {
          // Break single extra-long token safely
          let part = '';
          for (const ch of w) {
            if (font.widthOfTextAtSize(part + ch, size) > maxW && part.length > 0) {
              lines.push(part);
              part = ch;
              if (lines.length >= maxLines) break;
            } else {
              part += ch;
            }
          }
          cur = part;
        }
      }
      if (lines.length >= maxLines) {
        if (cur && lines[lines.length - 1] && !lines[lines.length - 1].endsWith('...')) {
          lines[lines.length - 1] = `${lines[lines.length - 1].slice(0, Math.max(1, lines[lines.length - 1].length - 2))}..`;
        }
        cur = '';
        break;
      }
    }
    if (cur && lines.length < maxLines) lines.push(cur);
    return lines.length ? lines : [''];
  };

  // Sample header + first 80 rows to measure natural readable column widths
  const sampleRows = cleanRows.slice(0, Math.min(cleanRows.length, 80));
  const minReadableColW = mode === 'fit-single' ? 28 : 48;
  const maxReadableColW = 190;

  const colWidths = Array.from({ length: colCount }, (_, cIdx) => {
    const hdrText = sanitizeForFont(cleanRows[0]?.[cIdx] ?? `Col ${cIdx + 1}`, fBold);
    const hdrLongestWord = hdrText.split(/[\s_/-]+/).reduce((m, w) => Math.max(m, fBold.widthOfTextAtSize(w, headSize)), 0);
    let maxBodyW = 0;
    for (let r = 1; r < sampleRows.length; r++) {
      const cellStr = sanitizeForFont((sampleRows[r]?.[cIdx] ?? '').slice(0, 60), fReg);
      const w = fReg.widthOfTextAtSize(cellStr, bodySize);
      if (w > maxBodyW) maxBodyW = w;
    }
    const desired = Math.max(hdrLongestWord + padX * 2 + 4, Math.min(maxReadableColW, maxBodyW + padX * 2 + 6));
    return Math.max(minReadableColW, Math.min(maxReadableColW, desired));
  });

  // Build column bands
  let pageW = stdW;
  const pageH = stdH;
  const contentWStd = stdW - margin * 2;
  let bands: { cols: number[]; widths: number[]; label: string }[] = [];

  if (mode === 'wide-canvas') {
    const neededW = colWidths.reduce((a, b) => a + b, 0) + margin * 2;
    pageW = Math.min(14400, Math.max(stdW, neededW));
    const scale = pageW - margin * 2 < neededW - margin * 2 ? (pageW - margin * 2) / Math.max(1, neededW - margin * 2) : 1;
    bands = [{ cols: Array.from({ length: colCount }, (_, i) => i), widths: colWidths.map((w) => w * scale), label: `All ${colCount} columns` }];
  } else if (mode === 'fit-single') {
    const sumW = colWidths.reduce((a, b) => a + b, 0) || contentWStd;
    bands = [{ cols: Array.from({ length: colCount }, (_, i) => i), widths: colWidths.map((w) => (w / sumW) * contentWStd), label: `All ${colCount} columns` }];
  } else {
    // Split columns into clean horizontal page bands that fit comfortably inside standard page width
    let c = 0;
    while (c < colCount) {
      const bandCols: number[] = [];
      let usedW = 0;
      if (repeatFirstCol && c > 0) {
        bandCols.push(0);
        usedW += Math.min(contentWStd * 0.35, colWidths[0]);
      }
      while (c < colCount) {
        const w = Math.min(contentWStd - (repeatFirstCol && c > 0 ? 48 : 0), colWidths[c]);
        if (bandCols.length > (repeatFirstCol && bandCols[0] === 0 && c > 0 ? 1 : 0) && usedW + w > contentWStd) {
          break;
        }
        bandCols.push(c);
        usedW += w;
        c++;
      }
      const rawWidths = bandCols.map((idx, pos) => (pos === 0 && repeatFirstCol && idx === 0 && bandCols.length > 1 ? Math.min(contentWStd * 0.35, colWidths[0]) : colWidths[idx]));
      const rawSum = rawWidths.reduce((a, b) => a + b, 0) || contentWStd;
      // Gently expand to fill page width if close (> 68% full), else preserve natural crisp column sizing
      const widths = rawSum > contentWStd * 0.68 || rawSum > contentWStd ? rawWidths.map((w) => (w / rawSum) * contentWStd) : rawWidths;
      const firstShown = bandCols[repeatFirstCol && bandCols[0] === 0 && bandCols.length > 1 ? 1 : 0] + 1;
      const lastShown = bandCols[bandCols.length - 1] + 1;
      bands.push({
        cols: bandCols,
        widths,
        label: colCount > bandCols.length ? `Columns ${firstShown}–${lastShown} of ${colCount}` : `${colCount} columns`,
      });
    }
  }

  const [headerRow, ...dataRows] = cleanRows;
  const totalWork = Math.max(1, bands.length * cleanRows.length);
  let doneWork = 0;

  for (let bIdx = 0; bIdx < bands.length; bIdx++) {
    const band = bands[bIdx];
    const headerWrapped = band.cols.map((cIdx, pos) =>
      wrapCell(headerRow[cIdx] ?? '', fBold, headSize, Math.max(14, band.widths[pos] - padX * 2), 3)
    );
    const headerRowH = Math.max(1, ...headerWrapped.map((l) => l.length)) * (headSize * 1.3) + padY * 2;

    let page: PDFPage | null = null;
    let y = 0;

    const startBandPage = () => {
      page = doc.addPage([pageW, pageH]);
      y = pageH - margin;
      const bannerTitle = sanitizeForFont(
        `${options?.title || 'Spreadsheet'}${options?.sheetName ? ` — ${options.sheetName}` : ''} (${band.label})`,
        fBold
      );
      page.drawText(bannerTitle, {
        x: margin,
        y: y - 10,
        size: 10,
        font: fBold,
        color: rgb(0.11, 0.14, 0.2),
      });
      y -= 18;
    };

    const drawGridRow = (rowIdx: number, cells: string[][], rowH: number, isHeader: boolean) => {
      if (!page) return;
      const rowTopY = y;
      let cx = margin;
      for (let pos = 0; pos < band.cols.length; pos++) {
        const cw = band.widths[pos];
        const lines = cells[pos];
        if (isHeader) {
          page.drawRectangle({
            x: cx,
            y: rowTopY - rowH,
            width: cw,
            height: rowH,
            color: rgb(0.9, 0.93, 0.98),
          });
        } else if (rowIdx % 2 === 1) {
          page.drawRectangle({
            x: cx,
            y: rowTopY - rowH,
            width: cw,
            height: rowH,
            color: rgb(0.975, 0.982, 0.992),
          });
        }
        page.drawRectangle({
          x: cx,
          y: rowTopY - rowH,
          width: cw,
          height: rowH,
          borderColor: rgb(0.78, 0.81, 0.86),
          borderWidth: 0.55,
        });

        const sz = isHeader ? headSize : bodySize;
        const lh = sz * 1.32;
        const font = isHeader ? fBold : fReg;
        let ly = rowTopY - padY;
        for (const ln of lines) {
          if (ln) {
            page.drawText(ln, {
              x: cx + padX,
              y: ly - sz,
              size: sz,
              font,
              color: isHeader ? rgb(0.08, 0.12, 0.2) : rgb(0.15, 0.18, 0.23),
            });
          }
          ly -= lh;
        }
        cx += cw;
      }
      y -= rowH;
    };

    startBandPage();
    drawGridRow(0, headerWrapped, headerRowH, true);
    doneWork++;

    for (let rIdx = 0; rIdx < dataRows.length; rIdx++) {
      if (options?.shouldCancel?.()) {
        throw new Error('Export cancelled by user');
      }
      const r = dataRows[rIdx];
      const wrapped = band.cols.map((cIdx, pos) =>
        wrapCell(r[cIdx] ?? '', fReg, bodySize, Math.max(14, band.widths[pos] - padX * 2), 5)
      );
      const rowH = Math.max(1, ...wrapped.map((l) => l.length)) * lineH + padY * 2;

      if (y - rowH < margin + 16) {
        startBandPage();
        if (repeatHeader) {
          drawGridRow(0, headerWrapped, headerRowH, true);
        }
      }
      drawGridRow(rIdx + 1, wrapped, rowH, false);
      doneWork++;

      if (rIdx % 25 === 0) {
        options?.onProgress?.(
          Math.min(95, Math.round((doneWork / totalWork) * 95)),
          `Band ${bIdx + 1}/${bands.length} (${band.label}) — Row ${rIdx + 1}/${dataRows.length}`
        );
        await yieldToUiFrame();
      }
    }
  }

  // Page numbers
  const allPages = doc.getPages();
  allPages.forEach((pg, idx) => {
    const lbl = `Page ${idx + 1} of ${allPages.length}`;
    const lw = fReg.widthOfTextAtSize(lbl, 8);
    pg.drawText(lbl, {
      x: (pg.getWidth() - lw) / 2,
      y: 10,
      size: 8,
      font: fReg,
      color: rgb(0.45, 0.5, 0.57),
    });
  });

  return doc.save({ useObjectStreams: true });
}

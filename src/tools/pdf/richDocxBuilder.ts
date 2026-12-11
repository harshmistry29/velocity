import JSZip from 'jszip';
import { canvasToBlob } from '../../utils/fileHelpers';
import { pdfjsLib } from '../../utils/pdfClient';
import { yieldToUiFrame } from './pdfThumb';

export interface StyledSpan {
  text: string;
  bold: boolean;
  italic: boolean;
  mono: boolean;
  fontSizePt: number;
}

export type DocxBlock =
  | {
      kind: 'heading';
      level: 1 | 2 | 3;
      align: 'left' | 'center' | 'right';
      spans: StyledSpan[];
    }
  | {
      kind: 'paragraph';
      align: 'left' | 'center' | 'right';
      spans: StyledSpan[];
    }
  | {
      kind: 'list-item';
      bullet: string;
      spans: StyledSpan[];
    }
  | {
      kind: 'table';
      rows: { spans: StyledSpan[] }[][];
    };

export interface ExtractedPdfPageModel {
  pageNumber: number;
  widthPt: number;
  heightPt: number;
  blocks: DocxBlock[];
}

interface RawSpan {
  text: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  mono: boolean;
}

interface RawLine {
  y: number;
  fontSize: number;
  items: RawSpan[];
  minX: number;
  maxX: number;
  cells: RawSpan[][];
}

function detectFontStyle(fontFamily: string | undefined, fontName: string) {
  const f = `${fontFamily || ''} ${fontName}`.toLowerCase();
  return {
    bold: /bold|black|heavy|semibold|demibold|demi|700|800|900/.test(f),
    italic: /italic|oblique|slant/.test(f),
    mono: /courier|mono|consolas|menlo|code/.test(f),
  };
}

function mergeAdjacentSpans(items: RawSpan[]): StyledSpan[] {
  const out: StyledSpan[] = [];
  for (const it of items) {
    const cleanText = it.text;
    if (!cleanText) continue;
    const prev = out[out.length - 1];
    if (
      prev &&
      prev.bold === it.bold &&
      prev.italic === it.italic &&
      prev.mono === it.mono &&
      Math.abs(prev.fontSizePt - it.fontSize) < 0.8
    ) {
      prev.text += cleanText;
    } else {
      out.push({
        text: cleanText,
        bold: it.bold,
        italic: it.italic,
        mono: it.mono,
        fontSizePt: Math.round(it.fontSize * 10) / 10,
      });
    }
  }
  return out;
}

function buildLineCells(items: RawSpan[], fontSize: number): RawSpan[][] {
  if (items.length === 0) return [];
  const gapThreshold = Math.max(14, fontSize * 1.45);
  const cells: RawSpan[][] = [[items[0]]];
  for (let i = 1; i < items.length; i++) {
    const prev = items[i - 1];
    const curr = items[i];
    const gap = curr.x - (prev.x + prev.width);
    if (gap > gapThreshold) {
      cells.push([curr]);
    } else {
      const target = cells[cells.length - 1];
      if (gap > fontSize * 0.18 && !prev.text.endsWith(' ') && !curr.text.startsWith(' ')) {
        target.push({ ...curr, text: ` ${curr.text}` });
      } else {
        target.push(curr);
      }
    }
  }
  return cells;
}

/**
 * Extracts structured headings, bold/italic spans, alignment, lists, and tabular grids from a PDF.
 */
export async function extractStructuredPdfModel(
  file: File,
  onProgress?: (pageNum: number, total: number) => void
): Promise<ExtractedPdfPageModel[]> {
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  const pageRawLines: {
    pageNumber: number;
    widthPt: number;
    heightPt: number;
    lines: RawLine[];
  }[] = [];

  const fontSizeHistogram = new Map<number, number>();

  for (let p = 1; p <= pdf.numPages; p++) {
    onProgress?.(p, pdf.numPages);
    await yieldToUiFrame();

    const page = await pdf.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const styles = content.styles ?? {};

    const spans: RawSpan[] = [];
    for (const item of content.items) {
      if (!('str' in item) || !item.str) continue;
      const tr = Array.isArray(item.transform) ? item.transform : [11, 0, 0, 11, 0, 0];
      const fontSize = Math.max(6, Math.round((Math.hypot(tr[0], tr[1]) || item.height || 11) * 10) / 10);
      const styleEntry = styles[item.fontName];
      const flags = detectFontStyle(styleEntry?.fontFamily, item.fontName || '');

      const roundedBucket = Math.round(fontSize);
      if (item.str.trim()) {
        fontSizeHistogram.set(
          roundedBucket,
          (fontSizeHistogram.get(roundedBucket) ?? 0) + item.str.trim().length
        );
      }

      spans.push({
        text: item.str,
        x: tr[4],
        y: tr[5],
        width: item.width || item.str.length * fontSize * 0.5,
        fontSize,
        ...flags,
      });
    }

    // Group spans into horizontal lines (sorted top-to-bottom, then left-to-right)
    spans.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines: RawLine[] = [];
    for (const sp of spans) {
      const tol = Math.max(3, sp.fontSize * 0.45);
      const match = lines.find((ln) => Math.abs(ln.y - sp.y) <= tol);
      if (match) {
        match.items.push(sp);
        match.minX = Math.min(match.minX, sp.x);
        match.maxX = Math.max(match.maxX, sp.x + sp.width);
        match.fontSize = Math.max(match.fontSize, sp.fontSize);
      } else {
        lines.push({
          y: sp.y,
          fontSize: sp.fontSize,
          items: [sp],
          minX: sp.x,
          maxX: sp.x + sp.width,
          cells: [],
        });
      }
    }

    lines.sort((a, b) => b.y - a.y);
    for (const ln of lines) {
      ln.items.sort((a, b) => a.x - b.x);
      ln.cells = buildLineCells(ln.items, ln.fontSize);
    }

    pageRawLines.push({
      pageNumber: p,
      widthPt: vp.width,
      heightPt: vp.height,
      lines: lines.filter((ln) => ln.items.some((s) => s.text.trim().length > 0)),
    });
  }

  void pdf.cleanup();

  // Determine dominant body font size across the PDF
  let bodyFontSize = 11;
  let bestCount = -1;
  fontSizeHistogram.forEach((cnt, sz) => {
    if (cnt > bestCount) {
      bestCount = cnt;
      bodyFontSize = sz;
    }
  });

  // Convert lines per page into structured blocks (Headings, Tables, Lists, Aligned Paragraphs)
  return pageRawLines.map((pg) => {
    const blocks: DocxBlock[] = [];
    const lines = pg.lines;
    let i = 0;

    const getAlignment = (ln: RawLine): 'left' | 'center' | 'right' => {
      const lineW = ln.maxX - ln.minX;
      const center = (ln.minX + ln.maxX) / 2;
      if (lineW < pg.widthPt * 0.72 && Math.abs(center - pg.widthPt / 2) < pg.widthPt * 0.08) {
        return 'center';
      }
      if (ln.minX > pg.widthPt * 0.5 && ln.maxX > pg.widthPt * 0.78) {
        return 'right';
      }
      return 'left';
    };

    while (i < lines.length) {
      const ln = lines[i];

      // Detect multi-row table (2+ consecutive lines with >= 2 separated cells)
      if (ln.cells.length >= 2) {
        let j = i;
        while (j < lines.length && lines[j].cells.length >= 2) {
          j++;
        }
        if (j - i >= 2) {
          const tableRows = lines.slice(i, j).map((rowLn) =>
            rowLn.cells.map((cellSpans) => ({
              spans: mergeAdjacentSpans(cellSpans),
            }))
          );
          blocks.push({ kind: 'table', rows: tableRows });
          i = j;
          continue;
        }
      }

      // Flatten single line cells cleanly
      const flatSpans = ln.cells.flatMap((c, ci) =>
        ci === 0 ? c : [{ ...c[0], text: `   ${c[0].text}` }, ...c.slice(1)]
      );
      const merged = mergeAdjacentSpans(flatSpans);
      const plain = merged.map((s) => s.text).join('').trim();
      const align = getAlignment(ln);
      const allBold = merged.every((s) => !s.text.trim() || s.bold);

      // Heading detection
      if (ln.fontSize >= bodyFontSize * 1.48 && plain.length < 140) {
        blocks.push({ kind: 'heading', level: 1, align, spans: merged });
        i++;
        continue;
      }
      if (
        (ln.fontSize >= bodyFontSize * 1.2 || (ln.fontSize >= bodyFontSize * 1.1 && allBold)) &&
        plain.length < 140
      ) {
        blocks.push({ kind: 'heading', level: 2, align, spans: merged });
        i++;
        continue;
      }
      if (allBold && plain.length > 0 && plain.length < 80 && ln.maxX < pg.widthPt * 0.75) {
        blocks.push({ kind: 'heading', level: 3, align, spans: merged });
        i++;
        continue;
      }

      // Bullet / numbered list detection
      const bulletMatch = plain.match(/^([•●○▪▫‣⁃\-*]|\d+[.)])\s+(.+)$/);
      if (bulletMatch) {
        const bullet = bulletMatch[1];
        // Strip leading bullet from first span cleanly
        const cleanedSpans = merged.map((sp, idx) =>
          idx === 0 ? { ...sp, text: sp.text.replace(/^\s*([•●○▪▫‣⁃\-*]|\d+[.)])\s+/, '') } : sp
        );
        blocks.push({ kind: 'list-item', bullet, spans: cleanedSpans });
        i++;
        continue;
      }

      // Merge consecutive flowing body lines into one clean paragraph
      const paraSpans: StyledSpan[] = [...merged];
      let prevLn = ln;
      let k = i + 1;
      while (k < lines.length) {
        const nextLn = lines[k];
        if (nextLn.cells.length >= 2 && k + 1 < lines.length && lines[k + 1].cells.length >= 2) {
          break;
        }
        const yGap = prevLn.y - nextLn.y;
        const nextPlain = nextLn.items.map((s) => s.text).join('').trim();
        const isNextHeading = nextLn.fontSize >= bodyFontSize * 1.18;
        const isNextBullet = /^([•●○▪▫‣⁃\-*]|\d+[.)])\s+/.test(nextPlain);
        const prevLooksWrapped = prevLn.maxX > pg.widthPt * 0.62;
        const sameAlign = getAlignment(nextLn) === align;

        if (!isNextHeading && !isNextBullet && sameAlign && prevLooksWrapped && yGap <= bodyFontSize * 1.65) {
          const nextFlat = nextLn.cells.flatMap((c, ci) =>
            ci === 0 ? c : [{ ...c[0], text: ` ${c[0].text}` }, ...c.slice(1)]
          );
          const nextMerged = mergeAdjacentSpans(nextFlat);
          paraSpans.push({ ...nextMerged[0], text: ` ${nextMerged[0].text}` }, ...nextMerged.slice(1));
          prevLn = nextLn;
          k++;
        } else {
          break;
        }
      }

      blocks.push({ kind: 'paragraph', align, spans: paraSpans });
      i = k;
    }

    return {
      pageNumber: pg.pageNumber,
      widthPt: pg.widthPt,
      heightPt: pg.heightPt,
      blocks,
    };
  });
}

const escXml = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

function spansToWordXml(spans: StyledSpan[], forceSizeHalfPt?: number, colorHex?: string): string {
  return spans
    .map((sp) => {
      const rPr: string[] = [];
      if (sp.bold) rPr.push('<w:b/>');
      if (sp.italic) rPr.push('<w:i/>');
      if (sp.mono) rPr.push('<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>');
      const sz = forceSizeHalfPt ?? Math.round(Math.max(14, Math.min(72, sp.fontSizePt * 2)));
      rPr.push(`<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>`);
      if (colorHex) rPr.push(`<w:color w:val="${colorHex}"/>`);
      return `<w:r><w:rPr>${rPr.join('')}</w:rPr><w:t xml:space="preserve">${escXml(sp.text)}</w:t></w:r>`;
    })
    .join('');
}

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault><w:rPr>
      <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>
      <w:sz w:val="22"/><w:szCs w:val="22"/>
      <w:color w:val="1E293B"/>
    </w:rPr></w:rPrDefault>
    <w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="240" w:after="100"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="0F172A"/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="200" w:after="80"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="1E293B"/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="160" w:after="60"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="334155"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>
  </w:style>
</w:styles>`;

/**
 * Generates an editable, richly styled OOXML .docx preserving headings, bold/italic, tables, lists, alignment & page breaks.
 */
export async function buildFormattedDocxBlob(pages: ExtractedPdfPageModel[]): Promise<Blob> {
  const bodyChunks: string[] = [];

  pages.forEach((pg, pageIdx) => {
    if (pageIdx > 0) {
      bodyChunks.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    }

    for (const block of pg.blocks) {
      if (block.kind === 'heading') {
        const styleId = `Heading${block.level}`;
        const sz = block.level === 1 ? 36 : block.level === 2 ? 28 : 24;
        const jc = block.align !== 'left' ? `<w:jc w:val="${block.align}"/>` : '';
        bodyChunks.push(
          `<w:p><w:pPr><w:pStyle w:val="${styleId}"/>${jc}</w:pPr>${spansToWordXml(block.spans, sz, '0F172A')}</w:p>`
        );
      } else if (block.kind === 'list-item') {
        const bulletPrefix: StyledSpan = {
          text: `${block.bullet === '-' || block.bullet === '*' ? '•' : block.bullet} `,
          bold: true,
          italic: false,
          mono: false,
          fontSizePt: block.spans[0]?.fontSizePt ?? 11,
        };
        bodyChunks.push(
          `<w:p><w:pPr><w:ind w:left="420" w:hanging="240"/></w:pPr>${spansToWordXml([bulletPrefix, ...block.spans])}</w:p>`
        );
      } else if (block.kind === 'table') {
        const colCount = Math.max(1, ...block.rows.map((r) => r.length));
        const colWidthTwips = Math.floor(9600 / colCount);
        const rowsXml = block.rows
          .map((row, rIdx) => {
            const cellsXml = Array.from({ length: colCount }, (_, cIdx) => {
              const cell = row[cIdx];
              const shading = rIdx === 0 ? '<w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/>' : '';
              const cellSpans = cell
                ? rIdx === 0
                  ? cell.spans.map((s) => ({ ...s, bold: true }))
                  : cell.spans
                : [];
              return `<w:tc><w:tcPr><w:tcW w:w="${colWidthTwips}" w:type="dxa"/>${shading}</w:tcPr><w:p><w:pPr><w:spacing w:after="40"/></w:pPr>${spansToWordXml(cellSpans, 20)}</w:p></w:tc>`;
            }).join('');
            return `<w:tr>${cellsXml}</w:tr>`;
          })
          .join('');

        bodyChunks.push(
          `<w:tbl><w:tblPr><w:tblW w:w="9600" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/></w:tblBorders><w:tblCellMar><w:top w:w="80" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tblCellMar></w:tblPr>${rowsXml}</w:tbl>`
        );
      } else {
        const jc = block.align !== 'left' ? `<w:jc w:val="${block.align}"/>` : '';
        bodyChunks.push(`<w:p>${jc ? `<w:pPr>${jc}</w:pPr>` : ''}${spansToWordXml(block.spans)}</w:p>`);
      }
    }
  });

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );
  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  );
  zip.file('word/styles.xml', STYLES_XML);
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyChunks.join('')}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/>
    </w:sectPr>
  </w:body>
</w:document>`
  );

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

/**
 * Generates an exact visual-preserved .docx embedding high-resolution page snapshots on each Word page.
 */
export async function buildVisualExactDocxBlob(
  file: File,
  onProgress?: (pageNum: number, total: number) => void
): Promise<Blob> {
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  const zip = new JSZip();

  const rels: string[] = [];
  const bodyChunks: string[] = [];

  // A4 page with 0.35 in margins -> ~7.57 x 10.99 in writable area
  const maxEmuW = 6850000;
  const maxEmuH = 9950000;

  for (let p = 1; p <= pdf.numPages; p++) {
    onProgress?.(p, pdf.numPages);
    await yieldToUiFrame();

    const page = await pdf.getPage(p);
    const vp = page.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;

    const jpgBlob = await canvasToBlob(canvas, 'image/jpeg', 0.9);
    const mediaName = `media/page-${p}.jpg`;
    zip.file(`word/${mediaName}`, await jpgBlob.arrayBuffer());

    const rId = `rImg${p}`;
    rels.push(
      `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${mediaName}"/>`
    );

    const scale = Math.min(maxEmuW / canvas.width, maxEmuH / canvas.height);
    const cx = Math.round(canvas.width * scale);
    const cy = Math.round(canvas.height * scale);

    if (p > 1) {
      bodyChunks.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    }

    bodyChunks.push(`<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="0"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${p}" name="Page ${p}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${p}" name="page-${p}.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`);
  }

  void pdf.cleanup();

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );
  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${rels.join('')}
</Relationships>`
  );
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyChunks.join('')}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="504" w:right="504" w:bottom="504" w:left="504"/>
    </w:sectPr>
  </w:body>
</w:document>`
  );

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

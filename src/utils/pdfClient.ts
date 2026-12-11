import * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib';
import JSZip from 'jszip';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

export { pdfjsLib, PDFDocument };

export function pdfBytesToBlob(bytes: Uint8Array): Blob {
  return new Blob([bytes.slice()], { type: 'application/pdf' });
}

export function parsePageRanges(input: string, maxPages: number): number[] {
  const result: number[] = [];
  const seen = new Set<number>();
  const parts = input
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    if (part.includes('-')) {
      const [aStr, bStr] = part.split('-').map((s) => s.trim());
      const start = Math.max(1, Math.min(maxPages, parseInt(aStr, 10)));
      const end = Math.max(1, Math.min(maxPages, parseInt(bStr, 10)));
      if (!Number.isNaN(start) && !Number.isNaN(end)) {
        const step = start <= end ? 1 : -1;
        for (let i = start; step > 0 ? i <= end : i >= end; i += step) {
          if (!seen.has(i)) {
            seen.add(i);
            result.push(i);
          }
        }
      }
    } else {
      const n = parseInt(part, 10);
      if (!Number.isNaN(n) && n >= 1 && n <= maxPages && !seen.has(n)) {
        seen.add(n);
        result.push(n);
      }
    }
  }
  return result;
}

export async function extractPdfPagesText(file: File): Promise<string[]> {
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const lines: string[] = [];
    let lastY: number | null = null;
    let currentLine = '';
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const y = Array.isArray(item.transform) ? Math.round(item.transform[5]) : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = item.str;
      } else {
        currentLine += (currentLine && item.str ? ' ' : '') + item.str;
      }
      lastY = y;
    }
    if (currentLine.trim()) lines.push(currentLine.trim());
    pages.push(lines.join('\n'));
  }
  return pages;
}

export async function buildTextPdfBytes(
  rawText: string,
  options?: { title?: string; fontSize?: number; monospace?: boolean }
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(
    options?.monospace ? StandardFonts.Courier : StandardFonts.Helvetica
  );
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const pw = 595.28;
  const ph = 841.89;
  const margin = 48;
  const fontSize = options?.fontSize ?? 11;
  const maxW = pw - margin * 2;
  const lineH = fontSize * 1.48;

  const lines: string[] = [];
  for (const rawLine of rawText.split(/\r?\n/)) {
    if (!rawLine) {
      lines.push('');
      continue;
    }
    const words = rawLine.split(' ');
    let curr = '';
    for (const w of words) {
      const test = curr ? `${curr} ${w}` : w;
      if (font.widthOfTextAtSize(test, fontSize) <= maxW) {
        curr = test;
      } else {
        if (curr) lines.push(curr);
        curr = w;
      }
    }
    if (curr) lines.push(curr);
  }

  let page = doc.addPage([pw, ph]);
  let y = ph - margin;

  if (options?.title) {
    page.drawText(options.title, {
      x: margin,
      y,
      size: 16,
      font: bold,
      color: rgb(0.1, 0.12, 0.2),
    });
    y -= 28;
  }

  for (const line of lines) {
    if (y < margin + lineH) {
      page = doc.addPage([pw, ph]);
      y = ph - margin;
    }
    if (line) {
      page.drawText(line, {
        x: margin,
        y,
        size: fontSize,
        font,
        color: rgb(0.12, 0.14, 0.18),
      });
    }
    y -= lineH;
  }
  return doc.save();
}

export async function buildDocxBlob(paragraphs: string[]): Promise<Blob> {
  const esc = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

  const bodyXml = paragraphs
    .map((p) => `<w:p><w:r><w:t xml:space="preserve">${esc(p)}</w:t></w:r></w:p>`)
    .join('');

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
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
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:body>${bodyXml}</w:body>
</w:document>`
  );
  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

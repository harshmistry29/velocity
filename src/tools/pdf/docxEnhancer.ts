import JSZip from 'jszip';

export interface ThemePalette {
  majorFont?: string;
  minorFont?: string;
  eaFont?: string;
  csFont?: string;
  colors: Record<string, string>;
}

export interface ExtractedShapeRun {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  fontFamily?: string;
  fontSizePt?: number;
  color?: string;
}

export interface ExtractedShapePara {
  align: 'left' | 'center' | 'right' | 'justify';
  spaceAfterPt: number;
  runs: ExtractedShapeRun[];
}

export interface ExtractedShape {
  id: string;
  kind: 'line' | 'rect' | 'roundRect' | 'ellipse' | 'image';
  anchored: boolean;
  behindDoc: boolean;
  widthPt: number;
  heightPt: number;
  posXPt?: number;
  posYPt?: number;
  relFromH?: string;
  relFromV?: string;
  alignH?: string;
  fillColor?: string;
  strokeColor?: string;
  strokeWidthPt: number;
  strokeDash?: string;
  cornerRadiusPt?: number;
  rotationDeg?: number;
  flipH?: boolean;
  flipV?: boolean;
  imageRelId?: string;
  partPath: string;
  paragraphs: ExtractedShapePara[];
}

export interface PreprocessedDocx {
  buffer: ArrayBuffer;
  theme: ThemePalette;
  defaultFontFamily?: string;
  defaultFontSizePt?: number;
  shapes: Map<string, ExtractedShape>;
  mediaByPartAndRel: Map<string, string>;
  pageBorders?: {
    top?: string;
    right?: string;
    bottom?: string;
    left?: string;
  };
  hasTabs: boolean;
}

const EMU_PER_PT = 12700;

function childElements(el: Element | null | undefined, localName?: string): Element[] {
  if (!el) return [];
  const out: Element[] = [];
  for (let i = 0; i < el.childNodes.length; i++) {
    const c = el.childNodes[i];
    if (c.nodeType === 1) {
      const elem = c as Element;
      if (!localName || elem.localName === localName) {
        out.push(elem);
      }
    }
  }
  return out;
}

function firstChild(el: Element | null | undefined, localName: string): Element | null {
  return childElements(el, localName)[0] ?? null;
}

function findDescendants(root: Element, localName: string): Element[] {
  const out: Element[] = [];
  const walk = (node: Element) => {
    for (const c of childElements(node)) {
      if (c.localName === localName) out.push(c);
      walk(c);
    }
  };
  walk(root);
  return out;
}

function getAttrLocal(el: Element | null | undefined, localName: string): string | null {
  if (!el) return null;
  for (let i = 0; i < el.attributes.length; i++) {
    const a = el.attributes[i];
    if (a.localName === localName) return a.value;
  }
  return null;
}

function emuToPt(val: string | null | undefined, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n / EMU_PER_PT : fallback;
}

function normalizePath(p: string): string {
  return p.replace(/^\/+/, '').replace(/\\/g, '/');
}

function resolveRelTarget(basePartPath: string, target: string): string {
  if (target.startsWith('/')) return normalizePath(target);
  const dirParts = normalizePath(basePartPath).split('/');
  dirParts.pop();
  for (const seg of target.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') dirParts.pop();
    else dirParts.push(seg);
  }
  return dirParts.join('/');
}

function hexBrightnessMod(hex: string, lumMod?: number, lumOff?: number, tint?: number, shade?: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  let r = parseInt(clean.slice(0, 2), 16) / 255;
  let g = parseInt(clean.slice(2, 4), 16) / 255;
  let b = parseInt(clean.slice(4, 6), 16) / 255;

  const applyMod = (c: number) => {
    let v = c;
    if (tint != null) v = v + (1 - v) * (1 - tint);
    if (shade != null) v = v * shade;
    if (lumMod != null) v = v * lumMod;
    if (lumOff != null) v = v + lumOff;
    return Math.max(0, Math.min(255, Math.round(v * 255)));
  };

  r = applyMod(r);
  g = applyMod(g);
  b = applyMod(b);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function resolveDrawingColor(container: Element | null | undefined, theme: ThemePalette): string | undefined {
  if (!container) return undefined;
  const srgb = firstChild(container, 'srgbClr');
  if (srgb) {
    const val = getAttrLocal(srgb, 'val');
    if (val) return `#${val}`;
  }
  const scheme = firstChild(container, 'schemeClr');
  if (scheme) {
    const name = getAttrLocal(scheme, 'val') ?? '';
    const mapAlias: Record<string, string> = {
      tx1: 'dk1',
      tx2: 'dk2',
      bg1: 'lt1',
      bg2: 'lt2',
    };
    const baseHex = theme.colors[name] ?? theme.colors[mapAlias[name] ?? ''] ?? '#1f2937';
    const lumModEl = firstChild(scheme, 'lumMod');
    const lumOffEl = firstChild(scheme, 'lumOff');
    const tintEl = firstChild(scheme, 'tint');
    const shadeEl = firstChild(scheme, 'shade');
    const numAttr = (el: Element | null) => {
      const v = Number(getAttrLocal(el, 'val'));
      return Number.isFinite(v) ? v / 100000 : undefined;
    };
    return hexBrightnessMod(baseHex, numAttr(lumModEl), numAttr(lumOffEl), numAttr(tintEl), numAttr(shadeEl));
  }
  return undefined;
}

function buildFontStack(fontName?: string): string {
  const fallbackMap: Record<string, string> = {
    calibri: '"Calibri", "Carlito", "Segoe UI", Arial, sans-serif',
    'calibri light': '"Calibri Light", "Calibri", "Segoe UI Light", Arial, sans-serif',
    aptos: '"Aptos", "Calibri", "Inter", Arial, sans-serif',
    'aptos display': '"Aptos Display", "Calibri", "Inter", Arial, sans-serif',
    cambria: '"Cambria", "Caladea", Georgia, "Times New Roman", serif',
    'times new roman': '"Times New Roman", "Liberation Serif", Times, serif',
    arial: 'Arial, "Liberation Sans", Helvetica, sans-serif',
    georgia: 'Georgia, "Liberation Serif", serif',
    'segoe ui': '"Segoe UI", system-ui, -apple-system, Arial, sans-serif',
    consolas: '"Consolas", "Courier New", monospace',
    'courier new': '"Courier New", Courier, monospace',
    verdana: 'Verdana, Geneva, sans-serif',
    tahoma: 'Tahoma, Geneva, sans-serif',
    garamond: 'Garamond, "EB Garamond", Georgia, serif',
  };
  if (!fontName) return '"Calibri", "Segoe UI", Arial, sans-serif';
  const mapped = fallbackMap[fontName.trim().toLowerCase()];
  if (mapped) return mapped;
  return `"${fontName.replace(/"/g, '')}", "Calibri", Arial, sans-serif`;
}

export function sniffImageMimeFromBase64(b64: string): string | null {
  try {
    const clean = b64.slice(0, 64);
    const raw = atob(clean);
    if (raw.charCodeAt(0) === 0x89 && raw.slice(1, 4) === 'PNG') return 'image/png';
    if (raw.charCodeAt(0) === 0xff && raw.charCodeAt(1) === 0xd8) return 'image/jpeg';
    if (raw.startsWith('GIF8')) return 'image/gif';
    if (raw.startsWith('BM')) return 'image/bmp';
    if (raw.startsWith('RIFF') && raw.slice(8, 12) === 'WEBP') return 'image/webp';
    if (raw.trimStart().startsWith('<svg') || raw.trimStart().startsWith('<?xml')) return 'image/svg+xml';
  } catch {
    // Ignore invalid base64 prefix
  }
  return null;
}

function parseBorderCss(el: Element | null, theme: ThemePalette): string | undefined {
  if (!el) return undefined;
  const val = getAttrLocal(el, 'val') ?? 'single';
  if (val === 'none' || val === 'nil') return undefined;
  const sz = Math.max(0.5, Math.min(12, (Number(getAttrLocal(el, 'sz')) || 6) / 8));
  const rawCol = getAttrLocal(el, 'color');
  const themeClr = getAttrLocal(el, 'themeColor');
  const col =
    rawCol && rawCol !== 'auto'
      ? `#${rawCol}`
      : themeClr && theme.colors[themeClr]
        ? `#${theme.colors[themeClr]}`
        : '#111827';
  const style = val.includes('dash') ? 'dashed' : val.includes('dot') ? 'dotted' : val === 'double' ? 'double' : 'solid';
  return `${sz}pt ${style} ${col}`;
}

function parseTxBxContent(txbxEl: Element, theme: ThemePalette): ExtractedShapePara[] {
  const paras: ExtractedShapePara[] = [];
  for (const p of childElements(txbxEl, 'p')) {
    const pPr = firstChild(p, 'pPr');
    const jcEl = firstChild(pPr, 'jc');
    const jc = getAttrLocal(jcEl, 'val') ?? 'left';
    const align: ExtractedShapePara['align'] =
      jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : jc === 'both' ? 'justify' : 'left';
    const spEl = firstChild(pPr, 'spacing');
    const spaceAfterPt = spEl ? (Number(getAttrLocal(spEl, 'after')) || 0) * 0.05 : 2;
    const pRPr = firstChild(pPr, 'rPr');

    const runs: ExtractedShapeRun[] = [];
    for (const r of childElements(p, 'r')) {
      const rPr = firstChild(r, 'rPr');
      const getFont = () => {
        const rf = firstChild(rPr, 'rFonts') ?? firstChild(pRPr, 'rFonts');
        return getAttrLocal(rf, 'ascii') ?? getAttrLocal(rf, 'hAnsi') ?? theme.minorFont;
      };
      const szEl = firstChild(rPr, 'sz') ?? firstChild(pRPr, 'sz');
      const szHalf = Number(getAttrLocal(szEl, 'val'));
      const fontSizePt = Number.isFinite(szHalf) && szHalf > 0 ? szHalf * 0.5 : undefined;
      const bEl = firstChild(rPr, 'b') ?? firstChild(pRPr, 'b');
      const bold = bEl ? getAttrLocal(bEl, 'val') !== '0' && getAttrLocal(bEl, 'val') !== 'false' : false;
      const iEl = firstChild(rPr, 'i') ?? firstChild(pRPr, 'i');
      const italic = iEl ? getAttrLocal(iEl, 'val') !== '0' && getAttrLocal(iEl, 'val') !== 'false' : false;
      const uEl = firstChild(rPr, 'u') ?? firstChild(pRPr, 'u');
      const underline = uEl ? getAttrLocal(uEl, 'val') !== 'none' : false;

      const cEl = firstChild(rPr, 'color') ?? firstChild(pRPr, 'color');
      const cVal = getAttrLocal(cEl, 'val');
      const cTheme = getAttrLocal(cEl, 'themeColor');
      const color =
        cVal && cVal !== 'auto'
          ? `#${cVal}`
          : cTheme && theme.colors[cTheme]
            ? `#${theme.colors[cTheme]}`
            : undefined;

      const texts = childElements(r)
        .filter((n) => n.localName === 't' || n.localName === 'tab' || n.localName === 'br')
        .map((n) => (n.localName === 't' ? n.textContent ?? '' : n.localName === 'tab' ? '    ' : '\n'))
        .join('');
      if (texts) {
        runs.push({ text: texts, bold, italic, underline, fontFamily: getFont(), fontSizePt, color });
      }
    }
    if (runs.length > 0) paras.push({ align, spaceAfterPt, runs });
  }
  return paras;
}

function parseWspShape(
  wsp: Element,
  id: string,
  partPath: string,
  theme: ThemePalette,
  wrapperMeta: {
    anchored: boolean;
    behindDoc: boolean;
    extentW: number;
    extentH: number;
    posXPt?: number;
    posYPt?: number;
    relFromH?: string;
    relFromV?: string;
    alignH?: string;
  }
): ExtractedShape | null {
  const spPr = firstChild(wsp, 'spPr');
  if (!spPr) return null;

  const xfrm = firstChild(spPr, 'xfrm');
  const ext = firstChild(xfrm, 'ext');
  const off = firstChild(xfrm, 'off');
  const wPt = emuToPt(getAttrLocal(ext, 'cx'), wrapperMeta.extentW);
  const hPt = emuToPt(getAttrLocal(ext, 'cy'), wrapperMeta.extentH);
  const localOffX = off ? emuToPt(getAttrLocal(off, 'x'), 0) : 0;
  const localOffY = off ? emuToPt(getAttrLocal(off, 'y'), 0) : 0;

  const rotRaw = Number(getAttrLocal(xfrm, 'rot'));
  const rotationDeg = Number.isFinite(rotRaw) ? rotRaw / 60000 : 0;
  const flipH = getAttrLocal(xfrm, 'flipH') === '1';
  const flipV = getAttrLocal(xfrm, 'flipV') === '1';

  const prstGeom = firstChild(spPr, 'prstGeom');
  const prst = getAttrLocal(prstGeom, 'prst') ?? 'rect';

  let kind: ExtractedShape['kind'] = 'rect';
  if (prst === 'line' || prst.includes('Connector') || hPt <= 3.5 || wPt <= 3.5) {
    if (prst === 'line' || prst.includes('Connector')) kind = 'line';
  }
  if (prst === 'roundRect' || prst === 'snip1Rect' || prst === 'snipRoundRect') kind = 'roundRect';
  if (prst === 'ellipse') kind = 'ellipse';

  // Resolve fill
  let fillColor: string | undefined;
  if (firstChild(spPr, 'noFill')) {
    fillColor = 'transparent';
  } else {
    fillColor = resolveDrawingColor(firstChild(spPr, 'solidFill'), theme);
  }
  // If shape uses style/fillRef fallback when solidFill not explicitly defined
  if (!fillColor && kind !== 'line') {
    const styleEl = firstChild(wsp, 'style');
    const fillRef = firstChild(styleEl, 'fillRef');
    if (fillRef && getAttrLocal(fillRef, 'idx') !== '0') {
      fillColor = resolveDrawingColor(fillRef, theme);
    }
  }

  // Resolve stroke/line
  const ln = firstChild(spPr, 'ln');
  let strokeColor: string | undefined;
  let strokeWidthPt = 0;
  let strokeDash: string | undefined;
  if (ln && !firstChild(ln, 'noFill')) {
    strokeWidthPt = Math.max(0.6, emuToPt(getAttrLocal(ln, 'w'), 1));
    strokeColor = resolveDrawingColor(firstChild(ln, 'solidFill'), theme) ?? '#1f2937';
    const dashVal = getAttrLocal(firstChild(ln, 'prstDash'), 'val');
    if (dashVal === 'dash' || dashVal === 'lgDash') strokeDash = '6,4';
    else if (dashVal === 'dot' || dashVal === 'sysDot') strokeDash = '2,3';
    else if (dashVal === 'dashDot') strokeDash = '6,3,2,3';
  } else if (kind === 'line') {
    strokeWidthPt = 1;
    strokeColor = '#334155';
  } else {
    const styleEl = firstChild(wsp, 'style');
    const lnRef = firstChild(styleEl, 'lnRef');
    if (lnRef && getAttrLocal(lnRef, 'idx') !== '0') {
      strokeColor = resolveDrawingColor(lnRef, theme);
      if (strokeColor) strokeWidthPt = 0.85;
    }
  }

  // Extract textbox text if present
  const txbx = firstChild(wsp, 'txbx');
  const txbxContent = txbx ? firstChild(txbx, 'txbxContent') : null;
  const paragraphs = txbxContent ? parseTxBxContent(txbxContent, theme) : [];

  const avLst = firstChild(prstGeom, 'avLst');
  const gd = firstChild(avLst, 'gd');
  const fmla = getAttrLocal(gd, 'fmla') ?? '';
  let cornerRadiusPt: number | undefined;
  if (kind === 'roundRect') {
    const match = fmla.match(/val\s+(\d+)/);
    const factor = match ? Number(match[1]) / 100000 : 0.16667;
    cornerRadiusPt = Math.max(3, Math.min(28, Math.min(wPt, hPt) * factor));
  }

  return {
    id,
    kind,
    anchored: wrapperMeta.anchored,
    behindDoc: wrapperMeta.behindDoc,
    widthPt: Math.max(kind === 'line' ? 2 : 4, wPt),
    heightPt: Math.max(kind === 'line' ? 2 : 4, hPt),
    posXPt: wrapperMeta.posXPt != null ? wrapperMeta.posXPt + localOffX : undefined,
    posYPt: wrapperMeta.posYPt != null ? wrapperMeta.posYPt + localOffY : undefined,
    relFromH: wrapperMeta.relFromH,
    relFromV: wrapperMeta.relFromV,
    alignH: wrapperMeta.alignH,
    fillColor,
    strokeColor,
    strokeWidthPt,
    strokeDash,
    cornerRadiusPt,
    rotationDeg,
    flipH,
    flipV,
    partPath,
    paragraphs,
  };
}

/**
 * Inspects & patches the .docx ZIP OOXML before passing to docx-preview:
 * - Resolves theme colors, all font theme variables, and docDefaults
 * - Fixes case-sensitive media extensions in [Content_Types].xml
 * - Copies w:hAnsi fonts -> w:ascii when w:ascii is missing
 * - Unwraps/promotes AlternateContent images & extracts DrawingML shapes/lines/textboxes
 */
export async function preprocessDocxArchive(rawBuf: ArrayBuffer): Promise<PreprocessedDocx> {
  const zip = await JSZip.loadAsync(rawBuf.slice(0));
  const parser = new DOMParser();
  const serializer = new XMLSerializer();

  const theme: ThemePalette = { colors: {} };
  const themeFile = zip.file('word/theme/theme1.xml');
  if (themeFile) {
    try {
      const doc = parser.parseFromString(await themeFile.async('string'), 'application/xml');
      const clrScheme = findDescendants(doc.documentElement, 'clrScheme')[0];
      if (clrScheme) {
        for (const c of childElements(clrScheme)) {
          const srgb = firstChild(c, 'srgbClr');
          const sys = firstChild(c, 'sysClr');
          const hex = getAttrLocal(srgb, 'val') ?? getAttrLocal(sys, 'lastClr');
          if (hex) theme.colors[c.localName] = `#${hex}`;
        }
      }
      const fontScheme = findDescendants(doc.documentElement, 'fontScheme')[0];
      if (fontScheme) {
        const maj = firstChild(fontScheme, 'majorFont');
        const min = firstChild(fontScheme, 'minorFont');
        theme.majorFont = getAttrLocal(firstChild(maj, 'latin'), 'typeface') ?? undefined;
        theme.minorFont = getAttrLocal(firstChild(min, 'latin'), 'typeface') ?? undefined;
        theme.eaFont = getAttrLocal(firstChild(min, 'ea'), 'typeface') ?? undefined;
        theme.csFont = getAttrLocal(firstChild(min, 'cs'), 'typeface') ?? undefined;
      }
    } catch {
      // Ignore malformed theme
    }
  }

  // Extract docDefaults base font-family and font-size
  let defaultFontFamily: string | undefined = theme.minorFont;
  let defaultFontSizePt: number | undefined;
  const stylesFile = zip.file('word/styles.xml');
  if (stylesFile) {
    try {
      const sXml = await stylesFile.async('string');
      const sDoc = parser.parseFromString(sXml, 'application/xml');
      const docDef = findDescendants(sDoc.documentElement, 'docDefaults')[0];
      const rPrDef = docDef ? firstChild(firstChild(docDef, 'rPrDefault'), 'rPr') : null;
      if (rPrDef) {
        const rf = firstChild(rPrDef, 'rFonts');
        const fontAttr = getAttrLocal(rf, 'ascii') ?? getAttrLocal(rf, 'hAnsi');
        const themeAttr = getAttrLocal(rf, 'asciiTheme') ?? getAttrLocal(rf, 'hAnsiTheme');
        if (fontAttr) defaultFontFamily = fontAttr;
        else if (themeAttr?.startsWith('major')) defaultFontFamily = theme.majorFont ?? defaultFontFamily;
        else if (themeAttr?.startsWith('minor')) defaultFontFamily = theme.minorFont ?? defaultFontFamily;

        const sz = Number(getAttrLocal(firstChild(rPrDef, 'sz'), 'val'));
        if (Number.isFinite(sz) && sz > 0) defaultFontSizePt = sz * 0.5;
      }

      // Normalize w:hAnsi -> w:ascii in styles.xml so docx-preview reads fonts consistently
      let stylesMutated = false;
      for (const rf of findDescendants(sDoc.documentElement, 'rFonts')) {
        if (!getAttrLocal(rf, 'ascii') && getAttrLocal(rf, 'hAnsi')) {
          rf.setAttribute('w:ascii', getAttrLocal(rf, 'hAnsi')!);
          stylesMutated = true;
        }
        if (!getAttrLocal(rf, 'asciiTheme') && getAttrLocal(rf, 'hAnsiTheme')) {
          rf.setAttribute('w:asciiTheme', getAttrLocal(rf, 'hAnsiTheme')!);
          stylesMutated = true;
        }
      }
      if (stylesMutated) {
        zip.file('word/styles.xml', serializer.serializeToString(sDoc));
      }
    } catch {
      // Ignore styles parsing errors
    }
  }

  // Fix case-insensitive image extension mappings in [Content_Types].xml
  const ctFile = zip.file('[Content_Types].xml');
  const mediaByPartAndRel = new Map<string, string>();
  const mediaMimeMap: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    bmp: 'image/bmp',
  };

  if (ctFile) {
    try {
      const ctDoc = parser.parseFromString(await ctFile.async('string'), 'application/xml');
      const existingUpper = new Set<string>();
      for (const el of childElements(ctDoc.documentElement, 'Default')) {
        const ext = getAttrLocal(el, 'Extension');
        if (ext) existingUpper.add(ext);
      }
      let added = false;
      Object.keys(zip.files).forEach((path) => {
        if (!path.startsWith('word/media/')) return;
        const m = path.match(/\.([A-Za-z0-9]+)$/);
        const ext = m?.[1];
        if (!ext) return;
        const mime = mediaMimeMap[ext.toLowerCase()];
        if (mime && !existingUpper.has(ext)) {
          const defEl = ctDoc.createElementNS(ctDoc.documentElement.namespaceURI, 'Default');
          defEl.setAttribute('Extension', ext);
          defEl.setAttribute('ContentType', mime);
          ctDoc.documentElement.appendChild(defEl);
          existingUpper.add(ext);
          added = true;
        }
      });
      if (added) {
        zip.file('[Content_Types].xml', serializer.serializeToString(ctDoc));
      }
    } catch {
      // Ignore content types issue
    }
  }

  // Load relationship maps for document, headers, and footers
  const loadPartRels = async (partPath: string): Promise<Map<string, string>> => {
    const map = new Map<string, string>();
    const [folder, fname] = (() => {
      const idx = partPath.lastIndexOf('/');
      return idx >= 0 ? [partPath.slice(0, idx), partPath.slice(idx + 1)] : ['', partPath];
    })();
    const relsPath = folder ? `${folder}/_rels/${fname}.rels` : `_rels/${fname}.rels`;
    const rf = zip.file(relsPath);
    if (!rf) return map;
    try {
      const rDoc = parser.parseFromString(await rf.async('string'), 'application/xml');
      for (const rel of childElements(rDoc.documentElement, 'Relationship')) {
        const id = getAttrLocal(rel, 'Id');
        const target = getAttrLocal(rel, 'Target');
        if (id && target) map.set(id, resolveRelTarget(partPath, target));
      }
    } catch {
      // Ignore rels parse issue
    }
    return map;
  };

  const shapes = new Map<string, ExtractedShape>();
  let shapeCounter = 1;
  let hasTabs = false;
  let pageBorders: PreprocessedDocx['pageBorders'];

  const xmlPartPaths = Object.keys(zip.files).filter(
    (p) =>
      p === 'word/document.xml' ||
      /^word\/header\d*\.xml$/i.test(p) ||
      /^word\/footer\d*\.xml$/i.test(p)
  );

  for (const partPath of xmlPartPaths) {
    const f = zip.file(partPath);
    if (!f) continue;
    const relMap = await loadPartRels(partPath);
    const xmlStr = await f.async('string');
    const doc = parser.parseFromString(xmlStr, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length > 0) continue;

    let mutated = false;

    if (partPath === 'word/document.xml') {
      if (findDescendants(doc.documentElement, 'tab').length > 0) {
        hasTabs = true;
      }
      const sectPr = findDescendants(doc.documentElement, 'sectPr').pop();
      const pgBdr = sectPr ? firstChild(sectPr, 'pgBorders') : null;
      if (pgBdr) {
        pageBorders = {
          top: parseBorderCss(firstChild(pgBdr, 'top'), theme),
          right: parseBorderCss(firstChild(pgBdr, 'right'), theme),
          bottom: parseBorderCss(firstChild(pgBdr, 'bottom'), theme),
          left: parseBorderCss(firstChild(pgBdr, 'left'), theme),
        };
      }
    }

    // 1. Copy w:hAnsi -> w:ascii so fonts don't drop
    for (const rf of findDescendants(doc.documentElement, 'rFonts')) {
      if (!getAttrLocal(rf, 'ascii') && getAttrLocal(rf, 'hAnsi')) {
        rf.setAttribute('w:ascii', getAttrLocal(rf, 'hAnsi')!);
        mutated = true;
      }
      if (!getAttrLocal(rf, 'asciiTheme') && getAttrLocal(rf, 'hAnsiTheme')) {
        rf.setAttribute('w:asciiTheme', getAttrLocal(rf, 'hAnsiTheme')!);
        mutated = true;
      }
    }

    // 2. Fix VML o:relid -> r:id on v:imagedata when needed
    for (const imgData of findDescendants(doc.documentElement, 'imagedata')) {
      const relid = getAttrLocal(imgData, 'relid');
      if (relid && !getAttrLocal(imgData, 'id')) {
        imgData.setAttribute('r:id', relid);
        mutated = true;
      }
    }

    // 3. Process <mc:AlternateContent> and <w:drawing> containing <wps:wsp> / <wpg:wgp>
    const handleDrawingNode = (drawingEl: Element, replaceTarget: Element): boolean => {
      // Keep pure pictures untouched for docx-preview's native renderer (unwrap AlternateContent if needed)
      const pics = findDescendants(drawingEl, 'pic');
      const wsps = findDescendants(drawingEl, 'wsp');
      if (wsps.length === 0) {
        if (pics.length > 0 && replaceTarget !== drawingEl && replaceTarget.parentNode) {
          replaceTarget.parentNode.replaceChild(drawingEl.cloneNode(true), replaceTarget);
          mutated = true;
          return true;
        }
        return false;
      }

      const wrapper = firstChild(drawingEl, 'anchor') ?? firstChild(drawingEl, 'inline');
      if (!wrapper) return false;

      const anchored = wrapper.localName === 'anchor';
      const behindDoc = getAttrLocal(wrapper, 'behindDoc') === '1';
      const extEl = firstChild(wrapper, 'extent');
      const extentW = emuToPt(getAttrLocal(extEl, 'cx'), 120);
      const extentH = emuToPt(getAttrLocal(extEl, 'cy'), 24);

      const posH = firstChild(wrapper, 'positionH');
      const posV = firstChild(wrapper, 'positionV');
      const relFromH = getAttrLocal(posH, 'relativeFrom') ?? undefined;
      const relFromV = getAttrLocal(posV, 'relativeFrom') ?? undefined;
      const alignH = firstChild(posH, 'align')?.textContent ?? undefined;
      const posOffH = firstChild(posH, 'posOffset')?.textContent;
      const posOffV = firstChild(posV, 'posOffset')?.textContent;
      const posXPt = posOffH != null ? emuToPt(posOffH, 0) : undefined;
      const posYPt = posOffV != null ? emuToPt(posOffV, 0) : undefined;

      const tokens: string[] = [];
      for (const wsp of wsps) {
        const sid = `S${shapeCounter++}`;
        const desc = parseWspShape(wsp, sid, partPath, theme, {
          anchored,
          behindDoc,
          extentW,
          extentH,
          posXPt,
          posYPt,
          relFromH,
          relFromV,
          alignH,
        });
        if (desc) {
          shapes.set(sid, desc);
          tokens.push(`__VEL_SHAPE_${sid}__`);
        }
      }

      // Also keep any grouped <pic:pic> images alongside shapes
      for (const pic of pics) {
        const blip = findDescendants(pic, 'blip')[0];
        const embed = getAttrLocal(blip, 'embed');
        if (embed) {
          const mediaPath = relMap.get(embed);
          if (mediaPath) {
            const mediaFile = zip.file(mediaPath);
            if (mediaFile) {
              const sid = `I${shapeCounter++}`;
              mediaByPartAndRel.set(`${partPath}::${embed}`, mediaPath);
              const spPr = firstChild(pic, 'spPr');
              const ext = firstChild(firstChild(spPr, 'xfrm'), 'ext');
              shapes.set(sid, {
                id: sid,
                kind: 'image',
                anchored,
                behindDoc,
                widthPt: emuToPt(getAttrLocal(ext, 'cx'), extentW),
                heightPt: emuToPt(getAttrLocal(ext, 'cy'), extentH),
                posXPt,
                posYPt,
                relFromH,
                relFromV,
                alignH,
                strokeWidthPt: 0,
                imageRelId: embed,
                partPath,
                paragraphs: [],
              });
              tokens.push(`__VEL_SHAPE_${sid}__`);
            }
          }
        }
      }

      if (tokens.length > 0 && replaceTarget.parentNode) {
        const wNs = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
        const markerT = doc.createElementNS(wNs, 'w:t');
        markerT.textContent = tokens.join('');
        // Put inside existing w:r if replaceTarget was inside w:r, else wrap in w:r
        if (replaceTarget.parentNode instanceof Element && replaceTarget.parentNode.localName === 'r') {
          replaceTarget.parentNode.replaceChild(markerT, replaceTarget);
        } else {
          const markerR = doc.createElementNS(wNs, 'w:r');
          markerR.appendChild(markerT);
          replaceTarget.parentNode.replaceChild(markerR, replaceTarget);
        }
        mutated = true;
        return true;
      }
      return false;
    };

    for (const alt of findDescendants(doc.documentElement, 'AlternateContent')) {
      const choice = firstChild(alt, 'Choice');
      const fallback = firstChild(alt, 'Fallback');
      const choiceDrawing = choice ? findDescendants(choice, 'drawing')[0] : null;
      if (choiceDrawing) {
        const handled = handleDrawingNode(choiceDrawing, alt);
        if (!handled && fallback) {
          // If no DrawingML shape existed and Fallback has VML/drawing, preserve fallback
          const fbDrawing = findDescendants(fallback, 'drawing')[0];
          const fbPict = findDescendants(fallback, 'pict')[0];
          if (fbDrawing && alt.parentNode) {
            alt.parentNode.replaceChild(fbDrawing.cloneNode(true), alt);
            mutated = true;
          } else if (fbPict && alt.parentNode) {
            alt.parentNode.replaceChild(fbPict.cloneNode(true), alt);
            mutated = true;
          }
        }
      }
    }

    for (const drw of findDescendants(doc.documentElement, 'drawing')) {
      handleDrawingNode(drw, drw);
    }

    // 4. Promote VML <v:roundrect> (which docx-preview drops) to <v:rect> with corner marker
    for (const rr of findDescendants(doc.documentElement, 'roundrect')) {
      const rect = doc.createElementNS(rr.namespaceURI, 'v:rect');
      for (let i = 0; i < rr.attributes.length; i++) {
        const a = rr.attributes[i];
        if (a.name !== 'arcsize') rect.setAttribute(a.name, a.value);
      }
      const st = rect.getAttribute('style') ?? '';
      rect.setAttribute('style', `${st};border-radius:8pt;`);
      while (rr.firstChild) rect.appendChild(rr.firstChild);
      rr.parentNode?.replaceChild(rect, rr);
      mutated = true;
    }

    if (mutated) {
      zip.file(partPath, serializer.serializeToString(doc));
    }
  }

  // Preload image data URLs for grouped <pic:pic> images inside extracted shapes
  const mediaDataUrls = new Map<string, string>();
  for (const [key, mediaPath] of mediaByPartAndRel.entries()) {
    const file = zip.file(mediaPath);
    if (!file) continue;
    const b64 = await file.async('base64');
    const mime =
      sniffImageMimeFromBase64(b64) ??
      mediaMimeMap[mediaPath.split('.').pop()?.toLowerCase() ?? ''] ??
      'image/png';
    mediaDataUrls.set(key, `data:${mime};base64,${b64}`);
  }

  // Reuse mediaByPartAndRel to store resolved data URL directly for fast DOM injection
  mediaDataUrls.forEach((dataUrl, key) => {
    mediaByPartAndRel.set(key, dataUrl);
  });

  const buffer = await zip.generateAsync({ type: 'arraybuffer' });
  return {
    buffer,
    theme,
    defaultFontFamily,
    defaultFontSizePt,
    shapes,
    mediaByPartAndRel,
    pageBorders,
    hasTabs,
  };
}

function buildShapeElement(shape: ExtractedShape, docMeta: PreprocessedDocx): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('data-vel-shape', shape.id);

  if (shape.kind === 'image' && shape.imageRelId) {
    const dataUrl = docMeta.mediaByPartAndRel.get(`${shape.partPath}::${shape.imageRelId}`);
    if (dataUrl) {
      const img = document.createElement('img');
      img.src = dataUrl;
      img.style.width = `${shape.widthPt}pt`;
      img.style.height = `${shape.heightPt}pt`;
      img.style.maxWidth = 'none';
      img.style.objectFit = 'contain';
      el.appendChild(img);
    }
  } else if (shape.kind === 'line') {
    const svgNS = 'http://www.w3.org/2000/svg';
    const w = Math.max(2, shape.widthPt);
    const h = Math.max(Math.max(2, shape.strokeWidthPt * 2), shape.heightPt);
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', `${w}pt`);
    svg.setAttribute('height', `${h}pt`);
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.style.display = 'block';
    svg.style.overflow = 'visible';
    svg.style.maxWidth = 'none';

    const line = document.createElementNS(svgNS, 'line');
    const horiz = shape.widthPt >= shape.heightPt;
    if (horiz && shape.heightPt <= 4) {
      line.setAttribute('x1', '0');
      line.setAttribute('y1', `${h / 2}`);
      line.setAttribute('x2', `${w}`);
      line.setAttribute('y2', `${h / 2}`);
    } else if (!horiz && shape.widthPt <= 4) {
      line.setAttribute('x1', `${w / 2}`);
      line.setAttribute('y1', '0');
      line.setAttribute('x2', `${w / 2}`);
      line.setAttribute('y2', `${h}`);
    } else {
      line.setAttribute('x1', shape.flipH ? `${w}` : '0');
      line.setAttribute('y1', shape.flipV ? `${h}` : '0');
      line.setAttribute('x2', shape.flipH ? '0' : `${w}`);
      line.setAttribute('y2', shape.flipV ? '0' : `${h}`);
    }
    line.setAttribute('stroke', shape.strokeColor ?? '#334155');
    line.setAttribute('stroke-width', `${Math.max(0.75, shape.strokeWidthPt)}`);
    if (shape.strokeDash) line.setAttribute('stroke-dasharray', shape.strokeDash);
    svg.appendChild(line);
    el.appendChild(svg);
  } else {
    el.style.boxSizing = 'border-box';
    el.style.width = `${shape.widthPt}pt`;
    el.style.minHeight = `${shape.heightPt}pt`;
    el.style.height = `${shape.heightPt}pt`;
    if (shape.fillColor) el.style.backgroundColor = shape.fillColor;
    if (shape.strokeColor && shape.strokeWidthPt > 0) {
      const style = shape.strokeDash?.startsWith('2') ? 'dotted' : shape.strokeDash ? 'dashed' : 'solid';
      el.style.border = `${shape.strokeWidthPt}pt ${style} ${shape.strokeColor}`;
    }
    if (shape.kind === 'roundRect' && shape.cornerRadiusPt) {
      el.style.borderRadius = `${shape.cornerRadiusPt}pt`;
    } else if (shape.kind === 'ellipse') {
      el.style.borderRadius = '9999px';
    }
    if (shape.paragraphs.length > 0) {
      el.style.padding = '3pt 6pt';
      el.style.overflow = 'hidden';
      for (const p of shape.paragraphs) {
        const pe = document.createElement('p');
        pe.style.margin = `0 0 ${p.spaceAfterPt}pt 0`;
        pe.style.textAlign = p.align;
        pe.style.lineHeight = '1.2';
        for (const r of p.runs) {
          const sp = document.createElement('span');
          sp.textContent = r.text;
          if (r.bold) sp.style.fontWeight = '700';
          if (r.italic) sp.style.fontStyle = 'italic';
          if (r.underline) sp.style.textDecoration = 'underline';
          if (r.fontFamily) sp.style.fontFamily = buildFontStack(r.fontFamily);
          if (r.fontSizePt) sp.style.fontSize = `${r.fontSizePt}pt`;
          if (r.color) sp.style.color = r.color;
          pe.appendChild(sp);
        }
        el.appendChild(pe);
      }
    }
  }

  if (shape.rotationDeg) {
    el.style.transform = `rotate(${shape.rotationDeg}deg)`;
    el.style.transformOrigin = 'center center';
  }

  if (shape.anchored) {
    el.style.position = 'absolute';
    el.style.zIndex = shape.behindDoc ? '0' : '2';
    if (shape.posXPt != null) el.style.left = `${shape.posXPt}pt`;
    else if (shape.alignH === 'center') {
      el.style.left = '50%';
      el.style.transform = `${el.style.transform ? el.style.transform + ' ' : ''}translateX(-50%)`;
    } else if (shape.alignH === 'right') {
      el.style.right = '0';
    }
    if (shape.posYPt != null) el.style.top = `${shape.posYPt}pt`;
  } else {
    el.style.display = 'inline-block';
    el.style.verticalAlign = 'middle';
  }

  return el;
}

/**
 * Post-processes the live docx-preview DOM to repair CSS variables, fonts, Tailwind resets,
 * SVG horizontal lines, VML/data-URI MIME types, and DrawingML shape placeholders.
 */
export async function enhanceRenderedDocxDom(
  bodyHost: HTMLElement,
  styleHost: HTMLElement,
  meta: PreprocessedDocx
): Promise<void> {
  // 1. Inject complete theme font & color CSS variables + docDefaults + Tailwind preflight neutralizer
  const fixStyle = document.createElement('style');
  fixStyle.setAttribute('data-vel-docx-fix', 'true');

  const vars: string[] = [];
  if (meta.theme.majorFont) {
    const stack = buildFontStack(meta.theme.majorFont);
    vars.push(`--docx-majorHAnsi-font: ${stack};`);
    vars.push(`--docx-majorAscii-font: ${stack};`);
  }
  if (meta.theme.minorFont) {
    const stack = buildFontStack(meta.theme.minorFont);
    vars.push(`--docx-minorHAnsi-font: ${stack};`);
    vars.push(`--docx-minorAscii-font: ${stack};`);
  }
  if (meta.theme.eaFont) vars.push(`--docx-minorEastAsia-font: ${buildFontStack(meta.theme.eaFont)};`);
  if (meta.theme.csFont) vars.push(`--docx-minorBidi-font: ${buildFontStack(meta.theme.csFont)};`);
  Object.entries(meta.theme.colors).forEach(([k, v]) => {
    vars.push(`--docx-${k}-color: ${v};`);
  });

  const baseFont = buildFontStack(meta.defaultFontFamily);
  const baseSize = `${meta.defaultFontSizePt ?? 11}pt`;

  fixStyle.textContent = `
    :root, section.docx {
      ${vars.join('\n      ')}
    }
    .vel-docx-stage section.docx {
      font-family: ${baseFont};
      font-size: ${baseSize};
      line-height: 1.18;
      color: #000000;
      text-align: left;
      box-sizing: border-box;
    }
    .vel-docx-stage section.docx > article,
    .vel-docx-stage section.docx > header,
    .vel-docx-stage section.docx > footer {
      position: relative;
      z-index: 1;
    }
    .vel-docx-stage section.docx img {
      display: inline-block;
      max-width: none !important;
    }
    .vel-docx-stage section.docx svg {
      display: inline-block;
      max-width: none !important;
      overflow: visible;
    }
    .vel-docx-stage section.docx table {
      border-collapse: collapse;
      max-width: 100%;
    }
  `;
  styleHost.appendChild(fixStyle);

  // 2. Replace __VEL_SHAPE_X__ markers with rendered SVG/HTML shapes & textboxes
  if (meta.shapes.size > 0) {
    const walker = document.createTreeWalker(bodyHost, NodeFilter.SHOW_TEXT);
    const textNodes: Text[] = [];
    let curr = walker.nextNode();
    while (curr) {
      if ((curr.nodeValue ?? '').includes('__VEL_SHAPE_')) {
        textNodes.push(curr as Text);
      }
      curr = walker.nextNode();
    }

    for (const tn of textNodes) {
      const val = tn.nodeValue ?? '';
      const regex = /__VEL_SHAPE_([A-Z]\d+)__/g;
      let match: RegExpExecArray | null;
      let lastIdx = 0;
      const frag = document.createDocumentFragment();

      while ((match = regex.exec(val)) !== null) {
        if (match.index > lastIdx) {
          frag.appendChild(document.createTextNode(val.slice(lastIdx, match.index)));
        }
        const shape = meta.shapes.get(match[1]);
        if (shape) {
          const shapeEl = buildShapeElement(shape, meta);
          if (shape.anchored) {
            const sec = tn.parentElement?.closest('section.docx') as HTMLElement | null;
            if (sec && (shape.relFromV === 'page' || shape.relFromH === 'page' || shape.relFromV === 'margin')) {
              sec.appendChild(shapeEl);
            } else {
              frag.appendChild(shapeEl);
            }
          } else {
            frag.appendChild(shapeEl);
          }
        }
        lastIdx = match.index + match[0].length;
      }

      if (lastIdx < val.length) {
        frag.appendChild(document.createTextNode(val.slice(lastIdx)));
      }
      tn.parentNode?.replaceChild(frag, tn);
    }
  }

  // 3. Apply section page borders if defined
  if (meta.pageBorders) {
    const { top, right, bottom, left } = meta.pageBorders;
    bodyHost.querySelectorAll('section.docx').forEach((sec) => {
      const s = sec as HTMLElement;
      if (top) s.style.borderTop = top;
      if (right) s.style.borderRight = right;
      if (bottom) s.style.borderBottom = bottom;
      if (left) s.style.borderLeft = left;
    });
  }

  // 4. Fix collapsed VML horizontal/vertical SVG lines & SVG image hrefs
  await new Promise<void>((r) => requestAnimationFrame(() => r()));
  bodyHost.querySelectorAll('svg').forEach((svg) => {
    svg.style.overflow = 'visible';
    svg.style.maxWidth = 'none';
    const wAttr = parseFloat(svg.getAttribute('width') || '');
    const hAttr = parseFloat(svg.getAttribute('height') || '');
    const lines = svg.querySelectorAll('line');
    if (lines.length > 0 && (Number.isNaN(hAttr) || hAttr < 3)) {
      svg.setAttribute('height', '6');
      svg.style.minHeight = '4px';
    }
    if (lines.length > 0 && (Number.isNaN(wAttr) || wAttr < 3)) {
      svg.setAttribute('width', '6');
      svg.style.minWidth = '4px';
    }
    svg.querySelectorAll('image').forEach((im) => {
      const href = im.getAttribute('href') || im.getAttribute('xlink:href');
      if (href && href.startsWith('data:application/octet-stream;base64,')) {
        const b64 = href.split(',')[1] ?? '';
        const mime = sniffImageMimeFromBase64(b64);
        if (mime) {
          const fixed = `data:${mime};base64,${b64}`;
          im.setAttribute('href', fixed);
          im.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', fixed);
        }
      } else if (href && !im.getAttribute('xlink:href')) {
        im.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', href);
      }
    });
  });

  // 5. Fix anchored wrapNone div > img & unknown MIME data URLs + await decode()
  const decodeTasks: Promise<void>[] = [];
  bodyHost.querySelectorAll('img').forEach((img) => {
    img.style.maxWidth = 'none';
    const src = img.getAttribute('src') ?? '';
    if (src.startsWith('data:application/octet-stream;base64,') || src.startsWith('data:;base64,')) {
      const b64 = src.split(',')[1] ?? '';
      const mime = sniffImageMimeFromBase64(b64);
      if (mime) img.src = `data:${mime};base64,${b64}`;
    }
    if (!img.complete) {
      decodeTasks.push(
        new Promise<void>((res) => {
          img.addEventListener('load', () => res(), { once: true });
          img.addEventListener('error', () => res(), { once: true });
        })
      );
    } else if (typeof img.decode === 'function') {
      decodeTasks.push(img.decode().catch(() => {}));
    }
  });
  await Promise.allSettled(decodeTasks);

  // 6. If document used <w:tab/>, wait for docx-preview's experimental tab-stop layout pass (500ms)
  if (meta.hasTabs) {
    await new Promise((r) => setTimeout(r, 560));
  }
}

/** Collects all style CSS text rendered by docx-preview inside styleHost cleanly for SVG foreignObject capture. */
export function collectDocxStyleCssText(styleHost: HTMLElement): string {
  const parts: string[] = [];
  styleHost.querySelectorAll('style').forEach((st) => {
    if (st.textContent) parts.push(st.textContent);
  });
  return parts.join('\n');
}

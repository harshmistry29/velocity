import JSZip from 'jszip';
import { sniffImageMimeFromBase64 } from './docxEnhancer';

const EMU_PER_PT = 12700;

export interface PptxTheme {
  colors: Record<string, string>;
  colorMap: Record<string, string>;
  majorFont: string;
  minorFont: string;
}

export interface PptxRun {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  fontSizePt: number;
  fontFamily: string;
  color: string;
}

export interface PptxPara {
  align: 'left' | 'center' | 'right' | 'justify';
  level: number;
  bullet?: string;
  spaceBeforePt: number;
  spaceAfterPt: number;
  runs: PptxRun[];
}

export interface PptxBox {
  xPt: number;
  yPt: number;
  wPt: number;
  hPt: number;
  rotDeg: number;
  flipH: boolean;
  flipV: boolean;
}

export interface PptxTableCell {
  textParas: PptxPara[];
  colSpan: number;
  rowSpan: number;
  hiddenMerge?: boolean;
  fillCss?: string;
  borderCss?: string;
  vAlign: 'top' | 'middle' | 'bottom';
}

export type PptxElement =
  | {
      kind: 'shape';
      box: PptxBox;
      geom: string;
      fillCss?: string;
      strokeColor?: string;
      strokeWidthPt: number;
      strokeDash?: string;
      vAlign: 'top' | 'middle' | 'bottom';
      padPt: [number, number, number, number]; // top, right, bottom, left
      paras: PptxPara[];
    }
  | {
      kind: 'line';
      box: PptxBox;
      strokeColor: string;
      strokeWidthPt: number;
      strokeDash?: string;
      hasEndArrow?: boolean;
    }
  | {
      kind: 'image';
      box: PptxBox;
      src: string;
      cropRect?: [number, number, number, number]; // l, t, r, b 0..1
      strokeColor?: string;
      strokeWidthPt: number;
    }
  | {
      kind: 'table';
      box: PptxBox;
      colWidthsPt: number[];
      rows: { heightPt: number; cells: PptxTableCell[] }[];
    };

export interface PptxSlideData {
  index: number; // 1-based
  widthPt: number;
  heightPt: number;
  backgroundCss: string;
  backgroundImg?: string;
  elements: PptxElement[];
  notes: string;
}

export interface ParsedPptxDeck {
  slideWidthPt: number;
  slideHeightPt: number;
  slides: PptxSlideData[];
}

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
};

function childEls(el: Element | null | undefined, localName?: string): Element[] {
  if (!el) return [];
  const out: Element[] = [];
  for (let i = 0; i < el.childNodes.length; i++) {
    const c = el.childNodes[i];
    if (c.nodeType === 1) {
      const elem = c as Element;
      if (!localName || elem.localName === localName) out.push(elem);
    }
  }
  return out;
}

function firstEl(el: Element | null | undefined, localName: string): Element | null {
  return childEls(el, localName)[0] ?? null;
}

function findAll(root: Element, localName: string): Element[] {
  const out: Element[] = [];
  const walk = (node: Element) => {
    for (const c of childEls(node)) {
      if (c.localName === localName) out.push(c);
      walk(c);
    }
  };
  walk(root);
  return out;
}

function attrL(el: Element | null | undefined, name: string): string | null {
  if (!el) return null;
  for (let i = 0; i < el.attributes.length; i++) {
    const a = el.attributes[i];
    if (a.localName === name) return a.value;
  }
  return null;
}

function emuPt(val: string | null | undefined, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n / EMU_PER_PT : fallback;
}

function normZipPath(p: string): string {
  return p.replace(/^\/+/, '').replace(/\\/g, '/');
}

function resolveZipTarget(basePart: string, target: string): string {
  if (target.startsWith('/')) return normZipPath(target);
  const parts = normZipPath(basePart).split('/');
  parts.pop();
  for (const seg of target.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

function modHexColor(hex: string, lumMod?: number, lumOff?: number, tint?: number, shade?: number, alpha?: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  let r = parseInt(clean.slice(0, 2), 16) / 255;
  let g = parseInt(clean.slice(2, 4), 16) / 255;
  let b = parseInt(clean.slice(4, 6), 16) / 255;

  const adj = (c: number) => {
    let v = c;
    if (tint != null) v = v + (1 - v) * (1 - tint);
    if (shade != null) v = v * shade;
    if (lumMod != null) v = v * lumMod;
    if (lumOff != null) v = v + lumOff;
    return Math.max(0, Math.min(255, Math.round(v * 255)));
  };

  const rr = adj(r);
  const gg = adj(g);
  const bb = adj(b);
  if (alpha != null && alpha < 0.99) {
    return `rgba(${rr}, ${gg}, ${bb}, ${alpha.toFixed(2)})`;
  }
  return `#${rr.toString(16).padStart(2, '0')}${gg.toString(16).padStart(2, '0')}${bb.toString(16).padStart(2, '0')}`;
}

function resolveColorNode(container: Element | null | undefined, theme: PptxTheme): string | undefined {
  if (!container) return undefined;
  const srgb = firstEl(container, 'srgbClr');
  const scheme = firstEl(container, 'schemeClr');
  const prst = firstEl(container, 'prstClr');

  const node = srgb ?? scheme ?? prst;
  if (!node) return undefined;

  let base = '#1f2937';
  if (srgb) {
    base = `#${attrL(srgb, 'val') ?? '1f2937'}`;
  } else if (scheme) {
    const rawKey = attrL(scheme, 'val') ?? 'tx1';
    const mapped = theme.colorMap[rawKey] ?? rawKey;
    const aliasFallback: Record<string, string> = {
      tx1: 'dk1',
      tx2: 'dk2',
      bg1: 'lt1',
      bg2: 'lt2',
    };
    base =
      theme.colors[mapped] ??
      theme.colors[aliasFallback[mapped] ?? ''] ??
      theme.colors[rawKey] ??
      '#1f2937';
  } else if (prst) {
    const pVal = (attrL(prst, 'val') ?? 'black').toLowerCase();
    const mapPrst: Record<string, string> = {
      white: '#ffffff',
      black: '#000000',
      red: '#dc2626',
      blue: '#2563eb',
      green: '#16a34a',
      yellow: '#eab308',
      gray: '#6b7280',
      dkgray: '#374151',
      ltgray: '#d1d5db',
    };
    base = mapPrst[pVal] ?? pVal;
  }

  const pct = (el: Element | null) => {
    const n = Number(attrL(el, 'val'));
    return Number.isFinite(n) ? n / 100000 : undefined;
  };
  return modHexColor(
    base,
    pct(firstEl(node, 'lumMod')),
    pct(firstEl(node, 'lumOff')),
    pct(firstEl(node, 'tint')),
    pct(firstEl(node, 'shade')),
    pct(firstEl(node, 'alpha'))
  );
}

function resolveFillCss(el: Element | null | undefined, theme: PptxTheme): string | undefined {
  if (!el) return undefined;
  if (firstEl(el, 'noFill')) return 'transparent';
  const solid = firstEl(el, 'solidFill');
  if (solid) return resolveColorNode(solid, theme);

  const grad = firstEl(el, 'gradFill');
  if (grad) {
    const gsLst = firstEl(grad, 'gsLst');
    const stops = childEls(gsLst, 'gs')
      .map((gs) => {
        const pos = Math.round((Number(attrL(gs, 'pos')) || 0) / 1000);
        const col = resolveColorNode(gs, theme) ?? '#e2e8f0';
        return { pos, col };
      })
      .sort((a, b) => a.pos - b.pos);
    if (stops.length >= 2) {
      const lin = firstEl(grad, 'lin');
      const angDeg = lin ? Math.round(((Number(attrL(lin, 'ang')) || 0) / 60000 + 90) % 360) : 135;
      return `linear-gradient(${angDeg}deg, ${stops.map((s) => `${s.col} ${s.pos}%`).join(', ')})`;
    }
    if (stops.length === 1) return stops[0].col;
  }
  return undefined;
}

function parseXfrmBox(xfrm: Element | null | undefined): PptxBox | null {
  if (!xfrm) return null;
  const off = firstEl(xfrm, 'off');
  const ext = firstEl(xfrm, 'ext');
  if (!off && !ext) return null;
  const xPt = emuPt(attrL(off, 'x'), 0);
  const yPt = emuPt(attrL(off, 'y'), 0);
  const wPt = emuPt(attrL(ext, 'cx'), 120);
  const hPt = emuPt(attrL(ext, 'cy'), 40);
  const rotRaw = Number(attrL(xfrm, 'rot'));
  const rotDeg = Number.isFinite(rotRaw) ? rotRaw / 60000 : 0;
  return {
    xPt,
    yPt,
    wPt,
    hPt,
    rotDeg,
    flipH: attrL(xfrm, 'flipH') === '1',
    flipV: attrL(xfrm, 'flipV') === '1',
  };
}

interface PlaceholderDefaults {
  box: PptxBox | null;
  fontSizePt?: number;
  fontColor?: string;
  align?: PptxPara['align'];
  bold?: boolean;
}

function parseTxBody(
  txBody: Element | null,
  theme: PptxTheme,
  defaults?: {
    fontSizePt?: number;
    fontColor?: string;
    align?: PptxPara['align'];
    bold?: boolean;
    noDefaultBullets?: boolean;
  }
): {
  paras: PptxPara[];
  vAlign: 'top' | 'middle' | 'bottom';
  padPt: [number, number, number, number];
} {
  const defaultOut = {
    paras: [] as PptxPara[],
    vAlign: 'top' as const,
    padPt: [3.6, 7.2, 3.6, 7.2] as [number, number, number, number],
  };
  if (!txBody) return defaultOut;

  const bodyPr = firstEl(txBody, 'bodyPr');
  const anc = attrL(bodyPr, 'anchor');
  const vAlign = anc === 'ctr' ? 'middle' : anc === 'b' ? 'bottom' : 'top';
  const tIns = emuPt(attrL(bodyPr, 'tIns'), 3.6);
  const rIns = emuPt(attrL(bodyPr, 'rIns'), 7.2);
  const bIns = emuPt(attrL(bodyPr, 'bIns'), 3.6);
  const lIns = emuPt(attrL(bodyPr, 'lIns'), 7.2);

  const paras: PptxPara[] = [];
  let autoIdx = 1;

  for (const p of childEls(txBody, 'p')) {
    const pPr = firstEl(p, 'pPr');
    const algn = attrL(pPr, 'algn');
    const align: PptxPara['align'] =
      algn === 'ctr'
        ? 'center'
        : algn === 'r'
          ? 'right'
          : algn === 'just'
            ? 'justify'
            : defaults?.align ?? 'left';
    const level = Math.max(0, Number(attrL(pPr, 'lvl')) || 0);

    const hasBuNone = Boolean(firstEl(pPr, 'buNone'));
    const buCharEl = firstEl(pPr, 'buChar');
    const buAutoEl = firstEl(pPr, 'buAutoNum');
    let bullet: string | undefined;
    if (!hasBuNone) {
      if (buCharEl) bullet = attrL(buCharEl, 'char') ?? '•';
      else if (buAutoEl) bullet = `${autoIdx++}.`;
    }

    const spcBef = firstEl(firstEl(pPr, 'spcBef'), 'spcPts');
    const spcAft = firstEl(firstEl(pPr, 'spcAft'), 'spcPts');
    const spaceBeforePt = spcBef ? (Number(attrL(spcBef, 'val')) || 0) / 100 : 0;
    const spaceAfterPt = spcAft ? (Number(attrL(spcAft, 'val')) || 0) / 100 : 4;

    const defRPr = firstEl(pPr, 'defRPr');
    const runs: PptxRun[] = [];

    for (const child of childEls(p)) {
      if (child.localName === 'br') {
        runs.push({
          text: '\n',
          bold: false,
          italic: false,
          underline: false,
          strike: false,
          fontSizePt: defaults?.fontSizePt ?? 16,
          fontFamily: theme.minorFont,
          color: defaults?.fontColor ?? '#0f172a',
        });
        continue;
      }
      if (child.localName !== 'r' && child.localName !== 'fld') continue;
      const tEl = firstEl(child, 't');
      const txt = tEl?.textContent ?? '';
      if (!txt) continue;

      const rPr = firstEl(child, 'rPr');
      const szRaw = Number(attrL(rPr, 'sz') ?? attrL(defRPr, 'sz'));
      const fontSizePt =
        Number.isFinite(szRaw) && szRaw > 0 ? szRaw / 100 : (defaults?.fontSizePt ?? 16);

      const bAttr = attrL(rPr, 'b') ?? attrL(defRPr, 'b');
      const bold = bAttr != null ? bAttr === '1' || bAttr === 'true' : Boolean(defaults?.bold);

      const iAttr = attrL(rPr, 'i') ?? attrL(defRPr, 'i');
      const italic = iAttr === '1' || iAttr === 'true';

      const uAttr = attrL(rPr, 'u') ?? attrL(defRPr, 'u');
      const underline = Boolean(uAttr && uAttr !== 'none');

      const sAttr = attrL(rPr, 'strike') ?? attrL(defRPr, 'strike');
      const strike = Boolean(sAttr && sAttr !== 'noStrike');

      const latinEl = firstEl(rPr, 'latin') ?? firstEl(defRPr, 'latin');
      const tfRaw = attrL(latinEl, 'typeface');
      const fontFamily =
        tfRaw === '+mj-lt'
          ? theme.majorFont
          : tfRaw === '+mn-lt' || !tfRaw
            ? theme.minorFont
            : tfRaw;

      const color =
        resolveColorNode(firstEl(rPr, 'solidFill'), theme) ??
        resolveColorNode(firstEl(defRPr, 'solidFill'), theme) ??
        defaults?.fontColor ??
        theme.colors.dk1 ??
        '#0f172a';

      runs.push({
        text: txt,
        bold,
        italic,
        underline,
        strike,
        fontSizePt,
        fontFamily,
        color,
      });
    }

    if (runs.length > 0) {
      paras.push({ align, level, bullet, spaceBeforePt, spaceAfterPt, runs });
    }
  }

  return { paras, vAlign, padPt: [tIns, rIns, bIns, lIns] };
}

/**
 * Parses a .pptx ZIP file entirely locally in-browser into slide stages with backgrounds,
 * placeholder geometry inheritance, grouped shapes, vectors, tables, images & speaker notes.
 */
export async function parsePptxArchive(buf: ArrayBuffer): Promise<ParsedPptxDeck> {
  const zip = await JSZip.loadAsync(buf.slice(0));
  const parser = new DOMParser();

  const loadXml = async (path: string): Promise<Document | null> => {
    const f = zip.file(normZipPath(path));
    if (!f) return null;
    try {
      const doc = parser.parseFromString(await f.async('string'), 'application/xml');
      return doc.getElementsByTagName('parsererror').length === 0 ? doc : null;
    } catch {
      return null;
    }
  };

  const loadRels = async (partPath: string): Promise<Map<string, { target: string; type: string }>> => {
    const map = new Map<string, { target: string; type: string }>();
    const clean = normZipPath(partPath);
    const slash = clean.lastIndexOf('/');
    const relPath = slash >= 0 ? `${clean.slice(0, slash)}/_rels/${clean.slice(slash + 1)}.rels` : `_rels/${clean}.rels`;
    const rDoc = await loadXml(relPath);
    if (!rDoc) return map;
    for (const rel of childEls(rDoc.documentElement, 'Relationship')) {
      const id = attrL(rel, 'Id');
      const target = attrL(rel, 'Target');
      const type = attrL(rel, 'Type') ?? '';
      if (id && target) {
        map.set(id, { target: resolveZipTarget(clean, target), type });
      }
    }
    return map;
  };

  const mediaCache = new Map<string, string>();
  const getMediaDataUrl = async (mediaPath: string): Promise<string | null> => {
    const clean = normZipPath(mediaPath);
    if (mediaCache.has(clean)) return mediaCache.get(clean)!;
    const f = zip.file(clean);
    if (!f) return null;
    const b64 = await f.async('base64');
    const ext = clean.split('.').pop()?.toLowerCase() ?? '';
    const mime = sniffImageMimeFromBase64(b64) ?? MIME_BY_EXT[ext] ?? 'image/png';
    const url = `data:${mime};base64,${b64}`;
    mediaCache.set(clean, url);
    return url;
  };

  // 1. Parse theme colors & fonts
  const theme: PptxTheme = {
    colors: {
      dk1: '#111827',
      lt1: '#ffffff',
      dk2: '#334155',
      lt2: '#f1f5f9',
      accent1: '#2563eb',
      accent2: '#ea580c',
      accent3: '#10b981',
      accent4: '#f59e0b',
      accent5: '#8b5cf6',
      accent6: '#ec4899',
    },
    colorMap: { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2', accent1: 'accent1', accent2: 'accent2' },
    majorFont: 'Calibri',
    minorFont: 'Calibri',
  };

  const themeDoc = await loadXml('ppt/theme/theme1.xml');
  if (themeDoc) {
    const clrScheme = findAll(themeDoc.documentElement, 'clrScheme')[0];
    if (clrScheme) {
      for (const c of childEls(clrScheme)) {
        const srgb = firstEl(c, 'srgbClr');
        const sys = firstEl(c, 'sysClr');
        const val = attrL(srgb, 'val') ?? attrL(sys, 'lastClr');
        if (val) theme.colors[c.localName] = `#${val}`;
      }
    }
    const fontScheme = findAll(themeDoc.documentElement, 'fontScheme')[0];
    if (fontScheme) {
      const maj = attrL(firstEl(firstEl(fontScheme, 'majorFont'), 'latin'), 'typeface');
      const min = attrL(firstEl(firstEl(fontScheme, 'minorFont'), 'latin'), 'typeface');
      if (maj) theme.majorFont = maj;
      if (min) theme.minorFont = min;
    }
  }

  // 2. Parse presentation slide size & ordered slide list
  const presDoc = await loadXml('ppt/presentation.xml');
  if (!presDoc) throw new Error('Invalid PowerPoint (.pptx): missing ppt/presentation.xml');
  const presRels = await loadRels('ppt/presentation.xml');

  const sldSz = firstEl(presDoc.documentElement, 'sldSz');
  const slideWidthPt = Math.max(200, emuPt(attrL(sldSz, 'cx'), 960));
  const slideHeightPt = Math.max(150, emuPt(attrL(sldSz, 'cy'), 540));

  const sldIdLst = firstEl(presDoc.documentElement, 'sldIdLst');
  const slidePaths: string[] = [];
  for (const sldId of childEls(sldIdLst, 'sldId')) {
    const rid = attrL(sldId, 'id');
    const rel = rid ? presRels.get(rid) : undefined;
    if (rel) slidePaths.push(rel.target);
  }
  if (slidePaths.length === 0) {
    // Fallback numeric discovery if sldIdLst missing
    Object.keys(zip.files)
      .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .forEach((p) => slidePaths.push(p));
  }

  const parseBg = async (
    cSld: Element | null,
    rels: Map<string, { target: string; type: string }>
  ): Promise<{ bgCss?: string; bgImg?: string }> => {
    const bg = firstEl(cSld, 'bg');
    if (!bg) return {};
    const bgPr = firstEl(bg, 'bgPr');
    if (bgPr) {
      const blip = findAll(bgPr, 'blip')[0];
      const rid = attrL(blip, 'embed');
      if (rid && rels.has(rid)) {
        const bgImg = (await getMediaDataUrl(rels.get(rid)!.target)) ?? undefined;
        if (bgImg) return { bgImg };
      }
      const bgCss = resolveFillCss(bgPr, theme);
      if (bgCss) return { bgCss };
    }
    const bgRef = firstEl(bg, 'bgRef');
    if (bgRef) {
      const col = resolveColorNode(bgRef, theme);
      if (col) return { bgCss: col };
    }
    return {};
  };

  // Extract placeholder bounds & default sizes from a layout or master spTree
  const extractPlaceholders = (doc: Document | null): { byIdx: Map<string, PlaceholderDefaults>; byType: Map<string, PlaceholderDefaults> } => {
    const byIdx = new Map<string, PlaceholderDefaults>();
    const byType = new Map<string, PlaceholderDefaults>();
    if (!doc) return { byIdx, byType };

    for (const sp of findAll(doc.documentElement, 'sp')) {
      const nvSpPr = firstEl(sp, 'nvSpPr');
      const nvPr = firstEl(nvSpPr, 'nvPr');
      const ph = firstEl(nvPr, 'ph');
      if (!ph) continue;
      const idx = attrL(ph, 'idx');
      const type = attrL(ph, 'type');
      const spPr = firstEl(sp, 'spPr');
      const box = parseXfrmBox(firstEl(spPr, 'xfrm'));

      const isTitle = type === 'title' || type === 'ctrTitle';
      const isSub = type === 'subTitle';
      const def: PlaceholderDefaults = {
        box,
        fontSizePt: isTitle ? 36 : isSub ? 20 : 18,
        align: type === 'ctrTitle' || isSub ? 'center' : 'left',
        bold: isTitle,
      };
      if (idx) byIdx.set(idx, def);
      if (type) byType.set(type, def);
    }
    return { byIdx, byType };
  };

  const parseSpTree = async (
    tree: Element | null,
    rels: Map<string, { target: string; type: string }>,
    placeholders: { byIdx: Map<string, PlaceholderDefaults>; byType: Map<string, PlaceholderDefaults> },
    includePlaceholders: boolean,
    parentScale?: { ox: number; oy: number; sx: number; sy: number }
  ): Promise<PptxElement[]> => {
    if (!tree) return [];
    const out: PptxElement[] = [];

    const mapBox = (box: PptxBox): PptxBox => {
      if (!parentScale) return box;
      return {
        ...box,
        xPt: parentScale.ox + box.xPt * parentScale.sx,
        yPt: parentScale.oy + box.yPt * parentScale.sy,
        wPt: box.wPt * parentScale.sx,
        hPt: box.hPt * parentScale.sy,
      };
    };

    for (const child of childEls(tree)) {
      if (child.localName === 'grpSp') {
        const grpSpPr = firstEl(child, 'grpSpPr');
        const xfrm = firstEl(grpSpPr, 'xfrm');
        const gBox = parseXfrmBox(xfrm);
        const chOff = firstEl(xfrm, 'chOff');
        const chExt = firstEl(xfrm, 'chExt');
        if (gBox) {
          const cx = emuPt(attrL(chOff, 'x'), 0);
          const cy = emuPt(attrL(chOff, 'y'), 0);
          const cw = Math.max(1, emuPt(attrL(chExt, 'cx'), gBox.wPt));
          const ch = Math.max(1, emuPt(attrL(chExt, 'cy'), gBox.hPt));
          const sx = gBox.wPt / cw;
          const sy = gBox.hPt / ch;
          const nested = await parseSpTree(child, rels, placeholders, includePlaceholders, {
            ox: gBox.xPt - cx * sx,
            oy: gBox.yPt - cy * sy,
            sx,
            sy,
          });
          out.push(...nested);
        }
        continue;
      }

      if (child.localName === 'pic') {
        const spPr = firstEl(child, 'spPr');
        const rawBox = parseXfrmBox(firstEl(spPr, 'xfrm'));
        if (!rawBox) continue;
        const box = mapBox(rawBox);
        const blipFill = firstEl(child, 'blipFill');
        const blip = firstEl(blipFill, 'blip');
        const rid = attrL(blip, 'embed');
        const target = rid ? rels.get(rid)?.target : undefined;
        const src = target ? await getMediaDataUrl(target) : null;
        if (!src) continue;

        const srcRectEl = firstEl(blipFill, 'srcRect');
        const cropRect: [number, number, number, number] | undefined = srcRectEl
          ? [
              (Number(attrL(srcRectEl, 'l')) || 0) / 100000,
              (Number(attrL(srcRectEl, 't')) || 0) / 100000,
              (Number(attrL(srcRectEl, 'r')) || 0) / 100000,
              (Number(attrL(srcRectEl, 'b')) || 0) / 100000,
            ]
          : undefined;
        const ln = firstEl(spPr, 'ln');
        const strokeColor = ln && !firstEl(ln, 'noFill') ? resolveColorNode(firstEl(ln, 'solidFill'), theme) : undefined;
        const strokeWidthPt = strokeColor ? Math.max(0.6, emuPt(attrL(ln, 'w'), 1)) : 0;
        out.push({ kind: 'image', box, src, cropRect, strokeColor, strokeWidthPt });
        continue;
      }

      if (child.localName === 'cxnSp') {
        const spPr = firstEl(child, 'spPr');
        const rawBox = parseXfrmBox(firstEl(spPr, 'xfrm'));
        if (!rawBox) continue;
        const box = mapBox(rawBox);
        const ln = firstEl(spPr, 'ln');
        const strokeColor = resolveColorNode(firstEl(ln, 'solidFill'), theme) ?? theme.colors.accent1 ?? '#334155';
        const strokeWidthPt = Math.max(0.75, emuPt(attrL(ln, 'w'), 1.25));
        const dashVal = attrL(firstEl(ln, 'prstDash'), 'val');
        const strokeDash = dashVal?.includes('dash') ? '6,4' : dashVal?.includes('dot') ? '2,3' : undefined;
        const hasEndArrow = attrL(firstEl(ln, 'tailEnd'), 'type') != null && attrL(firstEl(ln, 'tailEnd'), 'type') !== 'none';
        out.push({ kind: 'line', box, strokeColor, strokeWidthPt, strokeDash, hasEndArrow });
        continue;
      }

      if (child.localName === 'graphicFrame') {
        const xfrm = firstEl(child, 'xfrm');
        const tbl = findAll(child, 'tbl')[0];
        if (!xfrm || !tbl) continue;
        const rawBox = parseXfrmBox(xfrm);
        if (!rawBox) continue;
        const box = mapBox(rawBox);

        const gridCols = childEls(firstEl(tbl, 'tblGrid'), 'gridCol');
        const rawColW = gridCols.map((gc) => Math.max(24, emuPt(attrL(gc, 'w'), 80)));
        const colSum = rawColW.reduce((a, b) => a + b, 0) || box.wPt;
        const colWidthsPt = rawColW.map((w) => (w / colSum) * box.wPt);

        const tblPr = firstEl(tbl, 'tblPr');
        const firstRowHighlight = attrL(tblPr, 'firstRow') === '1';

        const trs = childEls(tbl, 'tr');
        const rows = trs.map((tr, rIdx) => {
          const hPt = Math.max(18, emuPt(attrL(tr, 'h'), 24));
          const cells: PptxTableCell[] = childEls(tr, 'tc').map((tc) => {
            const tcPr = firstEl(tc, 'tcPr');
            const txBody = firstEl(tc, 'txBody');
            const parsedTx = parseTxBody(txBody, theme, {
              fontSizePt: 12,
              fontColor: rIdx === 0 && firstRowHighlight ? '#ffffff' : theme.colors.dk1,
              bold: rIdx === 0 && firstRowHighlight,
            });
            const fillCss =
              resolveFillCss(tcPr, theme) ??
              (rIdx === 0 && firstRowHighlight
                ? theme.colors.accent1
                : rIdx % 2 === 1
                  ? 'rgba(148,163,184,0.12)'
                  : undefined);
            const colSpan = Math.max(1, Number(attrL(tc, 'gridSpan')) || 1);
            const rowSpan = Math.max(1, Number(attrL(tc, 'rowSpan')) || 1);
            const hiddenMerge = attrL(tc, 'hMerge') === '1' || attrL(tc, 'vMerge') === '1';
            return {
              textParas: parsedTx.paras,
              colSpan,
              rowSpan,
              hiddenMerge,
              fillCss,
              borderCss: '0.6pt solid rgba(100,116,139,0.35)',
              vAlign: parsedTx.vAlign,
            };
          });
          return { heightPt: hPt, cells };
        });

        out.push({ kind: 'table', box, colWidthsPt, rows });
        continue;
      }

      if (child.localName === 'sp') {
        const nvSpPr = firstEl(child, 'nvSpPr');
        const nvPr = firstEl(nvSpPr, 'nvPr');
        const ph = firstEl(nvPr, 'ph');
        if (ph && !includePlaceholders) continue;

        const phType = attrL(ph, 'type');
        const phIdx = attrL(ph, 'idx');
        const inherited =
          (phIdx ? placeholders.byIdx.get(phIdx) : undefined) ??
          (phType ? placeholders.byType.get(phType) : undefined);

        const spPr = firstEl(child, 'spPr');
        const rawBox = parseXfrmBox(firstEl(spPr, 'xfrm')) ?? inherited?.box;
        if (!rawBox) continue;
        const box = mapBox(rawBox);

        const geom = attrL(firstEl(spPr, 'prstGeom'), 'prst') ?? 'rect';
        if (geom === 'line' || geom.includes('Connector')) {
          const ln = firstEl(spPr, 'ln');
          const strokeColor = resolveColorNode(firstEl(ln, 'solidFill'), theme) ?? theme.colors.accent1 ?? '#334155';
          const strokeWidthPt = Math.max(0.75, emuPt(attrL(ln, 'w'), 1.25));
          const dashVal = attrL(firstEl(ln, 'prstDash'), 'val');
          const strokeDash = dashVal?.includes('dash') ? '6,4' : dashVal?.includes('dot') ? '2,3' : undefined;
          out.push({ kind: 'line', box, strokeColor, strokeWidthPt, strokeDash });
          continue;
        }

        let fillCss = resolveFillCss(spPr, theme);
        const ln = firstEl(spPr, 'ln');
        let strokeColor: string | undefined;
        let strokeWidthPt = 0;
        let strokeDash: string | undefined;

        if (ln && !firstEl(ln, 'noFill')) {
          strokeColor = resolveColorNode(firstEl(ln, 'solidFill'), theme);
          strokeWidthPt = strokeColor ? Math.max(0.6, emuPt(attrL(ln, 'w'), 1)) : 0;
          const dashVal = attrL(firstEl(ln, 'prstDash'), 'val');
          if (dashVal?.includes('dash')) strokeDash = '6,4';
          else if (dashVal?.includes('dot')) strokeDash = '2,3';
        }

        // Handle theme p:style fills (common for shaped boxes/cards with only fillRef)
        const styleEl = firstEl(child, 'style');
        if (!fillCss && styleEl) {
          const fillRef = firstEl(styleEl, 'fillRef');
          if (fillRef && attrL(fillRef, 'idx') !== '0') {
            fillCss = resolveColorNode(fillRef, theme);
          }
        }
        const fontRefCol = styleEl ? resolveColorNode(firstEl(styleEl, 'fontRef'), theme) : undefined;

        const txBody = firstEl(child, 'txBody');
        const parsedTx = parseTxBody(txBody, theme, {
          fontSizePt: inherited?.fontSizePt ?? (phType === 'title' ? 32 : 16),
          fontColor: fontRefCol ?? inherited?.fontColor,
          align: inherited?.align,
          bold: inherited?.bold,
        });

        out.push({
          kind: 'shape',
          box,
          geom,
          fillCss,
          strokeColor,
          strokeWidthPt,
          strokeDash,
          vAlign: parsedTx.vAlign,
          padPt: parsedTx.padPt,
          paras: parsedTx.paras,
        });
      }
    }

    return out;
  };

  // 3. Parse every slide in presentation order
  const slides: PptxSlideData[] = [];
  for (let i = 0; i < slidePaths.length; i++) {
    const sPath = slidePaths[i];
    const sDoc = await loadXml(sPath);
    if (!sDoc) continue;
    const sRels = await loadRels(sPath);

    // Find slideLayout & slideMaster for inherited background, master colorMap, and placeholder boxes
    let layoutDoc: Document | null = null;
    let layoutPath = '';
    let masterDoc: Document | null = null;
    let notesText = '';

    for (const rel of sRels.values()) {
      if (rel.type.endsWith('/slideLayout')) {
        layoutPath = rel.target;
        layoutDoc = await loadXml(layoutPath);
      } else if (rel.type.endsWith('/notesSlide')) {
        const nDoc = await loadXml(rel.target);
        if (nDoc) {
          const texts = findAll(nDoc.documentElement, 't')
            .map((t) => t.textContent ?? '')
            .join(' ')
            .trim();
          // Strip trailing slide number artifact if present
          notesText = texts;
        }
      }
    }

    let layoutRels = new Map<string, { target: string; type: string }>();
    let masterRels = new Map<string, { target: string; type: string }>();
    let masterPath = '';
    if (layoutPath) {
      layoutRels = await loadRels(layoutPath);
      for (const rel of layoutRels.values()) {
        if (rel.type.endsWith('/slideMaster')) {
          masterPath = rel.target;
          masterDoc = await loadXml(masterPath);
          masterRels = await loadRels(masterPath);
        }
      }
    }

    // Read master color map if available
    const slideTheme: PptxTheme = { ...theme, colorMap: { ...theme.colorMap } };
    const clrMapEl = masterDoc ? firstEl(masterDoc.documentElement, 'clrMap') : null;
    if (clrMapEl) {
      for (let a = 0; a < clrMapEl.attributes.length; a++) {
        const attr = clrMapEl.attributes[a];
        slideTheme.colorMap[attr.localName] = attr.value;
      }
    }

    const sCSld = firstEl(sDoc.documentElement, 'cSld');
    const lCSld = layoutDoc ? firstEl(layoutDoc.documentElement, 'cSld') : null;
    const mCSld = masterDoc ? firstEl(masterDoc.documentElement, 'cSld') : null;

    const sBg = await parseBg(sCSld, sRels);
    const lBg = !sBg.bgCss && !sBg.bgImg ? await parseBg(lCSld, layoutRels) : {};
    const mBg = !sBg.bgCss && !sBg.bgImg && !lBg.bgCss && !lBg.bgImg ? await parseBg(mCSld, masterRels) : {};

    const backgroundCss = sBg.bgCss ?? lBg.bgCss ?? mBg.bgCss ?? '#ffffff';
    const backgroundImg = sBg.bgImg ?? lBg.bgImg ?? mBg.bgImg;

    // Build placeholder lookup (layout overrides master)
    const masterPh = extractPlaceholders(masterDoc);
    const layoutPh = extractPlaceholders(layoutDoc);
    const mergedPh = {
      byIdx: new Map([...masterPh.byIdx, ...layoutPh.byIdx]),
      byType: new Map([...masterPh.byType, ...layoutPh.byType]),
    };

    const showMasterSp = attrL(sDoc.documentElement, 'showMasterSp') !== '0';
    const showLayoutSp = layoutDoc ? attrL(layoutDoc.documentElement, 'showMasterSp') !== '0' : true;

    const elements: PptxElement[] = [];
    if (showMasterSp && showLayoutSp && mCSld) {
      elements.push(...(await parseSpTree(firstEl(mCSld, 'spTree'), masterRels, mergedPh, false)));
    }
    if (showMasterSp && lCSld) {
      elements.push(...(await parseSpTree(firstEl(lCSld, 'spTree'), layoutRels, mergedPh, false)));
    }
    if (sCSld) {
      elements.push(...(await parseSpTree(firstEl(sCSld, 'spTree'), sRels, mergedPh, true)));
    }

    slides.push({
      index: i + 1,
      widthPt: slideWidthPt,
      heightPt: slideHeightPt,
      backgroundCss,
      backgroundImg,
      elements,
      notes: notesText,
    });
  }

  return { slideWidthPt, slideHeightPt, slides };
}

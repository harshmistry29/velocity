import React, { useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import { PDFDocument } from '@cantoo/pdf-lib';
import { createWorker } from 'tesseract.js';
import { Copy, Download, Loader2, Trash2 } from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { CopyButton, Panel, PrimaryButton } from '../../components/UiPrimitives';
import { useReceiveHandoffFile, useReceiveHandoffFiles } from '../../context/ToolHandoffContext';
import { ImageEditorTool } from './ImageEditorTool';
import {
  canvasToBlob,
  downloadBlob,
  downloadText,
  formatBytes,
  loadImageFromFile,
  loadImageFromUrl,
  stripExtension,
} from '../../utils/fileHelpers';
import { pdfBytesToBlob } from '../../utils/pdfClient';

/* 1. Image Compressor */
const ImageCompressor: React.FC = () => {
  const [files, setFiles] = useState<File[]>([]);
  const [quality, setQuality] = useState(0.75);
  const [maxDim, setMaxDim] = useState(1920);
  const [format, setFormat] = useState<'image/jpeg' | 'image/webp'>('image/jpeg');
  const [results, setResults] = useState<{ name: string; orig: number; blob: Blob; url: string }[]>([]);

  const compress = async (list = files) => {
    if (!list.length) return;
    results.forEach((r) => URL.revokeObjectURL(r.url));
    const out: { name: string; orig: number; blob: Blob; url: string }[] = [];
    for (const f of list) {
      const img = await loadImageFromFile(f);
      let w = img.naturalWidth, h = img.naturalHeight;
      if (maxDim > 0 && (w > maxDim || h > maxDim)) {
        const s = Math.min(maxDim / w, maxDim / h);
        w = Math.round(w * s); h = Math.round(h * s);
      }
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d')!;
      if (format === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
      ctx.drawImage(img, 0, 0, w, h);
      const blob = await canvasToBlob(c, format, quality);
      out.push({ name: `${stripExtension(f.name)}-min.${format === 'image/webp' ? 'webp' : 'jpg'}`, orig: f.size, blob, url: URL.createObjectURL(blob) });
    }
    setResults(out);
  };

  useReceiveHandoffFiles('image-compressor', (fs) => {
    const imgs = fs.filter((f) => f.type.startsWith('image/'));
    if (imgs.length > 0) {
      setFiles(imgs);
      void compress(imgs);
    }
  });

  return (
    <div className="space-y-4">
      <Dropzone accept="image/*" multiple onFiles={(fs) => { const imgs = fs.filter((f) => f.type.startsWith('image/')); setFiles(imgs); compress(imgs); }} title="Drop photos to compress locally" />
      <Panel title="Compression Settings">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <label>Quality: <strong>{Math.round(quality * 100)}%</strong><input type="range" min={0.15} max={0.95} step={0.05} value={quality} onChange={(e) => setQuality(Number(e.target.value))} className="ml-2 align-middle" /></label>
          <select value={maxDim} onChange={(e) => setMaxDim(Number(e.target.value))} className="rounded-lg border border-[var(--border-app)] px-2.5 py-1.5">
            <option value={0}>Original Size</option>
            <option value={1280}>Max 1280px</option>
            <option value={1920}>Max 1920px</option>
            <option value={2560}>Max 2560px</option>
          </select>
          <select value={format} onChange={(e) => setFormat(e.target.value as 'image/jpeg' | 'image/webp')} className="rounded-lg border border-[var(--border-app)] px-2.5 py-1.5">
            <option value="image/jpeg">JPG</option>
            <option value="image/webp">WebP (Smallest)</option>
          </select>
          {files.length > 0 && <PrimaryButton onClick={() => compress()} className="ml-auto">Re-compress</PrimaryButton>}
        </div>
      </Panel>
      {results.length > 0 && (
        <Panel title="Compressed Results" right={results.length > 1 ? <PrimaryButton onClick={async () => { const z = new JSZip(); results.forEach((r) => z.file(r.name, r.blob)); downloadBlob(await z.generateAsync({ type: 'blob' }), 'compressed-photos.zip'); }}>Download All ZIP</PrimaryButton> : null}>
          <div className="grid gap-3 sm:grid-cols-3">
            {results.map((r, i) => (
              <div key={i} className="rounded-xl border border-[var(--border-app)] p-3 text-xs">
                <img src={r.url} alt={r.name} className="h-32 w-full rounded object-contain bg-slate-950/20" />
                <div className="mt-2 flex items-center justify-between">
                  <div>
                    <div className="font-semibold truncate max-w-[140px]">{r.name}</div>
                    <div className="text-emerald-400">{formatBytes(r.orig)} → {formatBytes(r.blob.size)}</div>
                  </div>
                  <button onClick={() => downloadBlob(r.blob, r.name)} className="rounded-lg bg-[var(--accent)] px-2.5 py-1.5 font-semibold text-white">Save</button>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
};

/* 2. Image Resizer */
const ImageResizer: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [orig, setOrig] = useState({ w: 0, h: 0 });
  const [w, setW] = useState(800);
  const [h, setH] = useState(600);
  const [lock, setLock] = useState(true);

  const onFile = async (fs: File[]) => {
    const img = await loadImageFromFile(fs[0]);
    setFile(fs[0]);
    setOrig({ w: img.naturalWidth, h: img.naturalHeight });
    setW(img.naturalWidth); setH(img.naturalHeight);
  };

  useReceiveHandoffFile('image-resizer', (f) => {
    void onFile([f]);
  });

  const exportImg = async (mime: 'image/png' | 'image/jpeg' | 'image/webp') => {
    if (!file) return;
    const img = await loadImageFromFile(file);
    const c = document.createElement('canvas');
    c.width = Math.max(1, w); c.height = Math.max(1, h);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    downloadBlob(await canvasToBlob(c, mime, 0.92), `${stripExtension(file.name)}-${w}x${h}.${mime.split('/')[1].replace('jpeg', 'jpg')}`);
  };

  return (
    <div className="space-y-4">
      <Dropzone accept="image/*" onFiles={onFile} title="Drop an image to resize" />
      {file && (
        <Panel title={`Original: ${orig.w} × ${orig.h} px`}>
          <div className="flex flex-wrap items-end gap-4 text-xs">
            <label>Width<input type="number" value={w} onChange={(e) => { const v = Number(e.target.value); setW(v); if (lock && orig.w) setH(Math.max(1, Math.round((v * orig.h) / orig.w))); }} className="mt-1 block w-28 rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>
            <label>Height<input type="number" value={h} onChange={(e) => { const v = Number(e.target.value); setH(v); if (lock && orig.h) setW(Math.max(1, Math.round((v * orig.w) / orig.h))); }} className="mt-1 block w-28 rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>
            <label className="flex items-center gap-2 pb-2"><input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} /> Lock Ratio</label>
            {[0.5, 0.75, 2].map((s) => (
              <button key={s} onClick={() => { setW(Math.round(orig.w * s)); setH(Math.round(orig.h * s)); }} className="rounded-lg border border-[var(--border-strong)] px-2.5 py-2">{s * 100}%</button>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <PrimaryButton onClick={() => exportImg('image/png')}>PNG</PrimaryButton>
            <PrimaryButton onClick={() => exportImg('image/jpeg')}>JPG</PrimaryButton>
            <PrimaryButton onClick={() => exportImg('image/webp')}>WebP</PrimaryButton>
          </div>
        </Panel>
      )}
    </div>
  );
};

/* 3. Image Cropper */
const ImageCropper: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [dims, setDims] = useState({ w: 0, h: 0 });
  const [crop, setCrop] = useState({ x: 0, y: 0, w: 300, h: 300 });
  const [url, setUrl] = useState('');

  const onFile = async (fs: File[]) => {
    const img = await loadImageFromFile(fs[0]);
    setFile(fs[0]);
    setDims({ w: img.naturalWidth, h: img.naturalHeight });
    setCrop({ x: Math.round(img.naturalWidth * 0.1), y: Math.round(img.naturalHeight * 0.1), w: Math.round(img.naturalWidth * 0.8), h: Math.round(img.naturalHeight * 0.8) });
    setUrl(URL.createObjectURL(fs[0]));
  };

  useReceiveHandoffFile('image-cropper', (f) => {
    void onFile([f]);
  });

  const applyRatio = (rw: number, rh: number) => {
    let cw = dims.w, ch = Math.round((cw * rh) / rw);
    if (ch > dims.h) { ch = dims.h; cw = Math.round((ch * rw) / rh); }
    setCrop({ x: Math.round((dims.w - cw) / 2), y: Math.round((dims.h - ch) / 2), w: cw, h: ch });
  };

  const save = async () => {
    if (!file) return;
    const img = await loadImageFromFile(file);
    const c = document.createElement('canvas');
    c.width = Math.max(1, crop.w); c.height = Math.max(1, crop.h);
    c.getContext('2d')!.drawImage(img, crop.x, crop.y, crop.w, crop.h, 0, 0, c.width, c.height);
    downloadBlob(await canvasToBlob(c, 'image/png'), `${stripExtension(file.name)}-cropped.png`);
  };

  return (
    <div className="space-y-4">
      <Dropzone accept="image/*" onFiles={onFile} title="Drop an image to crop" />
      {file && (
        <Panel title={`Source: ${dims.w} × ${dims.h}`}>
          <div className="mb-3 flex flex-wrap gap-2 text-xs">
            {[['1:1', 1, 1], ['16:9', 16, 9], ['4:3', 4, 3], ['4:5', 4, 5], ['9:16', 9, 16]].map(([l, a, b]) => (
              <button key={String(l)} onClick={() => applyRatio(Number(a), Number(b))} className="rounded-lg border border-[var(--border-strong)] px-2.5 py-1">{l}</button>
            ))}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs mb-4">
            {(['x', 'y', 'w', 'h'] as const).map((k) => (
              <label key={k}>{k.toUpperCase()}<input type="number" value={crop[k]} onChange={(e) => setCrop((p) => ({ ...p, [k]: Math.max(0, Number(e.target.value)) }))} className="mt-1 w-full rounded-xl border border-[var(--border-app)] px-3 py-1.5" /></label>
            ))}
          </div>
          <div className="relative inline-block overflow-hidden rounded-xl border border-[var(--border-strong)]">
            <img src={url} alt="Crop" className="max-h-80 block" />
            <div style={{ left: `${(crop.x / dims.w) * 100}%`, top: `${(crop.y / dims.h) * 100}%`, width: `${(crop.w / dims.w) * 100}%`, height: `${(crop.h / dims.h) * 100}%` }} className="pointer-events-none absolute border-2 border-indigo-400 bg-indigo-500/15 shadow-[0_0_0_9999px_rgba(0,0,0,0.5)]" />
          </div>
          <div className="mt-4"><PrimaryButton onClick={save}>Export Cropped PNG</PrimaryButton></div>
        </Panel>
      )}
    </div>
  );
};

/* 4. Image Format Converter */
const ImageConverter: React.FC = () => {
  const [target, setTarget] = useState<'image/png' | 'image/jpeg' | 'image/webp'>('image/png');
  const [results, setResults] = useState<{ name: string; blob: Blob; url: string }[]>([]);
  const [svgCode, setSvgCode] = useState('');

  const convertFiles = async (fs: File[]) => {
    results.forEach((r) => URL.revokeObjectURL(r.url));
    const out: { name: string; blob: Blob; url: string }[] = [];
    for (const f of fs) {
      if (f.name.toLowerCase().endsWith('.svg')) setSvgCode(await f.text());
      const img = await loadImageFromFile(f);
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || 512; c.height = img.naturalHeight || 512;
      const ctx = c.getContext('2d')!;
      if (target === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(img, 0, 0);
      const blob = await canvasToBlob(c, target, 0.92);
      const ext = target === 'image/png' ? 'png' : target === 'image/webp' ? 'webp' : 'jpg';
      out.push({ name: `${stripExtension(f.name)}.${ext}`, blob, url: URL.createObjectURL(blob) });
    }
    setResults(out);
  };

  useReceiveHandoffFiles('image-converter', (fs) => {
    if (fs.length > 0) void convertFiles(fs);
  });

  return (
    <div className="space-y-4">
      <Panel title="Target Format">
        <div className="flex flex-wrap gap-2 text-xs">
          {([['image/png', 'To PNG'], ['image/jpeg', 'To JPG'], ['image/webp', 'To WebP']] as const).map(([m, label]) => (
            <button key={m} onClick={() => setTarget(m)} className={`rounded-xl px-3.5 py-2 font-semibold ${target === m ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'border border-[var(--border-strong)]'}`}>{label}</button>
          ))}
        </div>
      </Panel>
      <Dropzone accept="image/*,.svg" multiple onFiles={convertFiles} title="Drop JPG, PNG, WebP, or SVG files to batch convert" />
      {svgCode && <p className="text-xs text-slate-400">SVG detected and rasterized automatically.</p>}
      {results.length > 0 && (
        <Panel title={`Converted (${results.length})`} right={results.length > 1 ? <PrimaryButton onClick={async () => { const z = new JSZip(); results.forEach((r) => z.file(r.name, r.blob)); downloadBlob(await z.generateAsync({ type: 'blob' }), 'converted-images.zip'); }}>Download ZIP</PrimaryButton> : null}>
          <div className="grid gap-3 sm:grid-cols-3">
            {results.map((r, i) => (
              <div key={i} className="rounded-xl border border-[var(--border-app)] p-2.5 text-xs">
                <img src={r.url} alt={r.name} className="h-32 w-full rounded object-contain" />
                <div className="mt-2 flex justify-between items-center">
                  <span className="truncate">{r.name}</span>
                  <button onClick={() => downloadBlob(r.blob, r.name)} className="rounded bg-[var(--accent)] px-2 py-1 text-white font-semibold">Save</button>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
};

/* 5. Smart Background Remover (Corner Flood + Color Key + Brush Erase) */
const BackgroundRemover: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const origDataRef = useRef<ImageData | null>(null);
  const [hasImg, setHasImg] = useState(false);
  const [tolerance, setTolerance] = useState(35);
  const [targetHex, setTargetHex] = useState('#ffffff');
  const [erasing, setErasing] = useState(false);

  const onFile = async (fs: File[]) => {
    const img = await loadImageFromFile(fs[0]);
    const c = canvasRef.current!;
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    origDataRef.current = ctx.getImageData(0, 0, c.width, c.height);
    // Auto-sample top-left pixel
    const d = origDataRef.current.data;
    setTargetHex(`#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
    setHasImg(true);
  };

  useReceiveHandoffFile('bg-remover', (f) => {
    void onFile([f]);
  });

  const runCutout = () => {
    if (!origDataRef.current || !canvasRef.current) return;
    const src = origDataRef.current;
    const out = new ImageData(new Uint8ClampedArray(src.data), src.width, src.height);
    const n = parseInt(targetHex.replace('#', ''), 16);
    const tr = (n >> 16) & 255, tg = (n >> 8) & 255, tb = n & 255;
    const tolSq = tolerance * tolerance * 3;

    for (let i = 0; i < out.data.length; i += 4) {
      const dr = out.data[i] - tr, dg = out.data[i + 1] - tg, db = out.data[i + 2] - tb;
      const distSq = dr * dr + dg * dg + db * db;
      if (distSq <= tolSq) out.data[i + 3] = 0;
    }
    canvasRef.current.getContext('2d')!.putImageData(out, 0, 0);
  };

  const handleCanvasPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current) return;
    const c = canvasRef.current;
    const rect = c.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * c.width);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * c.height);
    const ctx = c.getContext('2d')!;
    if (e.buttons === 1 && erasing) {
      ctx.clearRect(x - 16, y - 16, 32, 32);
    } else if (e.type === 'pointerdown' && !erasing) {
      const p = ctx.getImageData(x, y, 1, 1).data;
      setTargetHex(`#${[p[0], p[1], p[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
    }
  };

  return (
    <div className="space-y-4">
      <Dropzone accept="image/*" onFiles={onFile} title="Drop a photo or logo to remove its background locally" subtitle="Click any background pixel to sample color, adjust tolerance, or brush-erase" />
      {hasImg && (
        <Panel
          title="Background Cutout Controls"
          right={<PrimaryButton onClick={async () => downloadBlob(await canvasToBlob(canvasRef.current!, 'image/png'), 'cutout.png')}>Export Transparent PNG</PrimaryButton>}
        >
          <div className="mb-3 flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-2">Bg Color <input type="color" value={targetHex} onChange={(e) => setTargetHex(e.target.value)} className="h-7 w-9 rounded" /></label>
            <label>Tolerance: <strong>{tolerance}</strong><input type="range" min={5} max={120} value={tolerance} onChange={(e) => setTolerance(Number(e.target.value))} className="ml-2 align-middle" /></label>
            <button onClick={runCutout} className="rounded-xl bg-[var(--accent)] px-3.5 py-1.5 font-semibold text-white">Apply Cutout</button>
            <button onClick={() => setErasing((v) => !v)} className={`rounded-xl px-3 py-1.5 font-semibold ${erasing ? 'bg-rose-600 text-white' : 'border border-[var(--border-strong)]'}`}>{erasing ? 'Eraser Brush ON' : 'Sample Color Mode'}</button>
            <button onClick={() => origDataRef.current && canvasRef.current?.getContext('2d')?.putImageData(origDataRef.current, 0, 0)} className="text-slate-400 hover:underline">Reset</button>
          </div>
          <div className="overflow-auto rounded-xl bg-[repeating-conic-gradient(#1e293b_0%_25%,#0f172a_0%_50%)] bg-[length:20px_20px] p-4 flex justify-center">
            <canvas ref={canvasRef} onPointerDown={handleCanvasPointer} onPointerMove={handleCanvasPointer} className="max-h-80 max-w-full cursor-crosshair touch-none" />
          </div>
        </Panel>
      )}
    </div>
  );
};

/* 6. Passport & Visa Photo Maker */
const PASSPORT_PRESETS = [
  { id: 'in-visa', label: 'India / Schengen / UK (35×45 mm)', w: 413, h: 531 },
  { id: 'us-visa', label: 'US Passport / Visa (2×2 in)', w: 600, h: 600 },
  { id: 'jp-visa', label: 'Japan / China (33×48 mm)', w: 390, h: 567 },
];

const PassportPhotoMaker: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [preset, setPreset] = useState(PASSPORT_PRESETS[0]);
  const [bg, setBg] = useState('#ffffff');
  const [previewUrl, setPreviewUrl] = useState('');

  const renderSingleCanvas = async (f: File) => {
    const img = await loadImageFromFile(f);
    const c = document.createElement('canvas');
    c.width = preset.w; c.height = preset.h;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height);
    const scale = Math.max(c.width / img.naturalWidth, c.height / img.naturalHeight);
    const dw = img.naturalWidth * scale, dh = img.naturalHeight * scale;
    ctx.drawImage(img, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
    return c;
  };

  const updatePreview = async (f = file) => {
    if (!f) return;
    const c = await renderSingleCanvas(f);
    const b = await canvasToBlob(c, 'image/jpeg', 0.95);
    setPreviewUrl(URL.createObjectURL(b));
  };

  useReceiveHandoffFile('passport-photo', (f) => {
    setFile(f);
    void updatePreview(f);
  });

  const exportA4Sheet = async () => {
    if (!file) return;
    const single = await renderSingleCanvas(file);
    const png = await (await canvasToBlob(single, 'image/png')).arrayBuffer();
    const doc = await PDFDocument.create();
    const page = doc.addPage([595.28, 841.89]);
    const emb = await doc.embedPng(png);
    const cols = 4, rows = 4, wPt = 110, hPt = (110 * preset.h) / preset.w, gap = 22;
    const startX = (595.28 - (cols * wPt + (cols - 1) * gap)) / 2;
    let y = 841.89 - 60 - hPt;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        page.drawImage(emb, { x: startX + c * (wPt + gap), y, width: wPt, height: hPt });
      }
      y -= hPt + gap;
    }
    downloadBlob(pdfBytesToBlob(await doc.save()), 'passport-a4-sheet.pdf');
  };

  return (
    <div className="space-y-4">
      <Dropzone accept="image/*" onFiles={(fs) => { setFile(fs[0]); updatePreview(fs[0]); }} title="Drop a portrait photo to create official Passport / Visa size + A4 print sheet" />
      <Panel title="Official Size Preset">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <select value={preset.id} onChange={(e) => { const p = PASSPORT_PRESETS.find((x) => x.id === e.target.value)!; setPreset(p); }} className="rounded-xl border border-[var(--border-app)] px-3 py-2">
            {PASSPORT_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          <label className="flex items-center gap-2">Fill Bg <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} className="h-7 w-9 rounded" /></label>
          {file && <button onClick={() => updatePreview()} className="rounded-xl border border-[var(--border-strong)] px-3 py-2">Refresh Preview</button>}
          {file && <PrimaryButton onClick={exportA4Sheet} className="ml-auto">Export 16-Photo A4 PDF</PrimaryButton>}
        </div>
        {previewUrl && (
          <div className="mt-4 flex items-center gap-4">
            <img src={previewUrl} alt="Passport preview" className="h-44 rounded-lg border border-slate-300" />
            <a href={previewUrl} download="passport-photo.jpg" className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white">Download Single JPG</a>
          </div>
        )}
      </Panel>
    </div>
  );
};

/* 7. Photo Collage */
const PhotoCollage: React.FC = () => {
  const [files, setFiles] = useState<File[]>([]);
  const [layout, setLayout] = useState<'row' | 'col' | 'grid'>('grid');
  const [gap, setGap] = useState(14);
  const [bg, setBg] = useState('#0f172a');

  useReceiveHandoffFiles('photo-collage', (fs) => {
    const imgs = fs.filter((f) => f.type.startsWith('image/'));
    if (imgs.length > 0) setFiles((p) => [...p, ...imgs]);
  });

  const exportCollage = async () => {
    if (files.length < 2) return;
    const imgs = await Promise.all(files.map(loadImageFromFile));
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d')!;
    if (layout === 'grid') {
      const cols = Math.ceil(Math.sqrt(imgs.length)), rows = Math.ceil(imgs.length / cols);
      const cell = 600;
      c.width = cols * cell + (cols + 1) * gap; c.height = rows * cell + (rows + 1) * gap;
      ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height);
      imgs.forEach((im, i) => {
        const col = i % cols, row = Math.floor(i / cols);
        const x = gap + col * (cell + gap), y = gap + row * (cell + gap);
        const s = Math.max(cell / im.naturalWidth, cell / im.naturalHeight);
        ctx.save(); ctx.beginPath(); ctx.rect(x, y, cell, cell); ctx.clip();
        ctx.drawImage(im, x + (cell - im.naturalWidth * s) / 2, y + (cell - im.naturalHeight * s) / 2, im.naturalWidth * s, im.naturalHeight * s);
        ctx.restore();
      });
    } else {
      const w = layout === 'row' ? imgs.reduce((s, im) => s + im.naturalWidth, 0) + gap * (imgs.length + 1) : Math.max(...imgs.map((im) => im.naturalWidth)) + gap * 2;
      const h = layout === 'col' ? imgs.reduce((s, im) => s + im.naturalHeight, 0) + gap * (imgs.length + 1) : Math.max(...imgs.map((im) => im.naturalHeight)) + gap * 2;
      c.width = w; c.height = h;
      ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
      let off = gap;
      imgs.forEach((im) => {
        if (layout === 'row') { ctx.drawImage(im, off, (h - im.naturalHeight) / 2); off += im.naturalWidth + gap; }
        else { ctx.drawImage(im, (w - im.naturalWidth) / 2, off); off += im.naturalHeight + gap; }
      });
    }
    downloadBlob(await canvasToBlob(c, 'image/png'), 'velocity-collage.png');
  };

  return (
    <div className="space-y-4">
      <Dropzone accept="image/*" multiple onFiles={(fs) => setFiles((p) => [...p, ...fs.filter((f) => f.type.startsWith('image/'))])} title="Drop 2+ photos to create a collage" />
      <Panel title={`Selected (${files.length})`}>
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <select value={layout} onChange={(e) => setLayout(e.target.value as typeof layout)} className="rounded-lg border border-[var(--border-app)] px-2.5 py-1.5">
            <option value="grid">Square Grid</option>
            <option value="row">Side-by-Side</option>
            <option value="col">Vertical Stack</option>
          </select>
          <label>Gap: <input type="number" min={0} max={80} value={gap} onChange={(e) => setGap(Number(e.target.value))} className="ml-1 w-16 rounded border border-[var(--border-app)] px-2 py-1" />px</label>
          <label className="flex items-center gap-1">Bg <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} className="h-7 w-9 rounded" /></label>
          <button onClick={() => setFiles([])} className="text-rose-400"><Trash2 className="inline h-3.5 w-3.5 mr-1" />Clear</button>
          <PrimaryButton disabled={files.length < 2} onClick={exportCollage} className="ml-auto">Export Collage PNG</PrimaryButton>
        </div>
      </Panel>
    </div>
  );
};

/* 8. Image Enhancer & Upscaler */
const ImageEnhancer: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [f, setF] = useState({ brightness: 105, contrast: 108, saturate: 110, grayscale: 0, sepia: 0 });
  const [upscale, setUpscale] = useState(1);

  useReceiveHandoffFile('image-enhancer', (f) => {
    setFile(f);
    setUrl(URL.createObjectURL(f));
  });

  const filterStr = `brightness(${f.brightness}%) contrast(${f.contrast}%) saturate(${f.saturate}%) grayscale(${f.grayscale}%) sepia(${f.sepia}%)`;

  const save = async () => {
    if (!file) return;
    const img = await loadImageFromFile(file);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth * upscale; c.height = img.naturalHeight * upscale;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.filter = filterStr;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    downloadBlob(await canvasToBlob(c, 'image/png'), `${stripExtension(file.name)}-enhanced.png`);
  };

  return (
    <div className="space-y-4">
      <Dropzone accept="image/*" onFiles={(fs) => { setFile(fs[0]); setUrl(URL.createObjectURL(fs[0])); }} title="Drop a photo to enhance & upscale locally" />
      {file && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Enhancement Controls">
            <div className="space-y-3 text-xs">
              {([['brightness', 'Brightness', 50, 180], ['contrast', 'Contrast', 50, 180], ['saturate', 'Saturation', 0, 200], ['grayscale', 'Grayscale', 0, 100], ['sepia', 'Sepia', 0, 100]] as const).map(([k, l, min, max]) => (
                <label key={k} className="flex items-center gap-3">
                  <span className="w-24">{l}</span>
                  <input type="range" min={min} max={max} value={f[k]} onChange={(e) => setF((p) => ({ ...p, [k]: Number(e.target.value) }))} className="flex-1" />
                  <span className="w-10 text-right font-mono">{f[k]}%</span>
                </label>
              ))}
              <label className="flex items-center gap-3 pt-1">
                <span className="w-24">Upscale</span>
                <select value={upscale} onChange={(e) => setUpscale(Number(e.target.value))} className="rounded-lg border border-[var(--border-app)] px-2.5 py-1">
                  <option value={1}>1x Original</option>
                  <option value={2}>2x High-Quality Smooth</option>
                </select>
              </label>
              <PrimaryButton onClick={save} className="mt-2">Export Enhanced PNG</PrimaryButton>
            </div>
          </Panel>
          <Panel title="Preview"><img src={url} alt="Enhanced" style={{ filter: filterStr }} className="max-h-72 w-full object-contain rounded-xl" /></Panel>
        </div>
      )}
    </div>
  );
};

/* 9. Privacy Blur Tool */
const PrivacyBlurTool: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const [hasImg, setHasImg] = useState(false);
  const [block, setBlock] = useState(14);
  const [file, setFile] = useState<File | null>(null);

  const load = async (f: File) => {
    setFile(f);
    const img = await loadImageFromFile(f);
    const c = canvasRef.current!;
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d')!.drawImage(img, 0, 0);
    setHasImg(true);
  };

  useReceiveHandoffFile('privacy-blur', (f) => {
    void load(f);
  });

  const pixelateBox = (x: number, y: number, w: number, h: number) => {
    const c = canvasRef.current!, ctx = c.getContext('2d')!;
    const data = ctx.getImageData(x, y, w, h);
    for (let py = 0; py < h; py += block) {
      for (let px = 0; px < w; px += block) {
        const idx = (py * w + px) * 4;
        ctx.fillStyle = `rgb(${data.data[idx]},${data.data[idx + 1]},${data.data[idx + 2]})`;
        ctx.fillRect(x + px, y + py, block, block);
      }
    }
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current!, r = c.getBoundingClientRect();
    startRef.current = { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
  };
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!startRef.current) return;
    const c = canvasRef.current!, r = c.getBoundingClientRect();
    const x2 = ((e.clientX - r.left) / r.width) * c.width, y2 = ((e.clientY - r.top) / r.height) * c.height;
    const x = Math.max(0, Math.floor(Math.min(startRef.current.x, x2)));
    const y = Math.max(0, Math.floor(Math.min(startRef.current.y, y2)));
    const w = Math.min(c.width - x, Math.ceil(Math.abs(x2 - startRef.current.x)));
    const h = Math.min(c.height - y, Math.ceil(Math.abs(y2 - startRef.current.y)));
    startRef.current = null;
    if (w > 4 && h > 4) pixelateBox(x, y, w, h);
  };

  return (
    <div className="space-y-4">
      <Dropzone accept="image/*" onFiles={(fs) => load(fs[0])} title="Drop a screenshot/photo, then drag boxes to pixelate sensitive areas" />
      <Panel
        title="Click & drag over faces, emails, or numbers"
        right={
          hasImg && file ? (
            <div className="flex gap-2 items-center text-xs">
              <label>Pixel size: {block}px <input type="range" min={6} max={32} value={block} onChange={(e) => setBlock(Number(e.target.value))} /></label>
              <button onClick={() => load(file)} className="rounded-xl border border-[var(--border-strong)] px-3 py-1.5">Reset</button>
              <PrimaryButton onClick={async () => downloadBlob(await canvasToBlob(canvasRef.current!, 'image/png'), `${stripExtension(file.name)}-censored.png`)}>Download PNG</PrimaryButton>
            </div>
          ) : null
        }
      >
        <canvas ref={canvasRef} onPointerDown={onDown} onPointerUp={onUp} className={`max-h-96 max-w-full cursor-crosshair rounded-xl touch-none ${hasImg ? 'block' : 'hidden'}`} />
        {!hasImg && <p className="text-xs text-slate-400">Upload an image above to blur/pixelate private data.</p>}
      </Panel>
    </div>
  );
};

/* 10. Image to Text (OCR) */
const ImageOcr: React.FC = () => {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const runOcr = async (fs: File[]) => {
    setBusy(true); setText('');
    try {
      const worker = await createWorker('eng');
      const { data } = await worker.recognize(fs[0]);
      await worker.terminate();
      setText(data.text);
    } finally {
      setBusy(false);
    }
  };

  useReceiveHandoffFile('image-ocr', (f) => {
    void runOcr([f]);
  });

  return (
    <div className="space-y-4">
      <Dropzone accept="image/*" onFiles={runOcr} title="Drop a screenshot, receipt, or photo of text to run local OCR" />
      {busy && <div className="flex items-center gap-2 text-xs text-[var(--accent)]"><Loader2 className="h-4 w-4 animate-spin" /> Running local OCR engine...</div>}
      {text && (
        <Panel title="Extracted Text" right={<div className="flex gap-2"><CopyButton text={text} /><PrimaryButton onClick={() => downloadText(text, 'ocr-text.txt')}>.TXT</PrimaryButton></div>}>
          <textarea readOnly rows={10} value={text} className="w-full rounded-xl border border-[var(--border-app)] p-3 text-xs" />
        </Panel>
      )}
    </div>
  );
};

/* 11. Scoopy Screenshot Studio */
const GRADIENTS = [
  ['Sunset', 'linear-gradient(135deg, #f97316, #ec4899)'],
  ['Ocean', 'linear-gradient(135deg, #6366f1, #06b6d4)'],
  ['Emerald', 'linear-gradient(135deg, #10b981, #0ea5e9)'],
  ['Midnight', 'linear-gradient(135deg, #1e1b4b, #312e81)'],
  ['Peach', 'linear-gradient(135deg, #fda4af, #fcd34d)'],
];

const ScoopyScreenshot: React.FC = () => {
  const [imgUrl, setImgUrl] = useState('');
  const [gradIdx, setGradIdx] = useState(1);
  const [pad, setPad] = useState(48);
  const [radius, setRadius] = useState(16);
  const [chrome, setChrome] = useState<'mac-dark' | 'mac-light' | 'none'>('mac-dark');
  const [caption, setCaption] = useState('');

  useReceiveHandoffFile('scoopy-screenshot', (f) => {
    setImgUrl(URL.createObjectURL(f));
  });

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const item = Array.from(e.clipboardData?.items || []).find((i) => i.type.startsWith('image/'));
      const f = item?.getAsFile();
      if (f) setImgUrl(URL.createObjectURL(f));
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  const exportPng = async (copyOnly = false) => {
    if (!imgUrl) return;
    const img = await loadImageFromUrl(imgUrl);
    const barH = chrome === 'none' ? 0 : 38;
    const w = img.naturalWidth + pad * 2;
    const h = img.naturalHeight + pad * 2 + barH + (caption ? 36 : 0);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d')!;
    const stops = [['#f97316','#ec4899'],['#6366f1','#06b6d4'],['#10b981','#0ea5e9'],['#1e1b4b','#312e81'],['#fda4af','#fcd34d']][gradIdx];
    const gr = ctx.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, stops[0]); gr.addColorStop(1, stops[1]);
    ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 20;
    ctx.beginPath();
    ctx.roundRect(pad, pad, img.naturalWidth, img.naturalHeight + barH, radius);
    ctx.fillStyle = chrome === 'mac-light' ? '#f8fafc' : '#0f172a';
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(pad, pad, img.naturalWidth, img.naturalHeight + barH, radius);
    ctx.clip();
    if (chrome !== 'none') {
      ctx.fillStyle = chrome === 'mac-light' ? '#f1f5f9' : '#1e293b';
      ctx.fillRect(pad, pad, img.naturalWidth, barH);
      ['#ef4444', '#f59e0b', '#22c55e'].forEach((col, i) => {
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(pad + 20 + i * 20, pad + barH / 2, 6, 0, Math.PI * 2); ctx.fill();
      });
    }
    ctx.drawImage(img, pad, pad + barH);
    ctx.restore();

    if (caption) {
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(caption, w / 2, h - 18);
    }

    const blob = await canvasToBlob(c, 'image/png');
    if (copyOnly) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    } else {
      downloadBlob(blob, 'scoopy-screenshot.png');
    }
  };

  return (
    <div className="space-y-4">
      <Dropzone compact accept="image/*" onFiles={(fs) => setImgUrl(URL.createObjectURL(fs[0]))} title="Drop a screenshot or press Ctrl+V to paste directly from clipboard" />
      <Panel title="Studio Controls">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="flex gap-1.5">
            {GRADIENTS.map(([name, g], i) => (
              <button key={name} onClick={() => setGradIdx(i)} style={{ background: g }} title={name} className={`h-7 w-7 rounded-lg border-2 ${gradIdx === i ? 'border-white scale-110' : 'border-transparent'}`} />
            ))}
          </div>
          <label>Padding: {pad}px <input type="range" min={16} max={96} value={pad} onChange={(e) => setPad(Number(e.target.value))} className="ml-1 align-middle" /></label>
          <label>Radius: {radius}px <input type="range" min={0} max={32} value={radius} onChange={(e) => setRadius(Number(e.target.value))} className="ml-1 align-middle" /></label>
          <select value={chrome} onChange={(e) => setChrome(e.target.value as typeof chrome)} className="rounded-lg border border-[var(--border-app)] px-2.5 py-1.5">
            <option value="mac-dark">macOS Dark Frame</option>
            <option value="mac-light">macOS Light Frame</option>
            <option value="none">No Window Bar</option>
          </select>
          <input value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Optional caption..." className="rounded-lg border border-[var(--border-app)] px-2.5 py-1.5" />
          <div className="ml-auto flex gap-2">
            <button disabled={!imgUrl} onClick={() => exportPng(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] px-3 py-2 font-semibold disabled:opacity-40"><Copy className="h-3.5 w-3.5" /> Copy Image</button>
            <PrimaryButton disabled={!imgUrl} onClick={() => exportPng(false)} icon={<Download className="h-3.5 w-3.5" />}>Export PNG</PrimaryButton>
          </div>
        </div>
      </Panel>
      {imgUrl && (
        <div className="flex justify-center rounded-2xl p-8 overflow-auto" style={{ background: GRADIENTS[gradIdx][1], padding: Math.max(20, pad / 2) }}>
          <div className="overflow-hidden shadow-2xl" style={{ borderRadius: radius }}>
            {chrome !== 'none' && (
              <div className={`flex items-center gap-1.5 px-3 py-2 ${chrome === 'mac-light' ? 'bg-slate-100' : 'bg-[var(--bg-muted)]'}`}>
                <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
              </div>
            )}
            <img src={imgUrl} alt="Scoopy preview" className="max-h-80 block" />
          </div>
        </div>
      )}
    </div>
  );
};

/* 12. Grid Splitter & Favicons */
const GridFaviconTool: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [cols, setCols] = useState(3);
  const [rows, setRows] = useState(3);

  useReceiveHandoffFile('grid-favicon', (f) => {
    setFile(f);
  });

  const exportGrid = async () => {
    if (!file) return;
    const img = await loadImageFromFile(file);
    const tw = Math.floor(img.naturalWidth / cols), th = Math.floor(img.naturalHeight / rows);
    const zip = new JSZip();
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const cv = document.createElement('canvas'); cv.width = tw; cv.height = th;
      cv.getContext('2d')!.drawImage(img, c * tw, r * th, tw, th, 0, 0, tw, th);
      zip.file(`tile-${r + 1}-${c + 1}.png`, await canvasToBlob(cv, 'image/png'));
    }
    downloadBlob(await zip.generateAsync({ type: 'blob' }), 'grid-tiles.zip');
  };

  const exportFavicons = async () => {
    if (!file) return;
    const img = await loadImageFromFile(file);
    const zip = new JSZip();
    for (const s of [16, 32, 48, 64, 180, 192, 512]) {
      const cv = document.createElement('canvas'); cv.width = s; cv.height = s;
      cv.getContext('2d')!.drawImage(img, 0, 0, s, s);
      zip.file(s === 180 ? 'apple-touch-icon.png' : `favicon-${s}x${s}.png`, await canvasToBlob(cv, 'image/png'));
    }
    downloadBlob(await zip.generateAsync({ type: 'blob' }), 'favicons-pack.zip');
  };

  return (
    <div className="space-y-4">
      <Dropzone accept="image/*" onFiles={(fs) => setFile(fs[0])} title="Drop an image for Grid Slicing or Favicon Pack generation" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Panel title="Grid Slicer (Instagram / Tiles)">
          <div className="flex items-center gap-3 text-xs">
            <input type="number" min={1} max={9} value={cols} onChange={(e) => setCols(Number(e.target.value))} className="w-16 rounded border border-[var(--border-app)] px-2 py-1" /> ×
            <input type="number" min={1} max={9} value={rows} onChange={(e) => setRows(Number(e.target.value))} className="w-16 rounded border border-[var(--border-app)] px-2 py-1" />
            <PrimaryButton disabled={!file} onClick={exportGrid} className="ml-auto">Export Grid ZIP</PrimaryButton>
          </div>
        </Panel>
        <Panel title="Website Favicon Pack">
          <p className="text-xs text-slate-400 mb-3">Exports 16, 32, 48, 64, 180, 192 & 512px PNGs.</p>
          <PrimaryButton disabled={!file} onClick={exportFavicons}>Export Favicon ZIP</PrimaryButton>
        </Panel>
      </div>
    </div>
  );
};

export default function ImageToolkit({ toolId }: { toolId: string }) {
  switch (toolId) {
    case 'image-editor': return <ImageEditorTool />;
    case 'image-compressor': return <ImageCompressor />;
    case 'image-resizer': return <ImageResizer />;
    case 'image-cropper': return <ImageCropper />;
    case 'image-converter': return <ImageConverter />;
    case 'bg-remover': return <BackgroundRemover />;
    case 'passport-photo': return <PassportPhotoMaker />;
    case 'photo-collage': return <PhotoCollage />;
    case 'image-enhancer': return <ImageEnhancer />;
    case 'privacy-blur': return <PrivacyBlurTool />;
    case 'image-ocr': return <ImageOcr />;
    case 'scoopy-screenshot': return <ScoopyScreenshot />;
    case 'grid-favicon': return <GridFaviconTool />;
    default: return <ImageCompressor />;
  }
}

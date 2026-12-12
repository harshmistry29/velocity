import React, { useRef, useState } from 'react';
import JSZip from 'jszip';
import { FileArchive, Loader2, Mic, Monitor, Square, Trash2 } from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { Panel, PrimaryButton } from '../../components/UiPrimitives';
import { useReceiveHandoffFile, useReceiveHandoffFiles } from '../../context/ToolHandoffContext';
import {
  detectMagicSignature,
  downloadBlob,
  formatBytes,
  getExtension,
  stripExtension,
} from '../../utils/fileHelpers';
import { sha256Hex } from '../../utils/cryptoHelpers';
import { encodeAnimatedGif } from '../../utils/gifEncoder';

/* 1. ZIP / UNZIP */
const ZipUnzipTool: React.FC = () => {
  const [files, setFiles] = useState<File[]>([]);
  const [entries, setEntries] = useState<{ name: string; dir: boolean; obj: JSZip.JSZipObject }[]>([]);

  const makeZip = async () => {
    if (!files.length) return;
    const z = new JSZip();
    for (const f of files) z.file(f.name, await f.arrayBuffer());
    downloadBlob(await z.generateAsync({ type: 'blob', compression: 'DEFLATE' }), 'velocity-bundle.zip');
  };

  const openZip = async (fs: File[]) => {
    const z = await JSZip.loadAsync(await fs[0].arrayBuffer());
    const list: { name: string; dir: boolean; obj: JSZip.JSZipObject }[] = [];
    z.forEach((name, obj) => list.push({ name, dir: obj.dir, obj }));
    setEntries(list);
  };

  useReceiveHandoffFiles('zip-unzip', (fs) => {
    if (fs.length === 1 && fs[0].name.toLowerCase().endsWith('.zip')) {
      void openZip(fs);
    } else if (fs.length > 0) {
      setFiles((p) => [...p, ...fs]);
    }
  });

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Create ZIP Archive" right={<PrimaryButton disabled={!files.length} onClick={makeZip}>Create ZIP ({files.length})</PrimaryButton>}>
        <Dropzone compact multiple onFiles={(fs) => setFiles((p) => [...p, ...fs])} title="Drop files to compress into .zip" />
        {files.length > 0 && (
          <div className="mt-3 max-h-48 overflow-auto space-y-1 text-xs">
            {files.map((f, i) => (
              <div key={i} className="flex justify-between rounded bg-[var(--bg-muted)] px-3 py-1.5">
                <span className="truncate">{f.name} ({formatBytes(f.size)})</span>
                <button onClick={() => setFiles((p) => p.filter((_, idx) => idx !== i))} className="text-rose-500"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            ))}
          </div>
        )}
      </Panel>
      <Panel title="Extract / Inspect ZIP">
        <Dropzone compact accept=".zip,application/zip" onFiles={openZip} title="Drop a .zip file to extract" />
        {entries.length > 0 && (
          <div className="mt-3 max-h-52 overflow-auto space-y-1 text-xs">
            {entries.map((e) => (
              <div key={e.name} className="flex items-center justify-between rounded bg-[var(--bg-muted)] px-3 py-1.5">
                <span className="flex items-center gap-1.5 truncate font-mono"><FileArchive className="h-3.5 w-3.5 text-amber-400 shrink-0" />{e.name}</span>
                {!e.dir && <button onClick={async () => downloadBlob(await e.obj.async('blob'), e.name.split('/').pop() || 'file')} className="text-[var(--accent)] font-semibold">Extract</button>}
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
};

/* 2. File Type Magic-Byte Detector */
const FileTypeDetector: React.FC = () => {
  const [info, setInfo] = useState<{ name: string; ext: string; size: number; detected: ReturnType<typeof detectMagicSignature>; hex: string } | null>(null);

  const inspect = async (fs: File[]) => {
    const f = fs[0];
    const slice = new Uint8Array(await f.slice(0, 32).arrayBuffer());
    setInfo({
      name: f.name,
      ext: getExtension(f.name) || 'none',
      size: f.size,
      detected: detectMagicSignature(slice),
      hex: Array.from(slice.slice(0, 16)).map((b) => b.toString(16).padStart(2, '0')).join(' ').toUpperCase(),
    });
  };

  useReceiveHandoffFile('file-type-detector', (f) => {
    void inspect([f]);
  });

  return (
    <div className="space-y-4">
      <Dropzone onFiles={inspect} title="Drop any file (even without extension) to detect its true binary format" />
      {info && (
        <Panel title={info.name}>
          <div className="grid gap-3 sm:grid-cols-2 text-xs">
            <div className="rounded-xl bg-indigo-500/10 p-3"><div>Detected Format</div><div className="mt-1 text-base font-bold text-[var(--accent)]">{info.detected.type}</div></div>
            <div className="rounded-xl bg-[var(--bg-muted)] p-3"><div>MIME / True Extension</div><div className="mt-1 font-mono font-bold">{info.detected.mime} (.{info.detected.ext})</div></div>
            <div className="rounded-xl bg-[var(--bg-muted)] p-3"><div>Declared Ext / Size</div><div className="mt-1 font-mono">.{info.ext} • {formatBytes(info.size)}</div></div>
            <div className="rounded-xl bg-[var(--bg-muted)] p-3"><div>Magic Header Hex (16B)</div><div className="mt-1 font-mono">{info.hex}</div></div>
          </div>
        </Panel>
      )}
    </div>
  );
};

/* 3. Bulk File Renamer */
const BulkRenamer: React.FC = () => {
  const [files, setFiles] = useState<File[]>([]);
  const [prefix, setPrefix] = useState('item-');
  const [find, setFind] = useState('');
  const [rep, setRep] = useState('');
  const [numStart, setNumStart] = useState(1);
  const [addNum, setAddNum] = useState(true);

  useReceiveHandoffFiles('bulk-renamer', (fs) => {
    if (fs.length > 0) setFiles((p) => [...p, ...fs]);
  });

  const preview = files.map((f, i) => {
    const ext = getExtension(f.name);
    let base = stripExtension(f.name);
    if (find) base = base.split(find).join(rep);
    const num = addNum ? `-${String(numStart + i).padStart(3, '0')}` : '';
    return { orig: f, nextName: `${prefix}${base}${num}${ext ? `.${ext}` : ''}` };
  });

  const exportZip = async () => {
    const zip = new JSZip();
    for (const r of preview) zip.file(r.nextName, await r.orig.arrayBuffer());
    downloadBlob(await zip.generateAsync({ type: 'blob' }), 'renamed-files.zip');
  };

  return (
    <div className="space-y-4">
      <Dropzone multiple onFiles={(fs) => setFiles((p) => [...p, ...fs])} title="Drop files to bulk rename & download as ZIP" />
      <Panel title="Rename Rules" right={<PrimaryButton disabled={!files.length} onClick={exportZip}>Export Renamed ZIP</PrimaryButton>}>
        <div className="flex flex-wrap gap-3 text-xs mb-3">
          <input value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="Prefix" className="w-28 rounded-lg border border-[var(--border-app)] px-2.5 py-1.5" />
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find text" className="w-28 rounded-lg border border-[var(--border-app)] px-2.5 py-1.5" />
          <input value={rep} onChange={(e) => setRep(e.target.value)} placeholder="Replace with" className="w-28 rounded-lg border border-[var(--border-app)] px-2.5 py-1.5" />
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={addNum} onChange={(e) => setAddNum(e.target.checked)} /> Number from <input type="number" value={numStart} onChange={(e) => setNumStart(Number(e.target.value))} className="w-14 rounded border border-[var(--border-app)] px-1.5 py-1" /></label>
        </div>
        <div className="max-h-52 overflow-auto space-y-1 text-xs font-mono">
          {preview.map((r, i) => (
            <div key={i} className="flex justify-between rounded bg-[var(--bg-muted)] px-3 py-1">
              <span className="truncate max-w-[44%] text-slate-400">{r.orig.name}</span><span>→</span><span className="truncate max-w-[44%] text-emerald-400">{r.nextName}</span>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
};

/* 4. Duplicate File Finder (SHA-256) */
const DuplicateFinder: React.FC = () => {
  const [groups, setGroups] = useState<{ hash: string; size: number; files: File[] }[]>([]);
  const [total, setTotal] = useState(0);

  const scan = async (fs: File[]) => {
    setTotal(fs.length);
    const map = new Map<string, File[]>();
    for (const f of fs) {
      const h = await sha256Hex(await f.arrayBuffer());
      map.set(h, [...(map.get(h) || []), f]);
    }
    setGroups([...map.entries()].filter(([, arr]) => arr.length > 1).map(([hash, files]) => ({ hash, size: files[0].size, files })));
  };

  useReceiveHandoffFiles('duplicate-finder', (fs) => {
    if (fs.length > 0) void scan(fs);
  });

  return (
    <div className="space-y-4">
      <Dropzone multiple onFiles={scan} title="Drop multiple files to find exact SHA-256 duplicates locally" />
      {total > 0 && (
        <Panel title={`Scanned ${total} files • ${groups.length} duplicate groups found`}>
          {groups.length === 0 ? (
            <p className="text-xs text-emerald-400">Zero exact duplicates found!</p>
          ) : (
            <div className="space-y-2.5 text-xs">
              {groups.map((g) => (
                <div key={g.hash} className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
                  <div className="font-bold text-amber-400">{g.files.length} identical copies ({formatBytes(g.size)} each)</div>
                  <div className="mt-1 space-y-0.5 font-mono text-slate-300">{g.files.map((f, i) => <div key={i}>• {f.name}</div>)}</div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}
    </div>
  );
};

/* 5. File Splitter & Joiner */
const FileSplitterJoiner: React.FC = () => {
  const [chunkMb, setChunkMb] = useState(5);
  const [partsToJoin, setPartsToJoin] = useState<File[]>([]);

  const splitFile = async (fs: File[]) => {
    const f = fs[0];
    const chunkBytes = Math.max(1, chunkMb) * 1024 * 1024;
    const zip = new JSZip();
    let idx = 1;
    for (let off = 0; off < f.size; off += chunkBytes) {
      zip.file(`${f.name}.part${String(idx++).padStart(3, '0')}`, f.slice(off, off + chunkBytes));
    }
    downloadBlob(await zip.generateAsync({ type: 'blob' }), `${f.name}-parts.zip`);
  };

  useReceiveHandoffFile('file-splitter', (f) => {
    void splitFile([f]);
  });

  const joinParts = async () => {
    if (!partsToJoin.length) return;
    const sorted = [...partsToJoin].sort((a, b) => a.name.localeCompare(b.name));
    const buffers = await Promise.all(sorted.map((p) => p.arrayBuffer()));
    const origName = sorted[0].name.replace(/\.part\d+$/, '') || 'rejoined-file';
    downloadBlob(new Blob(buffers), origName);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Split Large File into Parts (ZIP)">
        <label className="block text-xs mb-3">Chunk Size (MB): <input type="number" min={1} max={500} value={chunkMb} onChange={(e) => setChunkMb(Number(e.target.value))} className="ml-2 w-20 rounded border border-[var(--border-app)] px-2 py-1" /></label>
        <Dropzone compact onFiles={splitFile} title="Drop a file to split into numbered parts" />
      </Panel>
      <Panel title="Join Split Parts Back Together" right={<PrimaryButton disabled={!partsToJoin.length} onClick={joinParts}>Join ({partsToJoin.length} parts)</PrimaryButton>}>
        <Dropzone compact multiple onFiles={(fs) => setPartsToJoin(fs)} title="Drop .part001, .part002... files in bulk" />
      </Panel>
    </div>
  );
};

/* Helper: Record trimmed/re-encoded video via native HTMLVideoElement + Canvas + MediaRecorder */
async function transcodeVideoSegment(
  file: File,
  opts: { startSec: number; endSec: number; scale: number; bps: number }
): Promise<Blob> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = url;
  video.muted = true;
  await new Promise<void>((res, rej) => {
    video.onloadedmetadata = () => res();
    video.onerror = () => rej(new Error('Could not decode video format in browser'));
  });
  const w = Math.max(160, Math.round(video.videoWidth * opts.scale));
  const h = Math.max(90, Math.round(video.videoHeight * opts.scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const stream = canvas.captureStream(30);
  const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: opts.bps });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };

  const end = opts.endSec > opts.startSec ? Math.min(video.duration, opts.endSec) : video.duration;
  video.currentTime = Math.max(0, opts.startSec);
  await new Promise<void>((res) => { video.onseeked = () => res(); });

  rec.start();
  await video.play();

  await new Promise<void>((res) => {
    const draw = () => {
      if (video.paused || video.ended || video.currentTime >= end) {
        video.pause();
        rec.stop();
        res();
        return;
      }
      ctx.drawImage(video, 0, 0, w, h);
      requestAnimationFrame(draw);
    };
    draw();
  });

  const blob = await new Promise<Blob>((res) => { rec.onstop = () => res(new Blob(chunks, { type: 'video/webm' })); });
  URL.revokeObjectURL(url);
  return blob;
}

/* 6. Video Compressor */
const VideoCompressor: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [scale, setScale] = useState(0.5);
  const [kbps, setKbps] = useState(800);
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<Blob | null>(null);

  const run = async () => {
    if (!file) return;
    setBusy(true); setOut(null);
    try {
      setOut(await transcodeVideoSegment(file, { startSec: 0, endSec: 99999, scale, bps: kbps * 1000 }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Dropzone accept="video/*" onFiles={(fs) => { setFile(fs[0]); setOut(null); }} title="Drop an MP4 / WebM video to compress locally in real-time" />
      {file && (
        <Panel title={`${file.name} (${formatBytes(file.size)})`}>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <select value={scale} onChange={(e) => setScale(Number(e.target.value))} className="rounded-lg border border-[var(--border-app)] px-2.5 py-1.5">
              <option value={1}>Original Resolution</option>
              <option value={0.75}>75% Resolution</option>
              <option value={0.5}>50% Resolution</option>
            </select>
            <label>Bitrate: <strong>{kbps} kbps</strong><input type="range" min={250} max={4000} step={250} value={kbps} onChange={(e) => setKbps(Number(e.target.value))} className="ml-2 align-middle" /></label>
            <PrimaryButton disabled={busy} onClick={run} className="ml-auto">{busy ? 'Compressing (playing clip)...' : 'Compress to WebM'}</PrimaryButton>
          </div>
          {busy && <p className="mt-2 text-xs text-[var(--accent)]"><Loader2 className="inline h-3.5 w-3.5 animate-spin mr-1" /> Encoding video locally in browser...</p>}
          {out && (
            <div className="mt-3 flex items-center justify-between rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs">
              <span>Compressed: <strong>{formatBytes(out.size)}</strong> (from {formatBytes(file.size)})</span>
              <PrimaryButton onClick={() => downloadBlob(out, `${stripExtension(file.name)}-compressed.webm`)}>Download WebM</PrimaryButton>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
};

/* 7. Video Trimmer */
const VideoTrimmer: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState('');
  const [duration, setDuration] = useState(0);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(5);
  const [busy, setBusy] = useState(false);

  const onFile = (fs: File[]) => {
    setFile(fs[0]);
    setUrl(URL.createObjectURL(fs[0]));
  };

  const trim = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const blob = await transcodeVideoSegment(file, { startSec: start, endSec: end, scale: 1, bps: 2500000 });
      downloadBlob(blob, `${stripExtension(file.name)}-trimmed.webm`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Dropzone accept="video/*" onFiles={onFile} title="Drop a video to trim start/end timestamps locally" />
      {url && (
        <Panel title={`Duration: ${duration.toFixed(1)}s`}>
          <video src={url} controls onLoadedMetadata={(e) => { const d = e.currentTarget.duration; setDuration(d); setEnd(Math.min(10, Math.round(d))); }} className="mb-4 max-h-72 w-full rounded-xl bg-black" />
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label>Start (s): <input type="number" min={0} step={0.5} value={start} onChange={(e) => setStart(Number(e.target.value))} className="ml-1 w-20 rounded border border-[var(--border-app)] px-2 py-1" /></label>
            <label>End (s): <input type="number" min={0.5} step={0.5} value={end} onChange={(e) => setEnd(Number(e.target.value))} className="ml-1 w-20 rounded border border-[var(--border-app)] px-2 py-1" /></label>
            <PrimaryButton disabled={busy} onClick={trim} className="ml-auto">{busy ? 'Trimming...' : 'Export Trimmed Clip'}</PrimaryButton>
          </div>
        </Panel>
      )}
    </div>
  );
};

/* 8. Video to Animated GIF & WebM */
const VideoConverter: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [fps, setFps] = useState(8);
  const [width, setWidth] = useState(360);
  const [maxSec, setMaxSec] = useState(5);
  const [busy, setBusy] = useState(false);

  const toGif = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const url = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.src = url; video.muted = true;
      await new Promise<void>((res) => { video.onloadedmetadata = () => res(); });
      const h = Math.round((video.videoHeight / video.videoWidth) * width);
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      const totalDur = Math.min(video.duration, maxSec);
      const totalFrames = Math.max(2, Math.floor(totalDur * fps));
      const frames: ImageData[] = [];
      for (let i = 0; i < totalFrames; i++) {
        video.currentTime = (i / fps);
        await new Promise<void>((res) => { video.onseeked = () => res(); });
        ctx.drawImage(video, 0, 0, width, h);
        frames.push(ctx.getImageData(0, 0, width, h));
      }
      URL.revokeObjectURL(url);
      const gif = encodeAnimatedGif(frames, width, h, Math.round(100 / fps));
      downloadBlob(gif, `${stripExtension(file.name)}.gif`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Dropzone accept="video/*" onFiles={(fs) => setFile(fs[0])} title="Drop a short video clip to convert into a looping Animated GIF" />
      <Panel title="GIF Options">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <label>Width: <input type="number" min={160} max={720} step={40} value={width} onChange={(e) => setWidth(Number(e.target.value))} className="ml-1 w-20 rounded border border-[var(--border-app)] px-2 py-1" />px</label>
          <label>FPS: <input type="number" min={4} max={15} value={fps} onChange={(e) => setFps(Number(e.target.value))} className="ml-1 w-16 rounded border border-[var(--border-app)] px-2 py-1" /></label>
          <label>Max Length (s): <input type="number" min={1} max={15} value={maxSec} onChange={(e) => setMaxSec(Number(e.target.value))} className="ml-1 w-16 rounded border border-[var(--border-app)] px-2 py-1" /></label>
          <PrimaryButton disabled={!file || busy} onClick={toGif} className="ml-auto">{busy ? 'Encoding GIF...' : 'Convert to GIF'}</PrimaryButton>
        </div>
      </Panel>
    </div>
  );
};

/* 9. Audio Trimmer & WAV Converter */
function audioBufferToWav(buffer: AudioBuffer): Blob {
  const numCh = buffer.numberOfChannels, rate = buffer.sampleRate, len = buffer.length;
  const bytes = numCh * len * 2;
  const ab = new ArrayBuffer(44 + bytes);
  const v = new DataView(ab);
  const str = (off: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, numCh, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * numCh * 2, true); v.setUint16(32, numCh * 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, bytes, true);
  let off = 44;
  for (let i = 0; i < len; i++) {
    for (let ch = 0; ch < numCh; ch++) {
      const s = Math.max(-1, Math.min(1, buffer.getChannelData(ch)[i]));
      v.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      off += 2;
    }
  }
  return new Blob([ab], { type: 'audio/wav' });
}

const AudioEditor: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [duration, setDuration] = useState(0);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(10);
  const [url, setUrl] = useState('');

  const onFile = async (fs: File[]) => {
    setFile(fs[0]);
    setUrl(URL.createObjectURL(fs[0]));
    const ctx = new AudioContext();
    const buf = await ctx.decodeAudioData(await fs[0].arrayBuffer());
    setDuration(buf.duration);
    setEnd(Math.min(15, Number(buf.duration.toFixed(1))));
    ctx.close();
  };

  const exportWav = async () => {
    if (!file) return;
    const ctx = new AudioContext();
    const src = await ctx.decodeAudioData(await file.arrayBuffer());
    const sIdx = Math.floor(Math.max(0, start) * src.sampleRate);
    const eIdx = Math.min(src.length, Math.floor(Math.max(start + 0.1, end) * src.sampleRate));
    const trimmed = ctx.createBuffer(src.numberOfChannels, Math.max(1, eIdx - sIdx), src.sampleRate);
    for (let ch = 0; ch < src.numberOfChannels; ch++) {
      trimmed.copyToChannel(src.getChannelData(ch).subarray(sIdx, eIdx), ch);
    }
    downloadBlob(audioBufferToWav(trimmed), `${stripExtension(file.name)}-trimmed.wav`);
    ctx.close();
  };

  return (
    <div className="space-y-4">
      <Dropzone accept="audio/*" onFiles={onFile} title="Drop an MP3, WAV, OGG, or M4A audio file to trim & convert to WAV" />
      {file && (
        <Panel title={`${file.name} (${duration.toFixed(1)}s)`}>
          <audio src={url} controls className="mb-4 w-full" />
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label>Start (s): <input type="number" min={0} step={0.5} value={start} onChange={(e) => setStart(Number(e.target.value))} className="ml-1 w-20 rounded border border-[var(--border-app)] px-2 py-1" /></label>
            <label>End (s): <input type="number" min={0.5} step={0.5} value={end} onChange={(e) => setEnd(Number(e.target.value))} className="ml-1 w-20 rounded border border-[var(--border-app)] px-2 py-1" /></label>
            <PrimaryButton onClick={exportWav} className="ml-auto">Export Trimmed WAV</PrimaryButton>
          </div>
        </Panel>
      )}
    </div>
  );
};

/* 10. Voice & Screen Recorder */
const VoiceScreenRecorder: React.FC = () => {
  const [recState, setRecState] = useState<'idle' | 'mic' | 'screen'>('idle');
  const [recordings, setRecordings] = useState<{ label: string; url: string; blob: Blob; ext: string }[]>([]);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const startRec = async (mode: 'mic' | 'screen') => {
    const stream = mode === 'mic'
      ? await navigator.mediaDevices.getUserMedia({ audio: true })
      : await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    streamRef.current = stream;
    const chunks: Blob[] = [];
    const mr = new MediaRecorder(stream);
    mr.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    mr.onstop = () => {
      const mime = mode === 'mic' ? 'audio/webm' : 'video/webm';
      const blob = new Blob(chunks, { type: mime });
      setRecordings((p) => [{ label: `${mode === 'mic' ? 'Voice Memo' : 'Screen Recording'} (${new Date().toLocaleTimeString()})`, url: URL.createObjectURL(blob), blob, ext: 'webm' }, ...p]);
      stream.getTracks().forEach((t) => t.stop());
      setRecState('idle');
    };
    mediaRecRef.current = mr;
    mr.start();
    setRecState(mode);
  };

  const stopRec = () => mediaRecRef.current?.stop();

  return (
    <div className="space-y-4">
      <Panel title="Local Recorder (Zero Server • Zero Watermark)">
        <div className="flex flex-wrap gap-3">
          {recState === 'idle' ? (
            <>
              <PrimaryButton onClick={() => startRec('mic')} icon={<Mic className="h-4 w-4" />}>Record Microphone</PrimaryButton>
              <PrimaryButton onClick={() => startRec('screen')} icon={<Monitor className="h-4 w-4" />} className="bg-rose-600 hover:bg-rose-500">Record Screen / Tab</PrimaryButton>
            </>
          ) : (
            <button onClick={stopRec} className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-xs font-bold text-white animate-pulse">
              <Square className="h-4 w-4 fill-white" /> Stop Recording ({recState})
            </button>
          )}
        </div>
      </Panel>
      {recordings.map((r, i) => (
        <Panel key={i} title={r.label} right={<PrimaryButton onClick={() => downloadBlob(r.blob, `velocity-${i + 1}.${r.ext}`)}>Download .WEBM</PrimaryButton>}>
          {r.label.startsWith('Voice') ? <audio src={r.url} controls className="w-full" /> : <video src={r.url} controls className="max-h-72 w-full rounded-xl bg-black" />}
        </Panel>
      ))}
    </div>
  );
};

export default function FilesMediaToolkit({ toolId }: { toolId: string }) {
  switch (toolId) {
    case 'zip-unzip': return <ZipUnzipTool />;
    case 'file-type-detector': return <FileTypeDetector />;
    case 'bulk-renamer': return <BulkRenamer />;
    case 'duplicate-finder': return <DuplicateFinder />;
    case 'file-splitter': return <FileSplitterJoiner />;
    case 'video-compressor': return <VideoCompressor />;
    case 'video-trimmer': return <VideoTrimmer />;
    case 'video-converter': return <VideoConverter />;
    case 'audio-editor': return <AudioEditor />;
    case 'voice-recorder': return <VoiceScreenRecorder />;
    default: return <ZipUnzipTool />;
  }
}

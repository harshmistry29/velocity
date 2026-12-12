import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { Camera } from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { CopyButton, Panel, PrimaryButton, StatCard } from '../../components/UiPrimitives';
import { useReceiveHandoffFile } from '../../context/ToolHandoffContext';
import { downloadText, loadImageFromFile } from '../../utils/fileHelpers';

/* 1. QR Code Generator */
const QrGenerator: React.FC = () => {
  const [text, setText] = useState('https://velocity.local');
  const [fg, setFg] = useState('#0f172a');
  const [bg, setBg] = useState('#ffffff');
  const [png, setPng] = useState('');
  const [svg, setSvg] = useState('');

  useEffect(() => {
    if (!text) return;
    QRCode.toDataURL(text, { width: 320, margin: 2, color: { dark: fg, light: bg } }).then(setPng).catch(() => {});
    QRCode.toString(text, { type: 'svg', margin: 2, color: { dark: fg, light: bg } }).then(setSvg).catch(() => {});
  }, [text, fg, bg]);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="QR Content">
        <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} className="w-full rounded-xl border border-[var(--border-app)] p-3 text-sm mb-3" />
        <div className="flex gap-4 text-xs">
          <label className="flex items-center gap-2">Dark <input type="color" value={fg} onChange={(e) => setFg(e.target.value)} className="h-7 w-9 rounded" /></label>
          <label className="flex items-center gap-2">Light <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} className="h-7 w-9 rounded" /></label>
        </div>
      </Panel>
      <Panel title="QR Preview">
        {png && (
          <div className="flex flex-col items-center gap-3">
            <img src={png} alt="QR" className="h-48 w-48 rounded-xl border border-[var(--border-strong)]" />
            <div className="flex gap-2 text-xs">
              <a href={png} download="velocity-qr.png" className="rounded-xl bg-[var(--accent)] px-4 py-2 font-semibold text-white">Download PNG</a>
              <button onClick={() => downloadText(svg, 'velocity-qr.svg', 'image/svg+xml')} className="rounded-xl border border-[var(--border-strong)] px-4 py-2 font-semibold">SVG</button>
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
};

/* 2. Wi-Fi QR Card */
const WifiQrMaker: React.FC = () => {
  const [ssid, setSsid] = useState('HomeNetwork');
  const [pass, setPass] = useState('');
  const [enc, setEnc] = useState<'WPA' | 'WEP' | 'nopass'>('WPA');
  const [png, setPng] = useState('');

  const payload = `WIFI:T:${enc};S:${ssid};P:${enc === 'nopass' ? '' : pass};;`;
  useEffect(() => { QRCode.toDataURL(payload, { width: 300, margin: 2 }).then(setPng).catch(() => {}); }, [payload]);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Wi-Fi Credentials">
        <div className="space-y-3 text-xs">
          <label className="block">SSID<input value={ssid} onChange={(e) => setSsid(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>
          <label className="block">Security
            <select value={enc} onChange={(e) => setEnc(e.target.value as typeof enc)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] px-3 py-2">
              <option value="WPA">WPA / WPA2 / WPA3</option><option value="WEP">WEP</option><option value="nopass">Open</option>
            </select>
          </label>
          {enc !== 'nopass' && <label className="block">Password<input value={pass} onChange={(e) => setPass(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>}
        </div>
      </Panel>
      <Panel title="Scan to Connect">
        {png && (
          <div className="flex flex-col items-center gap-3">
            <img src={png} alt="WiFi QR" className="h-48 w-48 rounded-xl bg-white p-2" />
            <a href={png} download={`wifi-${ssid}.png`} className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white">Download Wi-Fi Card</a>
          </div>
        )}
      </Panel>
    </div>
  );
};

/* 3. QR Code Scanner (Image + Webcam via jsQR) */
const QrScanner: React.FC = () => {
  const [decoded, setDecoded] = useState('');
  const [scanningCam, setScanningCam] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const scanFile = async (fs: File[]) => {
    const img = await loadImageFromFile(fs[0]);
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d')!; ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, c.width, c.height);
    const res = jsQR(data.data, c.width, c.height);
    setDecoded(res ? res.data : 'No QR code detected in image.');
  };

  const stopCam = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    setScanningCam(false);
  };

  const startCam = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    streamRef.current = stream;
    setScanningCam(true);
    setTimeout(() => {
      const v = videoRef.current;
      if (!v) return;
      v.srcObject = stream;
      v.play();
      const c = document.createElement('canvas');
      const ctx = c.getContext('2d')!;
      const loop = () => {
        if (!streamRef.current?.active) return;
        if (v.readyState === v.HAVE_ENOUGH_DATA) {
          c.width = v.videoWidth; c.height = v.videoHeight;
          ctx.drawImage(v, 0, 0);
          const d = ctx.getImageData(0, 0, c.width, c.height);
          const res = jsQR(d.data, c.width, c.height);
          if (res) { setDecoded(res.data); stopCam(); return; }
        }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }, 100);
  };

  useEffect(() => () => stopCam(), []);

  return (
    <div className="space-y-4">
      <Dropzone accept="image/*" onFiles={scanFile} title="Drop a QR code screenshot or photo to decode offline" />
      <Panel title="Or Scan with Webcam" right={scanningCam ? <button onClick={stopCam} className="text-xs text-rose-400 font-semibold">Stop Camera</button> : <PrimaryButton onClick={startCam} icon={<Camera className="h-3.5 w-3.5" />}>Start Camera Scan</PrimaryButton>}>
        {scanningCam && <video ref={videoRef} className="max-h-64 rounded-xl mx-auto" muted playsInline />}
        {decoded && (
          <div className="mt-3 flex items-center justify-between rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs">
            <span className="font-mono break-all">{decoded}</span>
            <CopyButton text={decoded} />
          </div>
        )}
      </Panel>
    </div>
  );
};

/* 4. Barcode Generator & Reader */
const CODE39: Record<string, string> = {
  '0':'nnnwwnwnn','1':'wnnwnnnnw','2':'nnwwnnnnw','3':'wnwwnnnnn','4':'nnnwwnnnw','5':'wnnwwnnnn','6':'nnwwwnnnn','7':'nnnwnnwnw','8':'wnnwnnwnn','9':'nnwwnnwnn',
  A:'wnnnnwnnw',B:'nnwnnwnnw',C:'wnwnnwnnn',D:'nnnnwwnnw',E:'wnnnwwnnn',F:'nnwnwwnnn',G:'nnnnnwwnw',H:'wnnnnwwnn',I:'nnwnnwwnn',J:'nnnnwwwnn',K:'wnnnnnnww',L:'nnwnnnnww',M:'wnwnnnnwn',N:'nnnnwnnww',O:'wnnnwnnwn',P:'nnwnwnnwn',Q:'nnnnnnwww',R:'wnnnnnwwn',S:'nnwnnnwwn',T:'nnnnwnwwn',U:'wwnnnnnnw',V:'nwwnnnnnw',W:'wwwnnnnnn',X:'nwnnwnnnw',Y:'wwnnwnnnn',Z:'nwwnwnnnn','-':'nwnnnnwnw','.':'wwnnnnwnn',' ':'nwwnnnwnn','*':'nwnnwnwnn','$':'nwnwnwnnn','/':'nwnwnnnwn','+':'nwnnnwnwn','%':'nnnwnwnwn',
};
const BarcodeTool: React.FC = () => {
  const [val, setVal] = useState('VELOCITY-100');
  const [readMsg, setReadMsg] = useState('');
  const safe = `*${val.toUpperCase().replace(/[^0-9A-Z\-. $/+%]/g, '')}*`;
  let x = 16;
  const bars: { x: number; w: number }[] = [];
  for (const ch of safe) {
    const pat = CODE39[ch] || CODE39[' '];
    for (let i = 0; i < pat.length; i++) { const w = pat[i] === 'w' ? 5 : 2; if (i % 2 === 0) bars.push({ x, w }); x += w; }
    x += 2;
  }
  const w = x + 16;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="100" viewBox="0 0 ${w} 100"><rect width="100%" height="100%" fill="white"/>${bars.map((b) => `<rect x="${b.x}" y="10" width="${b.w}" height="65" fill="#0f172a"/>`).join('')}<text x="${w / 2}" y="92" text-anchor="middle" font-family="monospace" font-size="13" fill="#0f172a">${safe}</text></svg>`;

  const readBarcode = async (fs: File[]) => {
    const Detector = (window as unknown as { BarcodeDetector?: new () => { detect: (img: ImageBitmap) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
    if (!Detector) { setReadMsg('Native BarcodeDetector not available in this browser — use Chromium/Edge or QR Scanner.'); return; }
    const bmp = await createImageBitmap(fs[0]);
    const res = await new Detector().detect(bmp);
    setReadMsg(res.length ? res.map((r) => r.rawValue).join(', ') : 'No barcode detected.');
  };

  return (
    <div className="space-y-4">
      <Panel title="Code 39 Barcode Generator" right={<PrimaryButton onClick={() => downloadText(svg, `barcode-${val}.svg`, 'image/svg+xml')}>Download SVG</PrimaryButton>}>
        <input value={val} onChange={(e) => setVal(e.target.value)} className="mb-4 w-full max-w-md rounded-xl border border-[var(--border-app)] px-3 py-2 font-mono text-sm" />
        <div className="overflow-auto rounded-xl bg-white p-4" dangerouslySetInnerHTML={{ __html: svg }} />
      </Panel>
      <Panel title="Barcode Image Reader">
        <Dropzone compact accept="image/*" onFiles={readBarcode} title="Drop a barcode image (EAN/UPC/Code128/QR)" />
        {readMsg && <p className="mt-2 font-mono text-xs text-emerald-400">{readMsg}</p>}
      </Panel>
    </div>
  );
};

/* 5. UTM Link Builder */
const UtmBuilder: React.FC = () => {
  const [url, setUrl] = useState('https://example.com/launch');
  const [src, setSrc] = useState('newsletter');
  const [med, setMed] = useState('email');
  const [camp, setCamp] = useState('spring_sale');

  const full = useMemo(() => {
    try {
      const u = new URL(url);
      if (src) u.searchParams.set('utm_source', src);
      if (med) u.searchParams.set('utm_medium', med);
      if (camp) u.searchParams.set('utm_campaign', camp);
      return u.toString();
    } catch { return 'Enter a valid https:// URL'; }
  }, [url, src, med, camp]);

  return (
    <Panel title="UTM Campaign URL Builder" right={<CopyButton text={full} />}>
      <div className="grid gap-3 sm:grid-cols-2 text-xs mb-4">
        <label>Destination URL<input value={url} onChange={(e) => setUrl(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>
        <label>utm_source<input value={src} onChange={(e) => setSrc(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>
        <label>utm_medium<input value={med} onChange={(e) => setMed(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>
        <label>utm_campaign<input value={camp} onChange={(e) => setCamp(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>
      </div>
      <div className="rounded-xl bg-[var(--bg-muted)] p-3 font-mono text-xs text-[var(--accent)] break-all">{full}</div>
    </Panel>
  );
};

/* 6. Word & Read-Time Counter */
const WordCounter: React.FC = () => {
  const [text, setText] = useState('Velocity runs 100 local tools instantaneously in your browser with zero uploads.');
  useReceiveHandoffFile('word-counter', async (f) => {
    setText(await f.text());
  });
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Words" value={words} />
        <StatCard label="Characters" value={text.length} />
        <StatCard label="No Spaces" value={text.replace(/\s/g, '').length} />
        <StatCard label="Read Time" value={`${words ? Math.max(1, Math.ceil(words / 200)) : 0} min`} accent="text-emerald-400" />
      </div>
      <Panel title="Text" right={<CopyButton text={text} />}>
        <textarea rows={10} value={text} onChange={(e) => setText(e.target.value)} className="w-full rounded-xl border border-[var(--border-app)] p-3 text-sm" />
      </Panel>
    </div>
  );
};

/* 7. Text Diff Checker */
const TextDiff: React.FC = () => {
  const [a, setA] = useState('Clause 1: Standard terms\nClause 2: 30 day notice');
  const [b, setB] = useState('Clause 1: Updated terms\nClause 2: 30 day notice\nClause 3: Local only');
  const la = a.split(/\r?\n/), lb = b.split(/\r?\n/);
  const rows = Array.from({ length: Math.max(la.length, lb.length) }, (_, i) => ({ n: i + 1, a: la[i], b: lb[i] }));

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Original"><textarea rows={7} value={a} onChange={(e) => setA(e.target.value)} className="w-full rounded-xl border border-[var(--border-app)] p-3 font-mono text-xs" /></Panel>
        <Panel title="Updated"><textarea rows={7} value={b} onChange={(e) => setB(e.target.value)} className="w-full rounded-xl border border-[var(--border-app)] p-3 font-mono text-xs" /></Panel>
      </div>
      <Panel title="Line Comparison">
        <div className="space-y-1 font-mono text-xs">
          {rows.map((r) => (
            <div key={r.n}>
              {r.a === r.b ? <div className="px-2 py-0.5 text-slate-400">  {r.n}: {r.a}</div> : (
                <>
                  {r.a !== undefined && <div className="rounded bg-rose-500/15 px-2 py-0.5 text-rose-400">- {r.n}: {r.a}</div>}
                  {r.b !== undefined && <div className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-400">+ {r.n}: {r.b}</div>}
                </>
              )}
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
};

/* 8. CSV & JSON Data Cleaner */
const CsvJsonCleaner: React.FC = () => {
  const [raw, setRaw] = useState('name,role,city\nAlice,Designer,NYC\nBob,Engineer,SF\nAlice,Designer,NYC');
  useReceiveHandoffFile('csv-json-cleaner', async (f) => {
    setRaw(await f.text());
  });
  const lines = raw.trim().split(/\r?\n/).filter(Boolean);
  const uniqueLines = [lines[0], ...Array.from(new Set(lines.slice(1)))].filter(Boolean);

  const toJson = () => {
    if (uniqueLines.length < 2) return '[]';
    const headers = uniqueLines[0].split(',').map((h) => h.trim());
    return JSON.stringify(uniqueLines.slice(1).map((l) => {
      const vals = l.split(',');
      const obj: Record<string, string> = {};
      headers.forEach((h, i) => { obj[h] = (vals[i] ?? '').trim(); });
      return obj;
    }), null, 2);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="CSV Input" right={<button onClick={() => setRaw(uniqueLines.join('\n'))} className="text-xs font-semibold text-[var(--accent)]">Remove Duplicate Rows</button>}>
        <textarea rows={10} value={raw} onChange={(e) => setRaw(e.target.value)} className="w-full rounded-xl border border-[var(--border-app)] p-3 font-mono text-xs" />
      </Panel>
      <Panel title="Clean JSON Output" right={<CopyButton text={toJson()} />}>
        <textarea readOnly rows={10} value={toJson()} className="w-full rounded-xl border border-[var(--border-app)] p-3 font-mono text-xs" />
      </Panel>
    </div>
  );
};

/* 9. Text Formatter & Regex */
const TextFormatter: React.FC = () => {
  const [text, setText] = useState('  hello world\n  hello world\n  velocity tools  ');
  useReceiveHandoffFile('text-formatter', async (f) => {
    setText(await f.text());
  });
  const [find, setFind] = useState(''); const [rep, setRep] = useState('');
  const apply = (fn: (s: string) => string) => setText(fn(text));

  return (
    <div className="space-y-4">
      <Panel title="Quick Transforms">
        <div className="flex flex-wrap gap-2 text-xs mb-3">
          <button onClick={() => apply((s) => s.toUpperCase())} className="rounded-lg border border-[var(--border-strong)] px-3 py-1.5">UPPERCASE</button>
          <button onClick={() => apply((s) => s.toLowerCase())} className="rounded-lg border border-[var(--border-strong)] px-3 py-1.5">lowercase</button>
          <button onClick={() => apply((s) => s.replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase()))} className="rounded-lg border border-[var(--border-strong)] px-3 py-1.5">Title Case</button>
          <button onClick={() => apply((s) => Array.from(new Set(s.split(/\r?\n/).map((l) => l.trim()))).join('\n'))} className="rounded-lg border border-[var(--border-strong)] px-3 py-1.5">Dedupe Lines</button>
          <button onClick={() => apply((s) => s.split(/\r?\n/).sort().join('\n'))} className="rounded-lg border border-[var(--border-strong)] px-3 py-1.5">Sort A–Z</button>
          <button onClick={() => apply((s) => s.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim())} className="rounded-lg border border-[var(--border-strong)] px-3 py-1.5">Clean Spaces</button>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find (or Regex)..." className="flex-1 rounded-lg border border-[var(--border-app)] px-3 py-1.5 font-mono" />
          <input value={rep} onChange={(e) => setRep(e.target.value)} placeholder="Replace..." className="flex-1 rounded-lg border border-[var(--border-app)] px-3 py-1.5 font-mono" />
          <PrimaryButton onClick={() => { if (!find) return; try { apply((s) => s.replace(new RegExp(find, 'g'), rep)); } catch { /* ignore */ } }}>Replace All</PrimaryButton>
        </div>
      </Panel>
      <Panel title="Editor" right={<CopyButton text={text} />}>
        <textarea rows={9} value={text} onChange={(e) => setText(e.target.value)} className="w-full rounded-xl border border-[var(--border-app)] p-3 font-mono text-xs" />
      </Panel>
    </div>
  );
};

/* 10. Entity Extractor */
const EntityExtractor: React.FC = () => {
  const [text, setText] = useState('Reach alice@company.com or bob@velocity.dev at https://velocity.local or 192.168.1.1');
  const [kind, setKind] = useState<'emails' | 'urls' | 'ips'>('emails');
  const res = useMemo(() => {
    const pats = { emails: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, urls: /https?:\/\/[^\s"'<>]+/g, ips: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g };
    return Array.from(new Set(text.match(pats[kind]) || [])).join('\n');
  }, [text, kind]);

  return (
    <div className="space-y-4">
      <div className="flex gap-2 text-xs">
        {(['emails', 'urls', 'ips'] as const).map((k) => (
          <button key={k} onClick={() => setKind(k)} className={`rounded-xl px-3 py-1.5 font-semibold uppercase ${kind === k ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'border border-[var(--border-strong)]'}`}>{k}</button>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Raw Text"><textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} className="w-full rounded-xl border border-[var(--border-app)] p-3 font-mono text-xs" /></Panel>
        <Panel title="Extracted" right={<CopyButton text={res} />}><textarea readOnly rows={8} value={res} className="w-full rounded-xl border border-[var(--border-app)] p-3 font-mono text-xs" /></Panel>
      </div>
    </div>
  );
};

export default function QrTextToolkit({ toolId }: { toolId: string }) {
  switch (toolId) {
    case 'qr-generator': return <QrGenerator />;
    case 'wifi-qr': return <WifiQrMaker />;
    case 'qr-scanner': return <QrScanner />;
    case 'barcode-generator': return <BarcodeTool />;
    case 'utm-builder': return <UtmBuilder />;
    case 'word-counter': return <WordCounter />;
    case 'text-diff': return <TextDiff />;
    case 'csv-json-cleaner': return <CsvJsonCleaner />;
    case 'text-formatter': return <TextFormatter />;
    case 'entity-extractor': return <EntityExtractor />;
    default: return <QrGenerator />;
  }
}

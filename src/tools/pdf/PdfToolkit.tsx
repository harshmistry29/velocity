import React, { useRef, useState } from 'react';
import { PDFCheckBox, PDFDocument, PDFTextField, StandardFonts, rgb } from '@cantoo/pdf-lib';
import * as XLSX from 'xlsx';
import { createWorker } from 'tesseract.js';
import { Download, Loader2 } from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { CopyButton, Panel, PrimaryButton } from '../../components/UiPrimitives';
import { useReceiveHandoffFile } from '../../context/ToolHandoffContext';
import { MergePdfTool } from './MergePdfTool';
import { CompressPdfTool } from './CompressPdfTool';
import { OrganizePdfTool } from './OrganizePdfTool';
import { SplitPdfTool } from './SplitPdfTool';
import { PdfToWordTool } from './PdfToWordTool';
import { WordToPdfTool } from './WordToPdfTool';
import { ExcelToPdfTool } from './ExcelToPdfTool';
import { PptxToPdfTool } from './PptxToPdfTool';
import { MarkdownToPdfTool } from './MarkdownToPdfTool';
import { PdfToImagesTool } from './PdfToImagesTool';
import { ImagesToPdfTool } from './ImagesToPdfTool';
import { WatermarkNumbersTool } from './WatermarkNumbersTool';
import { PdfRedactorTool } from './PdfRedactorTool';
import { extractStructuredPdfModel, type StyledSpan } from './richDocxBuilder';
import {
  canvasToBlob,
  downloadBlob,
  downloadText,
  formatBytes,
  stripExtension,
} from '../../utils/fileHelpers';
import {
  extractPdfPagesText,
  pdfBytesToBlob,
  pdfjsLib,
} from '../../utils/pdfClient';

/* 1. Merge PDF -> see ./MergePdfTool.tsx */

/* 2. Split PDF -> see ./SplitPdfTool.tsx */

/* 3. Organize PDF -> see ./OrganizePdfTool.tsx */

/* 4. Compress PDF -> see ./CompressPdfTool.tsx */

/* 5. PDF to Word (DOCX) -> see ./PdfToWordTool.tsx */

/* 6. Word (DOCX) to PDF -> see ./WordToPdfTool.tsx */

/* 7. PDF to Excel / CSV (Table & Layout Aware) */
const PdfToExcel: React.FC = () => {
  const [rows, setRows] = useState<string[][]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const onFile = async (fs: File[]) => {
    const f = fs[0];
    if (!f) return;
    setName(f.name);
    setBusy(true);
    try {
      const model = await extractStructuredPdfModel(f);
      const tableRows: string[][] = [];
      const fallbackRows: string[][] = [];

      model.forEach((pg) => {
        pg.blocks.forEach((b) => {
          if (b.kind === 'table') {
            b.rows.forEach((r) => {
              tableRows.push(r.map((cell) => cell.spans.map((s) => s.text).join('').trim()));
            });
          } else if (b.kind === 'list-item') {
            fallbackRows.push([b.bullet, b.spans.map((s) => s.text).join('').trim()]);
          } else {
            const line = b.spans.map((s) => s.text).join('').trim();
            if (line) {
              const cols = line.split(/\s{2,}|\t|\|/).map((c) => c.trim()).filter(Boolean);
              fallbackRows.push(cols.length > 0 ? cols : [line]);
            }
          }
        });
      });

      setRows(tableRows.length > 0 ? tableRows : fallbackRows);
    } finally {
      setBusy(false);
    }
  };

  const downloadXlsx = () => {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Extracted');
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    downloadBlob(new Blob([out]), `${stripExtension(name || 'table')}.xlsx`);
  };

  const downloadCsv = () => {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    const csv = XLSX.utils.sheet_to_csv(ws);
    downloadText(csv, `${stripExtension(name || 'table')}.csv`, 'text/csv;charset=utf-8');
  };

  return (
    <div className="space-y-4">
      <Dropzone accept=".pdf,application/pdf" onFiles={onFile} title="Drop a PDF to extract tables into Excel (.xlsx) or CSV" />
      {busy && <div className="flex items-center gap-2 text-xs font-bold text-[var(--accent)]"><Loader2 className="h-4 w-4 animate-spin" /> Detecting table columns & rows...</div>}
      {rows.length > 0 && (
        <Panel
          title={`${rows.length} rows detected`}
          right={
            <div className="flex gap-2">
              <button type="button" onClick={downloadCsv} style={{ backgroundColor: 'var(--bg-muted)' }} className="v-btn px-3 py-1.5 text-xs font-bold">Download .CSV</button>
              <PrimaryButton onClick={downloadXlsx}>Download .XLSX</PrimaryButton>
            </div>
          }
        >
          <div className="max-h-80 overflow-auto rounded-xl border border-[var(--border-app)]">
            <table className="w-full border-collapse text-xs font-mono">
              <tbody>
                {rows.slice(0, 60).map((r, i) => (
                  <tr key={i} className={i === 0 ? 'bg-[var(--bg-muted)] font-extrabold' : 'border-t border-[var(--border-app)]'}>
                    {r.map((cell, j) => (
                      <td key={j} className="border-r border-[var(--border-app)] px-2.5 py-1.5 max-w-[220px] truncate">{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
};

/* 8. Excel / CSV to PDF -> see ./ExcelToPdfTool.tsx */

/* 9. PDF to Markdown (Headings, Bold/Italic, Lists & Tables) */
function spansToMd(spans: StyledSpan[]): string {
  return spans
    .map((sp) => {
      const trimmed = sp.text.trim();
      if (!trimmed) return sp.text;
      const lead = sp.text.match(/^\s*/)?.[0] ?? '';
      const trail = sp.text.match(/\s*$/)?.[0] ?? '';
      let core = trimmed;
      if (sp.mono) core = `\`${core}\``;
      else if (sp.bold && sp.italic) core = `***${core}***`;
      else if (sp.bold) core = `**${core}**`;
      else if (sp.italic) core = `*${core}*`;
      return `${lead}${core}${trail}`;
    })
    .join('');
}

const PdfToMarkdown: React.FC = () => {
  const [md, setMd] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const onFile = async (fs: File[]) => {
    const f = fs[0];
    if (!f) return;
    setName(f.name);
    setBusy(true);
    try {
      const model = await extractStructuredPdfModel(f);
      const mdPages = model.map((pg) => {
        const lines: string[] = [];
        pg.blocks.forEach((b) => {
          if (b.kind === 'heading') {
            const hashes = '#'.repeat(b.level);
            lines.push(`${hashes} ${b.spans.map((s) => s.text).join('').trim()}`);
          } else if (b.kind === 'list-item') {
            const marker = /^\d+[.)]$/.test(b.bullet) ? b.bullet : '-';
            lines.push(`${marker} ${spansToMd(b.spans).trim()}`);
          } else if (b.kind === 'table') {
            const colCount = Math.max(1, ...b.rows.map((r) => r.length));
            b.rows.forEach((row, rIdx) => {
              const cells = Array.from({ length: colCount }, (_, cIdx) =>
                row[cIdx] ? row[cIdx].spans.map((s) => s.text).join('').trim().replace(/\|/g, '\\|') : ''
              );
              lines.push(`| ${cells.join(' | ')} |`);
              if (rIdx === 0) {
                lines.push(`| ${Array(colCount).fill('---').join(' | ')} |`);
              }
            });
          } else {
            lines.push(spansToMd(b.spans).trim());
          }
        });
        return lines.join('\n\n');
      });
      setMd(mdPages.join('\n\n---\n\n'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Dropzone accept=".pdf,application/pdf" onFiles={onFile} title="Drop a PDF to convert headings, lists & tables to Markdown (.md)" />
      {busy && <div className="flex items-center gap-2 text-xs font-bold text-[var(--accent)]"><Loader2 className="h-4 w-4 animate-spin" /> Extracting structured Markdown...</div>}
      {md && (
        <Panel
          title={`${name} → Structured Markdown`}
          right={
            <div className="flex gap-2">
              <CopyButton text={md} />
              <PrimaryButton onClick={() => downloadText(md, `${stripExtension(name)}.md`)}>Download .MD</PrimaryButton>
            </div>
          }
        >
          <textarea readOnly rows={14} value={md} className="w-full rounded-xl border border-[var(--border-app)] p-3 font-mono text-xs" />
        </Panel>
      )}
    </div>
  );
};

/* 10. Markdown / Text to PDF -> see ./MarkdownToPdfTool.tsx */

/* 10b. PowerPoint (PPTX) to PDF -> see ./PptxToPdfTool.tsx */

/* 11. PDF to Images -> see ./PdfToImagesTool.tsx */

/* 12. Images to PDF -> see ./ImagesToPdfTool.tsx */

/* 13. PDF Editor & Signer */
const PdfSignEdit: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState(1);
  const [targetPage, setTargetPage] = useState(1);
  const [noteText, setNoteText] = useState('Approved & Signed');
  const [posX, setPosX] = useState(65);
  const [posY, setPosY] = useState(15);
  const sigRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);

  const onFile = async (fs: File[]) => {
    const doc = await PDFDocument.load(await fs[0].arrayBuffer());
    setFile(fs[0]);
    setPages(doc.getPageCount());
    setTargetPage(doc.getPageCount());
  };

  const startDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    drawing.current = true;
    const c = sigRef.current!;
    const rect = c.getBoundingClientRect();
    const ctx = c.getContext('2d')!;
    ctx.strokeStyle = '#1e1b4b';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(((e.clientX - rect.left) / rect.width) * c.width, ((e.clientY - rect.top) / rect.height) * c.height);
  };

  const moveDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const c = sigRef.current!;
    const rect = c.getBoundingClientRect();
    const ctx = c.getContext('2d')!;
    ctx.lineTo(((e.clientX - rect.left) / rect.width) * c.width, ((e.clientY - rect.top) / rect.height) * c.height);
    ctx.stroke();
  };

  const signPdf = async () => {
    if (!file || !sigRef.current) return;
    const doc = await PDFDocument.load(await file.arrayBuffer());
    const page = doc.getPage(Math.min(pages, Math.max(1, targetPage)) - 1);
    const { width, height } = page.getSize();
    const sigBlob = await canvasToBlob(sigRef.current, 'image/png');
    const sigImg = await doc.embedPng(await sigBlob.arrayBuffer());
    const x = (posX / 100) * width - 75;
    const y = (posY / 100) * height;
    page.drawImage(sigImg, { x: Math.max(12, x), y: Math.max(12, y), width: 150, height: 60 });
    if (noteText.trim()) {
      const font = await doc.embedFont(StandardFonts.Helvetica);
      page.drawText(noteText, { x: Math.max(12, x), y: Math.max(4, y - 14), size: 9, font, color: rgb(0.25, 0.25, 0.35) });
    }
    downloadBlob(pdfBytesToBlob(await doc.save()), `${stripExtension(file.name)}-signed.pdf`);
  };

  return (
    <div className="space-y-4">
      <Dropzone accept=".pdf,application/pdf" onFiles={onFile} title="Drop a PDF to add your signature & annotation" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Draw Your Signature" right={<button onClick={() => sigRef.current?.getContext('2d')?.clearRect(0, 0, 420, 160)} className="text-xs text-rose-400">Clear</button>}>
          <canvas
            ref={sigRef}
            width={420}
            height={160}
            onPointerDown={startDraw}
            onPointerMove={moveDraw}
            onPointerUp={() => { drawing.current = false; }}
            onPointerLeave={() => { drawing.current = false; }}
            className="w-full cursor-crosshair rounded-xl border border-slate-300 bg-white touch-none"
          />
        </Panel>
        <Panel title="Placement & Stamp Text">
          <div className="space-y-3 text-xs">
            <label className="block">Annotation Text<input value={noteText} onChange={(e) => setNoteText(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>
            <label className="block">Target Page (1–{pages})<input type="number" min={1} max={pages} value={targetPage} onChange={(e) => setTargetPage(Number(e.target.value))} className="mt-1 w-28 rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>
            <label className="block">Horizontal ({posX}%)<input type="range" min={10} max={90} value={posX} onChange={(e) => setPosX(Number(e.target.value))} className="w-full" /></label>
            <label className="block">Vertical from bottom ({posY}%)<input type="range" min={5} max={90} value={posY} onChange={(e) => setPosY(Number(e.target.value))} className="w-full" /></label>
            <PrimaryButton disabled={!file} onClick={signPdf}>Sign & Download PDF</PrimaryButton>
          </div>
        </Panel>
      </div>
    </div>
  );
};

/* 14. PDF OCR Scanner */
const PdfOcrScanner: React.FC = () => {
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');

  const onFile = async (fs: File[]) => {
    setStatus('Loading PDF & local OCR worker...');
    setText('');
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await fs[0].arrayBuffer()) }).promise;
    const worker = await createWorker('eng');
    const chunks: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      setStatus(`Scanning page ${i} of ${pdf.numPages}...`);
      const page = await pdf.getPage(i);
      const vp = page.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas');
      canvas.width = vp.width; canvas.height = vp.height;
      await page.render({ canvasContext: canvas.getContext('2d')!, viewport: vp, canvas }).promise;
      const { data } = await worker.recognize(canvas);
      chunks.push(`--- Page ${i} ---\n${data.text}`);
    }
    await worker.terminate();
    setText(chunks.join('\n\n'));
    setStatus('Completed locally!');
  };

  return (
    <div className="space-y-4">
      <Dropzone accept=".pdf,application/pdf" onFiles={onFile} title="Drop a scanned/image PDF to run local OCR" subtitle="Uses Tesseract WebAssembly locally in browser" />
      {status && <p className="text-xs text-[var(--accent)]">{status}</p>}
      {text && (
        <Panel title="Recognized Text" right={<div className="flex gap-2"><CopyButton text={text} /><PrimaryButton onClick={() => downloadText(text, 'ocr-output.txt')}>Download .TXT</PrimaryButton></div>}>
          <textarea readOnly rows={12} value={text} className="w-full rounded-xl border border-[var(--border-app)] p-3 text-xs" />
        </Panel>
      )}
    </div>
  );
};

/* 15. Watermark & Page Numbers -> see ./WatermarkNumbersTool.tsx */

/* 16. PDF Compare */
const PdfCompare: React.FC = () => {
  const [aPages, setAPages] = useState<string[]>([]);
  const [bPages, setBPages] = useState<string[]>([]);

  const diffs = aPages.length && bPages.length
    ? Array.from({ length: Math.max(aPages.length, bPages.length) }, (_, i) => ({
        page: i + 1,
        same: (aPages[i] || '').trim() === (bPages[i] || '').trim(),
        a: aPages[i] || '(No page)',
        b: bPages[i] || '(No page)',
      }))
    : [];

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Dropzone compact accept=".pdf,application/pdf" onFiles={async (fs) => setAPages(await extractPdfPagesText(fs[0]))} title="Drop Original PDF (Version A)" />
        <Dropzone compact accept=".pdf,application/pdf" onFiles={async (fs) => setBPages(await extractPdfPagesText(fs[0]))} title="Drop Revised PDF (Version B)" />
      </div>
      {diffs.length > 0 && (
        <Panel title={`Comparison (${diffs.filter((d) => !d.same).length} pages differ)`}>
          <div className="space-y-3 text-xs">
            {diffs.map((d) => (
              <div key={d.page} className={`rounded-xl border p-3 ${d.same ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-amber-500/40 bg-amber-500/5'}`}>
                <div className="font-bold mb-1">Page {d.page} — {d.same ? 'Identical' : 'Modified'}</div>
                {!d.same && (
                  <div className="grid gap-2 sm:grid-cols-2 font-mono text-[11px]">
                    <pre className="max-h-36 overflow-auto rounded bg-rose-500/10 p-2 whitespace-pre-wrap">{d.a}</pre>
                    <pre className="max-h-36 overflow-auto rounded bg-emerald-500/10 p-2 whitespace-pre-wrap">{d.b}</pre>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Panel>
      )}
    </div>
  );
};

/* 17. PDF Redactor -> see ./PdfRedactorTool.tsx */

/* 18. PDF Protect & Unlock */
const PdfProtectUnlock: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<'protect' | 'unlock'>('protect');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');

  useReceiveHandoffFile('pdf-protect', (f) => {
    setFile(f);
    setErr('');
  });

  const run = async () => {
    if (!file || !password) return;
    setErr('');
    try {
      if (mode === 'protect') {
        const doc = await PDFDocument.load(await file.arrayBuffer());
        doc.encrypt({ userPassword: password, ownerPassword: password });
        downloadBlob(pdfBytesToBlob(await doc.save()), `${stripExtension(file.name)}-protected.pdf`);
      } else {
        const doc = await PDFDocument.load(await file.arrayBuffer(), { password });
        downloadBlob(pdfBytesToBlob(await doc.save()), `${stripExtension(file.name)}-unlocked.pdf`);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Incorrect password or unsupported encryption');
    }
  };

  return (
    <div className="space-y-4">
      <Dropzone accept=".pdf,application/pdf" onFiles={(fs) => { setFile(fs[0]); setErr(''); }} title="Drop a PDF to AES-256 password-protect or unlock" />
      <Panel title={file ? `Security Action — ${file.name} (${formatBytes(file.size)})` : 'Security Action'}>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <button onClick={() => setMode('protect')} className={`rounded-xl px-3 py-2 font-semibold ${mode === 'protect' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'border border-[var(--border-strong)]'}`}>Protect (Encrypt)</button>
          <button onClick={() => setMode('unlock')} className={`rounded-xl px-3 py-2 font-semibold ${mode === 'unlock' ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'border border-[var(--border-strong)]'}`}>Unlock (Decrypt)</button>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter password..." className="w-full sm:w-auto sm:flex-1 sm:min-w-[200px] rounded-xl border border-[var(--border-app)] px-3 py-2" />
          <PrimaryButton disabled={!file || !password} onClick={run} className="w-full sm:w-auto">{mode === 'protect' ? 'Encrypt PDF' : 'Unlock PDF'}</PrimaryButton>
        </div>
        {err && <p className="mt-2 text-xs text-rose-400">{err}</p>}
      </Panel>
    </div>
  );
};

/* 19. PDF Form Filler */
const PdfFormFiller: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [fields, setFields] = useState<{ name: string; type: 'text' | 'check'; value: string | boolean }[]>([]);
  const [flatten, setFlatten] = useState(true);

  const onFile = async (fs: File[]) => {
    setFile(fs[0]);
    const doc = await PDFDocument.load(await fs[0].arrayBuffer(), { ignoreEncryption: true });
    const form = doc.getForm();
    const list = form.getFields().map((f) => {
      if (f instanceof PDFCheckBox) return { name: f.getName(), type: 'check' as const, value: f.isChecked() };
      if (f instanceof PDFTextField) return { name: f.getName(), type: 'text' as const, value: f.getText() || '' };
      return { name: f.getName(), type: 'text' as const, value: '' };
    });
    setFields(list);
  };

  const save = async () => {
    if (!file) return;
    const doc = await PDFDocument.load(await file.arrayBuffer());
    const form = doc.getForm();
    for (const f of fields) {
      try {
        if (f.type === 'check') {
          const cb = form.getCheckBox(f.name);
          if (f.value) cb.check(); else cb.uncheck();
        } else {
          form.getTextField(f.name).setText(String(f.value));
        }
      } catch { /* ignore unsupported field subtype */ }
    }
    if (flatten) form.flatten();
    downloadBlob(pdfBytesToBlob(await doc.save()), `${stripExtension(file.name)}-filled.pdf`);
  };

  return (
    <div className="space-y-4">
      <Dropzone accept=".pdf,application/pdf" onFiles={onFile} title="Drop a fillable AcroForm PDF to inspect & fill fields" />
      {file && (
        <Panel
          title={`Detected Fields (${fields.length})`}
          right={
            <div className="flex items-center gap-3 text-xs">
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={flatten} onChange={(e) => setFlatten(e.target.checked)} /> Flatten on export</label>
              <PrimaryButton onClick={save}>Export Filled PDF</PrimaryButton>
            </div>
          }
        >
          {fields.length === 0 ? (
            <p className="text-xs text-slate-400">No interactive AcroForm fields found in this PDF. Use "PDF Editor & Signer" to type anywhere on static PDFs.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              {fields.map((f, i) => (
                <div key={f.name} className="rounded-xl border border-[var(--border-app)] p-3">
                  <div className="font-semibold mb-1">{f.name}</div>
                  {f.type === 'check' ? (
                    <label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(f.value)} onChange={(e) => setFields((p) => p.map((x, idx) => idx === i ? { ...x, value: e.target.checked } : x))} /> Checked</label>
                  ) : (
                    <input value={String(f.value)} onChange={(e) => setFields((p) => p.map((x, idx) => idx === i ? { ...x, value: e.target.value } : x))} className="w-full rounded-lg border border-[var(--border-app)] px-2.5 py-1.5" />
                  )}
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}
    </div>
  );
};

/* 20. PDF Repair & Inspector */
const PdfRepairInspect: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [info, setInfo] = useState<{ pages: number; title: string; author: string; dims: string[] } | null>(null);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');

  const onFile = async (fs: File[]) => {
    setFile(fs[0]);
    const doc = await PDFDocument.load(await fs[0].arrayBuffer(), { ignoreEncryption: true, throwOnInvalidObject: false });
    const t = doc.getTitle() || '';
    const a = doc.getAuthor() || '';
    setTitle(t); setAuthor(a);
    setInfo({
      pages: doc.getPageCount(),
      title: t || '—',
      author: a || '—',
      dims: doc.getPages().map((p, i) => `P${i + 1}: ${Math.round(p.getWidth())}×${Math.round(p.getHeight())} pt`),
    });
  };

  const repairSave = async () => {
    if (!file) return;
    const src = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true, throwOnInvalidObject: false });
    const clean = await PDFDocument.create();
    const pages = await clean.copyPages(src, src.getPageIndices());
    pages.forEach((p) => clean.addPage(p));
    clean.setTitle(title);
    clean.setAuthor(author);
    downloadBlob(pdfBytesToBlob(await clean.save()), `${stripExtension(file.name)}-repaired.pdf`);
  };

  return (
    <div className="space-y-4">
      <Dropzone accept=".pdf,application/pdf" onFiles={onFile} title="Drop a PDF to rebuild structure, repair cross-refs, or edit metadata" />
      {info && file && (
        <Panel title={`${file.name} (${info.pages} pages • ${formatBytes(file.size)})`} right={<PrimaryButton onClick={repairSave} icon={<Download className="h-3.5 w-3.5" />}>Rebuild & Save Clean PDF</PrimaryButton>}>
          <div className="grid gap-3 sm:grid-cols-2 text-xs mb-4">
            <label>Title<input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>
            <label>Author<input value={author} onChange={(e) => setAuthor(e.target.value)} className="mt-1 w-full rounded-xl border border-[var(--border-app)] px-3 py-2" /></label>
          </div>
          <div className="flex flex-wrap gap-2 text-[11px] font-mono text-slate-400">
            {info.dims.slice(0, 20).map((d) => <span key={d} className="rounded bg-[var(--bg-muted)] px-2 py-1">{d}</span>)}
          </div>
        </Panel>
      )}
    </div>
  );
};

export default function PdfToolkit({ toolId }: { toolId: string }) {
  switch (toolId) {
    case 'merge-pdf': return <MergePdfTool />;
    case 'split-pdf': return <SplitPdfTool />;
    case 'organize-pdf': return <OrganizePdfTool />;
    case 'compress-pdf': return <CompressPdfTool />;
    case 'pdf-to-word': return <PdfToWordTool />;
    case 'word-to-pdf': return <WordToPdfTool />;
    case 'pdf-to-excel': return <PdfToExcel />;
    case 'excel-to-pdf': return <ExcelToPdfTool />;
    case 'pdf-to-markdown': return <PdfToMarkdown />;
    case 'markdown-html-pdf': return <MarkdownToPdfTool />;
    case 'pptx-to-pdf': return <PptxToPdfTool />;
    case 'pdf-to-images': return <PdfToImagesTool />;
    case 'images-to-pdf': return <ImagesToPdfTool />;
    case 'pdf-sign-edit': return <PdfSignEdit />;
    case 'pdf-ocr': return <PdfOcrScanner />;
    case 'watermark-numbers-pdf': return <WatermarkNumbersTool />;
    case 'pdf-compare': return <PdfCompare />;
    case 'pdf-redactor': return <PdfRedactorTool />;
    case 'pdf-protect': return <PdfProtectUnlock />;
    case 'pdf-form-filler': return <PdfFormFiller />;
    case 'pdf-repair-inspect': return <PdfRepairInspect />;
    default: return <MergePdfTool />;
  }
}

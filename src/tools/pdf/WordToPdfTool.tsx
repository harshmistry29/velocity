import React, { useEffect, useRef, useState } from 'react';
import { renderAsync } from 'docx-preview';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  FileCheck2,
  FileText,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Merge,
  Minimize2,
  Printer,
  Scissors,
  Sparkles,
  Stamp,
} from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { PrimaryButton } from '../../components/UiPrimitives';
import { useToast } from '../../context/ToastContext';
import { useReceiveHandoffFile, useToolHandoff } from '../../context/ToolHandoffContext';
import { downloadBlob, formatBytes, stripExtension } from '../../utils/fileHelpers';
import { pdfBytesToBlob } from '../../utils/pdfClient';
import {
  collectDocxStyleCssText,
  enhanceRenderedDocxDom,
  preprocessDocxArchive,
} from './docxEnhancer';
import { yieldToUiFrame } from './pdfThumb';
import {
  buildExactVisualPdfFromDom,
  buildRichPdfFromRenderedDom,
} from './richPdfBuilder';

type WordPdfMode = 'exact' | 'selectable';

const NEXT_TOOLS: {
  id: string;
  title: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'compress-pdf', title: 'Compress PDF', subtitle: 'Shrink PDF file size', icon: Minimize2 },
  { id: 'pdf-protect', title: 'Protect with Password', subtitle: 'Lock with AES-256 encryption', icon: Lock },
  { id: 'merge-pdf', title: 'Merge with Other PDFs', subtitle: 'Combine with more files', icon: Merge },
  { id: 'organize-pdf', title: 'Organize Pages', subtitle: 'Reorder, crop, or rotate pages', icon: Layers },
  { id: 'watermark-numbers-pdf', title: 'Watermark & Stamps', subtitle: 'Add header/footer or watermark', icon: Stamp },
  { id: 'split-pdf', title: 'Split PDF', subtitle: 'Divide chapters into files', icon: Scissors },
];

export const WordToPdfTool: React.FC = () => {
  const { showToast } = useToast();
  const { handoffFile } = useToolHandoff();

  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [docBuffer, setDocBuffer] = useState<ArrayBuffer | null>(null);
  const [mode, setMode] = useState<WordPdfMode>('exact');
  const [pageCount, setPageCount] = useState(0);
  const [wordCount, setWordCount] = useState(0);
  const [imageCount, setImageCount] = useState(0);
  const [tableCount, setTableCount] = useState(0);

  const [renderingDoc, setRenderingDoc] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [err, setErr] = useState('');
  const [result, setResult] = useState<{ blob: Blob; file: File; filename: string } | null>(null);

  const styleHostRef = useRef<HTMLDivElement>(null);
  const bodyHostRef = useRef<HTMLDivElement>(null);

  const loadDocx = async (files: File[]) => {
    const f = files[0];
    if (!f) return;
    setErr('');
    setResult(null);
    setSourceFile(f);
    setRenderingDoc(true);
    try {
      const buf = await f.arrayBuffer();
      setDocBuffer(buf);
    } catch (e) {
      setRenderingDoc(false);
      setErr(e instanceof Error ? e.message : 'Could not read .docx file.');
    }
  };

  useReceiveHandoffFile('word-to-pdf', (f) => {
    void loadDocx([f]);
  });

  // Render .docx into live docx-preview pages once refs are mounted
  useEffect(() => {
    if (!docBuffer || !sourceFile || !bodyHostRef.current || !styleHostRef.current) return;
    let cancelled = false;

    const runRender = async () => {
      setRenderingDoc(true);
      setErr('');
      const styleHost = styleHostRef.current!;
      const bodyHost = bodyHostRef.current!;
      styleHost.innerHTML = '';
      bodyHost.innerHTML = '';

      try {
        const preprocessed = await preprocessDocxArchive(docBuffer);
        if (cancelled) return;

        await renderAsync(preprocessed.buffer, bodyHost, styleHost, {
          className: 'docx',
          inWrapper: false,
          breakPages: true,
          ignoreWidth: false,
          ignoreHeight: false,
          ignoreFonts: false,
          experimental: true,
          renderHeaders: true,
          renderFooters: true,
          renderFootnotes: true,
          renderEndnotes: true,
          useBase64URL: true,
          ignoreLastRenderedPageBreak: false,
        });

        if (cancelled) return;
        await enhanceRenderedDocxDom(bodyHost, styleHost, preprocessed);
        if (cancelled) return;

        const sections = Array.from(bodyHost.querySelectorAll('section.docx')) as HTMLElement[];
        const text = (bodyHost.textContent ?? '').trim();
        setPageCount(sections.length || 1);
        setWordCount(text ? text.split(/\s+/).length : 0);
        setImageCount(bodyHost.querySelectorAll('img').length);
        setTableCount(bodyHost.querySelectorAll('table').length);
        showToast(`Rendered ${sourceFile.name} (${sections.length || 1} pages) with Word layout`);
      } catch (e) {
        if (!cancelled) {
          setErr(
            e instanceof Error
              ? e.message
              : 'Could not parse .docx file. Make sure it is a valid Word (.docx) document.'
          );
        }
      } finally {
        if (!cancelled) setRenderingDoc(false);
      }
    };

    void runRender();
    return () => {
      cancelled = true;
    };
  }, [docBuffer, sourceFile, showToast]);

  const getRenderedSections = (): HTMLElement[] => {
    const bodyHost = bodyHostRef.current;
    if (!bodyHost) return [];
    const secs = Array.from(bodyHost.querySelectorAll('section.docx')) as HTMLElement[];
    return secs.length > 0 ? secs : [bodyHost];
  };

  const exportPdf = async () => {
    if (!sourceFile || exporting || renderingDoc) return;
    const sections = getRenderedSections();
    if (sections.length === 0) return;

    setErr('');
    setExporting(true);
    setProgressPct(5);
    setProgressLabel(
      mode === 'exact'
        ? 'Capturing exact Word layout pages...'
        : 'Converting styled Word DOM to selectable PDF...'
    );
    await yieldToUiFrame();

    try {
      const title = stripExtension(sourceFile.name);
      const fontEmbedCSS = styleHostRef.current ? collectDocxStyleCssText(styleHostRef.current) : '';
      const bytes =
        mode === 'exact'
          ? await buildExactVisualPdfFromDom(sections, {
              title,
              fontEmbedCSS,
              onProgress: (pg, total) => {
                setProgressPct(Math.min(92, Math.round((pg / Math.max(1, total)) * 92)));
                setProgressLabel(`Rendering page ${pg} of ${total} at high fidelity...`);
              },
            })
          : await buildRichPdfFromRenderedDom(sections, {
              title,
              onProgress: (pg, total) => {
                setProgressPct(Math.min(92, Math.round((pg / Math.max(1, total)) * 92)));
                setProgressLabel(`Converting vector layout page ${pg} of ${total}...`);
              },
            });

      setProgressPct(98);
      setProgressLabel('Preparing download...');
      await yieldToUiFrame();

      const outName = `${title}.pdf`;
      const blob = pdfBytesToBlob(bytes);
      const outFile = new File([blob], outName, { type: 'application/pdf' });
      downloadBlob(blob, outName);

      setProgressPct(100);
      setProgressLabel('Export complete!');
      setResult({ blob, file: outFile, filename: outName });
      showToast(`Exported ${outName} (${formatBytes(blob.size)})`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'PDF conversion failed');
    } finally {
      setExporting(false);
    }
  };

  const printExactVectorPdf = () => {
    if (!sourceFile || !bodyHostRef.current || !styleHostRef.current) return;
    const win = window.open('', '_blank', 'width=960,height=780');
    if (!win) {
      showToast('Pop-up blocked — allow pop-ups to use Native Print PDF');
      return;
    }
    win.document.write(`<!doctype html><html><head><title>${stripExtension(
      sourceFile.name
    )}</title>${styleHostRef.current.innerHTML}<style>
      @page { margin: 0; }
      html, body { margin: 0; padding: 0; background: #fff; }
      section.docx { margin: 0 auto !important; box-shadow: none !important; page-break-after: always; }
      section.docx:last-child { page-break-after: auto; }
    </style></head><body>${bodyHostRef.current.innerHTML}<script>window.onload = () => setTimeout(() => window.print(), 200);</script></body></html>`);
    win.document.close();
  };

  return (
    <div className="space-y-5">
      <style>{`
        .vel-docx-stage section.docx {
          background: #ffffff !important;
          color: #000000 !important;
          box-shadow: 0 8px 28px rgba(0, 0, 0, 0.16);
          border: 1px solid rgba(0, 0, 0, 0.1);
          margin: 0 auto !important;
        }
        .vel-docx-stage section.docx img,
        .vel-docx-stage section.docx svg {
          max-width: none !important;
        }
      `}</style>

      <Dropzone
        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        compact={!!sourceFile}
        onFiles={(fs) => void loadDocx(fs)}
        title={
          sourceFile
            ? 'Load another .DOCX Word file'
            : 'Drop a .DOCX Word file to convert with true Word layout'
        }
        subtitle="Hybrid docx-preview engine keeps font sizes, colors, borders, shaded tables, headers, footers & images • 100% local"
      />

      {err && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-500">
          {err}
        </div>
      )}

      {exporting && (
        <div className="v-card border-2 border-[var(--accent)] p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-extrabold">
            <span className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              {progressLabel || 'Converting Word to PDF...'}
            </span>
            <span className="font-mono">{progressPct}%</span>
          </div>
          <div style={{ backgroundColor: 'var(--bg-muted)' }} className="h-2 w-full overflow-hidden rounded-full">
            <div style={{ width: `${progressPct}%`, backgroundColor: 'var(--accent)' }} className="h-full transition-all" />
          </div>
        </div>
      )}

      {result && !exporting && (
        <div
          style={{ backgroundColor: 'var(--bg-card)', borderColor: '#10b981' }}
          className="v-card border-2 p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-500">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-black">Word → PDF ready & download started!</div>
                <p style={{ color: 'var(--text-muted)' }} className="text-xs font-mono">
                  {result.filename} • {formatBytes(result.blob.size)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => downloadBlob(result.blob, result.filename)}
              style={{ backgroundColor: 'var(--bg-muted)' }}
              className="v-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold"
            >
              <Download className="h-3.5 w-3.5" /> Download Again
            </button>
          </div>

          <div
            style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
            className="rounded-xl border p-3.5 space-y-2.5"
          >
            <div className="flex items-center gap-1.5 text-xs font-extrabold">
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              Continue with {result.filename}
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {NEXT_TOOLS.map((rec) => {
                const Icon = rec.icon;
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => handoffFile(result.file, rec.id)}
                    style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)' }}
                    className="v-card v-card-hover group flex items-center justify-between gap-2 p-2.5 text-left"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Icon className="h-4 w-4 shrink-0" />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-extrabold">{rec.title}</div>
                        <div style={{ color: 'var(--text-muted)' }} className="truncate text-[10px]">
                          {rec.subtitle}
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-60 group-hover:translate-x-0.5" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {sourceFile && (
        <div className="v-card p-4 sm:p-5 space-y-4">
          {/* Header & Export Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-app)] pb-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400">
                <FileCheck2 className="h-3.5 w-3.5" />
                {sourceFile.name}
              </span>
              {!renderingDoc && (
                <div className="flex flex-wrap gap-1.5 font-mono text-[10.5px] font-bold">
                  <span style={{ backgroundColor: 'var(--bg-muted)' }} className="rounded px-2 py-0.5">
                    {pageCount} {pageCount === 1 ? 'page' : 'pages'}
                  </span>
                  <span style={{ backgroundColor: 'var(--bg-muted)' }} className="rounded px-2 py-0.5">
                    {wordCount} words
                  </span>
                  <span style={{ backgroundColor: 'var(--bg-muted)' }} className="rounded px-2 py-0.5">
                    {tableCount} tables
                  </span>
                  <span style={{ backgroundColor: 'var(--bg-muted)' }} className="rounded px-2 py-0.5">
                    {imageCount} images
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={renderingDoc}
                onClick={printExactVectorPdf}
                style={{ backgroundColor: 'var(--bg-muted)' }}
                className="v-btn inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold disabled:opacity-40"
                title="Use browser Save as PDF for 100% vector + exact layout"
              >
                <Printer className="h-3.5 w-3.5" /> Native Print PDF
              </button>
              <PrimaryButton
                disabled={exporting || renderingDoc}
                onClick={() => void exportPdf()}
                icon={exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : undefined}
              >
                {exporting
                  ? `Exporting (${progressPct}%)...`
                  : mode === 'exact'
                    ? 'Download Exact Visual PDF'
                    : 'Download Selectable PDF'}
              </PrimaryButton>
            </div>
          </div>

          {/* Hybrid Mode Switcher */}
          <div className="grid gap-2.5 sm:grid-cols-2 text-xs">
            <button
              type="button"
              onClick={() => setMode('exact')}
              style={{
                backgroundColor: mode === 'exact' ? 'var(--bg-card)' : 'var(--bg-muted)',
                borderColor: mode === 'exact' ? 'var(--accent)' : 'var(--border-app)',
              }}
              className={`v-card p-3 text-left ${mode === 'exact' ? 'ring-2 ring-[var(--accent)]' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-black">
                  <ImageIcon className="h-4 w-4 text-[var(--accent)]" />
                  Exact Visual Layout (Recommended)
                </span>
                <span
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
                  className="rounded px-1.5 py-0.5 font-mono text-[9px] font-black uppercase"
                >
                  High Fidelity
                </span>
              </div>
              <p style={{ color: 'var(--text-muted)' }} className="mt-1 text-[10.5px]">
                Keeps divider lines, shapes, colors, tables, floating images, fonts, headers/footers & multi-page breaks intact.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMode('selectable')}
              style={{
                backgroundColor: mode === 'selectable' ? 'var(--bg-card)' : 'var(--bg-muted)',
                borderColor: mode === 'selectable' ? 'var(--accent)' : 'var(--border-app)',
              }}
              className={`v-card p-3 text-left ${mode === 'selectable' ? 'ring-2 ring-[var(--accent)]' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-black">
                  <FileText className="h-4 w-4 text-[var(--accent)]" />
                  Selectable Vector Text PDF
                </span>
                <span
                  style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}
                  className="rounded border border-[var(--border-app)] px-1.5 py-0.5 font-mono text-[9px] font-bold"
                >
                  Copyable Text
                </span>
              </div>
              <p style={{ color: 'var(--text-muted)' }} className="mt-1 text-[10.5px]">
                Outputs coordinate-accurate selectable vector PDF text preserving fonts, sizes, divider lines, shapes, tables & images.
              </p>
            </button>
          </div>

          {renderingDoc && (
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--accent)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Rendering exact Word pages, tables, borders & images...
            </div>
          )}

          {/* Live docx-preview Paginated Paper Stage */}
          <div
            style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
            className="rounded-xl border p-4 sm:p-6 max-h-[620px] overflow-auto"
          >
            <div ref={styleHostRef} />
            <div ref={bodyHostRef} className="vel-docx-stage flex flex-col items-center gap-6" />
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileCheck2,
  FileText,
  Image as ImageIcon,
  Loader2,
} from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { PrimaryButton } from '../../components/UiPrimitives';
import { useToast } from '../../context/ToastContext';
import { useReceiveHandoffFile } from '../../context/ToolHandoffContext';
import { downloadBlob, formatBytes, stripExtension } from '../../utils/fileHelpers';
import {
  type ExtractedPdfPageModel,
  type StyledSpan,
  buildFormattedDocxBlob,
  buildVisualExactDocxBlob,
  extractStructuredPdfModel,
} from './richDocxBuilder';

type WordExportMode = 'editable' | 'visual';

function renderSpansPreview(spans: StyledSpan[]) {
  return spans.map((sp, i) => {
    let content: React.ReactNode = sp.text;
    if (sp.mono) {
      content = <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.88em]">{content}</code>;
    }
    if (sp.italic) content = <em>{content}</em>;
    if (sp.bold) content = <strong>{content}</strong>;
    return <React.Fragment key={i}>{content}</React.Fragment>;
  });
}

export const PdfToWordTool: React.FC = () => {
  const { showToast } = useToast();

  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState<ExtractedPdfPageModel[]>([]);
  const [mode, setMode] = useState<WordExportMode>('editable');
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState('');
  const [pct, setPct] = useState(0);
  const [err, setErr] = useState('');
  const [downloadedBlob, setDownloadedBlob] = useState<{ blob: Blob; filename: string } | null>(null);

  const loadPdf = async (f: File) => {
    setErr('');
    setDownloadedBlob(null);
    setFile(f);
    setPages([]);
    setBusy(true);
    setPct(10);
    setStatusText(`Analyzing typography, tables, and layout in ${f.name}...`);

    try {
      const model = await extractStructuredPdfModel(f, (pg, total) => {
        setPct(Math.min(95, Math.round((pg / Math.max(1, total)) * 95)));
        setStatusText(`Reconstructing page ${pg} of ${total}...`);
      });
      setPages(model);
      setPct(100);
      setStatusText('');
      showToast(`Parsed ${model.length} pages with layout structure`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to parse PDF');
    } finally {
      setBusy(false);
    }
  };

  useReceiveHandoffFile('pdf-to-word', (f) => {
    void loadPdf(f);
  });

  const exportDocx = async () => {
    if (!file || busy) return;
    setErr('');
    setBusy(true);
    setPct(15);

    try {
      const outName = `${stripExtension(file.name)}${mode === 'visual' ? '-visual' : ''}.docx`;
      let blob: Blob;
      if (mode === 'visual') {
        setStatusText('Rendering high-res PDF pages into Word...');
        blob = await buildVisualExactDocxBlob(file, (pg, total) => {
          setPct(Math.min(92, Math.round((pg / Math.max(1, total)) * 92)));
          setStatusText(`Embedding page ${pg} of ${total} at 2x resolution...`);
        });
      } else {
        setStatusText('Building styled .DOCX with headings, tables, and formatting...');
        blob = await buildFormattedDocxBlob(pages);
      }

      setPct(100);
      downloadBlob(blob, outName);
      setDownloadedBlob({ blob, filename: outName });
      showToast(`Downloading ${outName} (${formatBytes(blob.size)})`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not build .docx file');
    } finally {
      setBusy(false);
      setStatusText('');
    }
  };

  const stats = pages.reduce(
    (acc, pg) => {
      pg.blocks.forEach((b) => {
        if (b.kind === 'heading') acc.headings += 1;
        else if (b.kind === 'table') acc.tables += 1;
        else if (b.kind === 'list-item') acc.lists += 1;
        else acc.paragraphs += 1;
      });
      return acc;
    },
    { headings: 0, tables: 0, lists: 0, paragraphs: 0 }
  );

  return (
    <div className="space-y-5">
      <Dropzone
        accept=".pdf,application/pdf"
        compact={!!file}
        onFiles={(fs) => fs[0] && void loadPdf(fs[0])}
        title={file ? 'Load another PDF to convert to Word (.docx)' : 'Drop a PDF to convert to formatted Word (.docx)'}
        subtitle="Reconstructs headings, bold/italic, alignment, bullet lists & tables — or exact visual pages • 100% local"
      />

      {err && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-500">
          {err}
        </div>
      )}

      {busy && (
        <div className="v-card border-2 border-[var(--accent)] p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-extrabold">
            <span className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              {statusText || 'Processing...'}
            </span>
            <span className="font-mono">{pct}%</span>
          </div>
          <div style={{ backgroundColor: 'var(--bg-muted)' }} className="h-2 w-full overflow-hidden rounded-full">
            <div style={{ width: `${pct}%`, backgroundColor: 'var(--accent)' }} className="h-full transition-all" />
          </div>
        </div>
      )}

      {downloadedBlob && !busy && (
        <div
          style={{ backgroundColor: 'var(--bg-card)', borderColor: '#10b981' }}
          className="v-card border-2 flex flex-wrap items-center justify-between gap-3 p-4"
        >
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-5 w-5 text-emerald-500" />
            <div>
              <div className="text-xs font-black">Word document downloaded!</div>
              <div style={{ color: 'var(--text-muted)' }} className="font-mono text-[11px]">
                {downloadedBlob.filename} • {formatBytes(downloadedBlob.blob.size)}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => downloadBlob(downloadedBlob.blob, downloadedBlob.filename)}
            style={{ backgroundColor: 'var(--bg-muted)' }}
            className="v-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold"
          >
            <Download className="h-3.5 w-3.5" /> Download Again
          </button>
        </div>
      )}

      {file && pages.length > 0 && (
        <div className="v-card p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-app)] pb-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400">
                <FileCheck2 className="h-3.5 w-3.5" />
                {file.name}
              </span>
              <span style={{ backgroundColor: 'var(--bg-muted)' }} className="rounded px-2 py-0.5 font-mono text-[10.5px] font-bold">
                {pages.length} pages
              </span>
              <span style={{ backgroundColor: 'var(--bg-muted)' }} className="rounded px-2 py-0.5 font-mono text-[10.5px] font-bold">
                {stats.headings} headings
              </span>
              <span style={{ backgroundColor: 'var(--bg-muted)' }} className="rounded px-2 py-0.5 font-mono text-[10.5px] font-bold">
                {stats.tables} tables
              </span>
              <span style={{ backgroundColor: 'var(--bg-muted)' }} className="rounded px-2 py-0.5 font-mono text-[10.5px] font-bold">
                {stats.lists} list items
              </span>
            </div>

            <PrimaryButton disabled={busy} onClick={() => void exportDocx()}>
              {busy ? 'Building .DOCX...' : 'Download Formatted .DOCX'}
            </PrimaryButton>
          </div>

          {/* Export Fidelity Mode Picker */}
          <div className="grid gap-2.5 sm:grid-cols-2 text-xs">
            <button
              type="button"
              onClick={() => setMode('editable')}
              style={{
                backgroundColor: mode === 'editable' ? 'var(--bg-card)' : 'var(--bg-muted)',
                borderColor: mode === 'editable' ? 'var(--accent)' : 'var(--border-app)',
              }}
              className={`v-card p-3 text-left ${mode === 'editable' ? 'ring-2 ring-[var(--accent)]' : ''}`}
            >
              <div className="flex items-center gap-2 font-black">
                <FileText className="h-4 w-4 text-[var(--accent)]" />
                Editable Formatted Word (.docx)
              </div>
              <p style={{ color: 'var(--text-muted)' }} className="mt-1 text-[10.5px]">
                Reconstructs real headings, bold/italic, alignment, bullet lists, tables & page breaks so you can edit cleanly in Word.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMode('visual')}
              style={{
                backgroundColor: mode === 'visual' ? 'var(--bg-card)' : 'var(--bg-muted)',
                borderColor: mode === 'visual' ? 'var(--accent)' : 'var(--border-app)',
              }}
              className={`v-card p-3 text-left ${mode === 'visual' ? 'ring-2 ring-[var(--accent)]' : ''}`}
            >
              <div className="flex items-center gap-2 font-black">
                <ImageIcon className="h-4 w-4 text-[var(--accent)]" />
                Exact Visual Layout (.docx)
              </div>
              <p style={{ color: 'var(--text-muted)' }} className="mt-1 text-[10.5px]">
                Preserves 100% pixel-identical graphics, columns, charts, and design by embedding crisp 2x rendered pages in Word.
              </p>
            </button>
          </div>

          {/* Live Styled Document Preview */}
          <div
            style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
            className="rounded-xl border p-4 sm:p-6 max-h-[520px] overflow-y-auto space-y-5"
          >
            {pages.map((pg) => (
              <div
                key={pg.pageNumber}
                className="mx-auto max-w-2xl rounded-lg bg-white p-6 sm:p-8 text-slate-900 shadow-md space-y-2.5"
              >
                <div className="border-b border-slate-200 pb-1 font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Page {pg.pageNumber}
                </div>
                {pg.blocks.length === 0 ? (
                  <p className="text-xs italic text-slate-400">
                    No selectable text on this page (use &ldquo;Exact Visual Layout&rdquo; mode to preserve scanned/graphic pages).
                  </p>
                ) : (
                  pg.blocks.map((b, bi) => {
                    if (b.kind === 'heading') {
                      const cls =
                        b.level === 1
                          ? 'text-xl font-black text-slate-900 pt-2'
                          : b.level === 2
                            ? 'text-base font-extrabold text-slate-800 pt-1.5'
                            : 'text-sm font-bold text-slate-800 pt-1';
                      return (
                        <div key={bi} style={{ textAlign: b.align }} className={cls}>
                          {renderSpansPreview(b.spans)}
                        </div>
                      );
                    }
                    if (b.kind === 'list-item') {
                      return (
                        <div key={bi} className="flex gap-2 pl-4 text-xs leading-relaxed">
                          <span className="font-bold text-slate-600">{b.bullet}</span>
                          <div>{renderSpansPreview(b.spans)}</div>
                        </div>
                      );
                    }
                    if (b.kind === 'table') {
                      return (
                        <div key={bi} className="overflow-x-auto py-1">
                          <table className="w-full border-collapse text-xs">
                            <tbody>
                              {b.rows.map((row, ri) => (
                                <tr key={ri} className={ri === 0 ? 'bg-slate-100 font-bold' : ''}>
                                  {row.map((cell, ci) => (
                                    <td key={ci} className="border border-slate-300 px-2 py-1">
                                      {renderSpansPreview(cell.spans)}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      );
                    }
                    return (
                      <p key={bi} style={{ textAlign: b.align }} className="text-xs leading-relaxed text-slate-800">
                        {renderSpansPreview(b.spans)}
                      </p>
                    );
                  })
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

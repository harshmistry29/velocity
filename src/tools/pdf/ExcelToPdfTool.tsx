import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Columns3,
  Download,
  FileSpreadsheet,
  Layers,
  Loader2,
  Lock,
  Merge,
  Minimize2,
  Scissors,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { Dropzone } from '../../components/Dropzone';
import { PrimaryButton } from '../../components/UiPrimitives';
import { useToast } from '../../context/ToastContext';
import { useReceiveHandoffFile, useToolHandoff } from '../../context/ToolHandoffContext';
import { downloadBlob, formatBytes, stripExtension } from '../../utils/fileHelpers';
import { pdfBytesToBlob } from '../../utils/pdfClient';
import { buildSpreadsheetPdf, type SpreadsheetPdfMode } from './richPdfBuilder';

interface LoadedSheet {
  name: string;
  rows: string[][];
  colCount: number;
}

type RowScope = 'all' | '250' | '100' | 'custom';

const NEXT_TOOLS: {
  id: string;
  title: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'compress-pdf', title: 'Compress PDF', subtitle: 'Shrink PDF file size', icon: Minimize2 },
  { id: 'split-pdf', title: 'Split PDF', subtitle: 'Extract sections into files', icon: Scissors },
  { id: 'organize-pdf', title: 'Organize Pages', subtitle: 'Reorder or remove pages', icon: Layers },
  { id: 'merge-pdf', title: 'Merge with PDFs', subtitle: 'Combine with other files', icon: Merge },
  { id: 'pdf-protect', title: 'Protect PDF', subtitle: 'Encrypt with password', icon: Lock },
];

export const ExcelToPdfTool: React.FC = () => {
  const { showToast } = useToast();
  const { handoffFile } = useToolHandoff();

  const [sheets, setSheets] = useState<LoadedSheet[]>([]);
  const [activeSheet, setActiveSheet] = useState(0);
  const [fileName, setFileName] = useState('');
  const [layoutMode, setLayoutMode] = useState<SpreadsheetPdfMode>('split-columns');
  const [landscape, setLandscape] = useState(true);
  const [repeatHeader, setRepeatHeader] = useState(true);
  const [repeatFirstCol, setRepeatFirstCol] = useState(false);
  const [fontSize, setFontSize] = useState<number>(8);
  const [rowScope, setRowScope] = useState<RowScope>('all');
  const [customStart, setCustomStart] = useState(1);
  const [customEnd, setCustomEnd] = useState(250);

  const [busy, setBusy] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [err, setErr] = useState('');
  const [result, setResult] = useState<{ blob: Blob; file: File; filename: string } | null>(null);
  const cancelRef = useRef(false);

  const currentSheet = sheets[activeSheet];

  const onFile = async (files: File[]) => {
    const f = files[0];
    if (!f) return;
    setErr('');
    setResult(null);
    setFileName(f.name);
    const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
    const loaded: LoadedSheet[] = wb.SheetNames.map((sName) => {
      const sheet = wb.Sheets[sName];
      const data = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1 });
      const clean = data
        .map((r) => r.map((v) => String(v ?? '')))
        .filter((r) => r.some((cell) => cell.trim() !== ''));
      const colCount = clean.reduce((m, r) => Math.max(m, r.length), 0) || 1;
      return { name: sName, rows: clean, colCount };
    });

    setSheets(loaded);
    setActiveSheet(0);
    const first = loaded[0];
    if (first) {
      setLayoutMode(first.colCount > 10 ? 'split-columns' : 'fit-single');
      if (first.rows.length > 600 || (first.colCount > 25 && first.rows.length > 250)) {
        setRowScope('250');
      } else {
        setRowScope('all');
      }
      setCustomStart(1);
      setCustomEnd(Math.min(first.rows.length, 300));
    }
  };

  useReceiveHandoffFile('excel-to-pdf', (f) => {
    void onFile([f]);
  });

  const selectedRows = useMemo(() => {
    if (!currentSheet || currentSheet.rows.length === 0) return [];
    const [hdr, ...body] = currentSheet.rows;
    if (rowScope === '100') return [hdr, ...body.slice(0, 100)];
    if (rowScope === '250') return [hdr, ...body.slice(0, 250)];
    if (rowScope === 'custom') {
      const s = Math.max(1, customStart) - 1;
      const e = Math.max(s + 1, customEnd);
      return [hdr, ...body.slice(s, e)];
    }
    return currentSheet.rows;
  }, [currentSheet, rowScope, customStart, customEnd]);

  const exportPdf = async () => {
    if (!currentSheet || selectedRows.length === 0 || busy) return;
    cancelRef.current = false;
    setErr('');
    setBusy(true);
    setProgressPct(2);
    setProgressLabel('Analyzing spreadsheet column widths & bands...');

    try {
      const title = stripExtension(fileName || 'Spreadsheet');
      const bytes = await buildSpreadsheetPdf(selectedRows, {
        title,
        sheetName: currentSheet.name,
        mode: layoutMode,
        landscape,
        repeatHeaderRow: repeatHeader,
        repeatFirstCol,
        baseFontSize: fontSize,
        onProgress: (pct, lbl) => {
          setProgressPct(pct);
          setProgressLabel(lbl);
        },
        shouldCancel: () => cancelRef.current,
      });

      const outName = `${title}.pdf`;
      const blob = pdfBytesToBlob(bytes);
      const outFile = new File([blob], outName, { type: 'application/pdf' });
      downloadBlob(blob, outName);
      setProgressPct(100);
      setProgressLabel('Spreadsheet PDF complete!');
      setResult({ blob, file: outFile, filename: outName });
      showToast(`Exported ${outName} (${formatBytes(blob.size)})`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Spreadsheet export failed';
      setErr(msg);
    } finally {
      setBusy(false);
    }
  };

  const previewRows = currentSheet ? currentSheet.rows.slice(0, 40) : [];
  const previewMaxCols = 22;
  const hasMoreCols = (currentSheet?.colCount ?? 0) > previewMaxCols;

  return (
    <div className="space-y-4">
      <Dropzone
        accept=".xlsx,.xls,.csv"
        compact={Boolean(currentSheet)}
        onFiles={(fs) => void onFile(fs)}
        title={
          currentSheet
            ? 'Load another Excel (.xlsx/.xls) or CSV file'
            : 'Drop an Excel (.xlsx/.xls) or CSV file to convert cleanly to PDF'
        }
        subtitle="Smart wide-table pagination splits 50–300+ column sheets into readable bands or expands wide canvas — never squished or frozen"
      />

      {err && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-500">
          {err}
        </div>
      )}

      {busy && (
        <div className="v-card border-2 border-[var(--accent)] p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold">
            <span className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              {progressLabel || 'Building spreadsheet PDF...'}
            </span>
            <div className="flex items-center gap-3">
              <span className="font-mono">{progressPct}%</span>
              <button
                type="button"
                onClick={() => {
                  cancelRef.current = true;
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2 py-1 text-[11px] font-bold text-rose-500 hover:bg-rose-500/25"
              >
                <XCircle className="h-3.5 w-3.5" /> Cancel
              </button>
            </div>
          </div>
          <div style={{ backgroundColor: 'var(--bg-muted)' }} className="h-2 w-full overflow-hidden rounded-full">
            <div style={{ width: `${progressPct}%`, backgroundColor: 'var(--accent)' }} className="h-full transition-all" />
          </div>
        </div>
      )}

      {result && !busy && (
        <div
          style={{ backgroundColor: 'var(--bg-card)', borderColor: '#10b981' }}
          className="v-card border-2 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-500">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-black">Spreadsheet PDF ready & downloaded!</div>
                <p style={{ color: 'var(--text-muted)' }} className="text-xs font-mono">
                  {result.filename} • {formatBytes(result.blob.size)} • {selectedRows.length} rows exported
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
            className="rounded-xl border p-3 space-y-2"
          >
            <div className="flex items-center gap-1.5 text-xs font-extrabold">
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              Continue with {result.filename}
            </div>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {NEXT_TOOLS.map((rec) => {
                const Icon = rec.icon;
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => handoffFile(result.file, rec.id)}
                    style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-app)' }}
                    className="v-card v-card-hover group flex items-center justify-between gap-2 p-2 text-left"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate text-[11px] font-extrabold">{rec.title}</span>
                    </div>
                    <ArrowRight className="h-3 w-3 shrink-0 opacity-60 group-hover:translate-x-0.5" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {currentSheet && (
        <div className="v-card p-4 sm:p-5 space-y-4">
          {/* File & Sheet Summary */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-app)] pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                {fileName}
              </span>
              <span style={{ backgroundColor: 'var(--bg-muted)' }} className="rounded px-2 py-0.5 font-mono text-[11px] font-bold">
                {currentSheet.rows.length.toLocaleString()} rows × {currentSheet.colCount} columns
              </span>
              {sheets.length > 1 && (
                <select
                  value={activeSheet}
                  onChange={(e) => {
                    const idx = Number(e.target.value);
                    setActiveSheet(idx);
                    const sh = sheets[idx];
                    if (sh) {
                      setLayoutMode(sh.colCount > 10 ? 'split-columns' : 'fit-single');
                      setRowScope(sh.rows.length > 600 || (sh.colCount > 25 && sh.rows.length > 250) ? '250' : 'all');
                    }
                  }}
                  className="rounded-lg border border-[var(--border-app)] px-2.5 py-1 text-xs font-bold"
                >
                  {sheets.map((s, idx) => (
                    <option key={s.name} value={idx}>
                      Sheet: {s.name} ({s.rows.length}×{s.colCount})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <PrimaryButton disabled={busy} onClick={() => void exportPdf()}>
              {busy ? `Generating (${progressPct}%)...` : `Export ${selectedRows.length.toLocaleString()} Rows PDF`}
            </PrimaryButton>
          </div>

          {/* Wide Table Smart Notice */}
          {currentSheet.colCount > 10 && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-extrabold">
                  Wide spreadsheet detected ({currentSheet.colCount} columns)
                </div>
                <p style={{ color: 'var(--text-muted)' }}>
                  Auto-selected <strong>Split Columns Into Readable Pages</strong> so every column stays clean and never squishes into 1-letter stripes. Or switch to <strong>Wide Poster Canvas</strong> to keep all {currentSheet.colCount} columns on one wide scrollable page.
                </p>
              </div>
            </div>
          )}

          {/* Layout Mode Picker */}
          <div className="grid gap-2.5 sm:grid-cols-3 text-xs">
            {[
              {
                id: 'split-columns' as SpreadsheetPdfMode,
                title: 'Split Columns (Readable)',
                desc: 'Chunks wide tables across labeled horizontal page bands (Cols 1–10, 11–20...)',
                badge: currentSheet.colCount > 10 ? 'Recommended' : undefined,
              },
              {
                id: 'wide-canvas' as SpreadsheetPdfMode,
                title: 'Wide Single Canvas',
                desc: 'Automatically expands PDF width so all columns sit side-by-side without cramming',
                badge: undefined,
              },
              {
                id: 'fit-single' as SpreadsheetPdfMode,
                title: 'Compact Fit (≤10 Cols)',
                desc: 'Squeezes all columns onto one standard A4/Letter page width',
                badge: currentSheet.colCount <= 10 ? 'Best for Small Tables' : 'May Wrap Heavily',
              },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLayoutMode(opt.id)}
                style={{
                  backgroundColor: layoutMode === opt.id ? 'var(--bg-card)' : 'var(--bg-muted)',
                  borderColor: layoutMode === opt.id ? 'var(--accent)' : 'var(--border-app)',
                }}
                className={`v-card p-3 text-left ${layoutMode === opt.id ? 'ring-2 ring-[var(--accent)]' : ''}`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="flex items-center gap-1.5 font-black">
                    <Columns3 className="h-3.5 w-3.5 text-[var(--accent)]" />
                    {opt.title}
                  </span>
                  {opt.badge && (
                    <span className="rounded bg-[var(--accent)] px-1.5 py-0.5 font-mono text-[9px] font-black text-[var(--accent-fg)]">
                      {opt.badge}
                    </span>
                  )}
                </div>
                <p style={{ color: 'var(--text-muted)' }} className="mt-1 text-[10.5px]">
                  {opt.desc}
                </p>
              </button>
            ))}
          </div>

          {/* Options Row */}
          <div
            style={{ backgroundColor: 'var(--bg-muted)', borderColor: 'var(--border-app)' }}
            className="flex flex-wrap items-center gap-x-5 gap-y-2.5 rounded-xl border p-3 text-xs"
          >
            <label className="flex items-center gap-1.5 font-bold">
              Rows:
              <select
                value={rowScope}
                onChange={(e) => setRowScope(e.target.value as RowScope)}
                className="rounded-lg border border-[var(--border-app)] px-2 py-1 text-xs"
              >
                <option value="all">All rows ({currentSheet.rows.length.toLocaleString()})</option>
                <option value="250">Header + First 250 rows (Fast)</option>
                <option value="100">Header + First 100 rows (Preview)</option>
                <option value="custom">Custom row range</option>
              </select>
            </label>

            {rowScope === 'custom' && (
              <div className="flex items-center gap-1.5 font-mono">
                <span>Rows</span>
                <input
                  type="number"
                  min={1}
                  max={currentSheet.rows.length}
                  value={customStart}
                  onChange={(e) => setCustomStart(Number(e.target.value) || 1)}
                  className="w-16 rounded px-2 py-1 text-xs"
                />
                <span>to</span>
                <input
                  type="number"
                  min={1}
                  max={currentSheet.rows.length}
                  value={customEnd}
                  onChange={(e) => setCustomEnd(Number(e.target.value) || 100)}
                  className="w-20 rounded px-2 py-1 text-xs"
                />
              </div>
            )}

            <label className="flex items-center gap-1.5 font-bold">
              Font:
              <select
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                className="rounded-lg border border-[var(--border-app)] px-2 py-1 text-xs"
              >
                <option value={7}>Compact (7pt)</option>
                <option value={8}>Crisp (8pt)</option>
                <option value={9.5}>Readable (9.5pt)</option>
              </select>
            </label>

            <label className="flex items-center gap-1.5 font-bold">
              <input type="checkbox" checked={landscape} onChange={(e) => setLandscape(e.target.checked)} />
              Landscape
            </label>

            <label className="flex items-center gap-1.5 font-bold">
              <input type="checkbox" checked={repeatHeader} onChange={(e) => setRepeatHeader(e.target.checked)} />
              Repeat header row
            </label>

            {layoutMode === 'split-columns' && currentSheet.colCount > 6 && (
              <label className="flex items-center gap-1.5 font-bold">
                <input type="checkbox" checked={repeatFirstCol} onChange={(e) => setRepeatFirstCol(e.target.checked)} />
                Pin Col 1 on every band
              </label>
            )}
          </div>

          {/* Fast Virtual Preview Table */}
          <div className="space-y-1.5">
            <div style={{ color: 'var(--text-muted)' }} className="flex items-center justify-between text-[11px] font-mono">
              <span>
                Previewing first {previewRows.length} rows × {Math.min(currentSheet.colCount, previewMaxCols)} cols
                {hasMoreCols ? ` (+${currentSheet.colCount - previewMaxCols} more columns included in PDF)` : ''}
              </span>
            </div>
            <div className="max-h-72 overflow-auto rounded-xl border border-[var(--border-app)]">
              <table className="w-full border-collapse text-xs font-mono">
                <tbody>
                  {previewRows.map((r, i) => (
                    <tr
                      key={i}
                      className={i === 0 ? 'bg-[var(--bg-muted)] font-extrabold' : 'border-t border-[var(--border-app)]'}
                    >
                      {r.slice(0, previewMaxCols).map((cell, j) => (
                        <td
                          key={j}
                          className="border-r border-[var(--border-app)] px-2.5 py-1.5 max-w-[180px] truncate"
                        >
                          {cell}
                        </td>
                      ))}
                      {hasMoreCols && i === 0 && (
                        <td className="px-2.5 py-1.5 text-[10px] font-bold opacity-70">
                          +{currentSheet.colCount - previewMaxCols} cols
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

import type { ToolCategoryId, ToolManifestItem } from '../types/tool';

export interface ToolGuide {
  steps: [string, string, string];
  tip: string;
}

const CUSTOM_GUIDES: Record<string, ToolGuide> = {
  'merge-pdf': {
    steps: ['Drop 2 or more PDFs into the box', 'Drag file cards up/down to set order', 'Click Merge & track live progress to download'],
    tip: 'Use "Compress PDF" or "Protect" from the Next bar right after merging.',
  },
  'split-pdf': {
    steps: ['Drop a multi-page PDF to preview thumbnails', 'Click scissor cuts between pages or pick Every N / Ranges', 'Rename output parts (optional) and download PDF or ZIP'],
    tip: 'Double-click any part name before exporting to name chapters neatly.',
  },
  'organize-pdf': {
    steps: ['Upload a PDF to inspect all page thumbnails', 'Drag pages to reorder, rotate, crop, or exclude in-place', 'Export the clean updated PDF or extract selected pages'],
    tip: 'Deleted pages dim first so you can still restore them before final export.',
  },
  'compress-pdf': {
    steps: ['Drop one or more PDF files', 'Pick Smart Auto (or adjust DPI & JPEG quality)', 'Download the smaller file and verify KB/MB savings'],
    tip: 'If a text-only PDF is already optimal, Smart Auto prevents size inflation.',
  },
  'word-to-pdf': {
    steps: ['Drop a .docx Microsoft Word document', 'Preview the rendered layout & page formatting', 'Export as high-fidelity Visual or Searchable PDF'],
    tip: 'Everything stays offline inside your browser — no document leaves your PC.',
  },
  'excel-to-pdf': {
    steps: ['Drop an .xlsx, .xls, or .csv spreadsheet', 'Pick Wide-Sheet Split or Poster Canvas & row range', 'Generate clean readable PDF tables without cutoff columns'],
    tip: 'Wide datasets automatically split cleanly into column bands (`Cols 1–10`, etc.).',
  },
  'pptx-to-pdf': {
    steps: ['Drop a .pptx PowerPoint presentation deck', 'Choose Full Slides or 2/4/6-up A4 Handouts with notes', 'Export crisp multi-slide PDF'],
    tip: 'Great for printing lecture slides cleanly with speaker notes beside them.',
  },
  'images-to-pdf': {
    steps: ['Drop JPG, PNG, or WebP photos (or press Ctrl+V)', 'Drag to reorder, crop, rotate, or apply Scan/B&W filters', 'Pick A4/Letter margin & build one crisp PDF'],
    tip: 'Switch to "Auto Scan" on document photos for clean bright paper backgrounds.',
  },
  'pdf-to-images': {
    steps: ['Drop a PDF to load page thumbnails', 'Crop/rotate/rename pages and pick PNG, JPG, or WebP', 'Pick 1x–4x DPI scale & download single image or ZIP'],
    tip: '2x or 3x DPI stays razor-sharp for slides, portfolios, or high-res social posts.',
  },
  'markdown-html-pdf': {
    steps: ['Paste Markdown notes or import an .md / .txt file', 'Pick a paper theme & inspect live Paper Preview', 'Click Export PDF for a clean styled document'],
    tip: 'Use the quick toolbar buttons to format headings, checklists & tables fast.',
  },
  'watermark-numbers-pdf': {
    steps: ['Drop your PDF to see live page overlay preview', 'Add watermark text/logo PNG & custom page numbering', 'Apply across all or selected page ranges & export'],
    tip: 'Use `{n} / {total}` templates to format clean footer numbering.',
  },
  'pdf-redactor': {
    steps: ['Load a PDF and draw blackout boxes over sensitive text', 'Or use Quick Search to auto-flag emails/phones/keywords', 'Burn permanent redactions (scrubbing metadata) & save'],
    tip: 'Redacted areas rasterize permanently so hidden text cannot be copy-pasted.',
  },
  'pdf-protect': {
    steps: ['Drop a PDF and choose Encrypt (lock) or Unlock', 'Enter your strong password', 'Download the protected or unlocked PDF'],
    tip: 'Note down your password — offline AES-256 encryption cannot be bypassed if lost.',
  },
  'image-editor': {
    steps: ['Drop a photo or paste an image from clipboard (Ctrl+V)', 'Crop, tune sliders, apply filters, draw, blur, or add text', 'Toggle Before/After compare & export PNG/JPG/WebP'],
    tip: 'Use Blur/Pixelate brush to hide private details before sharing screenshots.',
  },
  'scoopy-screenshot': {
    steps: ['Drop or paste (Ctrl+V) any raw screenshot', 'Pick a gradient backdrop, macOS window frame & padding', 'Export high-res PNG ready for social or docs'],
    tip: 'Round corners slightly and keep shadow medium for clean portfolio mockups.',
  },
  'attendance-calc': {
    steps: ['Enter classes attended & total classes held so far', 'Set your target requirement (usually 75%)', 'Instantly see how many you can skip or must attend next'],
    tip: 'Use the "What If" buttons to test missing 1–5 upcoming classes.',
  },
  'invoice-generator': {
    steps: ['Fill your business details, client name & invoice number', 'Add line items, quantities, rates & tax/discount', 'Download a crisp printable PDF invoice locally'],
    tip: 'Include UPI/payment note in footer notes for faster client settlements.',
  },
};

const CATEGORY_FALLBACK: Record<ToolCategoryId, ToolGuide> = {
  pdf: {
    steps: ['Drop or select your PDF/document file', 'Adjust pages, options, or conversion settings', 'Export clean results directly to your device'],
    tip: 'All document parsing happens locally inside browser memory with zero server uploads.',
  },
  image: {
    steps: ['Drop or paste (Ctrl+V) an image file', 'Pick dimensions, crop, filter, or quality settings', 'Download individual images or a batch ZIP'],
    tip: 'Try WebP output for web assets — it usually cuts file size by 30%+ over JPG/PNG.',
  },
  media: {
    steps: ['Drop local audio, video, or archive files', 'Pick your clip timestamps, rename pattern, or output option', 'Process & save directly without leaving your browser'],
    tip: 'Duplicate Finder uses exact SHA-256 checksums so it never misses identical files.',
  },
  downloads: {
    steps: ['Paste a video/playlist link or pick a local clip', 'Select preferred format & audio/video quality preset', 'Copy the ready yt-dlp / FFmpeg command (full runner coming soon)'],
    tip: 'Bookmark this section — local companion & ffmpeg.wasm execution is queued next.',
  },
  productivity: {
    steps: ['Add your tasks, habits, notes, or schedule blocks', 'Stay consistent using heatmaps, timers & daily check-ins', 'Back up all local data anytime via Local Vault & Backup'],
    tip: 'Your notes & habits save automatically in local storage + compressed Vault.',
  },
  business: {
    steps: ['Enter client, line-item, tax, or salary inputs', 'Preview calculated totals, margins, or splits live', 'Export crisp PDFs, CSVs, or shareable breakdowns'],
    tip: 'Currency & tax labels can be customized cleanly before PDF generation.',
  },
  qrtext: {
    steps: ['Paste text, link, CSV, JSON, or upload a code image', 'Tune formatting, colors, diff, or extraction rules', 'Copy output in one click or save PNG/SVG'],
    tip: 'Press Copy to grab cleaned results instantly to clipboard.',
  },
  calculators: {
    steps: ['Fill in your values using sliders or number boxes', 'Check real-time breakdown percentages & schedules', 'Reset or compare multiple scenarios effortlessly'],
    tip: 'No signup needed — calculations update instantaneously as you type.',
  },
  creator: {
    steps: ['Choose template layout and upload photo/logo if needed', 'Customize text details, colors, and alignment live', 'Download print-ready PNG or multi-page A4 PDF/ZIP'],
    tip: 'Use Print-Ready A4 Sheet to tile IDs or cards efficiently onto one printable page.',
  },
};

export function getToolGuide(tool: ToolManifestItem): ToolGuide {
  return CUSTOM_GUIDES[tool.id] || CATEGORY_FALLBACK[tool.category];
}

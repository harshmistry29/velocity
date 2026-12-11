import { lazy } from 'react';
import type { ComponentType, LazyExoticComponent } from 'react';
import type { ToolCategoryId, ToolManifestItem } from '../types/tool';

export const TOOLS_MANIFEST: ToolManifestItem[] = [
  /* 1. PDF & Document Toolkit (20) */
  { id: 'merge-pdf', name: 'Merge PDF', description: 'Combine multiple PDFs into one file in any order.', category: 'pdf', keywords: ['merge', 'combine', 'join', 'pdf'], popular: true, nextTools: ['compress-pdf', 'pdf-protect', 'watermark-numbers-pdf'] },
  { id: 'split-pdf', name: 'Split PDF', description: 'Place visual scissor cuts, split every N pages, or extract ranges into PDFs/ZIP.', category: 'pdf', keywords: ['split', 'cut', 'extract', 'pages', 'range', 'pdf'], popular: true, nextTools: ['merge-pdf', 'compress-pdf', 'pdf-to-images'] },
  { id: 'organize-pdf', name: 'Organize PDF', description: 'Visually arrange, rotate, crop, resize, extract, and delete PDF pages.', category: 'pdf', keywords: ['organize', 'reorder', 'rotate', 'crop', 'resize', 'extract', 'delete', 'pages', 'pdf'], popular: true, nextTools: ['compress-pdf', 'watermark-numbers-pdf'] },
  { id: 'compress-pdf', name: 'Compress PDF', description: 'Shrink PDF file size with custom DPI & JPEG compression.', category: 'pdf', keywords: ['compress', 'reduce', 'shrink', 'size', 'pdf'], popular: true, nextTools: ['pdf-protect'] },
  { id: 'pdf-to-word', name: 'PDF to Word (DOCX)', description: 'Extract PDF text & paragraphs into an editable .docx Word file.', category: 'pdf', keywords: ['pdf', 'word', 'docx', 'convert', 'extract'], popular: true, nextTools: ['word-to-pdf'] },
  { id: 'word-to-pdf', name: 'Word (DOCX) to PDF', description: 'Convert local .docx Word files cleanly into printable PDF.', category: 'pdf', keywords: ['word', 'docx', 'doc', 'pdf', 'convert'], popular: true, nextTools: ['compress-pdf', 'pdf-sign-edit'] },
  { id: 'pdf-to-excel', name: 'PDF to Excel / CSV', description: 'Extract tabular rows from PDF pages into .xlsx or .csv.', category: 'pdf', keywords: ['pdf', 'excel', 'xlsx', 'csv', 'table'], nextTools: ['excel-to-pdf'] },
  { id: 'excel-to-pdf', name: 'Excel / CSV to PDF', description: 'Convert .xlsx spreadsheets & .csv sheets into clean PDF tables.', category: 'pdf', keywords: ['excel', 'xlsx', 'csv', 'spreadsheet', 'pdf'], nextTools: ['merge-pdf'] },
  { id: 'pdf-to-markdown', name: 'PDF to Markdown', description: 'Convert PDF content into structured Markdown (.md) notes.', category: 'pdf', keywords: ['pdf', 'markdown', 'md', 'notes'], nextTools: ['notes-manager'] },
  { id: 'markdown-html-pdf', name: 'Markdown / Text to PDF', description: 'Rich Markdown studio with themes, quick formatting bar, live paper preview & vector PDF.', category: 'pdf', keywords: ['markdown', 'html', 'text', 'pdf', 'create', 'md'], nextTools: ['watermark-numbers-pdf', 'compress-pdf'] },
  { id: 'pptx-to-pdf', name: 'PowerPoint (PPTX) to PDF', description: 'Convert .pptx slides into high-res slide decks, 2/4/6-up handouts with speaker notes & vector PDF.', category: 'pdf', keywords: ['powerpoint', 'pptx', 'slides', 'deck', 'presentation', 'handout', 'pdf'], popular: true, nextTools: ['compress-pdf', 'pdf-to-images', 'split-pdf'] },
  { id: 'pdf-to-images', name: 'PDF to Images', description: 'Preview, crop, rotate, rename & render PDF pages to PNG, JPG, or WebP ZIP.', category: 'pdf', keywords: ['pdf', 'jpg', 'png', 'webp', 'images', 'render', 'crop'], popular: true, nextTools: ['images-to-pdf', 'split-pdf'] },
  { id: 'images-to-pdf', name: 'Images to PDF', description: 'Visual studio to arrange, crop, rotate, scan-enhance & build custom PDFs from photos.', category: 'pdf', keywords: ['images', 'jpg', 'png', 'webp', 'photos', 'pdf', 'scan', 'crop'], popular: true, nextTools: ['compress-pdf', 'pdf-protect', 'organize-pdf'] },
  { id: 'pdf-sign-edit', name: 'PDF Editor & Signer', description: 'Draw/type signatures, add text stamps & sign PDFs locally.', category: 'pdf', keywords: ['sign', 'signature', 'edit', 'annotate', 'pdf'], nextTools: ['pdf-protect', 'compress-pdf'], comingSoon: true, comingSoonNote: 'Upgrading to an interactive click-and-drag visual PDF page canvas.' },
  { id: 'pdf-ocr', name: 'PDF OCR Scanner', description: 'Extract selectable text from scanned/image PDFs locally.', category: 'pdf', keywords: ['ocr', 'scan', 'searchable', 'text', 'pdf'], nextTools: ['pdf-to-word', 'pdf-to-markdown'], comingSoon: true, comingSoonNote: 'Planned upgrade: multi-language OCR + searchable PDF text layer.' },
  { id: 'watermark-numbers-pdf', name: 'Watermark & Page Numbers', description: 'Live WYSIWYG overlay for text/tiled/logo watermarks, headers, footers & custom page numbering.', category: 'pdf', keywords: ['watermark', 'page numbers', 'header', 'footer', 'logo', 'stamp', 'pdf'], nextTools: ['pdf-protect', 'compress-pdf'] },
  { id: 'pdf-compare', name: 'PDF Compare', description: 'Compare two PDF documents side-by-side for page & text diffs.', category: 'pdf', keywords: ['compare', 'diff', 'versions', 'pdf'] },
  { id: 'pdf-redactor', name: 'PDF Redactor', description: 'Visually draw boxes or auto-search emails/phones across pages & permanently burn redactions into pixels.', category: 'pdf', keywords: ['redact', 'blackout', 'hide', 'sensitive', 'pii', 'blur', 'pdf'], nextTools: ['pdf-protect', 'compress-pdf'] },
  { id: 'pdf-protect', name: 'PDF Protect & Unlock', description: 'Encrypt PDFs with AES-256 passwords or unlock with password.', category: 'pdf', keywords: ['protect', 'password', 'encrypt', 'unlock', 'pdf'], popular: true },
  { id: 'pdf-form-filler', name: 'PDF Form Filler', description: 'Inspect, fill interactive AcroForm fields & flatten PDFs.', category: 'pdf', keywords: ['form', 'fill', 'acroform', 'flatten', 'pdf'], comingSoon: true, comingSoonNote: 'Planned upgrade: live visual page form filling, dropdowns & XFA fallback.' },
  { id: 'pdf-repair-inspect', name: 'PDF Repair & Inspector', description: 'Re-serialize broken PDFs, edit metadata & inspect page sizes.', category: 'pdf', keywords: ['repair', 'recover', 'inspect', 'metadata', 'pdf'], comingSoon: true, comingSoonNote: 'Planned upgrade: deeper XRef recovery and stream inspection.' },

  /* 2. Image & Photo Toolkit (13) */
  { id: 'image-editor', name: 'All-in-One Image Editor', description: 'Pro photo studio: crop, straighten, exposure/color/HSL, 14 filters, draw, arrows, blur, text, logos & frames.', category: 'image', keywords: ['editor', 'photo editor', 'filter', 'crop', 'draw', 'text', 'adjust', 'photoshop', 'retouch', 'image'], popular: true, nextTools: ['images-to-pdf', 'image-compressor'] },
  { id: 'image-compressor', name: 'Image Compressor', description: 'Compress JPG/WebP photos with live savings & batch ZIP.', category: 'image', keywords: ['compress', 'photo', 'reduce', 'optimize', 'image'], popular: true, nextTools: ['images-to-pdf', 'image-editor'] },
  { id: 'image-resizer', name: 'Image Resizer', description: 'Resize images to exact pixels or percentages with aspect lock.', category: 'image', keywords: ['resize', 'dimensions', 'scale', 'width', 'height'], popular: true },
  { id: 'image-cropper', name: 'Image Cropper', description: 'Crop photos with 1:1, 16:9, 4:5 presets or custom pixel box.', category: 'image', keywords: ['crop', 'trim', 'cut', 'aspect'] },
  { id: 'image-converter', name: 'Image Format Converter', description: 'Batch convert JPG ↔ PNG ↔ WebP & SVG-to-PNG locally.', category: 'image', keywords: ['jpg', 'png', 'webp', 'svg', 'convert'], popular: true, nextTools: ['image-compressor', 'images-to-pdf'] },
  { id: 'bg-remover', name: 'Background Remover', description: 'Smart color/edge cutout & eraser brush for clean transparent PNGs.', category: 'image', keywords: ['background', 'remove', 'transparent', 'cutout', 'png'], nextTools: ['passport-photo', 'yt-thumbnail'], comingSoon: true, comingSoonNote: 'Upgrading from color-keying to local AI subject segmentation.' },
  { id: 'passport-photo', name: 'Passport & Visa Photo Maker', description: 'Crop to official ID/visa dimensions & tile onto printable A4 sheet.', category: 'image', keywords: ['passport', 'visa', 'id photo', 'a4', 'print'], popular: true, nextTools: ['print-sheet'] },
  { id: 'photo-collage', name: 'Photo Collage & Stitcher', description: 'Combine multiple photos side-by-side, stacked, or in 2×2 grid.', category: 'image', keywords: ['collage', 'merge', 'stitch', 'grid', 'photos'] },
  { id: 'image-enhancer', name: 'Image Enhancer & Filters', description: 'Tune brightness, contrast, saturation, sharpness & upscale.', category: 'image', keywords: ['enhance', 'upscale', 'filters', 'brightness', 'contrast'] },
  { id: 'privacy-blur', name: 'Privacy Blur Tool', description: 'Click & drag to pixelate or blur sensitive details on screenshots.', category: 'image', keywords: ['blur', 'pixelate', 'hide', 'censor', 'privacy'], popular: true },
  { id: 'image-ocr', name: 'Image to Text (OCR)', description: 'Extract copyable text from screenshots, slides, or scans.', category: 'image', keywords: ['ocr', 'text', 'extract', 'screenshot'], nextTools: ['notes-manager'], comingSoon: true, comingSoonNote: 'Planned upgrade: multi-language OCR with block layout retention.' },
  { id: 'scoopy-screenshot', name: 'Scoopy Screenshot Studio', description: 'Frame screenshots with macOS window chrome, gradients & shadows.', category: 'image', keywords: ['scoopy', 'screenshot', 'mockup', 'frame', 'gradient'], popular: true },
  { id: 'grid-favicon', name: 'Grid Splitter & Favicons', description: 'Slice photos into 3×3 tiles or generate full website favicon packs.', category: 'image', keywords: ['grid', 'split', 'instagram', 'favicon', 'icon'] },

  /* 3. File, Video & Audio Toolkit (10) */
  { id: 'zip-unzip', name: 'ZIP / UNZIP Manager', description: 'Create compressed .zip bundles or inspect & extract archives.', category: 'media', keywords: ['zip', 'unzip', 'archive', 'extract'], popular: true },
  { id: 'file-type-detector', name: 'File Type Detector', description: 'Inspect magic-byte headers to identify real file formats.', category: 'media', keywords: ['file type', 'mime', 'magic bytes', 'inspect'] },
  { id: 'bulk-renamer', name: 'Bulk File Renamer', description: 'Batch rename files with prefix, numbering & regex exported as ZIP.', category: 'media', keywords: ['rename', 'bulk', 'batch', 'files'] },
  { id: 'duplicate-finder', name: 'Duplicate File Finder', description: 'Compare selected files/folders locally via SHA-256 to spot dupes.', category: 'media', keywords: ['duplicate', 'finder', 'hash', 'clean'], popular: true },
  { id: 'file-splitter', name: 'File Splitter & Joiner', description: 'Split large files into fixed MB chunks and reassemble cleanly.', category: 'media', keywords: ['split', 'join', 'chunk', 'large file'] },
  { id: 'video-compressor', name: 'Video Compressor', description: 'Re-encode video locally in-browser at lower bitrate & resolution.', category: 'media', keywords: ['video', 'compress', 'shrink', 'webm', 'mp4'], comingSoon: true, comingSoonNote: 'Requires ffmpeg.wasm integration for fast offline transcoding with audio.' },
  { id: 'video-trimmer', name: 'Video Trimmer & Clipper', description: 'Cut start/end timestamps from a local video clip without uploads.', category: 'media', keywords: ['video', 'trim', 'cut', 'clip'], comingSoon: true, comingSoonNote: 'Requires ffmpeg.wasm integration for instant lossless clip trimming.' },
  { id: 'video-converter', name: 'Video to GIF & WebM', description: 'Turn short video clips into looping animated GIFs or WebM.', category: 'media', keywords: ['video', 'gif', 'webm', 'convert'] },
  { id: 'audio-editor', name: 'Audio Trimmer & WAV Export', description: 'Slice MP3/WAV/OGG audio clips and export clean WAV audio.', category: 'media', keywords: ['audio', 'trim', 'cut', 'wav', 'mp3'] },
  { id: 'voice-recorder', name: 'Voice & Screen Recorder', description: 'Record microphone memos or screen tabs locally as WebM/WAV.', category: 'media', keywords: ['voice', 'record', 'screen', 'mic', 'memo'] },

  /* 4. Productivity & Habits (10) */
  { id: 'todo-list', name: 'To-Do List & Mini Kanban', description: 'Organize tasks by Today, In Progress & Done with completion bar.', category: 'productivity', keywords: ['todo', 'tasks', 'kanban', 'checklist'], comingSoon: true, comingSoonNote: 'Focused on core file/document tools first; full synced workspace coming later.' },
  { id: 'habit-tracker', name: 'Habit Tracker & Heatmap', description: 'Pinned daily habits, streaks & 26-week interactive heatmap.', category: 'productivity', keywords: ['habit', 'heatmap', 'streak', 'tracker'], comingSoon: true, comingSoonNote: 'Focused on core file/document tools first; habit sync coming later.' },
  { id: '75-challenge', name: '75-Day Challenge Blocks', description: 'Track a 75-day consistency challenge one interactive block at a time.', category: 'productivity', keywords: ['75 hard', 'challenge', 'blocks', 'consistency', 'habit'], comingSoon: true, comingSoonNote: 'Focused on core file/document tools first; challenge tracker coming later.' },
  { id: 'notes-manager', name: 'Notes Manager', description: 'Multi-note Markdown scratchpad with instant search & PDF export.', category: 'productivity', keywords: ['notes', 'markdown', 'scratchpad', 'notebook'], popular: true },
  { id: 'daily-planner', name: 'Daily Timebox Planner', description: 'Hour-by-hour daily schedule blocks with priority focus.', category: 'productivity', keywords: ['planner', 'schedule', 'timebox', 'day'], comingSoon: true, comingSoonNote: 'Focused on core file/document tools first; planner coming later.' },
  { id: 'calendar-ics', name: 'Calendar & .ICS Event Maker', description: 'Downloadable .ics calendar invites for Google/Outlook/Apple.', category: 'productivity', keywords: ['calendar', 'ics', 'event', 'invite', 'appointment'] },
  { id: 'pomodoro-timer', name: 'Focus Mode (Pomodoro Ring)', description: 'Circular SVG focus timer with Focus, Short & Long Break modes.', category: 'productivity', keywords: ['pomodoro', 'focus', 'study', 'timer', 'ring'], popular: true },
  { id: 'time-tracker', name: 'Time Tracker & Timesheet', description: 'Track project hours with stopwatch & export CSV timesheets.', category: 'productivity', keywords: ['time tracker', 'timesheet', 'hours', 'freelance'] },
  { id: 'meeting-manager', name: 'Meeting Notes & Actions', description: 'Capture attendees, agenda, decisions & copyable action items.', category: 'productivity', keywords: ['meeting', 'minutes', 'agenda', 'action items'], comingSoon: true, comingSoonNote: 'Will be upgraded alongside synced workspace notes.' },
  { id: 'study-flashcards', name: 'Flashcards & Doc Backup', description: 'Active-recall study decks + 1-click JSON export of all local data.', category: 'productivity', keywords: ['flashcards', 'study', 'backup', 'export'], comingSoon: true, comingSoonNote: 'Study decks planned for a dedicated student update.' },

  /* 5. Finance & Small Business Toolkit (10) */
  { id: 'invoice-generator', name: 'Invoice Generator', description: 'Create itemized PDF invoices with tax, logo & custom currency.', category: 'business', keywords: ['invoice', 'billing', 'pdf', 'freelance'], popular: true },
  { id: 'quotation-maker', name: 'Quotation / Estimate Maker', description: 'Generate clean client project quotes exported directly to PDF.', category: 'business', keywords: ['quotation', 'quote', 'estimate', 'proposal', 'pdf'] },
  { id: 'receipt-generator', name: 'Receipt Generator', description: 'Generate printable payment receipts for clients or rentals.', category: 'business', keywords: ['receipt', 'payment', 'proof', 'pdf'] },
  { id: 'expense-manager', name: 'Income & Expense Ledger', description: 'Track business/personal cashflow locally with CSV export.', category: 'business', keywords: ['expense', 'income', 'budget', 'ledger'], comingSoon: true, comingSoonNote: 'Paused until encrypted cloud/file sync is added to avoid browser cache loss.' },
  { id: 'gst-vat-calc', name: 'GST / VAT Tax Calculator', description: 'Calculate tax-exclusive & tax-inclusive amounts + CGST/SGST split.', category: 'business', keywords: ['gst', 'vat', 'tax', 'india', 'invoice'] },
  { id: 'profit-margin', name: 'Profit & Margin Calculator', description: 'Compute gross margin %, markup %, and break-even price.', category: 'business', keywords: ['profit', 'margin', 'markup', 'pricing'] },
  { id: 'inventory-manager', name: 'Inventory Stock Ledger', description: 'Track SKUs, stock counts, reorder alerts & export CSV.', category: 'business', keywords: ['inventory', 'stock', 'sku', 'shop'], comingSoon: true, comingSoonNote: 'Paused until persistent file-backed storage is added.' },
  { id: 'mini-crm', name: 'Mini CRM & Client List', description: 'Manage leads, contacts, deal value & follow-ups offline.', category: 'business', keywords: ['crm', 'clients', 'leads', 'sales'], comingSoon: true, comingSoonNote: 'Paused until persistent file-backed storage is added.' },
  { id: 'salary-ctc', name: 'Salary & CTC Calculator', description: 'Break down annual CTC into monthly take-home, PF & tax.', category: 'business', keywords: ['salary', 'ctc', 'in-hand', 'payroll'] },
  { id: 'trip-splitter', name: 'Group Expense Splitter', description: 'Split shared trip/office bills & find minimum settlement transfers.', category: 'business', keywords: ['split', 'splitwise', 'trip', 'expenses', 'friends'], popular: true },

  /* 6. QR Code, Links & Text Toolkit (10) */
  { id: 'qr-generator', name: 'QR Code Generator', description: 'Create PNG & SVG QR codes for URLs, text & vCards.', category: 'qrtext', keywords: ['qr', 'qrcode', 'svg', 'png'], popular: true },
  { id: 'wifi-qr', name: 'Wi-Fi QR Card Maker', description: 'Generate scannable guest Wi-Fi QR cards with network & password.', category: 'qrtext', keywords: ['wifi', 'qr', 'network', 'guest'] },
  { id: 'qr-scanner', name: 'QR Code Scanner', description: 'Scan QR codes from uploaded images or live webcam locally.', category: 'qrtext', keywords: ['qr', 'scan', 'decode', 'camera'] },
  { id: 'barcode-generator', name: 'Barcode Generator & Reader', description: 'Generate crisp Code 39 SVG/PNG barcodes or inspect barcode images.', category: 'qrtext', keywords: ['barcode', 'code39', 'svg', 'label'] },
  { id: 'utm-builder', name: 'UTM Campaign Link Builder', description: 'Build clean marketing tracking links & copy or export CSV.', category: 'qrtext', keywords: ['utm', 'url', 'marketing', 'campaign', 'link'] },
  { id: 'word-counter', name: 'Word & Read-Time Counter', description: 'Count words, characters, sentences, paragraphs & reading time.', category: 'qrtext', keywords: ['word', 'character', 'counter', 'essay'], popular: true },
  { id: 'text-diff', name: 'Text Diff Checker', description: 'Compare two texts line-by-line to spot additions & edits.', category: 'qrtext', keywords: ['diff', 'compare', 'changes', 'text'] },
  { id: 'csv-json-cleaner', name: 'CSV & JSON Data Cleaner', description: 'Preview CSV tables, sort/dedupe rows & convert CSV ↔ JSON.', category: 'qrtext', keywords: ['csv', 'json', 'table', 'clean', 'excel'] },
  { id: 'text-formatter', name: 'Text Formatter & Regex', description: 'Case convert, dedupe lines, clean whitespace & regex replace.', category: 'qrtext', keywords: ['case', 'format', 'dedupe', 'regex', 'clean'] },
  { id: 'entity-extractor', name: 'Email, URL & Link Extractor', description: 'Pull all emails, URLs, phone numbers & IPs from messy text.', category: 'qrtext', keywords: ['extract', 'emails', 'urls', 'links'] },

  /* 8. Essential Calculators (6) */
  { id: 'emi-calculator', name: 'EMI & Loan Calculator', description: 'Monthly EMI, total interest & amortization split.', category: 'calculators', keywords: ['emi', 'loan', 'mortgage', 'interest'], popular: true },
  { id: 'attendance-calc', name: 'Attendance Calculator', description: 'See how many classes you can skip or must attend for 75%+.', category: 'calculators', keywords: ['attendance', 'bunk', 'classes', 'college', '75%'], popular: true },
  { id: 'currency-calc', name: 'Currency Converter', description: 'Instant offline FX conversion with editable custom rate.', category: 'calculators', keywords: ['currency', 'usd', 'inr', 'eur', 'exchange'] },
  { id: 'unit-calc', name: 'Unit Converter', description: 'Convert length, weight, temperature, area, volume & speed.', category: 'calculators', keywords: ['unit', 'convert', 'km', 'miles', 'kg', 'temp'] },
  { id: 'percentage-calc', name: 'Percentage & Discount', description: '% of value, % change, final discount price & tip split.', category: 'calculators', keywords: ['percentage', 'discount', 'sale', 'math'] },
  { id: 'cgpa-calc', name: 'CGPA / GPA Calculator', description: 'Course credit GPA calculator + target grade predictor.', category: 'calculators', keywords: ['cgpa', 'gpa', 'grades', 'credits', 'college'], popular: true },

  /* 9. Creator & Professional Toolkit (12) */
  { id: 'resume-builder', name: 'Resume / CV Builder', description: 'ATS-friendly single-page resume editor exported to clean PDF.', category: 'creator', keywords: ['resume', 'cv', 'job', 'pdf'], popular: true },
  { id: 'business-card', name: 'Business Card Maker', description: 'Design clean front/back contact cards exported to PNG or PDF.', category: 'creator', keywords: ['business card', 'visiting card', 'contact', 'pdf'] },
  { id: 'id-card-maker', name: 'ID Card & Badge Maker', description: 'Create employee, student, or event badges with photo & QR.', category: 'creator', keywords: ['id card', 'badge', 'student', 'employee'] },
  { id: 'yt-thumbnail', name: 'YouTube Thumbnail Maker', description: '1280×720 thumbnail studio with bold text, shapes & overlays.', category: 'creator', keywords: ['youtube', 'thumbnail', '1280x720', 'creator'], comingSoon: true, comingSoonNote: 'Upgrading to layered templates and custom graphic presets.' },
  { id: 'poster-maker', name: 'Poster & Flyer Maker', description: 'Build crisp event flyers, notices & social promos exported to PNG/PDF.', category: 'creator', keywords: ['poster', 'flyer', 'event', 'banner'], comingSoon: true, comingSoonNote: 'Upgrading to designer SVG templates and Canva-background overlay.' },
  { id: 'certificate-maker', name: 'Bulk Certificate Generator', description: 'Upload background + CSV names to export a ZIP of PDF certificates.', category: 'creator', keywords: ['certificate', 'bulk', 'award', 'zip', 'pdf'], popular: true },
  { id: 'signature-pad', name: 'Signature & Stamp Maker', description: 'Draw smooth ink signatures or circular stamps as transparent PNG.', category: 'creator', keywords: ['signature', 'stamp', 'transparent', 'png'] },
  { id: 'print-sheet', name: 'Print-Ready A4 Photo Sheet', description: 'Tile ID photos, cards, or receipts cleanly onto printable A4 PDF.', category: 'creator', keywords: ['print', 'a4', 'sheet', 'tile', 'layout'] },
  { id: 'email-signature', name: 'Email Signature Builder', description: 'Generate clean HTML email signatures ready for Gmail/Outlook.', category: 'creator', keywords: ['email signature', 'gmail', 'outlook', 'html'] },
  { id: 'citation-maker', name: 'Citation Generator', description: 'Format APA, MLA, and IEEE academic citations instantly.', category: 'creator', keywords: ['citation', 'apa', 'mla', 'ieee', 'reference'] },
  { id: 'color-contrast', name: 'Color Palette & Contrast', description: 'Extract image palettes, convert HEX/RGB/HSL & check WCAG contrast.', category: 'creator', keywords: ['color', 'palette', 'contrast', 'wcag', 'hex'] },
  { id: 'svg-backdrop', name: 'Gradient & Wave Backdrop', description: 'Generate clean SVG waves & gradient backgrounds for slides/cards.', category: 'creator', keywords: ['svg', 'wave', 'gradient', 'backdrop'] },
];

export const TOOL_BY_ID = new Map(TOOLS_MANIFEST.map((t) => [t.id, t]));

export const LAZY_TOOLKITS: Record<ToolCategoryId, LazyExoticComponent<ComponentType<{ toolId: string }>>> = {
  pdf: lazy(() => import('../tools/pdf/PdfToolkit')),
  image: lazy(() => import('../tools/image/ImageToolkit')),
  media: lazy(() => import('../tools/media/FilesMediaToolkit')),
  productivity: lazy(() => import('../tools/productivity/ProductivityToolkit')),
  business: lazy(() => import('../tools/business/BusinessToolkit')),
  qrtext: lazy(() => import('../tools/qrtext/QrTextToolkit')),
  calculators: lazy(() => import('../tools/calculators/CalculatorsToolkit')),
  creator: lazy(() => import('../tools/creator/CreatorToolkit')),
};

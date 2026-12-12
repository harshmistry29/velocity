# Velocity Studio — Master Roadmap & Development Reminder

> **Workflow Rule:** Upgrade **one section at a time in strict order**:
> **1. PDF Section → 2. Image Section → 3. Files, Media, QR & Calculators → 4. Business & Creator Templates (Phase 2) → 5. Universal Excel Bulk Generator + Visual Canva/AI Field Placer (Phase 3) → 6. Coming Soon Tools**

---

## Section Order & Current Progress

### 1. PDF & Document Toolkit *(Current Focus)*

#### Completed Upgrades
- [x] **Merge PDF** (`MergePdfTool.tsx`) — Thumbnail cards, drag-and-drop, 3-stage chunked progress, Download Again, 1-click tool handoffs.
- [x] **Compress PDF** (`CompressPdfTool.tsx`) — Zero-bloat Smart Auto engine (Original vs. Lossless vs. Raster), file selection cards, batch ZIP, progress bar.
- [x] **Organize PDF** (`OrganizePdfTool.tsx`, `CropModal.tsx`, `ResizeModal.tsx`) — Visual page grid, FLIP sliding drag-and-drop, in-place Exclude/Restore/Remove Now, Extract Selected, interactive Crop & lossless Resize.
- [x] **Split PDF** (`SplitPdfTool.tsx`) — Visual Scissor Cuts, Pick & Extract, Every N Pages, Custom Ranges, batch Chapter/Part renaming before & after splitting, per-part handoffs.
- [x] **Word (`.docx`) ↔ PDF** (`WordToPdfTool.tsx`, `docxEnhancer.ts`, `PdfToWordTool.tsx`) — Hybrid `docx-preview` OOXML/DOM enhancer + Exact Visual + Coordinate Selectable Vector PDF; Editable Layout + Exact Visual `.docx` export.
- [x] **Excel / CSV ↔ PDF** (`ExcelToPdfTool.tsx`, `richPdfBuilder.ts`) — Wide-sheet column-band splitting (`Cols 1–10`, `11–20`...), Wide Poster Canvas, row scoping, progress + Cancel.
- [x] **Images ↔ PDF Studios** (`ImagesToPdfTool.tsx`, `ImageCropModal.tsx`, `PdfToImagesTool.tsx`) — FLIP sliding photo gallery, interactive crop & scan filters (`Auto Scan`, `B&W Doc`), paper matte frame preview, page cropping, PNG/JPG/WebP up to 4x DPI.
- [x] **PowerPoint (`.pptx`) → PDF** (`PptxToPdfTool.tsx`, `pptxParser.ts`) — Full 2x slides, 2/4/6-up A4 handouts with Speaker Notes, and Vector PDF.
- [x] **Markdown → PDF Studio** (`MarkdownToPdfTool.tsx`) — 4 document themes, quick formatting bar, `.md`/`.txt` import, Paper vs Split views, Vector & Styled Visual engines.
- [x] **Watermark & Page Numbers Studio** (`WatermarkNumbersTool.tsx`) — Live WYSIWYG overlay, single/tiled/logo PNG watermarks, 9-point grid, custom numbering templates & page scopes.
- [x] **PDF Redactor Studio** (`PdfRedactorTool.tsx`) — Multi-page visual boxes, auto-search Emails/Phones/Words across all pages, Blackout/Whiteout/Pixelate burn-in, metadata scrubbing.

#### Suggested Next PDF Improvements *(In Priority Order)*
1. **PDF Editor & Signer (`pdf-sign-edit`)** — *(Currently marked Coming Soon)*:
   - Replace blind `%` X/Y sliders with an interactive rendered PDF page canvas where users click & drag to place drawn signatures, typed text, dates, checkmarks, or stamps across any page — then promote out of **Coming Soon**!
2. **PDF Compare (`pdf-compare`) & PDF Protect/Unlock (`pdf-protect`)**:
   - Add word-level highlight diffs + side-by-side page images in `PDF Compare`; add PDF metadata/preview card + password strength & handoff in `PDF Protect`.

---

### 2. Image & Photo Toolkit *(Active Next Phase)*
- [x] **All-in-One Image Editor (`image-editor`)** (`ImageEditorTool.tsx`, `imageEditorEngine.ts`) — Crop/straighten/rotate/resize, Exposure/Highlights/Shadows/Color/HSL/Sharpen/Vignette/Fade/Grain sliders, 14 filter presets with strength blend, pen/highlighter/arrows/shapes/pixelate blur, draggable text & logo/emoji layers, aspect backdrops & Before/After split compare.
- [ ] **Passport & Visa Photo Maker** — Interactive face-crop box with head-height guide + custom country dimensions.
- [ ] **Privacy Blur Tool** — Undo stack, Gaussian blur vs. pixelate mode, multi-image batch queue.
- [ ] **Scoopy Screenshot Studio** — Social aspect ratio presets (16:9, 4:5, 1:1), custom backgrounds, logo watermark.
- [ ] **Image Compressor / Resizer / Converter / Enhancer** — Live before/after comparison slider + shared card progress UX.

---

### 3. Files, Media, QR, Text & Calculators *(After Image Section)*
- [ ] Polish **Bulk File Renamer** (regex preview, case transforms), **CSV/JSON Cleaner**, **QR Generator** (logo center embed), and **Audio Trimmer** (waveform preview).

---

### 4. Phase 2 — Studio-Grade Business & Creator Templates *(Why Velocity Beats Plain Text)*
- **Upgrade Invoice, Quotation & Receipt (`BusinessToolkit.tsx`)**:
  - Replace bare `page.drawText` with live A4 preview + **5 curated SVG/HTML templates** (Minimal, SaaS, GST Tax, Freelance, Bold).
  - Add company logo upload + **auto brand-color extraction**, `PAID` / `DUE` status stamps, and auto-generated **payment/UPI QR codes**.
- **Upgrade ID Card, Business Card & Certificate (`CreatorToolkit.tsx`)**:
  - Replace plain canvas rectangles (`strokeRect` / `fillRect`) with **5–6 curated SVG/HTML templates** per tool, dynamic shrink-to-fit text sizing, and transparent signature/seal integration.

---

### 5. Phase 3 — Universal Excel / CSV Bulk Generator + Canva/AI Field Placer
*(Reminder of how the Bulk Auto-Fill Algorithm works)*
1. **Excel/CSV Ingest (`xlsx`)**: Parse `.xlsx` / `.xls` / `.csv` into `{ headers, rows }`, plus optional **Photo ZIP / multi-image matching** by filename or ID column (for bulk ID cards).
2. **Fuzzy Column Auto-Mapper**: Match spreadsheet columns (`Student Name`, `Roll No`, `Amount`) to template tokens (`{{Name}}`, `{{ID}}`, `{{Amount}}`) with manual dropdown overrides and live Row 1 preview.
3. **Row Aggregation Modes**:
   - **1 Row = 1 Document** (Certificates, ID Cards, Business Cards, Payslips).
   - **Group-by-Key = 1 Document** (Group multiple Excel rows sharing the same `InvoiceNo` into one multi-line-item Invoice PDF with calculated totals & GST!).
4. **"Bring Your Own Canva / AI Design" Visual Field Placer**:
   - User uploads any blank certificate/ID/flyer background made in **Canva, Figma, or AI**.
   - Drag & drop token placeholders (`{{Name}}`, `{{Date}}`, `{{QR}}`, `{{Photo}}`) visually onto the design, preview rows, and export **Individual ZIP**, **Combined Multi-Page PDF**, or **A4 Printable Cut-Sheet**.

---

## Tools Currently Marked `Coming Soon` (27 Total)

These tools remain safely in the codebase with `comingSoon: true` in `src/data/toolsRegistry.ts` (accessible via **"Preview Early Prototype"** on their Coming Soon page):

### PDF (4)
- `pdf-sign-edit` — PDF Editor & Signer *(needs interactive visual page canvas)*
- `pdf-ocr` — PDF OCR Scanner *(needs multi-language support + searchable PDF text layer)*
- `pdf-form-filler` — PDF Form Filler *(needs visual page rendering & full field types)*
- `pdf-repair-inspect` — PDF Repair & Inspector *(needs deep XRef recovery)*

### Image (2)
- `bg-remover` — Background Remover *(needs AI segmentation instead of color-key threshold)*
- `image-ocr` — Image to Text (OCR) *(heavy traineddata download + layout limits)*

### Files, Video & Audio (2)
- `video-compressor` — Video Compressor *(needs `ffmpeg.wasm` so audio isn't dropped & speed isn't 1x real-time)*
- `video-trimmer` — Video Trimmer & Clipper *(needs `ffmpeg.wasm` for fast lossless cuts)*

### Video & Link Downloader (8)
- `yt-mp3` — YouTube to MP3 *(requires local `yt-dlp` companion or edge worker)*
- `yt-mp4` — YouTube to MP4 (HD / 4K) *(requires local `yt-dlp` + `ffmpeg` stream muxing)*
- `mp4-to-mp3` — MP4 to MP3 Converter *(requires `ffmpeg.wasm` offline audio extraction)*
- `social-video-dl` — Reels, X & Shorts Downloader *(requires local `yt-dlp` companion)*
- `yt-playlist-dl` — Playlist & Channel Batch DL *(requires local `yt-dlp` companion)*
- `yt-transcript` — YouTube Transcript & Subtitles *(companion fetch -> `.srt`/`.vtt`/notes)*
- `link-thumb-grab` — Link Thumbnail & Chapters Grabber *(companion/CORS metadata lookup)*
- `url-cleaner` — Link Unshortener & Tracker Stripper *(queued alongside Video & Link suite)*

### Productivity (6)
- `todo-list` — To-Do List & Mini Kanban
- `habit-tracker` — Habit Tracker & Heatmap
- `75-challenge` — 75-Day Challenge Blocks
- `daily-planner` — Daily Timebox Planner
- `meeting-manager` — Meeting Notes & Actions
- `study-flashcards` — Flashcards & Doc Backup

### Business Ledgers (3)
- `expense-manager` — Income & Expense Ledger *(paused until persistent file-backed sync)*
- `inventory-manager` — Inventory Stock Ledger *(paused until persistent file-backed sync)*
- `mini-crm` — Mini CRM & Client List *(paused until persistent file-backed sync)*

### Creator Graphics (2)
- `yt-thumbnail` — YouTube Thumbnail Maker *(needs layered template editor)*
- `poster-maker` — Poster & Flyer Maker *(needs designer templates & Canva overlay)*

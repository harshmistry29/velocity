# Velocity — Engineering Fixes & Upgrade Report

This document summarizes every issue identified across the **Velocity** PDF toolkit and UI, the underlying root causes, how each fix was implemented, and the files modified.

---

## 1. Brand Identity: Velocity Logo & Favicon Redesign

### Problem
- The original logo used four generic pastel squares with a plain stroke `V` and hardcoded `--ink` / `--ink-3` CSS variables that were not defined in `src/index.css` (causing low contrast in dark theme) and displayed an outdated `100 local tools` label.

### How We Fixed It
- Replaced the emblem in `src/components/VelocityLogo.tsx` with a custom gradient squircle badge featuring a geometric **V** chevron and speed-streak accent, paired with theme-aware CSS tokens (`--text-main`, `--text-muted`), a `Studio` tag, and `90+ local tools`.
- Updated the inline SVG `<link rel="icon">` in `index.html` to match the redesigned mark.

---

## 2. Direct Tool-to-Tool File Handoff Infrastructure

### Problem
- Clicking a recommended "Next Tool" button only navigated to an empty tool screen—users had to download the output PDF and manually re-upload it into the next tool.

### How We Fixed It
- Created `src/context/ToolHandoffContext.tsx` (`ToolHandoffProvider`, `useToolHandoff`, `useReceiveHandoffFile`) and wrapped `VelocityShell` in `src/App.tsx`.
- Tools can now call `handoffFile(file, targetToolId)`, which navigates directly to the destination tool and automatically loads the generated `File` into its workspace.

---

## 3. Merge PDF (`src/tools/pdf/MergePdfTool.tsx`)

### Problem
- Selected PDFs rendered as a plain single-line text list without visual previews or drag-and-drop card reordering.
- Merging large PDFs ran synchronously without yielding to the browser paint loop or showing progress, making the page appear frozen until a sudden silent download occurred.
- No post-merge workflow guided users to compress, convert, or protect the merged file.

### How We Fixed It
- **Rich File Card Grid**: Renders async Page 1 thumbnails (`renderPdfFirstPageThumbnail`), order badges (`#1`, `#2`, ...), page count, file size, editable output filename, drag-and-drop card reordering, and up/down/remove buttons.
- **3-Stage Live Progress & Download Feedback**: Copies pages in 20-page chunks while yielding UI frames (`yieldToUiFrame`) so progress updates smoothly (`Step 1/3 Merging` → `Step 2/3 Building PDF` → `Step 3/3 Downloading`), displays completion stats, triggers a toast, and keeps a **Download Again** button.
- **1-Click Post-Merge Recommendations**: Direct handoff cards to **Compress PDF** (highlighted as *Recommended* for outputs > 2 MB), **PDF to Word**, **Page Numbers & Watermark**, **Protect with Password**, **Organize Pages**, and **Split / Extract Pages**.

---

## 4. Compress PDF (`src/tools/pdf/CompressPdfTool.tsx`)

### Problem
- **Size Increase Bug (`96.09 KB → 125.33 KB`, shown as `-30% reduction`)**: The old compressor unconditionally rasterized every PDF page into a JPEG image. For compact text/vector PDFs (such as resumes), rasterized images were larger than the original vector streams and destroyed text selectability. The UI also displayed negative reduction numbers inside a green success banner.
- **Unclear File Selection & Busy State**: Selecting a file gave minimal visual feedback, and clicking **Compress PDF** showed no per-page progress, causing users to click repeatedly.

### How We Fixed It
- **Smart Zero-Bloat Compression Engine**: Added 6 presets (**Smart Auto**, **Lossless Text**, **Balanced**, **Strong Shrink**, **Extreme**, **Custom**). The compressor runs lossless object-stream cleanup (`copyPages` + `useObjectStreams: true`) and compares candidate sizes against the original PDF—automatically keeping the smallest valid output so file sizes never bloat, and explaining when a text PDF was kept lossless.
- **Clear File Selection Cards & Batch Support**: Immediately displays a **File Selected & Ready** card (or grid for multiple PDFs) with Page 1 thumbnail, page count, size, and PDF type hint, plus toast confirmation.
- **3-Step Workflow & Before/After Metrics**: Added step pills, a live per-page progress bar, Original vs. Final Size comparison cards, optional auto-download, **Download Again** / **Download All (ZIP)**, and 1-click next-tool handoffs.

---

## 5. Organize PDF (`src/tools/pdf/OrganizePdfTool.tsx`, `organizePdfHelpers.ts`, `CropModal.tsx`, `ResizeModal.tsx`)

### Problem
- Page cards only showed plain `P1`, `P2` text boxes without visual thumbnails, making reordering confusing.
- HTML5 drag-and-drop lacked `dataTransfer.setData` and child-safe `dragLeave` guards, causing drops and highlights to fail or flicker.
- Thumbnail streaming could spin indefinitely if a PDF failed to render.
- Opening modals caused a tall dark backdrop where the dialog sat far down the page, forcing scrolling.
  - **Root cause**: `.animate-enter` in `src/index.css` used `animation-fill-mode: both` with `transform: translateY(0)` at `to`, leaving a permanent CSS `transform` on the parent wrapper that broke `position: fixed` viewport centering.
- Missing visual page tools (crop, resize, selective extract) and harsh immediate deletion into a separate bottom list.

### How We Fixed It
- **Fixed Modal Viewport Positioning**: Changed `.animate-enter` in `src/index.css` to `backwards` with `transform: none` at `to`, and portal-mounted `CropModal` and `ResizeModal` to `document.body` via `createPortal` with `Escape` closing.
- **Visual Thumbnail Grid + Bulletproof Drag-and-Drop with FLIP Sliding**:
  - Streams live page previews via `streamPdfPageThumbnails` in `src/tools/pdf/pdfThumb.ts` (with guaranteed completion cleanup).
  - Left/right half detection displays a live vertical insertion beam (`→ P.X`) between cards and nudges neighboring cards apart; on drop (and arrow moves, jumps, reverses, and undo), **FLIP layout transitions** smoothly slide cards into their new slots.
  - Click any **`Page X`** badge to jump a page straight to a target position, or insert **`+ Blank`** pages and **Duplicate** pages.
- **Two-Step In-Place Delete**: Clicking the dustbin icon turns the page card into an in-place white dashed **Excluded** card (`Won't appear in final PDF`) with explicit **Restore** and **Remove Now** buttons (plus 25-step **Undo**).
- **Sticky Action Toolbar + Multi-Select + Extract**: Supports checkboxes (`Shift+Click` range select), **All / Odd / Even / Range** selection, **Extract Selected PDF**, and bulk rotate/crop/resize/exclude.
- **Visual Crop & Lossless Resize**:
  - `CropModal.tsx`: High-res interactive crop rectangle with corner/edge drag handles, margin sliders, quick presets, inline rotation (`-90°/+90°`), Prev/Next page stepping, and Apply to **This / Selected / All Pages**, exported via `setCropBox` / `setMediaBox` (rotation-mapped in `mapVisualCropToPdfBox`).
  - `ResizeModal.tsx`: Standardize selected or all pages to **A4**, **US Letter**, **Legal**, **Match Page 1**, or **Custom (`mm`/`in`/`pt`)** with **Fit** or **Fill** scaling using vector Form XObject embedding (`embedPage`).

---

## 6. Split PDF (`src/tools/pdf/SplitPdfTool.tsx`)

### Problem
- Provided only two plain radio inputs and a raw range string with no visual page tracking, no cut dividers, no way to preview what each split PDF would contain, and no way to name chapters before downloading a ZIP.

### How We Fixed It
- **4 Visual Split Modes**:
  1. **Visual Cut Points** (default): Place `✂ Cut After P.X` dividers directly on page cards (or via *Every N pages* / *Cut Every Page*) to group pages into color-coded parts (`Part 1`, `Part 2`, ...).
  2. **Pick & Extract Pages**: Click thumbnails (`Shift+Click` for ranges) or type ranges (`All / Odd / Even` presets), exporting as 1 combined PDF or a ZIP of single pages.
  3. **Every N Pages**: Equal page chunks with live color-group previews.
  4. **Custom Ranges**: Multiple named output PDFs from arbitrary page ranges.
- **Batch Chapter & Part Renaming (Before & After Split)**:
  - Quick-rename all parts (`Chapter-1..`, `Part-1..`, `Unit-1..`, `Section-1..`, or custom prefix) or edit individual filenames inline in the **Live Split Plan** (for both Cut Points and Every-N-Pages chunks).
  - Editable filenames on post-split output cards automatically rebuild the ZIP with updated chapter names when clicking **Download All (ZIP)**.
- **High-Res Zoom Inspector & Per-Part Handoffs**: Inspect pages up close with Prev/Next stepping and inline cut toggling, download individual parts or ZIP, and send any split part straight to **Compress**, **Protect**, **Organize**, **To Word**, or **Watermark**.

---

## 7. Document & Format Converters (`WordToPdfTool.tsx`, `PdfToWordTool.tsx`, `richPdfBuilder.ts`, `richDocxBuilder.ts`, `PdfToolkit.tsx`)

### Problem
- **Word (`.docx`) → PDF**: Called `mammoth.extractRawText()` and wrote unformatted single-font plain text via `buildTextPdfBytes()`, losing all headings, bold/italic/underline, alignment, bullet/numbered lists, tables, and embedded images.
- **PDF → Word (`.docx`)**: Extracted plain text strings via `extractPdfPagesText()` and wrote bare `<w:p><w:r><w:t>` XML without font weights, sizes, alignment, tables, lists, styles, or page breaks.
- **Excel/CSV → PDF & PDF → Excel**: Joined spreadsheet cells with `'   |   '` into plain monospace text instead of rendering bordered PDF tables, and split PDF lines blindly on whitespace instead of column coordinates.
- **Markdown/HTML ↔ PDF**: Stripped `#` and `**` via regex instead of rendering formatted Markdown headings, lists, code blocks, blockquotes, and tables.

### How We Fixed It
- **Rich HTML → Vector PDF Engine (`src/tools/pdf/richPdfBuilder.ts`)**:
  - Embeds `Helvetica`, `HelveticaBold`, `HelveticaOblique`, `HelveticaBoldOblique`, and `Courier` to render inline mixed spans (bold, italic, underline, strikethrough, inline code, links), headings (`H1`–`H6`), left/center/right alignment, nested bullet & numbered lists, blockquotes, code blocks, auto-sized bordered tables with shaded headers, page breaks, and embedded PNG/JPEG/canvas-converted images.
  - Includes Unicode/WinAnsi sanitization (`sanitizeForFont`) so special symbols never throw encoding errors.
- **Word (`.docx`) → PDF (`src/tools/pdf/WordToPdfTool.tsx`, `src/tools/pdf/richPdfBuilder.ts`)**:
  - Upgraded to a **Hybrid `docx-preview` Engine** (`renderAsync` with `inWrapper: false`, `breakPages: true`, `useBase64URL: true`, headers/footers/footnotes enabled):
    - **Exact Visual Layout PDF (`buildExactVisualPdfFromDom`)**: Captures each rendered `<section class="docx">` page at 2x resolution via `html-to-image` (`toJpeg`) into a pixel-faithful PDF preserving divider lines, exact font sizes, colors, cell shading, merged cells, floating/inline images, headers/footers, and non-Latin scripts.
    - **Selectable Vector PDF (`buildRichPdfFromRenderedDom`)**: Walks the live `docx-preview` DOM reading `getComputedStyle` (font sizes, bold/italic/underline/strike, text RGB colors, background fills, border lines, `::before` list markers, `colSpan` merged cells, and images) to emit selectable vector PDFs.
    - **Native Print PDF**: Opens the rendered `docx-preview` sheets cleanly for browser vector PDF printing.
- **Layout-Preserving PDF → Word (`src/tools/pdf/richDocxBuilder.ts`, `src/tools/pdf/PdfToWordTool.tsx`)**:
  - `extractStructuredPdfModel` inspects PDF.js item coordinates (`x`, `y`, `width`), font sizes, and font family flags (`Bold`, `Italic`, `Mono`) to reconstruct **Headings (`H1`–`H3`)**, **aligned paragraphs**, **bullet/numbered lists**, **multi-column tables**, and **flowing paragraphs**.
  - Offers **Editable Formatted Word (`.docx`)** (styled OOXML `styles.xml`, `<w:tbl>` tables with borders/header shading, list indents, and `<w:br w:type="page"/>` page breaks) **and** **Exact Visual Layout (`.docx`)** (2x high-DPI page renders embedded inside Word pages for graphic-heavy documents), with a live styled preview.
- **Excel ↔ PDF & Markdown ↔ PDF (`src/tools/pdf/PdfToolkit.tsx`)**:
  - `ExcelToPdf` now supports multi-sheet selection, Landscape/Portrait toggle, HTML table preview, and bordered PDF tables via `buildRichPdfFromHtml`.
  - `PdfToExcel` uses `extractStructuredPdfModel` to detect tabular grids accurately and exports both `.xlsx` and `.csv`.
  - `PdfToMarkdown` outputs `#` headings, `**bold**` / `*italic*` / `` `code` ``, `- ` lists, and GFM Markdown tables; `MarkdownTextToPdf` parses with `marked` and renders live split-pane preview + styled vector PDF.

---

## 8. Excel/CSV → PDF Wide-Sheet Engine & Word → PDF OOXML/DOM Fidelity Repair (`ExcelToPdfTool.tsx`, `docxEnhancer.ts`, `WordToPdfTool.tsx`, `richPdfBuilder.ts`)

### Problem
- **Excel/CSV → PDF**: Wide datasets (such as 133-column × multi-thousand-row CSV/XLSX sheets) forced all columns into a single page width (~5pt per column), wrapping cells 1 character per line into hundreds of unreadable pages (e.g., 661 pages) while freezing the browser UI.
- **Word (`.docx`) → PDF**: Floating images, horizontal/shape divider lines, font families, and base font sizes could disappear or shift due to:
  1. Tailwind v4 Preflight (`img { max-width: 100%; display: block; }`) collapsing `docx-preview`'s `width: 0px` `wrapNone` floating image wrappers to `0px`.
  2. `docx-preview` ignoring DrawingML `<wps:wsp>` / `<wpg:wgp>` shapes/lines/textboxes, `<v:roundrect>`, `w:hAnsi` fonts, `--docx-minorAscii-font` vars, `o:relid`, case-sensitive `.PNG`/`.JPG` `[Content_Types]` entries, and setting `height="0"` on horizontal VML `<v:line>` elements.
  3. `toJpeg` skipping document `<style>`/`@font-face` rules (`skipFonts: true`), inheriting `"Outfit"` `16px` app styles when defaults were missing, and `buildRichPdfFromRenderedDom` discarding DOM positions and always emitting Helvetica.

### How We Fixed It
- **Built `buildSpreadsheetPdf` + `ExcelToPdfTool.tsx`**: Added smart column-width sampling, **Split Columns** into readable labeled horizontal bands (`Columns 1–10`, `11–20`...), **Wide Single Canvas** (expanding PDF width cleanly), row range scoping, repeated headers, chunked `yieldToUiFrame()` progress + Cancel button, virtualized preview, and tool handoffs.
- **Built `src/tools/pdf/docxEnhancer.ts` + upgraded `WordToPdfTool.tsx` & `richPdfBuilder.ts`**: Pre-processes `.docx` OOXML archives and repairs the live `docx-preview` DOM (neutralizing Tailwind image/SVG resets, extracting DrawingML shapes/lines/textboxes, fixing VML lines & MIME headers, mapping theme font stacks & `docDefaults`, enabling `experimental: true` tab stops), passes inlined CSS via `fontEmbedCSS` with whitespace canvas slicing in `buildExactVisualPdfFromDom`, and upgrades `buildRichPdfFromRenderedDom` to read true DOM `getBoundingClientRect()` & `Range.getClientRects()` coordinates with Serif/Sans/Mono font families.

---

## 9. Images-to-PDF Studio & PDF-to-Images Extractor Studio (`ImagesToPdfTool.tsx`, `ImageCropModal.tsx`, `imagePdfHelpers.ts`, `PdfToImagesTool.tsx`, `ToolHandoffContext.tsx`)

### Problem
- **Images to PDF** and **PDF to Images** previously offered only bare dropdowns and a basic filename list: no visual ordering, no cropping or rotation, no document scan cleanup for camera photos, no exclude/restore workflow, no page-frame margin previews, no page-range selection or DPI/WebP/batch naming, and no progress feedback.

### How We Built the Studios
- **Multi-File Handoffs (`src/context/ToolHandoffContext.tsx`)**: Added `handoffFiles` and `useReceiveHandoffFiles` so rendered images from **PDF to Images** can flow directly into **Images to PDF** in one click.
- **Flagship Images-to-PDF Studio (`ImagesToPdfTool.tsx`, `ImageCropModal.tsx`, `imagePdfHelpers.ts`)**:
  - Draggable image cards with insertion beams (`→ #X`), FLIP sliding animation, position jump, duplicate, two-step in-place Exclude/Restore, 25-step Undo, A–Z/Z–A/Reverse sorting, and realistic page-frame previews.
  - Interactive `ImageCropModal` (`createPortal`) supporting 8-handle crop, aspect-ratio presets (`A4`, `Letter`, `1:1`, `4:3`, `16:9`), rotation/flips, captions, and pixel-level **Auto Scan** & **B&W Doc** paper-whitening filters applied across single, selected, or all images.
  - Full layout & quality controls (`A4`, `Letter`, `Legal`, `Square`, `Fit Exact Image`; Auto/Portrait/Landscape; Contain/Cover/Natural fit; paper matte theme; frame border; page numbers & captions; Lossless/Balanced/Compact encoding) with chunked progress and PDF tool handoffs.
- **PDF-to-Images Studio (`PdfToImagesTool.tsx`)**:
  - Snappy streaming thumbnails on drop, multi-select & range picker, two-step Exclude/Restore, per-page rotation & visual diagram/margin cropping via `CropModal`, batch prefix/inline renaming (`page-1`, `slide-1`, `figure-1`), **PNG** (optional transparent canvas) / **JPG** / **WebP** export up to **4x (288 DPI)** with Cancelable progress bar, high-res zoom modal, live ZIP rebuild, and **Send to Images-to-PDF** handoff.

---

## 10. Markdown Studio, PowerPoint (.pptx) to PDF, Live Watermark & Interactive PDF Redactor (`MarkdownToPdfTool.tsx`, `pptxParser.ts`, `PptxToPdfTool.tsx`, `WatermarkNumbersTool.tsx`, `PdfRedactorTool.tsx`)

### Problem
- **Markdown / Text → PDF** lacked quick formatting controls, document themes, file import, templates, page-size/margin settings, and styled visual export.
- **PowerPoint (`.pptx`) → PDF** did not exist in the toolkit.
- **Watermark & Page Numbers** lacked live preview, anchor placement, tiled grids, logo watermarks, numbering templates, skip-cover support, and page-range scoping, and rotated text off-center.
- **PDF Redactor** cleared redaction boxes when switching pages (`setBoxes([])`), lacked box selection/move/delete/undo, had no auto-search for emails/phones/keywords, and offered no blackout/whiteout/pixelate or metadata scrub controls.

### How We Fixed It & What Was Built
- **Markdown Studio (`MarkdownToPdfTool.tsx`)**: Added starter templates, `.md`/`.txt` import, cursor-aware formatting buttons, `+ Page Break`, 4 paper themes, `Split`/`Write`/`Paper` views, word/read-time stats, Vector vs Styled Visual export, Download Again, `.MD`/`.HTML` downloads, and PDF tool handoffs.
- **PowerPoint → PDF (`pptxParser.ts`, `PptxToPdfTool.tsx`)**: Added OOXML parser + slide deck studio with slide skip/restore, speaker-notes lightbox, **Full Slides (2x)**, **2-Up Handouts with Speaker Notes**, **4-Up**, **6-Up**, and **Vector Text PDF**, plus `pptx` detection in `OverviewDirectory.tsx`.
- **Watermark & Page Numbers (`WatermarkNumbersTool.tsx`)**: Added real-time page overlay preview synced to center-pivot PDF rotation math, single/tiled/logo watermarks, 9-point anchor grid, numbering styles (`Page X of Y`, `X / Y`, Roman, Custom), running side note, skip-cover toggle, page filter scope, and chunked progress.
- **PDF Redactor (`PdfRedactorTool.tsx`)**: Saved normalized redaction boxes per page with thumbnail navigator, live draft boxes, Move/Delete box tool + 25-step Undo, cross-page regex/phrase **Auto-Redact** (including **Auto Emails** & **Auto Phones** across split PDF text runs), **Blackout/Whiteout/Pixelate** masks, high-DPI permanent pixel flattening, and metadata scrubbing.

---

## 11. All-in-One Image Editor Studio (`ImageEditorTool.tsx`, `imageEditorEngine.ts`)

### Problem
- The Image & Photo section previously split basic single actions (resize, crop, blur, enhance) across tiny disconnected panels without a unified interactive photo studio supporting layered text, drawing, color grading, filter thumbnails, frames, undo/redo, and split compare.

### How We Built It
- **Canvas Rendering Pipeline (`src/tools/image/imageEditorEngine.ts`)**: Normalized `[0..1]` coordinate engine pairing 60fps interactive preview rendering with full-resolution native exports across transform/crop/straighten, 15 light/color/detail adjustments, 14 blendable color grades, vector annotations & mosaic pixelate redaction, draggable text/sticker/logo layers, rounded corners, and blurred/gradient/aspect-padded frames.
- **Studio Workspace (`src/tools/image/ImageEditorTool.tsx`)**: Added 6 studio tool tabs, Undo/Redo stacks (`Ctrl+Z`/`Ctrl+Y`), Hold Original + interactive Before/After Split Compare slider, Clipboard PNG copy, PNG/JPG/WebP export, and bidirectional handoffs with **PDF to Images** and **Images to PDF**.

---

## Summary of Files Added & Modified

- **Modified**: `index.html`, `src/index.css`, `src/App.tsx`, `src/components/VelocityLogo.tsx`, `src/components/OverviewDirectory.tsx`, `src/components/TopNavbar.tsx`, `src/context/ToolHandoffContext.tsx`, `src/data/toolsRegistry.ts`, `src/types/tool.ts`, `src/tools/pdf/PdfToolkit.tsx`, `src/tools/pdf/richPdfBuilder.ts`, `src/tools/pdf/WordToPdfTool.tsx`, `src/tools/pdf/PdfToImagesTool.tsx`, `src/tools/image/ImageToolkit.tsx`, `ROADMAP.md`, `CHANGELOG.md`, `public/changelog.html`, `FIXES.md`
- **Added**:
  - `src/tools/image/imageEditorEngine.ts`
  - `src/tools/image/ImageEditorTool.tsx`
  - `src/tools/pdf/pdfThumb.ts`
  - `src/tools/pdf/MergePdfTool.tsx`
  - `src/tools/pdf/CompressPdfTool.tsx`
  - `src/tools/pdf/OrganizePdfTool.tsx`
  - `src/tools/pdf/organizePdfHelpers.ts`
  - `src/tools/pdf/CropModal.tsx`
  - `src/tools/pdf/ResizeModal.tsx`
  - `src/tools/pdf/SplitPdfTool.tsx`
  - `src/tools/pdf/richPdfBuilder.ts`
  - `src/tools/pdf/docxEnhancer.ts`
  - `src/tools/pdf/WordToPdfTool.tsx`
  - `src/tools/pdf/ExcelToPdfTool.tsx`
  - `src/tools/pdf/MarkdownToPdfTool.tsx`
  - `src/tools/pdf/pptxParser.ts`
  - `src/tools/pdf/PptxToPdfTool.tsx`
  - `src/tools/pdf/imagePdfHelpers.ts`
  - `src/tools/pdf/ImageCropModal.tsx`
  - `src/tools/pdf/ImagesToPdfTool.tsx`
  - `src/tools/pdf/PdfToImagesTool.tsx`
  - `src/tools/pdf/WatermarkNumbersTool.tsx`
  - `src/tools/pdf/PdfRedactorTool.tsx`
  - `src/tools/pdf/richDocxBuilder.ts`
  - `src/tools/pdf/PdfToWordTool.tsx`
  - `ROADMAP.md`
  - `FIXES.md`

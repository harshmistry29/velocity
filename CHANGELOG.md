# Changelog — Velocity Studio

All notable improvements, bug fixes, and architectural upgrades to **Velocity** are recorded here (and rendered visually in [public/changelog.html](public/changelog.html)).

---

## [v1.13.0] — 2026-12-12 — Mobile-First Responsive Overhaul & Direct Smart Drop Handoff

### Fixed & Upgraded
- **Direct Smart Drop File Handoff (`src/components/OverviewDirectory.tsx`, `src/context/ToolHandoffContext.tsx`, 35 tools)**:
  - Fixed Smart Drop buttons to transfer dropped files via `handoffFiles` instead of dropping the upload on navigation, added multi-file support (`+ Add`) with smart multi-PDF / multi-image detection, and added an idempotent `claimHandoff` guard for React StrictMode.
  - Added multi-file and direct file receivers across `MergePdfTool`, `CompressPdfTool`, `WordToPdfTool`, `ExcelToPdfTool`, `PptxToPdfTool`, `MarkdownToPdfTool`, `ImageToolkit` (12 tools), `FilesMediaToolkit` (5 tools), and `QrTextToolkit` (3 tools) — bringing auto-load handoffs to `35` tools.
- **Mobile Navigation, Shell & Home Workbench (`index.html`, `src/index.css`, `src/components/TopNavbar.tsx`, `src/App.tsx`, `src/components/OverviewDirectory.tsx`, `src/components/Dropzone.tsx`)**:
  - Exposed mobile Search, Theme Switcher, and scrollable Browse Category Drawer directly in `TopNavbar` below `640px`.
  - Turned Quick Dock, Category Explorer tabs, and `Recently Used & Featured` showcase cards into smooth mobile horizontal swipe rows / snap carousel; added `overflow-x: clip`, `touch-action: manipulation`, and desktop-scoped hover lifts in `src/index.css`.
- **Mobile Organize PDF, Merge, Split, Compress & Studio Polish**:
  - **Organize PDF (`OrganizePdfTool.tsx`, `CropModal.tsx`, `ResizeModal.tsx`)**: Scoped the multi-row toolbar sticky behavior to desktop (`md:sticky`), added collapsible mobile `More` drawer, added **Touch Pick-up & Move** reordering (`movingUid`), switched to `2×` / `3×` mobile page grids, added a sticky bottom mobile action dock (`md:hidden`), and enlarged crop drag handles (`h-5 w-5 sm:h-3.5 sm:w-3.5` + `touch-none`).
  - **Merge, Split, Compress, Image-PDF, Image Editor & Secondary Tools (`MergePdfTool.tsx`, `SplitPdfTool.tsx`, `CompressPdfTool.tsx`, `ImagesToPdfTool.tsx`, `PdfToImagesTool.tsx`, `ImageCropModal.tsx`, `PdfRedactorTool.tsx`, `ImageEditorTool.tsx`, `PdfToolkit.tsx`, `BusinessToolkit.tsx`, `ProductivityToolkit.tsx`)**: Scoped tall multi-row toolbars to `md:sticky`, added mobile sticky bottom export docks, compact `2×2` Split mode tabs, responsive redactor thumbnail strip, and eliminated fixed-width overflow traps.

---

## [v1.12.0] — 2026-12-12 — Vault Storage Engine, Downloads Section & Doodle / Midnight Redesign

### Added & Upgraded
- **Space-Optimized Vault Storage Architecture (`src/utils/compactCodecs.ts`, `src/utils/vaultStorage.ts`, `src/utils/storage.ts`, `src/App.tsx`)**:
  - Added 46-byte/year Base64 bitset codecs (`CompactHabitYearMap`) and 2-bit state codecs (`encode2BitYearStates`) plus sparse map pruning and native browser `CompressionStream` gzip compression.
  - Added IndexedDB Vault (`velocity_vault_db`) with 350ms debounced write coalescing, `visibilitychange`/`pagehide` flushes, `navigator.storage.persist()` eviction protection, live storage footprint breakdown in the Backup modal, compressed `.velvault.gz` export/import, and direct File System Access disk saving (`saveVaultBlobToDiskFile`).
- **Video & Link Downloader Category — Coming Soon (`src/tools/downloads/DownloadsToolkit.tsx`, `src/data/categories.ts`, `src/data/toolsRegistry.ts`, `ROADMAP.md`)**:
  - Added `8` Coming Soon entries (`yt-mp3`, `yt-mp4`, `mp4-to-mp3`, `social-video-dl`, `yt-playlist-dl`, `yt-transcript`, `link-thumb-grab`, `url-cleaner`) bringing Velocity to `100` tools across `9` categories (`3×3` TopNavbar grid), plus copyable `yt-dlp` / `ffmpeg` prototype previews.
- **UI, Themes & Visual Showcase (`src/components/`, `src/data/toolGuides.ts`, `src/context/ThemeContext.tsx`, `src/index.css`)**:
  - Redesigned `VelocityLogo` + favicon, simplified `TopNavbar` (kept Categories, `Ctrl K` search & Theme switcher), replaced the 3 Pack cards with `Recently Used & Featured` illustrated showcase cards across all 3 themes, added the single **xBoard** companion card in the Hero card, and hid the bottom horizontal scrollbar across every theme (`vel-rail-hide-scroll` + wheel scroll).
  - **Doodle Mode (`Guided`)**: Replaced bright yellow with Linen/Ink/Indigo (`#4f46e5`), built `100` bespoke tool banners (`ShowcaseArtwork.tsx`), framed format-aware Dropzone with `Ctrl+V` clipboard file paste (`Dropzone.tsx`), tactile card-style sibling rail, and `? How to use` 3-step quick-guide drawers (`toolGuides.ts`).
  - **Midnight Mode (`Monochrome Dark`)**: Styled as Paper's dark twin in matte black `#101012`, charcoal `#19191d`, grey `#24242a`, off-white `#f3efe6`, unified charcoal icon tiles, Crisp Off-White mini-preview cards (`.vel-art-stage`), and single **Cobalt Blue `#3b82f6`** accent.

---

## [v1.11.0] — 2026-12-12 — All-in-One Image Editor Studio (`image-editor`)

### Added
- **All-in-One Image Editor Studio (`src/tools/image/ImageEditorTool.tsx`, `src/tools/image/imageEditorEngine.ts`, `src/tools/image/ImageToolkit.tsx`, `src/data/toolsRegistry.ts`)**:
  - **Transform, Crop & Resize**: Interactive 8-handle crop box with `Free`/`1:1`/`4:5`/`16:9`/`4:3`/`9:16` presets, `-90°/+90°` rotate, `-45°..+45°` tilt straighten with auto edge fill, flips, rounded corners, and locked/free pixel resize (`50%`, `75%`, custom W×H).
  - **Light, Color & Detail Sliders**: 15 real-time non-destructive adjustments (Exposure, Brightness, Contrast, Highlights, Shadows, Saturation, Vibrance, Temperature, Tint, Hue, Sharpen, Blur, Vignette, Matte Fade, Film Grain) plus **Auto Enhance**.
  - **14 Filters with Live Thumbnails**: Generates preview tiles directly from the loaded photo (`Auto Punch`, `Vivid`, `Warm`, `Cool`, `Vintage 70s`, `Matte`, `B&W`, `Noir`, `Sepia`, `Neon Split`, `Pastel`, `Doc Clean`, `HDR`) with adjustable blend strength.
  - **Draw, Shapes, Redact & Stickers**: Freehand pen, highlighter, pointer arrows, lines, rectangle/filled/ellipse shapes, mosaic pixelate blur brush, draggable multi-line text overlays (with font/bold/italic/pill bg/shadow/rotation), emoji stickers, and PNG logo overlay.
  - **Frames, Compare & Export**: Border padding, aspect-ratio canvas padding (`1:1`, `4:5`, `16:9`, `9:16`, `4:3`) with blurred photo/gradient/matte backdrops & drop shadow, interactive Split Before/After slider + Hold Original button, Undo/Redo (`Ctrl+Z`/`Ctrl+Y`), PNG/JPG/WebP export, Clipboard copy, and 1-click **To Images-to-PDF** / **PDF-to-Images → Edit** handoffs.

---

## [v1.10.0] — 2026-12-11 — PowerPoint to PDF, Markdown Studio, WYSIWYG Watermark & Visual PDF Redactor

### Added & Upgraded
- **PowerPoint (`.pptx`) → PDF (`src/tools/pdf/pptxParser.ts`, `src/tools/pdf/PptxToPdfTool.tsx`, `src/tools/pdf/toolsRegistry.ts`, `src/components/OverviewDirectory.tsx`)**:
  - New 100% local OOXML slide parser (`JSZip` + `DOMParser`) supporting slide backgrounds (solid, linear gradients, images), placeholder box/font inheritance from `slideLayout` & `slideMaster`, grouped shapes, connectors, images with crop rects, tables, and extracted speaker notes.
  - Export **Full Slides (2x HD)**, **Study Handouts (`2 Slides + Speaker Notes`, `4-Up`, `6-Up`)**, or **Vector Text PDF**, with slide skip/restore cards, zoom inspector, and tool handoffs.
- **Markdown / Text → PDF Studio (`src/tools/pdf/MarkdownToPdfTool.tsx`)**:
  - Added `.md`/`.txt` import, starter templates (`Project Spec`, `Meeting Notes`, `Cheat Sheet`), formatting toolbar (`H1`/`H2`/Bold/Italic/Code/Quote/Lists/Table/Divider/`+ Page Break`), 4 live paper themes (`Clean Paper`, `Modern Cobalt`, `Editorial Serif`, `Emerald Docs`), `Split`/`Write`/`Paper` views, word/read-time stats, and both **Selectable Vector PDF** and **Styled Paper Visual PDF** export engines.
- **Watermark & Page Numbers Studio (`src/tools/pdf/WatermarkNumbersTool.tsx`)**:
  - Live WYSIWYG page overlay synced to exact center-rotated PDF trigonometry; supports **Positioned Text**, **Tiled Grid**, and **Uploaded Logo PNG/JPG** watermarks, 9-point anchor grid, angle/opacity/color/font sliders, custom running header/footer notes, flexible page-numbering templates (`Page X of Y`, `X/Y`, Roman, custom), skip-cover-page toggle, page filters (`All`/`Odd`/`Even`/Range), progress bar, and tool handoffs.
- **PDF Redactor Studio (`src/tools/pdf/PdfRedactorTool.tsx`)**:
  - Persistent multi-page redaction state (`Map` by page) with page thumbnail strip & per-page box count badges, interactive drag-draw & Move/Delete overlay, **Auto-Redact Search** (custom keyword + 1-click **Auto Emails** & **Auto Phones** via PDF.js line-merged transforms), **Solid Blackout** (with optional label), **Whiteout**, and **Mosaic Pixelate** masks, high-DPI permanent pixel burn-in, optional metadata scrubbing, 25-step Undo, and tool handoffs.

---

## [v1.9.0] — 2026-12-11 — Flagship Images-to-PDF Studio & PDF-to-Images Extractor Studio

### Added
- **Images to PDF Studio (`src/tools/pdf/ImagesToPdfTool.tsx`, `src/tools/pdf/ImageCropModal.tsx`, `src/tools/pdf/imagePdfHelpers.ts`)**:
  - **Visual Page-Frame Gallery with Drag & FLIP Sliding**: Drag cards with vertical `→ #X` insertion beams and smooth FLIP transitions, click page badges to jump positions, nudge arrows, sort `A–Z`/`Z–A`/Reverse, toggle live realistic paper matte previews (`White`, `Cream`, `Dark`) with live margins & frames, duplicate photos, or exclude/restore in-place with 25-step Undo.
  - **Visual Crop, Rotate, Flip & Document Scan Filter (`ImageCropModal`)**: Drag 8 handles + rule-of-thirds overlay, snap to aspect ratios (`A4`, `US Letter`, `1:1`, `4:3`, `16:9`, `Trim 5%/10%`), rotate/flip, add optional page captions, and apply document filters (**Auto Scan** crisp color enhancement, **B&W Doc** clean white paper curve, **Grayscale**) to one, selected, or all images.
  - **Pro PDF Builder & Handoffs**: Page sizes (`A4`, `Letter`, `Legal`, `Square`, `Fit Exact Image`), orientations (`Auto`, `Portrait`, `Landscape`), fit modes (`Contain`, `Cover`, `Natural`), quality presets (`Lossless`, `Balanced`, `Compact`), optional page numbers & captions, progress bar, Download Again, and 1-click handoffs.
- **PDF to Images Studio (`src/tools/pdf/PdfToImagesTool.tsx`)**:
  - Streams thumbnails quickly on drop so you can select ranges (`All`/`Odd`/`Even`/`1-3,7`), exclude/restore pages, rotate, crop diagrams via `CropModal`, batch-rename (`page-1`, `slide-1`, `figure-1`, custom), render PNG (white/transparent), JPG, or WebP up to 4x (288 DPI) with progress + Cancel, inspect high-res zoom, export live-rebuilt ZIPs, and send images straight into **Images to PDF** via multi-file handoff (`ToolHandoffContext.tsx`).

---

## [v1.8.0] — 2026-12-11 — Word Fidelity Deep Fix & Wide-Sheet Excel-to-PDF Engine

### Fixed
- **Excel / CSV → PDF 661-Page Squished Table & Freeze Bug (`src/tools/pdf/ExcelToPdfTool.tsx`, `src/tools/pdf/richPdfBuilder.ts`, `src/tools/pdf/PdfToolkit.tsx`)**:
  - Replaced single-width squeezed HTML rendering with `buildSpreadsheetPdf` featuring **Split Columns (Readable Page Bands)** (`Columns 1–10`, `11–20`...), **Wide Single Canvas** (auto-expands page width up to `14,400pt`), and **Compact Fit** modes.
  - Added row range selectors (`All`, `First 250`, `First 100`, `Custom`), repeat-header & pin-Col-1 toggles, chunked `yieldToUiFrame` progress bar + **Cancel**, virtualized preview table, and next-tool handoffs.
- **Word (`.docx`) → PDF Missing Images, Lines & Fonts (`src/tools/pdf/docxEnhancer.ts`, `src/tools/pdf/WordToPdfTool.tsx`, `src/tools/pdf/richPdfBuilder.ts`)**:
  - Added OOXML pre-processing + live DOM enhancement to prevent floating `wrapNone` image collapse (`max-width: none !important` against Tailwind preflight), repair uppercase `.PNG`/`.JPG` MIME types and VML `o:relid`, extract & render DrawingML `<wps:wsp>` / `<wpg:wgp>` / `<v:roundrect>` shapes, divider lines, and textboxes, fix `height="0"` VML horizontal lines, define all theme font CSS variables + `w:hAnsi` + `docDefaults`, enable `experimental: true` tab stops, inline document CSS/fonts via `fontEmbedCSS`, slice un-broken tall sections across whitespace gaps, and rebuild **Selectable Vector PDF** using live DOM `Range` / bounding-rect coordinates with Serif/Sans/Mono font matching.

---

## [v1.7.0] — 2026-12-11 — Coming Soon States & Ordered Roadmap (`ROADMAP.md`)

### Added
- **Coming Soon Tool Badges & Gate (`src/types/tool.ts`, `src/data/toolsRegistry.ts`, `src/components/OverviewDirectory.tsx`, `src/components/TopNavbar.tsx`, `src/App.tsx`)**: Marked 19 heavy/early-stage tools as `comingSoon: true` with clean **Soon** badges across home cards, search, and sibling pills, a dedicated Coming Soon explanation card with a **Preview Early Prototype** toggle, and updated `openRandom()` to pick only live active tools.
- **Persistent Ordered Roadmap (`ROADMAP.md`)**: Documented the strict section-by-section upgrade plan (PDF → Image → Files/Media/QR → Phase 2 SVG Templates → Phase 3 Universal Excel Bulk Engine + Visual Canva/AI Field Placer → Coming Soon Backlog).

---

## [v1.6.0] — 2026-12-11 — Hybrid `docx-preview` Word-to-PDF Engine

### Upgraded
- **Word (`.docx`) → PDF (`src/tools/pdf/WordToPdfTool.tsx`, `src/tools/pdf/richPdfBuilder.ts`)**: Replaced `mammoth` HTML parsing with a paginated `docx-preview` engine + two direct download modes:
  - **Exact Visual Layout PDF (`buildExactVisualPdfFromDom`)**: Captures each rendered Word page at 2x resolution via `html-to-image`, preserving horizontal divider lines, font sizes, text colors, table cell shading, merged cells (`colSpan`), headers, footers, floating images, and non-Latin fonts.
  - **Selectable Vector Text PDF (`buildRichPdfFromRenderedDom`)**: Walks the live `docx-preview` DOM reading computed styles (`fontSize`, `color`, `backgroundColor`, `borderTop/Bottom`, `marginLeft`, `::before` list bullets, `colSpan`) to output copyable vector PDFs.
  - **Native Print PDF**: Prints the paginated `docx-preview` sheets directly using the browser's vector PDF printer.
- **Repository Hygiene & Changelog UI**: Added `.gitignore`, `public/changelog.html`, and a Changelog shortcut in `src/components/TopNavbar.tsx`.

---

## [v1.5.0] — 2026-12-11 — Format-Preserving Converters & Split Chapter Renaming

### Added
- **Word (`.docx`) → PDF (`src/tools/pdf/WordToPdfTool.tsx`, `src/tools/pdf/richPdfBuilder.ts`)**: Preserves headings (`H1`–`H6`), bold/italic/underline/strikethrough, inline code, links, paragraph alignment, lists, bordered tables with shaded headers, page breaks, and embedded images, plus a live paper preview and Native Print PDF fallback.
- **PDF → Word (`.docx`) (`src/tools/pdf/PdfToWordTool.tsx`, `src/tools/pdf/richDocxBuilder.ts`)**: Layout-aware extraction of headings, font weights, alignment, lists, and multi-column tables into styled `.docx` (`styles.xml`, `<w:tbl>`), plus an **Exact Visual Layout** mode embedding 2x page renders.
- **Excel/CSV ↔ PDF & Markdown ↔ PDF (`src/tools/pdf/PdfToolkit.tsx`)**: Bordered PDF tables with multi-sheet support, structured `.xlsx`/`.csv` extraction, GFM Markdown tables/headings extraction, and live split-pane Markdown → PDF rendering.
- **Split PDF Batch Chapter Renaming (`src/tools/pdf/SplitPdfTool.tsx`)**: One-click `Chapter-1..`, `Part-1..`, `Unit-1..`, `Section-1..`, or custom prefix naming across all split parts, plus post-split inline renaming that rebuilds the ZIP automatically.
- **Engineering Docs (`FIXES.md`, `CHANGELOG.md`, `public/changelog.html`)**: Detailed root-cause fixes report and interactive card-based changelog.

---

## [v1.4.0] — 2026-12-11 — Visual Split PDF Studio

### Added
- **4 Visual Split Modes (`src/tools/pdf/SplitPdfTool.tsx`)**: Visual Scissor Cut Points (`✂ Cut After P.X`), Pick & Extract Pages, Every N Pages chunks, and Custom Multi-Ranges.
- **Color-Coded Live Plan & High-Res Inspector**: Thumbnail grid with color-coded part strips, zoom modal (`‹` / `›`), per-part downloads, ZIP bundling, and 1-click tool handoffs.

---

## [v1.3.0] — 2026-12-11 — Visual Organize PDF, Crop & Resize

### Fixed
- **Fixed Scrolled Modal Backdrop Bug (`src/index.css`, `CropModal.tsx`, `ResizeModal.tsx`)**: Updated `.animate-enter` to `backwards` fill mode (`transform: none` after animation) and portal-mounted modals via `createPortal(..., document.body)`.
- **Fixed Drag & Drop & Spinner Hang (`src/tools/pdf/OrganizePdfTool.tsx`, `src/tools/pdf/pdfThumb.ts`)**: Added proper `dataTransfer` payloads, child-safe `dragLeave` guards, and clean preview completion handling.

### Added
- **FLIP Sliding Animations & Insertion Beam**: Cards smoothly glide into place on drop, arrow nudges, position jumps, reverses, and undo; dragging shows a live `→ P.X` insertion beam between cards.
- **Two-Step In-Place Delete**: Clicking trash marks a card as an in-place dashed **Excluded** card with **Restore** and **Remove Now** buttons (plus 25-step Undo).
- **Sticky Toolbar, Multi-Select Extract, Crop & Resize**: `Shift+Click` selection, **Extract Selected PDF**, **+ Blank Page**, **CropModal** (interactive handles + margin presets + rotation), and **ResizeModal** (**A4**, **US Letter**, **Legal**, **Match Page 1**, **Custom**).

---

## [v1.2.0] — 2026-12-11 — Smart Compress PDF (Zero-Bloat Engine)

### Fixed
- **Prevented Size Bloat on Text PDFs (`src/tools/pdf/CompressPdfTool.tsx`)**: Stopped unconditionally rasterizing compact vector PDFs into larger JPEGs; compares Original vs. Lossless vs. Rasterized outputs and automatically keeps the smallest valid PDF.
- **Clear Selection & Progress Feedback**: Added Selected File cards with Page 1 thumbnails, content hints, 3-step workflow pills, per-page progress bar, Before/After stat cards, and batch ZIP support.

---

## [v1.1.0] — 2026-12-11 — Brand Redesign, Merge PDF & Tool Handoff

### Added
- **Redesigned Velocity Logo & Favicon (`src/components/VelocityLogo.tsx`, `index.html`)**: Custom gradient **V** + speed-streak emblem with theme-aware text tokens.
- **Merge PDF Overhaul (`src/tools/pdf/MergePdfTool.tsx`)**: Page 1 thumbnail cards, drag-and-drop card reordering, 3-stage chunked progress bar with **Download Again**, and 1-click post-merge tool handoffs via `src/context/ToolHandoffContext.tsx`.

import type { ToolCategoryMeta } from '../types/tool';

export const TOOL_CATEGORIES: ToolCategoryMeta[] = [
  {
    id: 'pdf',
    label: 'PDF & Documents',
    shortLabel: 'PDF & Docs',
    description: 'Merge, split, organize, compress, convert, sign, redact & protect PDFs',
    accent: 'from-rose-500 to-orange-500',
    badgeBg: 'bg-rose-500/10 text-rose-500',
  },
  {
    id: 'image',
    label: 'Image & Photo',
    shortLabel: 'Images',
    description: 'Compress, crop, convert, passport photo, Scoopy screenshots & OCR',
    accent: 'from-violet-500 to-fuchsia-500',
    badgeBg: 'bg-violet-500/10 text-violet-500',
  },
  {
    id: 'media',
    label: 'Files, Video & Audio',
    shortLabel: 'Files & Media',
    description: 'ZIP/UNZIP, magic-byte detector, duplicate finder, video & voice tools',
    accent: 'from-amber-500 to-orange-500',
    badgeBg: 'bg-amber-500/10 text-amber-600',
  },
  {
    id: 'downloads',
    label: 'Video & Link Downloader',
    shortLabel: 'Link & Media DL',
    description: 'YouTube MP3/MP4 (yt-dlp), Reels/X clips, playlists, subtitles & MP4 to MP3 (Coming Soon)',
    accent: 'from-cyan-500 to-teal-500',
    badgeBg: 'bg-cyan-500/10 text-cyan-600',
  },
  {
    id: 'productivity',
    label: 'Productivity & Habits',
    shortLabel: 'Productivity',
    description: 'Habit heatmap, 75-day challenge, circular Focus timer, To-Do & Notes',
    accent: 'from-emerald-500 to-teal-500',
    badgeBg: 'bg-emerald-500/10 text-emerald-600',
  },
  {
    id: 'business',
    label: 'Finance & Business',
    shortLabel: 'Business',
    description: 'Invoices, quotes, receipts, GST/VAT, inventory, mini CRM & splits',
    accent: 'from-sky-500 to-blue-600',
    badgeBg: 'bg-sky-500/10 text-sky-600',
  },
  {
    id: 'qrtext',
    label: 'QR, Links & Text',
    shortLabel: 'QR & Text',
    description: 'QR/barcode scan & generate, Wi-Fi QR, UTM links, diff & CSV/JSON',
    accent: 'from-indigo-500 to-violet-600',
    badgeBg: 'bg-indigo-500/10 text-indigo-600',
  },
  {
    id: 'calculators',
    label: 'Essential Calculators',
    shortLabel: 'Calculators',
    description: 'EMI, attendance, currency, unit converter, percentage & CGPA/GPA',
    accent: 'from-cyan-500 to-sky-500',
    badgeBg: 'bg-cyan-500/10 text-cyan-600',
  },
  {
    id: 'creator',
    label: 'Creator & Pro',
    shortLabel: 'Creator',
    description: 'Resume, business/ID cards, YouTube thumbnails, posters & certificates',
    accent: 'from-pink-500 to-rose-600',
    badgeBg: 'bg-pink-500/10 text-pink-600',
  },
];

export const CATEGORY_BY_ID = new Map(TOOL_CATEGORIES.map((c) => [c.id, c]));

import React from 'react';
import {
  Briefcase,
  Calculator,
  CheckSquare,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  Palette,
  QrCode,
} from 'lucide-react';
import type { ToolCategoryId } from '../types/tool';

export const CATEGORY_ICON: Record<ToolCategoryId, React.ComponentType<{ className?: string }>> = {
  pdf: FileText,
  image: ImageIcon,
  media: Film,
  downloads: Download,
  productivity: CheckSquare,
  business: Briefcase,
  qrtext: QrCode,
  calculators: Calculator,
  creator: Palette,
};

export const CATEGORY_PASTEL: Record<ToolCategoryId, { style: React.CSSProperties }> = {
  pdf: { style: { backgroundColor: 'var(--cat-pdf)', color: 'var(--cat-fg)' } },
  image: { style: { backgroundColor: 'var(--cat-image)', color: 'var(--cat-fg)' } },
  media: { style: { backgroundColor: 'var(--cat-media)', color: 'var(--cat-fg)' } },
  downloads: { style: { backgroundColor: 'var(--cat-downloads)', color: 'var(--cat-fg)' } },
  productivity: { style: { backgroundColor: 'var(--cat-productivity)', color: 'var(--cat-fg)' } },
  business: { style: { backgroundColor: 'var(--cat-business)', color: 'var(--cat-fg)' } },
  qrtext: { style: { backgroundColor: 'var(--cat-qrtext)', color: 'var(--cat-fg)' } },
  calculators: { style: { backgroundColor: 'var(--cat-calculators)', color: 'var(--cat-fg)' } },
  creator: { style: { backgroundColor: 'var(--cat-creator)', color: 'var(--cat-fg)' } },
};

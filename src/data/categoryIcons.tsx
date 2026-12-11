import React from 'react';
import {
  Briefcase,
  Calculator,
  CheckSquare,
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
  productivity: CheckSquare,
  business: Briefcase,
  qrtext: QrCode,
  calculators: Calculator,
  creator: Palette,
};

export const CATEGORY_PASTEL: Record<ToolCategoryId, { style: React.CSSProperties }> = {
  pdf: { style: { backgroundColor: 'var(--cat-pdf)', color: '#111' } },
  image: { style: { backgroundColor: 'var(--cat-image)', color: '#111' } },
  media: { style: { backgroundColor: 'var(--cat-media)', color: '#111' } },
  productivity: { style: { backgroundColor: 'var(--cat-productivity)', color: '#111' } },
  business: { style: { backgroundColor: 'var(--cat-business)', color: '#111' } },
  qrtext: { style: { backgroundColor: 'var(--cat-qrtext)', color: '#111' } },
  calculators: { style: { backgroundColor: 'var(--cat-calculators)', color: '#111' } },
  creator: { style: { backgroundColor: 'var(--cat-creator)', color: '#111' } },
};

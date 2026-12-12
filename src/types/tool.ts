import type { ComponentType } from 'react';

export type ToolCategoryId =
  | 'pdf'
  | 'image'
  | 'media'
  | 'downloads'
  | 'productivity'
  | 'business'
  | 'qrtext'
  | 'calculators'
  | 'creator';

export interface ToolCategoryMeta {
  id: ToolCategoryId;
  label: string;
  shortLabel: string;
  description: string;
  accent: string;
  badgeBg: string;
}

export interface ToolManifestItem {
  id: string;
  name: string;
  description: string;
  category: ToolCategoryId;
  keywords: string[];
  popular?: boolean;
  nextTools?: string[];
  comingSoon?: boolean;
  comingSoonNote?: string;
}

export type ToolComponentMap = Record<string, ComponentType>;

import {
  ALL_PRESETS,
  DYNAMIC_ENGINE_ORDER,
  DYNAMIC_PRESETS,
  ENGINE_META,
  PRESET_BY_ID,
  STATIC_WALLPAPER_PRESETS,
  type DynamicEngineId,
  type EngineId,
  type PrimaryCategory,
  type StaticWallpaperPreset,
  type WallpaperPreset,
} from '../data/presets';
import type { FavoriteRecipe } from './storage';

export type DynamicEngineFilter = 'all' | DynamicEngineId;
export type StaticSubCategoryFilter = 'all' | string;

export interface CategoryPosition {
  category: PrimaryCategory;
  /** 0-based index within the active primary category (0 when favorites is empty). */
  index: number;
  /** Total items in the active primary category. */
  total: number;
}

export interface StaticSubCategoryItem {
  id: string;
  label: string;
  count: number;
}

export interface DynamicEngineTabItem {
  id: DynamicEngineId;
  label: string;
  count: number;
}

export function isDynamicEngine(engine: EngineId): engine is DynamicEngineId {
  return engine !== 'static';
}

export function getPrimaryCategory(
  viewMode: 'preset' | 'favorites',
  preset: WallpaperPreset
): PrimaryCategory {
  if (viewMode === 'favorites') return 'favorites';
  return preset.engine === 'static' ? 'static' : 'dynamic';
}

export function getCategoryPosition(
  viewMode: 'preset' | 'favorites',
  activePreset: WallpaperPreset,
  favorites: FavoriteRecipe[],
  activeFavoriteId: string | null
): CategoryPosition {
  if (viewMode === 'favorites' && favorites.length > 0) {
    const idx = favorites.findIndex((fav) => fav.id === activeFavoriteId);
    return {
      category: 'favorites',
      index: idx >= 0 ? idx : 0,
      total: favorites.length,
    };
  }

  if (activePreset.engine === 'static') {
    const idx = STATIC_WALLPAPER_PRESETS.findIndex((p) => p.id === activePreset.id);
    return {
      category: 'static',
      index: idx >= 0 ? idx : 0,
      total: STATIC_WALLPAPER_PRESETS.length,
    };
  }

  const idx = DYNAMIC_PRESETS.findIndex((p) => p.id === activePreset.id);
  return {
    category: 'dynamic',
    index: idx >= 0 ? idx : 0,
    total: DYNAMIC_PRESETS.length,
  };
}

export function formatCategoryCounter(index: number, total: number): string {
  const safeTotal = Math.max(0, total);
  const current = safeTotal > 0 ? Math.min(safeTotal, Math.max(1, index + 1)) : 0;
  return `${current} / ${safeTotal}`;
}

/**
 * Steps prev (-1) or next (+1) strictly within the active primary category
 * (dynamic 132 <-> dynamic 1, static 2 <-> static 1), never crossing categories.
 */
export function stepWithinPrimaryCategory(
  presetId: string,
  delta: -1 | 1
): WallpaperPreset {
  const current = PRESET_BY_ID[presetId] ?? DYNAMIC_PRESETS[0] ?? ALL_PRESETS[0];
  const pool =
    current.engine === 'static' ? STATIC_WALLPAPER_PRESETS : DYNAMIC_PRESETS;
  const currentIdx = Math.max(0, pool.findIndex((p) => p.id === current.id));
  const nextIdx = (currentIdx + delta + pool.length) % pool.length;
  return pool[nextIdx];
}

export function getDynamicEngineTabs(): DynamicEngineTabItem[] {
  return DYNAMIC_ENGINE_ORDER.map((id) => ({
    id,
    label: ENGINE_META[id].label,
    count: ENGINE_META[id].count,
  }));
}

export function getStaticSubCategories(
  presets: readonly StaticWallpaperPreset[] = STATIC_WALLPAPER_PRESETS
): StaticSubCategoryItem[] {
  const counts = new Map<string, number>();
  for (const preset of presets) {
    const raw = preset.subCategory?.trim();
    if (!raw) continue;
    counts.set(raw, (counts.get(raw) ?? 0) + 1);
  }
  return Array.from(counts.entries()).map(([label, count]) => ({
    id: label,
    label,
    count,
  }));
}

/**
 * Secondary sub-category filter row for static wallpapers is data-driven:
 * hidden when distinct subCategories < 2, shown automatically when >= 2.
 */
export function shouldShowStaticSubCategoryRow(
  presets: readonly StaticWallpaperPreset[] = STATIC_WALLPAPER_PRESETS
): boolean {
  return getStaticSubCategories(presets).length >= 2;
}

export function getFavoriteCardBadge(engine: EngineId): string {
  return engine === 'static' ? '静态' : ENGINE_META[engine].label;
}

export function formatDrawerFooterSummary(options: {
  primaryTab: PrimaryCategory;
  dynamicEngine: DynamicEngineFilter;
  staticSubCategory: StaticSubCategoryFilter;
  count: number;
  modifiedCount?: number;
}): string {
  const { primaryTab, dynamicEngine, staticSubCategory, count, modifiedCount = 0 } = options;
  if (primaryTab === 'favorites') {
    return `共 ${count} 套收藏`;
  }
  if (primaryTab === 'static') {
    if (staticSubCategory !== 'all') {
      return `共 ${count} 套 · ${staticSubCategory}`;
    }
    return `共 ${count} 套静态壁纸`;
  }
  const base =
    dynamicEngine === 'all'
      ? `共 ${count} 套动态壁纸`
      : `共 ${count} 套 · ${ENGINE_META[dynamicEngine].label}`;
  return modifiedCount > 0 ? `${base} · 已调参 ${modifiedCount} 套` : base;
}

export function filterPresetsForDrawer(options: {
  primaryTab: Exclude<PrimaryCategory, 'favorites'>;
  dynamicEngine: DynamicEngineFilter;
  staticSubCategory: StaticSubCategoryFilter;
  query: string;
  presets?: readonly WallpaperPreset[];
}): Array<{ preset: WallpaperPreset; globalIndex: number }> {
  const {
    primaryTab,
    dynamicEngine,
    staticSubCategory,
    query,
    presets = ALL_PRESETS,
  } = options;
  const q = query.trim().toLowerCase();
  const out: Array<{ preset: WallpaperPreset; globalIndex: number }> = [];

  presets.forEach((preset, globalIndex) => {
    if (primaryTab === 'static') {
      if (preset.engine !== 'static') return;
      if (
        staticSubCategory !== 'all' &&
        (preset.subCategory?.trim() ?? '') !== staticSubCategory
      ) {
        return;
      }
    } else {
      if (preset.engine === 'static') return;
      if (dynamicEngine !== 'all' && preset.engine !== dynamicEngine) return;
    }

    if (q) {
      const extra =
        preset.engine === 'static'
          ? `${preset.subtitle ?? ''} ${preset.subCategory ?? ''} ${(preset.searchKeywords ?? []).join(' ')}`
          : '';
      const haystack = `${preset.codeName} ${preset.label} ${preset.group} ${preset.engine} ${extra}`.toLowerCase();
      if (!haystack.includes(q)) return;
    }

    out.push({ preset, globalIndex });
  });

  return out;
}

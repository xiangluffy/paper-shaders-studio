import {
  ALL_PRESETS,
  PRESET_BY_ID,
  getPresetDisplayTitle,
  resizePalette,
  type EngineId,
  type WallpaperPreset,
} from '../data/presets';
import { getParamSchemaForPreset } from '../data/paramSchemas';
import { resolveRecommendedResolution, type ExportResolution } from './exporter';

export const STORAGE_KEY = 'paper-shaders-studio:v2';

export interface WallpaperTuningState {
  colors: string[];
  colorBack: string;
  colorCount: number;
  speed: number;
  params: Record<string, unknown>;
}

export interface FavoriteRecipe {
  id: string;
  presetId: string;
  title: string;
  engine: EngineId;
  createdAt: number;
  updatedAt: number;
  state: WallpaperTuningState;
  thumbnailDataUrl?: string;
}

function sanitizeThumbnailDataUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  if (raw.length > 80_000) return undefined;
  return /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(raw) ? raw : undefined;
}

export interface StudioSessionState {
  viewMode: 'preset' | 'favorites';
  activePresetId: string;
  activeFavoriteId: string | null;
  resolution: ExportResolution;
  /** True once the user explicitly picks 1080p/4K so auto screen-matching will not overwrite it. */
  resolutionManual?: boolean;
}

export interface StudioStorageV2 {
  version: 2;
  presetStates: Record<string, WallpaperTuningState>;
  favorites: FavoriteRecipe[];
  session: StudioSessionState;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function cloneParams(params: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) {
    if (
      typeof v === 'number' ||
      typeof v === 'string' ||
      typeof v === 'boolean'
    ) {
      out[k] = v;
    }
  }
  return out;
}

export function cloneTuningState(state: WallpaperTuningState): WallpaperTuningState {
  return {
    colors: state.colors.slice(),
    colorBack: state.colorBack,
    colorCount: state.colorCount,
    speed: state.speed,
    params: cloneParams(state.params),
  };
}

export function getDefaultTuningState(preset: WallpaperPreset): WallpaperTuningState {
  const schema = getParamSchemaForPreset(preset);
  const params: Record<string, unknown> = {};

  if (preset.engine === 'paper') {
    for (const field of schema) {
      if (field.key in preset.params) {
        params[field.key] = preset.params[field.key];
      }
    }
  } else if (preset.engine === 'lumen') {
    for (const field of schema) {
      if (field.key in preset.lumenParams) {
        params[field.key] = preset.lumenParams[field.key];
      }
    }
    if (typeof preset.lumenParams.loop === 'number') {
      params.loop = preset.lumenParams.loop;
    }
  } else if (preset.engine === 'cosmos') {
    for (const field of schema) {
      if (field.key in preset.cosmosParams) {
        params[field.key] = preset.cosmosParams[field.key];
      }
    }
  } else if (preset.engine === 'static') {
    // Static 4K wallpapers have no mutable shader parameters.
  } else {
    params.type = preset.gradientType;
    for (const field of schema) {
      if (field.key !== 'type' && field.key in preset.gradientProps) {
        params[field.key] = (preset.gradientProps as Record<string, unknown>)[field.key];
      }
    }
  }

  return {
    colors: preset.colors.slice(0, preset.colorCapability.defaultCount),
    colorBack: preset.colorBack,
    colorCount: preset.colorCapability.defaultCount,
    speed: preset.defaultSpeed,
    params,
  };
}

function sanitizeTuningState(
  preset: WallpaperPreset,
  raw: unknown
): WallpaperTuningState {
  const fallback = getDefaultTuningState(preset);
  if (preset.engine === 'static') return fallback;
  if (!raw || typeof raw !== 'object') return fallback;
  const r = raw as Record<string, unknown>;

  const rawColors = Array.isArray(r.colors)
    ? r.colors.filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c))
    : fallback.colors;
  const requestedCount =
    typeof r.colorCount === 'number' && Number.isFinite(r.colorCount)
      ? r.colorCount
      : rawColors.length || fallback.colorCount;
  const colors = resizePalette(
    rawColors.length >= 2 ? rawColors : fallback.colors,
    requestedCount,
    preset.colorCapability
  );
  const colorBack =
    typeof r.colorBack === 'string' && /^#[0-9a-f]{6}$/i.test(r.colorBack)
      ? r.colorBack
      : fallback.colorBack;
  const speed =
    typeof r.speed === 'number' && Number.isFinite(r.speed)
      ? Number(Math.max(0.1, Math.min(2.0, r.speed)).toFixed(1))
      : fallback.speed;

  const params = { ...fallback.params };
  if (r.params && typeof r.params === 'object') {
    const incoming = r.params as Record<string, unknown>;
    const schemaKeys = new Set(getParamSchemaForPreset(preset).map((f) => f.key));
    schemaKeys.add('loop');
    for (const [k, v] of Object.entries(incoming)) {
      if (!schemaKeys.has(k)) continue;
      if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') {
        params[k] = v;
      }
    }
  }

  return {
    colors,
    colorBack,
    colorCount: colors.length,
    speed,
    params,
  };
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') {
    return Math.abs(a - b) < 0.0005;
  }
  return a === b;
}

export function tuningStatesEqual(
  a: WallpaperTuningState,
  b: WallpaperTuningState
): boolean {
  if (Math.abs(a.speed - b.speed) > 0.001) return false;
  if (a.colorCount !== b.colorCount) return false;
  if (a.colorBack.toLowerCase() !== b.colorBack.toLowerCase()) return false;
  if (a.colors.length !== b.colors.length) return false;
  for (let i = 0; i < a.colors.length; i++) {
    if (a.colors[i]?.toLowerCase() !== b.colors[i]?.toLowerCase()) return false;
  }
  const keys = new Set([...Object.keys(a.params), ...Object.keys(b.params)]);
  for (const k of keys) {
    if (k === 'loop') continue;
    if (!valuesEqual(a.params[k], b.params[k])) return false;
  }
  return true;
}

export function findMatchingFavorite(
  favorites: FavoriteRecipe[],
  presetId: string,
  state: WallpaperTuningState
): FavoriteRecipe | null {
  return (
    favorites.find(
      (fav) => fav.presetId === presetId && tuningStatesEqual(fav.state, state)
    ) ?? null
  );
}

export function isTuningStateModified(
  preset: WallpaperPreset,
  state: WallpaperTuningState
): boolean {
  const def = getDefaultTuningState(preset);
  if (Math.abs(state.speed - def.speed) > 0.001) return true;
  if (state.colorCount !== def.colorCount) return true;
  if (state.colorBack.toLowerCase() !== def.colorBack.toLowerCase()) return true;
  if (state.colors.length !== def.colors.length) return true;
  for (let i = 0; i < def.colors.length; i++) {
    if (state.colors[i]?.toLowerCase() !== def.colors[i]?.toLowerCase()) return true;
  }
  const allKeys = new Set([...Object.keys(def.params), ...Object.keys(state.params)]);
  for (const k of allKeys) {
    if (k === 'loop') continue;
    if (!valuesEqual(state.params[k], def.params[k])) return true;
  }
  return false;
}

export function createEmptyStorage(): StudioStorageV2 {
  return {
    version: 2,
    presetStates: {},
    favorites: [],
    session: {
      viewMode: 'preset',
      activePresetId: ALL_PRESETS[0].id,
      activeFavoriteId: null,
      resolution: resolveRecommendedResolution(),
      resolutionManual: false,
    },
  };
}

function getDefaultBrowserStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadStudioStorage(storage?: StorageLike | null): StudioStorageV2 {
  const store = storage === undefined ? getDefaultBrowserStorage() : storage;
  const empty = createEmptyStorage();
  if (!store) return empty;

  try {
    const rawText = store.getItem(STORAGE_KEY);
    if (!rawText) return empty;
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return empty;

    const presetStates: Record<string, WallpaperTuningState> = {};
    if (parsed.presetStates && typeof parsed.presetStates === 'object') {
      for (const [presetId, rawState] of Object.entries(
        parsed.presetStates as Record<string, unknown>
      )) {
        const preset = PRESET_BY_ID[presetId];
        if (!preset) continue;
        presetStates[presetId] = sanitizeTuningState(preset, rawState);
      }
    }

    const favorites: FavoriteRecipe[] = [];
    if (Array.isArray(parsed.favorites)) {
      const seen = new Set<string>();
      for (const item of parsed.favorites) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const presetId = typeof rec.presetId === 'string' ? rec.presetId : '';
        const preset = PRESET_BY_ID[presetId];
        if (!preset) continue;
        const id =
          typeof rec.id === 'string' && rec.id.trim() && !seen.has(rec.id)
            ? rec.id
            : createFavoriteId();
        seen.add(id);
        const now = Date.now();
        const thumbnailDataUrl = sanitizeThumbnailDataUrl(rec.thumbnailDataUrl);
        favorites.push({
          id,
          presetId,
          title:
            typeof rec.title === 'string' && rec.title.trim()
              ? rec.title.trim().slice(0, 60)
              : getPresetDisplayTitle(preset),
          engine: preset.engine,
          createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : now,
          updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : now,
          state: sanitizeTuningState(preset, rec.state),
          ...(thumbnailDataUrl ? { thumbnailDataUrl } : {}),
        });
      }
    }

    const rawSession = (parsed.session ?? {}) as Record<string, unknown>;
    const activePresetId =
      typeof rawSession.activePresetId === 'string' && PRESET_BY_ID[rawSession.activePresetId]
        ? rawSession.activePresetId
        : ALL_PRESETS[0].id;
    const activeFavoriteId =
      typeof rawSession.activeFavoriteId === 'string' &&
      favorites.some((f) => f.id === rawSession.activeFavoriteId)
        ? rawSession.activeFavoriteId
        : favorites[0]?.id ?? null;
    const viewMode =
      rawSession.viewMode === 'favorites' && favorites.length > 0 ? 'favorites' : 'preset';
    const resolutionManual =
      typeof rawSession.resolutionManual === 'boolean'
        ? rawSession.resolutionManual
        : rawSession.resolution === '1080p';
    const resolution: ExportResolution =
      rawSession.resolution === '1080p'
        ? '1080p'
        : rawSession.resolution === '4k'
          ? '4k'
          : resolveRecommendedResolution();

    return {
      version: 2,
      presetStates,
      favorites,
      session: {
        viewMode,
        activePresetId,
        activeFavoriteId,
        resolution,
        resolutionManual,
      },
    };
  } catch {
    return empty;
  }
}

export function saveStudioStorage(
  data: StudioStorageV2,
  storage?: StorageLike | null
): void {
  const store = storage === undefined ? getDefaultBrowserStorage() : storage;
  if (!store) return;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Quota fallback: strip optional favorite snapshot thumbnails and retry so recipes are never lost
    try {
      const compact: StudioStorageV2 = {
        ...data,
        favorites: data.favorites.map(({ thumbnailDataUrl: _drop, ...rest }) => rest),
      };
      store.setItem(STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // Ignore private mode / hard storage quota failures
    }
  }
}

export function createFavoriteId(): string {
  return `fav_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Updates a preset's persisted tuning state without touching any favorites. */
export function updatePresetTuning(
  data: StudioStorageV2,
  presetId: string,
  state: WallpaperTuningState
): StudioStorageV2 {
  const preset = PRESET_BY_ID[presetId];
  if (!preset) return data;
  const nextStates = { ...data.presetStates };
  if (isTuningStateModified(preset, state)) {
    nextStates[presetId] = cloneTuningState(state);
  } else {
    delete nextStates[presetId];
  }
  return { ...data, presetStates: nextStates };
}

/** Restores a single preset to factory defaults while keeping all favorites intact. */
export function resetPresetTuning(
  data: StudioStorageV2,
  presetId: string
): StudioStorageV2 {
  if (!data.presetStates[presetId]) return data;
  const nextStates = { ...data.presetStates };
  delete nextStates[presetId];
  return { ...data, presetStates: nextStates };
}

/** Restores all presets to factory defaults while preserving all favorites intact. */
export function resetAllPresetsTuning(data: StudioStorageV2): StudioStorageV2 {
  return {
    ...data,
    presetStates: {},
  };
}

/** Saves a deep-isolated favorite recipe (supports multiple recipes per preset). */
export function addFavoriteRecipe(
  data: StudioStorageV2,
  preset: WallpaperPreset,
  state: WallpaperTuningState,
  customTitle?: string,
  thumbnailDataUrl?: string
): { data: StudioStorageV2; created: FavoriteRecipe } {
  const now = Date.now();
  const sameCount = data.favorites.filter((f) => f.presetId === preset.id).length;
  const baseTitle = getPresetDisplayTitle(preset);
  const title =
    customTitle?.trim() ||
    (sameCount === 0 ? baseTitle : `${baseTitle} #${sameCount + 1}`);
  const cleanThumb = sanitizeThumbnailDataUrl(thumbnailDataUrl);
  const created: FavoriteRecipe = {
    id: createFavoriteId(),
    presetId: preset.id,
    title,
    engine: preset.engine,
    createdAt: now,
    updatedAt: now,
    state: cloneTuningState(state),
    ...(cleanThumb ? { thumbnailDataUrl: cleanThumb } : {}),
  };
  return {
    created,
    data: {
      ...data,
      favorites: [created, ...data.favorites],
    },
  };
}

/** Updates ONLY the target favorite's isolated tuning state (never mutates presets or other favorites). */
export function updateFavoriteRecipeState(
  data: StudioStorageV2,
  favoriteId: string,
  state: WallpaperTuningState
): StudioStorageV2 {
  let changed = false;
  const favorites = data.favorites.map((fav) => {
    if (fav.id !== favoriteId) return fav;
    changed = true;
    return {
      ...fav,
      updatedAt: Date.now(),
      state: cloneTuningState(state),
    };
  });
  return changed ? { ...data, favorites } : data;
}

/** Resets ONLY a single favorite's state back to its base preset factory defaults (never deletes it). */
export function resetFavoriteRecipeToDefault(
  data: StudioStorageV2,
  favoriteId: string
): StudioStorageV2 {
  const target = data.favorites.find((f) => f.id === favoriteId);
  if (!target) return data;
  const preset = PRESET_BY_ID[target.presetId];
  if (!preset) return data;
  return updateFavoriteRecipeState(data, favoriteId, getDefaultTuningState(preset));
}

export function renameFavoriteRecipe(
  data: StudioStorageV2,
  favoriteId: string,
  title: string
): StudioStorageV2 {
  const trimmed = title.trim().slice(0, 60);
  if (!trimmed) return data;
  return {
    ...data,
    favorites: data.favorites.map((f) =>
      f.id === favoriteId ? { ...f, title: trimmed, updatedAt: Date.now() } : f
    ),
  };
}

export function duplicateFavoriteRecipe(
  data: StudioStorageV2,
  favoriteId: string
): { data: StudioStorageV2; copy: FavoriteRecipe | null } {
  const source = data.favorites.find((f) => f.id === favoriteId);
  if (!source) return { data, copy: null };
  const now = Date.now();
  const copy: FavoriteRecipe = {
    ...source,
    id: createFavoriteId(),
    title: `${source.title} 副本`.slice(0, 60),
    createdAt: now,
    updatedAt: now,
    state: cloneTuningState(source.state),
  };
  const idx = data.favorites.findIndex((f) => f.id === favoriteId);
  const next = data.favorites.slice();
  next.splice(idx + 1, 0, copy);
  return { data: { ...data, favorites: next }, copy };
}

export function deleteFavoriteRecipe(
  data: StudioStorageV2,
  favoriteId: string
): StudioStorageV2 {
  const removedIdx = data.favorites.findIndex((f) => f.id === favoriteId);
  if (removedIdx === -1) return data;
  const removed = data.favorites[removedIdx];
  const favorites = data.favorites.filter((f) => f.id !== favoriteId);
  const adjacent =
    favorites.length > 0
      ? favorites[Math.min(removedIdx, favorites.length - 1)]
      : null;
  const deletingActive = data.session.activeFavoriteId === favoriteId;
  const nextActiveFav = deletingActive
    ? adjacent?.id ?? null
    : data.session.activeFavoriteId;
  const nextPresetId =
    deletingActive && data.session.viewMode === 'favorites'
      ? adjacent?.presetId ?? removed.presetId
      : data.session.activePresetId;
  return {
    ...data,
    favorites,
    session: {
      ...data.session,
      activePresetId: nextPresetId,
      activeFavoriteId: nextActiveFav,
      viewMode:
        data.session.viewMode === 'favorites' && favorites.length === 0
          ? 'preset'
          : data.session.viewMode,
    },
  };
}

/**
 * Toggles favorite status for the exact current visual recipe:
 * - In favorites mode (activeFavoriteId set) or when an identical recipe already exists: removes it (unfavorite).
 * - Otherwise: saves a new isolated favorite recipe.
 */
export function toggleFavoriteRecipe(
  data: StudioStorageV2,
  preset: WallpaperPreset,
  state: WallpaperTuningState,
  activeFavoriteId?: string | null,
  thumbnailDataUrl?: string
): {
  action: 'added' | 'removed';
  recipe: FavoriteRecipe;
  data: StudioStorageV2;
} {
  if (activeFavoriteId) {
    const existingActive = data.favorites.find((f) => f.id === activeFavoriteId);
    if (existingActive) {
      return {
        action: 'removed',
        recipe: existingActive,
        data: deleteFavoriteRecipe(data, existingActive.id),
      };
    }
  }

  const matched = findMatchingFavorite(data.favorites, preset.id, state);
  if (matched) {
    return {
      action: 'removed',
      recipe: matched,
      data: deleteFavoriteRecipe(data, matched.id),
    };
  }

  const { data: nextData, created } = addFavoriteRecipe(
    data,
    preset,
    state,
    undefined,
    thumbnailDataUrl
  );
  return {
    action: 'added',
    recipe: created,
    data: nextData,
  };
}

export function exportFavoritesJson(favorites: FavoriteRecipe[]): string {
  return JSON.stringify(
    {
      schema: 'paper-shaders-studio-favorites',
      version: 2,
      exportedAt: new Date().toISOString(),
      favorites,
    },
    null,
    2
  );
}

export function importFavoritesJson(
  rawJson: string,
  existing: FavoriteRecipe[]
): { imported: FavoriteRecipe[]; merged: FavoriteRecipe[] } {
  const parsed = JSON.parse(rawJson) as unknown;
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).favorites)
      ? ((parsed as Record<string, unknown>).favorites as unknown[])
      : null;
  if (!list) {
    throw new Error('JSON 格式无效，未找到 favorites 列表');
  }

  const existingIds = new Set(existing.map((f) => f.id));
  const imported: FavoriteRecipe[] = [];

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const presetId = typeof rec.presetId === 'string' ? rec.presetId : '';
    const preset = PRESET_BY_ID[presetId];
    if (!preset) continue;
    const now = Date.now();
    let id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : createFavoriteId();
    if (existingIds.has(id)) id = createFavoriteId();
    existingIds.add(id);
    const thumbnailDataUrl = sanitizeThumbnailDataUrl(rec.thumbnailDataUrl);
    imported.push({
      id,
      presetId,
      title:
        typeof rec.title === 'string' && rec.title.trim()
          ? rec.title.trim().slice(0, 60)
          : getPresetDisplayTitle(preset),
      engine: preset.engine,
      createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : now,
      updatedAt: now,
      state: sanitizeTuningState(preset, rec.state),
      ...(thumbnailDataUrl ? { thumbnailDataUrl } : {}),
    });
  }

  return {
    imported,
    merged: [...imported, ...existing],
  };
}

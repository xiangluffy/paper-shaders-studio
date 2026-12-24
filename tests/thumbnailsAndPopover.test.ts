import assert from 'node:assert/strict';
import test from 'node:test';
import { PRESET_BY_ID } from '../src/data/presets';
import {
  STORAGE_KEY,
  addFavoriteRecipe,
  createEmptyStorage,
  exportFavoritesJson,
  getDefaultTuningState,
  importFavoritesJson,
  loadStudioStorage,
  saveStudioStorage,
  type StorageLike,
} from '../src/utils/storage';
import { buildFallbackGradient, getPresetThumbnailUrl } from '../src/utils/thumbnails';

test('getPresetThumbnailUrl and buildFallbackGradient return safe offline paths and CSS gradients', () => {
  assert.equal(
    getPresetThumbnailUrl('paper-meshgradient-default'),
    '/thumbnails/paper-meshgradient-default.webp'
  );
  assert.equal(
    getPresetThumbnailUrl('cosmos-aurora-iceland'),
    '/thumbnails/cosmos-aurora-iceland.webp'
  );
  const grad = buildFallbackGradient('#090E18', ['#38BDF8', '#2563EB', '#818CF8']);
  assert.ok(grad.includes('radial-gradient'));
  assert.ok(grad.includes('#090E18'));
  assert.ok(grad.includes('#38BDF8'));
});

test('FavoriteRecipe thumbnailDataUrl round-trips safely, stays backward-compatible, and degrades on quota errors', () => {
  const preset = PRESET_BY_ID['cosmos-aurora-iceland'];
  const state = getDefaultTuningState(preset);
  const sampleThumb = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

  let store = createEmptyStorage();
  const added = addFavoriteRecipe(store, preset, state, '极光快照', sampleThumb);
  store = added.data;
  assert.equal(store.favorites[0].thumbnailDataUrl, sampleThumb);

  // Invalid / XSS URLs are rejected silently
  const bad = addFavoriteRecipe(store, preset, state, '非法链接', 'javascript:alert(1)');
  assert.equal(bad.created.thumbnailDataUrl, undefined);

  // JSON export & import preserves thumbnailDataUrl and stays compatible with legacy favorites lacking it
  const exported = exportFavoritesJson(store.favorites);
  const imported = importFavoritesJson(exported, []);
  assert.equal(imported.imported.length, 1);
  assert.equal(imported.imported[0].thumbnailDataUrl, sampleThumb);

  const legacyImported = importFavoritesJson(
    JSON.stringify([{ id: 'old1', presetId: preset.id, title: '旧收藏', state }]),
    []
  );
  assert.equal(legacyImported.imported.length, 1);
  assert.equal(legacyImported.imported[0].thumbnailDataUrl, undefined);

  // QuotaExceededError fallback strips thumbnailDataUrl and still saves the favorite recipe
  const map = new Map<string, string>();
  let writes = 0;
  const quotaStorage: StorageLike = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      writes++;
      if (v.includes('thumbnailDataUrl')) {
        throw new Error('QuotaExceededError');
      }
      map.set(k, v);
    },
  };
  saveStudioStorage(store, quotaStorage);
  assert.equal(writes, 2);
  assert.ok(map.has(STORAGE_KEY));
  const reloaded = loadStudioStorage(quotaStorage);
  assert.equal(reloaded.favorites.length, 1);
  assert.equal(reloaded.favorites[0].title, '极光快照');
  assert.equal(reloaded.favorites[0].thumbnailDataUrl, undefined);
});

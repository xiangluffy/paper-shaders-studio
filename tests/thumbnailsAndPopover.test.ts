import assert from 'node:assert/strict';
import test from 'node:test';
import { PRESET_BY_ID } from '../src/data/presets';
import { computePreviewPopoverPosition } from '../src/utils/popoverPosition';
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

test('computePreviewPopoverPosition handles right, left flip, top/bottom fallbacks, container outside-right, and strict viewport clamping', () => {
  const pop = { width: 360, height: 278 };
  const margin = 12;

  // 1. Wide 1920x1080 screen: places cleanly outside the drawer's right edge
  const wideDrawer = { left: 570, top: 300, right: 1350, bottom: 860, width: 780, height: 560 };
  const wideCard = { left: 600, top: 420, right: 760, bottom: 540, width: 160, height: 120 };
  const widePos = computePreviewPopoverPosition(wideCard, pop, { width: 1920, height: 1080 }, margin, wideDrawer);
  assert.equal(widePos.placement, 'right');
  assert.ok(widePos.left >= wideDrawer.right + 12);
  assert.ok(widePos.left + pop.width <= 1920 - margin);
  assert.ok(widePos.top >= margin && widePos.top + pop.height <= 1080 - margin);

  // 2. 1280x720 left-column card -> places to the right of card
  const drawer1280 = { left: 250, top: 200, right: 1030, bottom: 616, width: 780, height: 416 };
  const leftCard = { left: 266, top: 280, right: 440, bottom: 395, width: 174, height: 115 };
  const rightPos = computePreviewPopoverPosition(leftCard, pop, { width: 1280, height: 720 }, margin, drawer1280);
  assert.equal(rightPos.placement, 'right');
  assert.ok(rightPos.left >= leftCard.right + 12);
  assert.ok(rightPos.left + pop.width <= 1280 - margin);
  assert.ok(rightPos.top >= margin && rightPos.top + pop.height <= 720 - margin);

  // 3. 1280x720 right-column card -> flips cleanly to the left of card
  const rightCard = { left: 840, top: 280, right: 1014, bottom: 395, width: 174, height: 115 };
  const leftPos = computePreviewPopoverPosition(rightCard, pop, { width: 1280, height: 720 }, margin, drawer1280);
  assert.equal(leftPos.placement, 'left');
  assert.ok(leftPos.left + pop.width <= rightCard.left - 12);
  assert.ok(leftPos.left >= margin);
  assert.ok(leftPos.top >= margin && leftPos.top + pop.height <= 720 - margin);

  // 4. Narrow viewport (420x720) lower card -> falls back to top placement
  const narrowCardLow = { left: 40, top: 440, right: 380, bottom: 560, width: 340, height: 120 };
  const topPos = computePreviewPopoverPosition(narrowCardLow, { width: 360, height: 240 }, { width: 420, height: 720 }, margin);
  assert.equal(topPos.placement, 'top');
  assert.ok(topPos.top + 240 <= narrowCardLow.top - 12);
  assert.ok(topPos.left >= margin && topPos.left + 360 <= 420 - margin);

  // 5. Narrow viewport (420x720) top card -> falls back to bottom placement
  const narrowCardHigh = { left: 40, top: 30, right: 380, bottom: 150, width: 340, height: 120 };
  const bottomPos = computePreviewPopoverPosition(narrowCardHigh, { width: 360, height: 240 }, { width: 420, height: 720 }, margin);
  assert.equal(bottomPos.placement, 'bottom');
  assert.ok(bottomPos.top >= narrowCardHigh.bottom + 12);
  assert.ok(bottomPos.top + 240 <= 720 - margin);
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

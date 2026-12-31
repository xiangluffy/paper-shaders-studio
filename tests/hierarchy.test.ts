import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_PRESETS,
  COSMOS_PRESETS,
  DYNAMIC_ENGINE_ORDER,
  DYNAMIC_PRESETS,
  GRADIENT_PRESETS,
  LUMEN_PRESETS,
  PAPER_PRESETS,
  PRESET_BY_ID,
  STATIC_WALLPAPER_PRESETS,
  type StaticWallpaperPreset,
} from '../src/data/presets';
import {
  filterPresetsForDrawer,
  formatCategoryCounter,
  formatDrawerFooterSummary,
  getCategoryPosition,
  getDynamicEngineTabs,
  getFavoriteCardBadge,
  getPrimaryCategory,
  getStaticSubCategories,
  shouldShowStaticSubCategoryRow,
  stepWithinPrimaryCategory,
} from '../src/utils/hierarchy';
import {
  addFavoriteRecipe,
  createEmptyStorage,
  getDefaultTuningState,
} from '../src/utils/storage';

test('primary category separation: 132 dynamic presets and 2 static presets with 4 dynamic engine tabs', () => {
  assert.equal(DYNAMIC_PRESETS.length, 132);
  assert.equal(STATIC_WALLPAPER_PRESETS.length, 2);
  assert.equal(ALL_PRESETS.length, 134);
  assert.equal(
    PAPER_PRESETS.length +
      LUMEN_PRESETS.length +
      GRADIENT_PRESETS.length +
      COSMOS_PRESETS.length,
    132
  );
  assert.deepEqual([...DYNAMIC_ENGINE_ORDER], ['paper', 'lumen', 'gradient', 'cosmos']);
  assert.deepEqual(
    getDynamicEngineTabs(),
    [
      { id: 'paper', label: 'Paper', count: 96 },
      { id: 'lumen', label: 'LUMEN', count: 18 },
      { id: 'gradient', label: 'Gradient', count: 12 },
      { id: 'cosmos', label: '深空', count: 6 },
    ]
  );
});

test('category counter tracks exact position within dynamic (132), static (2), and favorites (N) without mixing', () => {
  const firstDynamic = DYNAMIC_PRESETS[0];
  const lastDynamic = DYNAMIC_PRESETS[DYNAMIC_PRESETS.length - 1];
  const static1 = STATIC_WALLPAPER_PRESETS[0];
  const static2 = STATIC_WALLPAPER_PRESETS[1];

  assert.equal(getPrimaryCategory('preset', firstDynamic), 'dynamic');
  assert.equal(getPrimaryCategory('preset', static1), 'static');
  assert.equal(getPrimaryCategory('favorites', firstDynamic), 'favorites');
  assert.equal(getPrimaryCategory('favorites', static1), 'favorites');

  const dFirstPos = getCategoryPosition('preset', firstDynamic, [], null);
  assert.deepEqual(dFirstPos, { category: 'dynamic', index: 0, total: 132 });
  assert.equal(formatCategoryCounter(dFirstPos.index, dFirstPos.total), '1 / 132');

  const dLastPos = getCategoryPosition('preset', lastDynamic, [], null);
  assert.deepEqual(dLastPos, { category: 'dynamic', index: 131, total: 132 });
  assert.equal(formatCategoryCounter(dLastPos.index, dLastPos.total), '132 / 132');

  // Static must report 1 / 2 and 2 / 2, NEVER 133 / 134 or 134 / 134!
  const s1Pos = getCategoryPosition('preset', static1, [], null);
  assert.deepEqual(s1Pos, { category: 'static', index: 0, total: 2 });
  assert.equal(formatCategoryCounter(s1Pos.index, s1Pos.total), '1 / 2');

  const s2Pos = getCategoryPosition('preset', static2, [], null);
  assert.deepEqual(s2Pos, { category: 'static', index: 1, total: 2 });
  assert.equal(formatCategoryCounter(s2Pos.index, s2Pos.total), '2 / 2');

  // Favorites counter tracks exact favorite index / favorites.length
  let store = createEmptyStorage();
  const fav1 = addFavoriteRecipe(store, firstDynamic, getDefaultTuningState(firstDynamic));
  store = fav1.data;
  const fav2 = addFavoriteRecipe(store, static1, getDefaultTuningState(static1));
  store = fav2.data;

  const favPos0 = getCategoryPosition('favorites', static1, store.favorites, fav2.created.id);
  assert.deepEqual(favPos0, { category: 'favorites', index: 0, total: 2 });
  assert.equal(formatCategoryCounter(favPos0.index, favPos0.total), '1 / 2');

  const favPos1 = getCategoryPosition('favorites', firstDynamic, store.favorites, fav1.created.id);
  assert.deepEqual(favPos1, { category: 'favorites', index: 1, total: 2 });
  assert.equal(formatCategoryCounter(favPos1.index, favPos1.total), '2 / 2');
});

test('arrow navigation (<- / ->) wraps strictly within the active primary category and never leaks across dynamic/static', () => {
  const firstDynamic = DYNAMIC_PRESETS[0];
  const lastDynamic = DYNAMIC_PRESETS[DYNAMIC_PRESETS.length - 1];
  const static1 = STATIC_WALLPAPER_PRESETS[0];
  const static2 = STATIC_WALLPAPER_PRESETS[1];

  // Dynamic end wraps to dynamic start (never enters static)
  assert.equal(stepWithinPrimaryCategory(lastDynamic.id, 1).id, firstDynamic.id);
  assert.equal(stepWithinPrimaryCategory(lastDynamic.id, 1).engine, 'paper');

  // Dynamic start wraps to dynamic end (never enters static)
  assert.equal(stepWithinPrimaryCategory(firstDynamic.id, -1).id, lastDynamic.id);
  assert.equal(stepWithinPrimaryCategory(firstDynamic.id, -1).engine, 'cosmos');

  // Static cycles strictly 1 -> 2 -> 1 and 1 -> 2 backwards (never enters dynamic)
  assert.equal(stepWithinPrimaryCategory(static1.id, 1).id, static2.id);
  assert.equal(stepWithinPrimaryCategory(static2.id, 1).id, static1.id);
  assert.equal(stepWithinPrimaryCategory(static1.id, -1).id, static2.id);
  assert.equal(stepWithinPrimaryCategory(static2.id, -1).id, static1.id);
});

test('static subCategory secondary row is hidden when distinct subCategories < 2 and auto-shown when >= 2', () => {
  // Current 2 Dream Funk static presets share 1 subCategory -> hidden
  assert.equal(getStaticSubCategories(STATIC_WALLPAPER_PRESETS).length, 1);
  assert.equal(shouldShowStaticSubCategoryRow(STATIC_WALLPAPER_PRESETS), false);

  // Zero subCategory values -> hidden
  const noSub: StaticWallpaperPreset[] = STATIC_WALLPAPER_PRESETS.map((p) => ({
    ...p,
    subCategory: undefined,
  }));
  assert.equal(getStaticSubCategories(noSub).length, 0);
  assert.equal(shouldShowStaticSubCategoryRow(noSub), false);

  // Two distinct subCategories -> automatically shown with exact counts
  const expanded: StaticWallpaperPreset[] = [
    ...STATIC_WALLPAPER_PRESETS,
    {
      ...STATIC_WALLPAPER_PRESETS[0],
      id: 'static-arch-minimal-1',
      label: '极简建筑 · 光影',
      subCategory: '极简建筑',
    },
  ];
  assert.equal(shouldShowStaticSubCategoryRow(expanded), true);
  assert.deepEqual(getStaticSubCategories(expanded), [
    { id: '梦幻放克', label: '梦幻放克', count: 2 },
    { id: '极简建筑', label: '极简建筑', count: 1 },
  ]);
});

test('two-level drawer filtering and footer summary match exact primary & secondary hierarchy rules', () => {
  // Dynamic -> All = 132 (never includes static)
  const allDyn = filterPresetsForDrawer({
    primaryTab: 'dynamic',
    dynamicEngine: 'all',
    staticSubCategory: 'all',
    query: '',
  });
  assert.equal(allDyn.length, 132);
  assert.ok(allDyn.every((e) => e.preset.engine !== 'static'));

  // Dynamic -> individual engines
  assert.equal(
    filterPresetsForDrawer({
      primaryTab: 'dynamic',
      dynamicEngine: 'paper',
      staticSubCategory: 'all',
      query: '',
    }).length,
    96
  );
  assert.equal(
    filterPresetsForDrawer({
      primaryTab: 'dynamic',
      dynamicEngine: 'lumen',
      staticSubCategory: 'all',
      query: '',
    }).length,
    18
  );
  assert.equal(
    filterPresetsForDrawer({
      primaryTab: 'dynamic',
      dynamicEngine: 'gradient',
      staticSubCategory: 'all',
      query: '',
    }).length,
    12
  );
  assert.equal(
    filterPresetsForDrawer({
      primaryTab: 'dynamic',
      dynamicEngine: 'cosmos',
      staticSubCategory: 'all',
      query: '',
    }).length,
    6
  );

  // Static -> 2 static wallpapers (never includes dynamic)
  const allStatic = filterPresetsForDrawer({
    primaryTab: 'static',
    dynamicEngine: 'all',
    staticSubCategory: 'all',
    query: '',
  });
  assert.equal(allStatic.length, 2);
  assert.ok(allStatic.every((e) => e.preset.engine === 'static'));

  // Search works within static tab using Chinese & English terms
  assert.equal(
    filterPresetsForDrawer({
      primaryTab: 'static',
      dynamicEngine: 'all',
      staticSubCategory: 'all',
      query: '梦幻放克',
    }).length,
    2
  );
  assert.equal(
    filterPresetsForDrawer({
      primaryTab: 'static',
      dynamicEngine: 'all',
      staticSubCategory: 'all',
      query: '午夜蓝',
    }).map((e) => e.preset.id)[0],
    PRESET_BY_ID['static-dream-funk-ambient'].id
  );

  // Footer summary copy matches specification
  assert.equal(
    formatDrawerFooterSummary({
      primaryTab: 'dynamic',
      dynamicEngine: 'all',
      staticSubCategory: 'all',
      count: 132,
    }),
    '共 132 套动态壁纸'
  );
  assert.equal(
    formatDrawerFooterSummary({
      primaryTab: 'dynamic',
      dynamicEngine: 'paper',
      staticSubCategory: 'all',
      count: 96,
    }),
    '共 96 套 · Paper'
  );
  assert.equal(
    formatDrawerFooterSummary({
      primaryTab: 'static',
      dynamicEngine: 'all',
      staticSubCategory: 'all',
      count: 2,
    }),
    '共 2 套静态壁纸'
  );
  assert.equal(
    formatDrawerFooterSummary({
      primaryTab: 'favorites',
      dynamicEngine: 'all',
      staticSubCategory: 'all',
      count: 3,
    }),
    '共 3 套收藏'
  );

  // Favorite card badge distinguishes static vs dynamic engines
  assert.equal(getFavoriteCardBadge('static'), '静态');
  assert.equal(getFavoriteCardBadge('paper'), 'Paper');
  assert.equal(getFavoriteCardBadge('lumen'), 'LUMEN');
  assert.equal(getFavoriteCardBadge('gradient'), 'Gradient');
  assert.equal(getFavoriteCardBadge('cosmos'), '深空');
});

import test from 'node:test';
import assert from 'node:assert/strict';

test('custom loop duration keeps 3–60 seconds and exact frame count while auto remains available', () => {
  const input = { engine: 'paper' as const, speed: 1 };
  assert.equal(computeLoopCycleDuration({ ...input, customDurationSec: 1 }).cycleSec, 3);
  assert.equal(computeLoopCycleDuration({ ...input, customDurationSec: 90 }).cycleSec, 60);
  assert.equal(computeLoopCycleDuration({ ...input, customDurationSec: 7 }).totalFrames, 420);
  assert.equal(computeLoopCycleDuration({ ...input, customDurationSec: 7, fps: 30 }).totalFrames, 210);
  assert.equal(computeLoopCycleDuration({ ...input, customDurationSec: null }).cycleSec, 12);
});
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as Paper from '@paper-design/shaders-react';
import {
  ALL_PRESETS,
  COSMOS_PRESETS,
  ENGINE_META,
  GRADIENT_PRESETS,
  LUMEN_PRESETS,
  PAPER_COLOR_MAX,
  PAPER_PRESETS,
  PRESET_BY_ID,
  STATIC_WALLPAPER_PRESETS,
  buildProceduralTextureUri,
  generateHarmoniousPalette,
  getPresetDisplayTitle,
  isStaticPreset,
  resizePalette,
} from '../src/data/presets';
import { getParamSchemaForPreset } from '../src/data/paramSchemas';
import {
  EXPORT_FPS,
  HELPER_MAX_VIDEO_BYTES,
  RESOLUTION_SPECS,
  SAFE_MAX_VIDEO_BYTES,
  computeLoopCycleDuration,
  computeSafeVideoBitrate,
  computeUnidirectionalSample,
  detectContainer,
  drawCenterCover,
  exportStaticWallpaperPng,
  isPngBytes,
  pixelDifference,
  pixelStats,
  resolveLoopStrategy,
  resolveRecommendedResolution,
} from '../src/utils/exporter';
import {
  STORAGE_KEY,
  addFavoriteRecipe,
  createEmptyStorage,
  deleteFavoriteRecipe,
  duplicateFavoriteRecipe,
  exportFavoritesJson,
  findMatchingFavorite,
  getDefaultTuningState,
  importFavoritesJson,
  isTuningStateModified,
  loadStudioStorage,
  renameFavoriteRecipe,
  resetAllPresetsTuning,
  resetFavoriteRecipeToDefault,
  resetPresetTuning,
  saveStudioStorage,
  toggleFavoriteRecipe,
  updateFavoriteRecipeState,
  updatePresetTuning,
  type StorageLike,
} from '../src/utils/storage';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

test('134 unique presets map to real upstream exports, all 9 LUMEN modes, 3 Gradient meshes, 6 Cosmos presets and 2 Static 4K wallpapers', () => {
  assert.equal(ALL_PRESETS.length, 134);
  assert.equal(new Set(ALL_PRESETS.map((p) => p.id)).size, 134);
  assert.deepEqual(
    [
      PAPER_PRESETS.length,
      LUMEN_PRESETS.length,
      GRADIENT_PRESETS.length,
      COSMOS_PRESETS.length,
      STATIC_WALLPAPER_PRESETS.length,
    ],
    [96, 18, 12, 6, 2]
  );
  assert.equal(new Set(PAPER_PRESETS.map((p) => p.component)).size, 23);
  for (const p of PAPER_PRESETS) assert.ok(Paper[p.component], p.component);
  assert.deepEqual(
    [...new Set(LUMEN_PRESETS.map((p) => p.lumenMode))].sort(),
    [0, 1, 2, 3, 4, 5, 6, 7, 8]
  );
  assert.deepEqual(
    new Set(GRADIENT_PRESETS.map((p) => p.gradientType)),
    new Set(['plane', 'waterPlane', 'sphere'])
  );
  assert.deepEqual(
    new Set(COSMOS_PRESETS.map((p) => p.cosmosMode)),
    new Set(['aurora', 'starfield', 'nebula', 'singularity'])
  );
  for (const engine of ['paper', 'lumen', 'gradient', 'cosmos', 'static'] as const) {
    assert.equal(ALL_PRESETS[ENGINE_META[engine].firstIndex].engine, engine);
  }
  assert.equal(ENGINE_META.static.label, '静态壁纸');
  assert.equal(ENGINE_META.static.count, 2);
  assert.equal(ENGINE_META.static.firstIndex, 132);

  // Every single preset has a matching offline WebP thumbnail (134/134)
  for (const preset of ALL_PRESETS) {
    const thumbPath = path.join(process.cwd(), 'public', 'thumbnails', `${preset.id}.webp`);
    assert.ok(fs.existsSync(thumbPath), `Missing thumbnail: ${thumbPath}`);
    assert.ok(fs.statSync(thumbPath).size > 512, `Empty thumbnail: ${thumbPath}`);
  }
});

test('static wallpaper category metadata, Chinese/English search, favorites, and localStorage compatibility', () => {
  const oled = PRESET_BY_ID['static-dream-funk-oled'];
  const ambient = PRESET_BY_ID['static-dream-funk-ambient'];
  assert.ok(oled && isStaticPreset(oled));
  assert.ok(ambient && isStaticPreset(ambient));

  assert.equal(oled.label, '梦幻放克 · 无界黑');
  assert.equal(oled.subtitle, 'DREAM FUNK');
  assert.equal(getPresetDisplayTitle(oled), '梦幻放克 · 无界黑');
  assert.deepEqual(oled.colors, ['#000000', '#FFFFFF', '#67C6FF']);
  assert.equal(oled.imageSrc, '/wallpapers/static/dream-funk-oled.png');
  assert.equal(oled.naturalWidth, 3840);
  assert.equal(oled.naturalHeight, 2160);

  assert.equal(ambient.label, '梦幻放克 · 午夜蓝');
  assert.equal(ambient.subtitle, 'DREAM FUNK');
  assert.equal(getPresetDisplayTitle(ambient), '梦幻放克 · 午夜蓝');
  assert.deepEqual(ambient.colors, ['#05080E', '#45ABF5', '#E8F4FF']);
  assert.equal(ambient.imageSrc, '/wallpapers/static/dream-funk-ambient.png');
  assert.equal(ambient.naturalWidth, 3840);
  assert.equal(ambient.naturalHeight, 2160);

  // Search matches both Chinese ("梦幻放克") and English ("DREAM FUNK")
  const searchStatic = (q: string) => {
    const needle = q.trim().toLowerCase();
    return ALL_PRESETS.filter((p) => {
      const extra =
        p.engine === 'static'
          ? `${p.subtitle ?? ''} ${(p.searchKeywords ?? []).join(' ')}`
          : '';
      return `${p.codeName} ${p.label} ${p.group} ${p.engine} ${extra}`.toLowerCase().includes(needle);
    });
  };
  assert.deepEqual(searchStatic('梦幻放克').map((p) => p.id), [oled.id, ambient.id]);
  assert.deepEqual(searchStatic('DREAM FUNK').map((p) => p.id), [oled.id, ambient.id]);
  assert.deepEqual(searchStatic('无界黑').map((p) => p.id), [oled.id]);
  assert.ok(searchStatic('午夜蓝').some((p) => p.id === ambient.id));
  assert.deepEqual(searchStatic('梦幻放克 · 午夜蓝').map((p) => p.id), [ambient.id]);

  // Static favorites & localStorage round-trip + backward compatibility with pre-static V2 storage
  const mem = createMemoryStorage();
  let store = createEmptyStorage();
  const added = toggleFavoriteRecipe(store, oled, getDefaultTuningState(oled));
  assert.equal(added.action, 'added');
  assert.equal(added.recipe.engine, 'static');
  assert.equal(added.recipe.title, '梦幻放克 · 无界黑');
  store = {
    ...added.data,
    session: { ...added.data.session, activePresetId: ambient.id },
  };
  saveStudioStorage(store, mem);

  const reloaded = loadStudioStorage(mem);
  assert.equal(reloaded.session.activePresetId, ambient.id);
  assert.equal(reloaded.favorites.length, 1);
  assert.equal(reloaded.favorites[0].presetId, oled.id);
  assert.equal(reloaded.favorites[0].engine, 'static');

  // Toggle favorite again removes it cleanly
  const removed = toggleFavoriteRecipe(reloaded, oled, getDefaultTuningState(oled));
  assert.equal(removed.action, 'removed');
  assert.equal(removed.data.favorites.length, 0);
});

test('exportStaticWallpaperPng passes through exact 4K original PNG bytes and scales 1080p offscreen', async () => {
  const cases = [
    {
      presetId: 'static-dream-funk-oled',
      file: path.join(process.cwd(), 'public/wallpapers/static/dream-funk-oled.png'),
      expectedBytes: 1_601_865,
      expectedSha256: '9a531b6c3bf704dd3eb4891dd6d231a89351134ff611a7da16ba673bc335343f',
    },
    {
      presetId: 'static-dream-funk-ambient',
      file: path.join(process.cwd(), 'public/wallpapers/static/dream-funk-ambient.png'),
      expectedBytes: 5_071_490,
      expectedSha256: 'ca93f7924e3ce7d5205c9898fe28311919f9bd0e33615f0b7bf64559c57b5bdc',
    },
  ];

  for (const item of cases) {
    const preset = PRESET_BY_ID[item.presetId];
    assert.ok(preset && isStaticPreset(preset));
    const diskBytes = fs.readFileSync(item.file);
    assert.equal(diskBytes.byteLength, item.expectedBytes);
    assert.equal(isPngBytes(diskBytes), true);
    const diskSha = crypto.createHash('sha256').update(diskBytes).digest('hex');
    assert.equal(diskSha, item.expectedSha256);

    const fakeFetch = (async () =>
      new Response(diskBytes, { status: 200, headers: { 'Content-Type': 'image/png' } })) as typeof fetch;

    // 4K export must pass through exact original PNG bytes without invoking resizer
    let resizeCalled = false;
    const res4k = await exportStaticWallpaperPng({
      imageSrc: preset.imageSrc,
      presetSlug: preset.id.replace(/^static-/, ''),
      resolution: '4k',
      download: false,
      fetchImpl: fakeFetch,
      resizeToPngBlob: async () => {
        resizeCalled = true;
        throw new Error('4K must not re-encode');
      },
    });
    assert.equal(resizeCalled, false);
    assert.equal(res4k.passthrough, true);
    assert.equal(res4k.width, 3840);
    assert.equal(res4k.height, 2160);
    assert.equal(res4k.bytes, item.expectedBytes);
    const exportedBuf = Buffer.from(await res4k.blob.arrayBuffer());
    assert.equal(crypto.createHash('sha256').update(exportedBuf).digest('hex'), item.expectedSha256);

    // 1080p export invokes offscreen scaler with exact 1920x1080 dimensions
    let capturedDims: [number, number] | null = null;
    const fake1080pPng = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])], {
      type: 'image/png',
    });
    const res1080 = await exportStaticWallpaperPng({
      imageSrc: preset.imageSrc,
      presetSlug: preset.id.replace(/^static-/, ''),
      resolution: '1080p',
      download: false,
      fetchImpl: fakeFetch,
      resizeToPngBlob: async (sourceBlob, w, h) => {
        assert.equal(sourceBlob.size, item.expectedBytes);
        capturedDims = [w, h];
        return fake1080pPng;
      },
    });
    assert.deepEqual(capturedDims, [1920, 1080]);
    assert.equal(res1080.passthrough, false);
    assert.equal(res1080.width, 1920);
    assert.equal(res1080.height, 1080);
    assert.equal(res1080.bytes, fake1080pPng.size);
    assert.ok(res1080.filename.endsWith('-1080p.png'));
  }

  // Invalid / non-PNG response is rejected
  await assert.rejects(
    exportStaticWallpaperPng({
      imageSrc: '/wallpapers/static/missing.png',
      presetSlug: 'missing',
      resolution: '4k',
      download: false,
      fetchImpl: (async () => new Response('<html>404</html>', { status: 200 })) as typeof fetch,
    })
  );
});

test('color capability enforces min >= 2 and exact upstream max per shader component', () => {
  for (const preset of ALL_PRESETS) {
    const cap = preset.colorCapability;
    assert.equal(cap.min, 2, preset.id);
    assert.ok(cap.max >= 2, preset.id);
    assert.ok(
      cap.defaultCount >= cap.min && cap.defaultCount <= cap.max,
      `${preset.id} defaultCount=${cap.defaultCount}`
    );
    assert.equal(preset.colors.length, cap.defaultCount, preset.id);

    if (preset.engine === 'paper') {
      assert.equal(cap.max, PAPER_COLOR_MAX[preset.component].max, preset.component);
      assert.equal(Boolean(cap.fixed), Boolean(PAPER_COLOR_MAX[preset.component].fixed));
    } else if (preset.engine === 'lumen') {
      assert.equal(cap.max, 4);
    } else if (preset.engine === 'cosmos') {
      assert.equal(cap.max, 5);
    } else if (preset.engine === 'static') {
      assert.equal(cap.max, 3);
      assert.equal(cap.fixed, true);
    } else {
      assert.equal(cap.max, 3);
    }
  }

  // Verify specific capability boundaries
  assert.equal(PRESET_BY_ID['paper-meshgradient-default'].colorCapability.max, 10);
  assert.equal(PRESET_BY_ID['paper-metaballs-default'].colorCapability.max, 8);
  assert.equal(PRESET_BY_ID['paper-colorpanels-default'].colorCapability.max, 7);
  assert.equal(PRESET_BY_ID['paper-gemsmoke-default'].colorCapability.max, 6);
  assert.equal(PRESET_BY_ID['paper-godrays-default'].colorCapability.max, 5);
  assert.equal(PRESET_BY_ID['paper-liquidmetal-default'].colorCapability.max, 2);
  assert.equal(PRESET_BY_ID['paper-liquidmetal-default'].colorCapability.fixed, true);

  // Verify resizePalette strictly clamps to [min=2, max]
  const meshCap = PRESET_BY_ID['paper-meshgradient-default'].colorCapability;
  assert.equal(resizePalette(['#112233', '#223344', '#334455'], 1, meshCap).length, 2);
  assert.equal(resizePalette(['#112233', '#223344'], 10, meshCap).length, 10);
  assert.equal(resizePalette(['#112233', '#223344'], 15, meshCap).length, 10);

  const liquidCap = PRESET_BY_ID['paper-liquidmetal-default'].colorCapability;
  assert.equal(resizePalette(['#ffffff', '#000000'], 5, liquidCap).length, 2);
  assert.equal(resizePalette(['#ffffff', '#000000'], 1, liquidCap).length, 2);
});

test('speed-driven full loop cycle computes exact clamped cycle duration for all engines', () => {
  // Paper & ShaderGradient: clamp(12 / speed, 4, 45)
  assert.equal(computeLoopCycleDuration({ engine: 'paper', speed: 0.8 }).cycleSec, 15.0);
  assert.equal(computeLoopCycleDuration({ engine: 'paper', speed: 1.0 }).cycleSec, 12.0);
  assert.equal(computeLoopCycleDuration({ engine: 'paper', speed: 2.0 }).cycleSec, 6.0);
  assert.equal(computeLoopCycleDuration({ engine: 'paper', speed: 0.1 }).cycleSec, 45.0);
  assert.equal(computeLoopCycleDuration({ engine: 'gradient', speed: 1.5 }).cycleSec, 8.0);

  // LUMEN: clamp(lumenBaseLoop / speed, 3, 45)
  assert.equal(
    computeLoopCycleDuration({ engine: 'lumen', speed: 0.8, lumenBaseLoop: 8.0 }).cycleSec,
    10.0
  );
  assert.equal(
    computeLoopCycleDuration({ engine: 'lumen', speed: 2.0, lumenBaseLoop: 5.0 }).cycleSec,
    3.0
  );
  assert.equal(
    computeLoopCycleDuration({ engine: 'lumen', speed: 0.1, lumenBaseLoop: 8.0 }).cycleSec,
    45.0
  );

  // Paused fallback never crashes or returns Infinity/NaN
  const paused = computeLoopCycleDuration({
    engine: 'paper',
    speed: 0,
    defaultSpeed: 0.8,
    isPlaying: false,
  });
  assert.equal(paused.wasPausedFallback, true);
  assert.equal(paused.cycleSec, 15.0);
});

test('unidirectional dual-phase crossfade closes seamlessly without reversal', () => {
  assert.equal(resolveLoopStrategy('lumen'), 'lumen-native');
  assert.equal(resolveLoopStrategy('cosmos'), 'shader-native-loop');
  assert.equal(resolveLoopStrategy('paper', 'FlutedGlass'), 'rotation-cycle');
  assert.equal(resolveLoopStrategy('paper', 'Waves'), 'rotation-cycle');
  assert.equal(resolveLoopStrategy('paper', 'DotGrid'), 'rotation-cycle');
  assert.equal(resolveLoopStrategy('paper', 'MeshGradient'), 'dual-phase-crossfade');
  assert.equal(resolveLoopStrategy('gradient'), 'dual-phase-crossfade');

  // Cosmos native unidirectional closed-phase loop
  const cosmosCycle = computeLoopCycleDuration({ engine: 'cosmos', speed: 1.0 });
  assert.equal(cosmosCycle.cycleSec, 12.0);
  assert.equal(cosmosCycle.strategy, 'shader-native-loop');
  const nativeEnd = computeUnidirectionalSample({
    phase: 1,
    cycleSec: cosmosCycle.cycleSec,
    effectiveSpeed: cosmosCycle.effectiveSpeed,
    strategy: 'shader-native-loop',
  });
  assert.equal(nativeEnd.alpha, 0);
  assert.equal(nativeEnd.secondaryTime, null);

  for (const speed of [0.2, 0.8, 1.5, 2.0]) {
    const cycle = computeLoopCycleDuration({ engine: 'paper', speed });
    const start = computeUnidirectionalSample({
      phase: 0,
      cycleSec: cycle.cycleSec,
      effectiveSpeed: cycle.effectiveSpeed,
      strategy: 'dual-phase-crossfade',
    });
    const end = computeUnidirectionalSample({
      phase: 1,
      cycleSec: cycle.cycleSec,
      effectiveSpeed: cycle.effectiveSpeed,
      strategy: 'dual-phase-crossfade',
    });

    // Seam closure: p=0 renders t0 (alpha=0); p=1 renders alpha=1 -> secondaryTime === t0
    assert.equal(start.alpha, 0);
    assert.equal(start.secondaryTime, null);
    assert.equal(end.alpha, 1);
    assert.ok(end.secondaryTime !== null);
    assert.ok(Math.abs(end.secondaryTime - start.primaryTime) < 1e-9);

    // Strictly unidirectional forward motion across the entire cycle (never reverses!)
    let prevPrimary = -Infinity;
    let prevSecondary = -Infinity;
    const N = 120;
    for (let i = 0; i < N; i++) {
      const s = computeUnidirectionalSample({
        phase: i / N,
        cycleSec: cycle.cycleSec,
        effectiveSpeed: cycle.effectiveSpeed,
        strategy: 'dual-phase-crossfade',
      });
      assert.ok(s.primaryTime > prevPrimary, 'primaryTime must strictly increase');
      prevPrimary = s.primaryTime;
      if (s.secondaryTime !== null) {
        assert.ok(s.secondaryTime > 0, 'secondaryTime must stay strictly positive');
        assert.ok(s.secondaryTime > prevSecondary, 'secondaryTime must strictly increase');
        prevSecondary = s.secondaryTime;
      }
    }
  }
});

test('all 134 presets expose expected parameter schemas, persist isolated favorites, and ignore legacy removed engines', () => {
  for (const preset of ALL_PRESETS) {
    const schema = getParamSchemaForPreset(preset);
    if (preset.engine === 'static') {
      assert.equal(schema.length, 0, `${preset.id} static preset should not expose dynamic params`);
    } else {
      assert.ok(schema.length >= 2, `${preset.id} should have real param controls`);
    }
    const def = getDefaultTuningState(preset);
    assert.equal(isTuningStateModified(preset, def), false, preset.id);
  }

  // Verify cosmos exact param keys and isolated persistence
  const auroraPreset = PRESET_BY_ID['cosmos-aurora-iceland'];
  const starPreset = PRESET_BY_ID['cosmos-star-voyage'];
  assert.deepEqual(
    getParamSchemaForPreset(auroraPreset).map((f) => f.key),
    ['curtainLayers', 'foldScale', 'shimmer', 'starDensity', 'horizonGlow', 'elevation']
  );
  assert.deepEqual(
    getParamSchemaForPreset(starPreset).map((f) => f.key),
    ['starDensity', 'depthLayers', 'nebulaIntensity', 'twinkle', 'glow', 'coreScale']
  );

  // Legacy removed rain entries in localStorage must be silently skipped without losing other engines
  const mem = createMemoryStorage();
  const meshPreset = PRESET_BY_ID['paper-meshgradient-default'];
  const legacyPayload = {
    version: 2,
    presetStates: {
      'rain-tokyo-neon': { colors: ['#00e5ff', '#ff2e93'], colorBack: '#060914', colorCount: 2, speed: 1.0, params: {} },
      [meshPreset.id]: { ...getDefaultTuningState(meshPreset), speed: 1.5 },
    },
    favorites: [
      {
        id: 'fav_legacy_rain',
        presetId: 'rain-tokyo-neon',
        title: '旧雨夜收藏',
        engine: 'rain',
        createdAt: 100,
        updatedAt: 100,
        state: { colors: ['#00e5ff', '#ff2e93'], colorBack: '#060914', colorCount: 2, speed: 1.0, params: {} },
      },
      {
        id: 'fav_aurora_keep',
        presetId: auroraPreset.id,
        title: '冰岛极光收藏',
        engine: 'cosmos',
        createdAt: 200,
        updatedAt: 200,
        state: {
          ...getDefaultTuningState(auroraPreset),
          params: { ...getDefaultTuningState(auroraPreset).params, foldScale: 1.8 },
        },
      },
    ],
    session: {
      viewMode: 'preset',
      activePresetId: 'rain-tokyo-neon',
      activeFavoriteId: 'fav_legacy_rain',
      resolution: '1080p',
    },
  };
  mem.setItem(STORAGE_KEY, JSON.stringify(legacyPayload));

  const loaded = loadStudioStorage(mem);
  assert.equal(loaded.presetStates['rain-tokyo-neon'], undefined);
  assert.equal(loaded.presetStates[meshPreset.id].speed, 1.5);
  assert.equal(loaded.favorites.length, 1);
  assert.equal(loaded.favorites[0].id, 'fav_aurora_keep');
  assert.equal(loaded.favorites[0].engine, 'cosmos');
  assert.equal(loaded.favorites[0].state.params.foldScale, 1.8);
  assert.equal(loaded.session.activePresetId, ALL_PRESETS[0].id);
  assert.equal(loaded.session.activeFavoriteId, 'fav_aurora_keep');
});

test('localStorage V2 auto-persistence, isolated favorites, and reset-without-deleting-favorites', () => {
  const mem = createMemoryStorage();
  const meshPreset = PRESET_BY_ID['paper-meshgradient-default'];
  const waterPreset = PRESET_BY_ID['paper-water-default'];

  // 1. Tune preset and persist across reload
  let store = createEmptyStorage();
  const tunedMesh = {
    ...getDefaultTuningState(meshPreset),
    colors: ['#112233', '#224488', '#3366cc', '#4488ff', '#55aaff'],
    colorCount: 5,
    speed: 1.4,
    params: { ...getDefaultTuningState(meshPreset).params, distortion: 1.25 },
  };
  store = updatePresetTuning(store, meshPreset.id, tunedMesh);
  store = { ...store, session: { ...store.session, activePresetId: meshPreset.id, resolution: '1080p' } };
  saveStudioStorage(store, mem);

  const reloaded = loadStudioStorage(mem);
  assert.ok(mem.getItem(STORAGE_KEY));
  assert.equal(reloaded.session.resolution, '1080p');
  assert.equal(reloaded.presetStates[meshPreset.id].colorCount, 5);
  assert.equal(reloaded.presetStates[meshPreset.id].speed, 1.4);
  assert.equal(reloaded.presetStates[meshPreset.id].params.distortion, 1.25);

  // 2. Save TWO separate favorite recipes for the SAME preset
  const added1 = addFavoriteRecipe(reloaded, meshPreset, tunedMesh, '深海 5 色方案');
  const added2 = addFavoriteRecipe(added1.data, meshPreset, getDefaultTuningState(meshPreset), '极简默认方案');
  store = added2.data;
  assert.equal(store.favorites.length, 2);

  // 3. Edit favorite #1's open-source params & colors -> MUST NOT pollute base preset or favorite #2!
  const fav1Id = added1.created.id;
  const fav2Id = added2.created.id;
  store = updateFavoriteRecipeState(store, fav1Id, {
    ...added1.created.state,
    speed: 0.4,
    params: { ...added1.created.state.params, distortion: 0.15, swirl: 1.2 },
  });
  assert.equal(store.presetStates[meshPreset.id].params.distortion, 1.25);
  assert.equal(store.presetStates[meshPreset.id].speed, 1.4);
  assert.equal(
    store.favorites.find((f) => f.id === fav2Id)!.state.params.distortion,
    getDefaultTuningState(meshPreset).params.distortion
  );
  assert.equal(store.favorites.find((f) => f.id === fav1Id)!.state.params.distortion, 0.15);

  // 4. Reset single preset & reset ALL presets -> MUST preserve all favorites!
  store = updatePresetTuning(store, waterPreset.id, {
    ...getDefaultTuningState(waterPreset),
    speed: 1.8,
  });
  store = resetPresetTuning(store, meshPreset.id);
  assert.equal(store.presetStates[meshPreset.id], undefined);
  assert.equal(store.favorites.length, 2);

  store = resetAllPresetsTuning(store);
  assert.deepEqual(store.presetStates, {});
  assert.equal(store.favorites.length, 2);

  // 5. Reset a single favorite to factory default -> keeps favorite entry alive!
  store = resetFavoriteRecipeToDefault(store, fav1Id);
  assert.equal(store.favorites.length, 2);
  assert.equal(
    store.favorites.find((f) => f.id === fav1Id)!.state.speed,
    meshPreset.defaultSpeed
  );

  // 6. Rename, duplicate, export/import JSON, delete
  store = renameFavoriteRecipe(store, fav1Id, '我的精选极光');
  assert.equal(store.favorites.find((f) => f.id === fav1Id)!.title, '我的精选极光');
  const dup = duplicateFavoriteRecipe(store, fav1Id);
  store = dup.data;
  assert.equal(store.favorites.length, 3);

  const json = exportFavoritesJson(store.favorites);
  const imp = importFavoritesJson(json, store.favorites);
  assert.equal(imp.imported.length, 3);
  assert.equal(imp.merged.length, 6);
  assert.equal(new Set(imp.merged.map((f) => f.id)).size, 6);

  store = deleteFavoriteRecipe(store, fav2Id);
  assert.equal(store.favorites.length, 2);
});

test('toggleFavoriteRecipe deduplicates identical recipes (toggles unfavorite) and saves modified recipes separately', () => {
  const meshPreset = PRESET_BY_ID['paper-meshgradient-default'];
  const baseState = getDefaultTuningState(meshPreset);
  let store = createEmptyStorage();

  // 1st click on identical visual state -> adds favorite
  const first = toggleFavoriteRecipe(store, meshPreset, baseState);
  assert.equal(first.action, 'added');
  store = first.data;
  assert.equal(store.favorites.length, 1);
  assert.ok(findMatchingFavorite(store.favorites, meshPreset.id, baseState));

  // Ignore irrelevant loop field and float noise when matching
  const noisyCopy = {
    ...baseState,
    params: { ...baseState.params, loop: 99, distortion: Number(baseState.params.distortion) + 0.0001 },
  };
  assert.ok(findMatchingFavorite(store.favorites, meshPreset.id, noisyCopy));

  // 2nd click on identical state -> removes favorite instead of duplicating
  const second = toggleFavoriteRecipe(store, meshPreset, baseState);
  assert.equal(second.action, 'removed');
  store = second.data;
  assert.equal(store.favorites.length, 0);
  assert.equal(findMatchingFavorite(store.favorites, meshPreset.id, baseState), null);

  // Save base recipe, then modify params -> should no longer match and should save a 2nd independent recipe
  const readd = toggleFavoriteRecipe(store, meshPreset, baseState);
  store = readd.data;
  const modifiedState = {
    ...baseState,
    speed: 1.3,
    params: { ...baseState.params, distortion: 1.15 },
  };
  assert.equal(findMatchingFavorite(store.favorites, meshPreset.id, modifiedState), null);
  const addedSecond = toggleFavoriteRecipe(store, meshPreset, modifiedState);
  assert.equal(addedSecond.action, 'added');
  store = addedSecond.data;
  assert.equal(store.favorites.length, 2);

  // Favorites view unfavorite smoothly selects adjacent favorite, then falls back to preset view when empty
  const favA = store.favorites[0];
  const favB = store.favorites[1];
  store = {
    ...store,
    session: { ...store.session, viewMode: 'favorites', activeFavoriteId: favA.id, activePresetId: favA.presetId },
  };
  const unfaveA = toggleFavoriteRecipe(store, meshPreset, favA.state, favA.id);
  assert.equal(unfaveA.action, 'removed');
  store = unfaveA.data;
  assert.equal(store.favorites.length, 1);
  assert.equal(store.session.viewMode, 'favorites');
  assert.equal(store.session.activeFavoriteId, favB.id);

  const unfaveB = toggleFavoriteRecipe(store, meshPreset, favB.state, favB.id);
  assert.equal(unfaveB.action, 'removed');
  store = unfaveB.data;
  assert.equal(store.favorites.length, 0);
  assert.equal(store.session.viewMode, 'preset');
  assert.equal(store.session.activeFavoriteId, null);
  assert.equal(store.session.activePresetId, meshPreset.id);
});

test('PNG and video target dimensions remain exact independent of viewport/DPR', () => {
  assert.equal(EXPORT_FPS, 60);
  assert.deepEqual(
    [RESOLUTION_SPECS['1080p'].width, RESOLUTION_SPECS['1080p'].height],
    [1920, 1080]
  );
  assert.deepEqual(
    [RESOLUTION_SPECS['4k'].width, RESOLUTION_SPECS['4k'].height],
    [3840, 2160]
  );
  assert.ok(RESOLUTION_SPECS['4k'].bitrate >= 55_000_000 && RESOLUTION_SPECS['4k'].bitrate <= 80_000_000);
  assert.ok(RESOLUTION_SPECS['1080p'].bitrate >= 24_000_000 && RESOLUTION_SPECS['1080p'].bitrate <= 32_000_000);
  let args: unknown[] = [];
  assert.equal(
    drawCenterCover(
      {
        drawImage: (...a: unknown[]) => {
          args = a;
        },
      } as unknown as CanvasRenderingContext2D,
      { width: 1000, height: 1000 } as HTMLCanvasElement,
      1920,
      1080
    ),
    true
  );
  assert.deepEqual(args.slice(1), [0, 218.75, 1000, 562.5, 0, 0, 1920, 1080]);
});

test('dynamic video bitrate clamp keeps every loop duration strictly within 250 MB protocol limit', () => {
  // Standard 10s-15s 4K loops keep full 68 Mbps target bitrate
  assert.equal(computeSafeVideoBitrate('4k', 10), RESOLUTION_SPECS['4k'].bitrate);
  assert.equal(computeSafeVideoBitrate('4k', 15), RESOLUTION_SPECS['4k'].bitrate);
  assert.equal(computeSafeVideoBitrate('1080p', 15), RESOLUTION_SPECS['1080p'].bitrate);

  // Max 45s loop clamps 4K bitrate below 250 MB ceiling
  const maxLoop4kBitrate = computeSafeVideoBitrate('4k', 45);
  assert.ok(maxLoop4kBitrate < RESOLUTION_SPECS['4k'].bitrate);
  assert.ok((maxLoop4kBitrate * 45) / 8 <= SAFE_MAX_VIDEO_BYTES);
  assert.ok((maxLoop4kBitrate * 45) / 8 < HELPER_MAX_VIDEO_BYTES);

  // Even extreme 60s custom duration stays safely under 250 MB
  for (const res of ['1080p', '4k'] as const) {
    for (const sec of [3, 6, 12, 15, 30, 45, 60]) {
      const bps = computeSafeVideoBitrate(res, sec);
      assert.ok((bps * sec) / 8 <= SAFE_MAX_VIDEO_BYTES + 1, `${res} ${sec}s exceeded safe budget`);
      assert.ok((bps * sec) / 8 < HELPER_MAX_VIDEO_BYTES, `${res} ${sec}s exceeded 250 MB`);
    }
  }
});

test('default resolution auto-matches physical display width (> 1920 => 4K) while preserving manual override', () => {
  // Unconnected browser viewport/screen physical width
  assert.equal(resolveRecommendedResolution({ screenWidth: 1920, devicePixelRatio: 1 }), '1080p');
  assert.equal(resolveRecommendedResolution({ screenWidth: 1512, devicePixelRatio: 2 }), '4k');
  assert.equal(resolveRecommendedResolution({ screenWidth: 2560, devicePixelRatio: 1.5 }), '4k');
  assert.equal(resolveRecommendedResolution({ screenWidth: 1280, devicePixelRatio: 1.5 }), '1080p');

  // Connected helper displays with all/main/specific target selection
  const displays = [
    { id: '1', width: 1920, isMain: true },
    { id: '2', width: 3840, isMain: false },
  ];
  assert.equal(resolveRecommendedResolution({ displays, displayTarget: 'all' }), '4k');
  assert.equal(resolveRecommendedResolution({ displays, displayTarget: 'main' }), '1080p');
  assert.equal(resolveRecommendedResolution({ displays, displayTarget: '1' }), '1080p');
  assert.equal(resolveRecommendedResolution({ displays, displayTarget: '2' }), '4k');

  // Legacy saved 1080p is treated as manual override and never rudely overwritten
  const mem = createMemoryStorage();
  mem.setItem(
    STORAGE_KEY,
    JSON.stringify({
      version: 2,
      presetStates: {},
      favorites: [],
      session: { viewMode: 'preset', activePresetId: ALL_PRESETS[0].id, activeFavoriteId: null, resolution: '1080p' },
    })
  );
  const loadedLegacy = loadStudioStorage(mem);
  assert.equal(loadedLegacy.session.resolution, '1080p');
  assert.equal(loadedLegacy.session.resolutionManual, true);
});

test('container magic detection validates MP4 and rejects invalid data', async () => {
  assert.equal(await detectContainer(new Blob([new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112])])), 'mp4');
  await assert.rejects(detectContainer(new Blob(['not a movie'])));
});

test('pixel checks detect black/transparent frames and palettes stay local', () => {
  assert.equal(pixelStats([0, 0, 0, 255, 0, 0, 0, 255]).mean, 0);
  assert.equal(pixelStats([100, 100, 100, 0]).opaque, 0);
  assert.equal(pixelDifference([1, 2, 3, 255], [2, 3, 4, 0]), 1);
  for (const n of [2, 3, 4, 7, 10]) {
    const p = generateHarmoniousPalette(n);
    assert.equal(p.colors.length, n);
    assert.ok(p.colors.every((c) => /^#[0-9a-f]{6}$/i.test(c)));
  }
  for (const mode of ['aurora', 'prism', 'ember', 'lagoon', 'heatmap'] as const) {
    assert.ok(
      buildProceduralTextureUri(['#123456', '#654321'], '#090e18', mode).startsWith(
        'data:image/svg+xml;utf8,'
      )
    );
  }
});

test('LUMEN fast pause/resume keeps exactly one RAF chain and suspend cancels it', async () => {
  const { readFileSync } = await import('node:fs');
  const vm = await import('node:vm');
  let id = 0;
  const callbacks = new Map<number, (now: number) => void>();
  const gl = new Proxy(
    {
      getShaderParameter: () => true,
      getProgramParameter: () => true,
      getExtension: () => null,
      isContextLost: () => false,
    },
    {
      get(target, key) {
        return Reflect.get(target, key) ?? (() => ({}));
      },
    }
  );
  const context = vm.createContext({
    requestAnimationFrame: (cb: (n: number) => void) => {
      callbacks.set(++id, cb);
      return id;
    },
    cancelAnimationFrame: (n: number) => callbacks.delete(n),
    setTimeout: (cb: () => void) => {
      cb();
      return 1;
    },
    performance: { now: () => 100 },
    VERT_SRC: '',
    FRAG_SRC_BASE: '',
    FRAG_SRC_FULL: '',
    hexToRgb01: () => [0, 0, 0],
    console,
  });
  vm.runInContext(readFileSync(new URL('../public/lumen/js/engine.js', import.meta.url), 'utf8'), context);
  const engine = context.Engine;
  engine.init({ getContext: () => gl, addEventListener: () => {} }, () => ({ loop: 8, genes: [] }), {
    autostart: false,
  });
  engine.resume();
  engine.resume();
  assert.equal(callbacks.size, 1);
  engine.suspend();
  assert.equal(callbacks.size, 0);
  engine.resume();
  engine.suspend();
  engine.resume();
  assert.equal(callbacks.size, 1);
  const [next, cb] = [...callbacks][0];
  callbacks.delete(next);
  cb(200);
  assert.equal(callbacks.size, 1);
  engine.suspend();
  assert.equal(callbacks.size, 0);
});

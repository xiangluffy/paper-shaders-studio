import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeImagePixels,
  applyImagePaletteWithCapability,
  extractPaletteFromPixels,
  selectPaletteFromAnalysis,
} from '../src/utils/imagePalette';
import { PRESET_BY_ID } from '../src/data/presets';

function makeBlockImage(
  blocks: Array<{ r: number; g: number; b: number; a?: number; pixels: number }>
): { rgba: Uint8ClampedArray; width: number; height: number } {
  const total = blocks.reduce((s, b) => s + b.pixels, 0);
  const rgba = new Uint8ClampedArray(total * 4);
  let idx = 0;
  for (const b of blocks) {
    for (let i = 0; i < b.pixels; i++) {
      rgba[idx++] = b.r;
      rgba[idx++] = b.g;
      rgba[idx++] = b.b;
      rgba[idx++] = b.a ?? 255;
    }
  }
  return { rgba, width: total, height: 1 };
}

function hexLuminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test('extractPaletteFromPixels handles solid, multi-color, and exact requested color counts >= 2', () => {
  // 1. Multi-color synthetic poster (deep blue, vivid cyan, warm orange, magenta)
  const multi = makeBlockImage([
    { r: 16, g: 36, b: 92, pixels: 400 },
    { r: 34, g: 205, b: 240, pixels: 300 },
    { r: 245, g: 130, b: 32, pixels: 250 },
    { r: 215, g: 55, b: 175, pixels: 200 },
    { r: 240, g: 235, b: 225, pixels: 150 },
  ]);

  for (const count of [2, 3, 4, 6, 10]) {
    const res = extractPaletteFromPixels(multi.rgba, multi.width, multi.height, {
      count,
      mode: 'faithful',
    });
    assert.equal(res.colors.length, count);
    assert.ok(res.colors.every((c) => /^#[0-9a-f]{6}$/i.test(c)));
    assert.ok(/^#[0-9a-f]{6}$/i.test(res.colorBack));
  }

  // Requesting < 2 clamps strictly to 2
  const clampedLow = extractPaletteFromPixels(multi.rgba, multi.width, multi.height, { count: 1 });
  assert.equal(clampedLow.colors.length, 2);

  // 2. Solid single-color image still yields exact requested >= 2 valid distinct hexes
  const solid = makeBlockImage([{ r: 42, g: 120, b: 220, pixels: 500 }]);
  const solidRes = extractPaletteFromPixels(solid.rgba, solid.width, solid.height, {
    count: 4,
    mode: 'dark-studio',
  });
  assert.equal(solidRes.colors.length, 4);
  assert.ok(new Set(solidRes.colors).size >= 3);

  // 3. Deterministic output across repeated runs
  const runA = extractPaletteFromPixels(multi.rgba, multi.width, multi.height, { count: 4, mode: 'dark-studio' });
  const runB = extractPaletteFromPixels(multi.rgba, multi.width, multi.height, { count: 4, mode: 'dark-studio' });
  assert.deepEqual(runA, runB);
});

test('dark-studio mode compresses light backdrop while faithful preserves original light tones', () => {
  // Bright pastel/poster image (lightest cream + soft sky + rose)
  const pastel = makeBlockImage([
    { r: 245, g: 240, b: 230, pixels: 500 },
    { r: 170, g: 210, b: 245, pixels: 400 },
    { r: 235, g: 165, b: 185, pixels: 350 },
  ]);

  const dark = extractPaletteFromPixels(pastel.rgba, pastel.width, pastel.height, {
    count: 3,
    mode: 'dark-studio',
  });
  const faithful = extractPaletteFromPixels(pastel.rgba, pastel.width, pastel.height, {
    count: 3,
    mode: 'faithful',
  });

  // dark-studio keeps colorBack deep & dark for desktop wallpaper aesthetics
  assert.ok(hexLuminance(dark.colorBack) < 0.14, `expected dark colorBack, got ${dark.colorBack}`);
  // faithful keeps the actual darkest pixel tone from the pastel image (much brighter than dark-studio)
  assert.ok(
    hexLuminance(faithful.colorBack) > hexLuminance(dark.colorBack) + 0.3,
    `expected faithful colorBack (${faithful.colorBack}) much brighter than dark-studio (${dark.colorBack})`
  );
});

test('variantIndex rotates palette combinations and capability bounds are strictly enforced', () => {
  const multi = makeBlockImage([
    { r: 15, g: 55, b: 140, pixels: 350 },
    { r: 240, g: 95, b: 35, pixels: 320 },
    { r: 25, g: 210, b: 165, pixels: 300 },
    { r: 165, g: 55, b: 235, pixels: 280 },
    { r: 245, g: 210, b: 60, pixels: 260 },
  ]);
  const analysis = analyzeImagePixels(multi.rgba, multi.width, multi.height, 10);

  const v0 = selectPaletteFromAnalysis(analysis, { count: 4, mode: 'faithful', variantIndex: 0 });
  const v1 = selectPaletteFromAnalysis(analysis, { count: 4, mode: 'faithful', variantIndex: 1 });
  const v2 = selectPaletteFromAnalysis(analysis, { count: 4, mode: 'faithful', variantIndex: 2 });

  assert.notDeepEqual(v0.colors, v1.colors);
  assert.notDeepEqual(v1.colors, v2.colors);

  // Respects shader colorCapability (e.g. LiquidMetal fixed=2 vs MeshGradient max=10)
  const liquidCap = PRESET_BY_ID['paper-liquidmetal-default'].colorCapability;
  const meshCap = PRESET_BY_ID['paper-meshgradient-default'].colorCapability;
  assert.equal(
    applyImagePaletteWithCapability(analysis, liquidCap, 6, 'dark-studio', 0).colors.length,
    2
  );
  assert.equal(
    applyImagePaletteWithCapability(analysis, meshCap, 8, 'dark-studio', 0).colors.length,
    8
  );
});

test('empty or fully transparent images gracefully fall back without crashing', () => {
  const empty = extractPaletteFromPixels(new Uint8ClampedArray(0), 0, 0, { count: 4 });
  assert.equal(empty.colors.length, 4);
  assert.ok(/^#[0-9a-f]{6}$/i.test(empty.colorBack));

  const transparent = makeBlockImage([{ r: 255, g: 0, b: 0, a: 0, pixels: 256 }]);
  const transRes = extractPaletteFromPixels(transparent.rgba, transparent.width, transparent.height, {
    count: 3,
  });
  assert.equal(transRes.colors.length, 3);
  assert.ok(transRes.colors.every((c) => /^#[0-9a-f]{6}$/i.test(c)));
});

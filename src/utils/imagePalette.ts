import type { ColorCapability } from '../data/presets';

export type ImagePaletteMode = 'dark-studio' | 'faithful';

export interface ExtractPaletteOptions {
  count?: number;
  mode?: ImagePaletteMode;
  variantIndex?: number;
  maxCandidates?: number;
}

export interface ImagePaletteAnalysis {
  candidates: string[];
  darkestHex: string;
  opaquePixelRatio: number;
}

export interface ExtractedImagePalette {
  colorBack: string;
  colors: string[];
  candidates: string[];
  darkestHex: string;
  mode: ImagePaletteMode;
  variantIndex: number;
}

interface WeightedBin {
  r: number;
  g: number;
  b: number;
  count: number;
  weight: number;
  h: number;
  s: number;
  l: number;
}

const FALLBACK_COLORS = [
  '#0D2754',
  '#2563EB',
  '#38BDF8',
  '#6366F1',
  '#818CF8',
  '#0EA5E9',
  '#1D4ED8',
  '#22D3EE',
  '#4F46E5',
  '#93C5FD',
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length < 6) return [9, 14, 24];
  const n = parseInt(clean.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [(h / 6) * 360, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 1);
  const light = clamp(l, 0, 1);
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

/** Perceptual weighted squared RGB distance (fast redmean approximation). */
function perceptualDistSq(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number
): number {
  const rMean = (r1 + r2) * 0.5;
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return (2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db;
}

/**
 * Pure deterministic local pixel-clustering analyzer (testable directly in Node).
 * Quantizes RGBA pixels, runs deterministic weighted K-Means++ clustering, and
 * returns up to 10 ordered distinct key candidate colors plus the darkest base color.
 */
export function analyzeImagePixels(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  maxCandidates = 10
): ImagePaletteAnalysis {
  const totalPixels = Math.max(0, Math.min(Math.floor(rgba.length / 4), width * height));
  const targetCandidates = clamp(Math.round(maxCandidates), 2, 10);

  if (totalPixels === 0) {
    return {
      candidates: FALLBACK_COLORS.slice(0, targetCandidates),
      darkestHex: '#090e18',
      opaquePixelRatio: 0,
    };
  }

  // 5-bit per channel quantization (32x32x32 buckets)
  const buckets = new Map<number, { r: number; g: number; b: number; count: number }>();
  let opaqueCount = 0;

  for (let i = 0; i < totalPixels; i++) {
    const off = i * 4;
    const a = rgba[off + 3] ?? 255;
    if (a < 128) continue;
    opaqueCount++;

    const r = rgba[off] ?? 0;
    const g = rgba[off + 1] ?? 0;
    const b = rgba[off + 2] ?? 0;
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const existing = buckets.get(key);
    if (existing) {
      existing.r += r;
      existing.g += g;
      existing.b += b;
      existing.count++;
    } else {
      buckets.set(key, { r, g, b, count: 1 });
    }
  }

  if (opaqueCount === 0 || buckets.size === 0) {
    return {
      candidates: FALLBACK_COLORS.slice(0, targetCandidates),
      darkestHex: '#090e18',
      opaquePixelRatio: 0,
    };
  }

  const bins: WeightedBin[] = [];
  for (const entry of buckets.values()) {
    const r = entry.r / entry.count;
    const g = entry.g / entry.count;
    const b = entry.b / entry.count;
    const [h, s, l] = rgbToHsl(r, g, b);
    // Area coverage + moderate saturation preference (avoids dull grey domination while keeping large tones)
    const chromaBoost = 0.55 + 1.35 * s;
    const midLightBoost = 0.75 + 0.35 * (1 - Math.abs(l - 0.5) * 2);
    const weight = Math.pow(entry.count, 0.72) * chromaBoost * midLightBoost;
    bins.push({ r, g, b, count: entry.count, weight, h, s, l });
  }

  // Sort deterministically so ties always resolve identically
  bins.sort((a, b) => b.weight - a.weight || b.count - a.count || a.r - b.r || a.g - b.g || a.b - b.b);

  // Find darkest meaningful color from image (ignore tiny <0.3% outlier noise if larger bins exist)
  const minDarkCount = Math.max(1, Math.floor(opaqueCount * 0.003));
  const darkPool = bins.filter((b) => b.count >= minDarkCount);
  const darkSearch = darkPool.length > 0 ? darkPool : bins;
  let darkestBin = darkSearch[0];
  for (const bin of darkSearch) {
    if (bin.l < darkestBin.l - 0.002 || (Math.abs(bin.l - darkestBin.l) <= 0.002 && bin.count > darkestBin.count)) {
      darkestBin = bin;
    }
  }
  const darkestHex = rgbToHex(darkestBin.r, darkestBin.g, darkestBin.b);

  // Deterministic weighted K-Means++ initialization
  const k = Math.min(targetCandidates, bins.length);
  const centroids: Array<{ r: number; g: number; b: number }> = [
    { r: bins[0].r, g: bins[0].g, b: bins[0].b },
  ];

  while (centroids.length < k) {
    let bestBin = bins[0];
    let bestScore = -1;
    for (const bin of bins) {
      let minDist = Infinity;
      for (const c of centroids) {
        const d = perceptualDistSq(bin.r, bin.g, bin.b, c.r, c.g, c.b);
        if (d < minDist) minDist = d;
      }
      const score = minDist * Math.pow(bin.weight, 0.35);
      if (score > bestScore) {
        bestScore = score;
        bestBin = bin;
      }
    }
    if (bestScore <= 1) break;
    centroids.push({ r: bestBin.r, g: bestBin.g, b: bestBin.b });
  }

  // Weighted K-Means refinement (8 iterations)
  const assignments = new Int32Array(bins.length);
  for (let iter = 0; iter < 8; iter++) {
    let changed = false;
    for (let i = 0; i < bins.length; i++) {
      const bin = bins[i];
      let nearest = 0;
      let nearestDist = Infinity;
      for (let c = 0; c < centroids.length; c++) {
        const d = perceptualDistSq(bin.r, bin.g, bin.b, centroids[c].r, centroids[c].g, centroids[c].b);
        if (d < nearestDist) {
          nearestDist = d;
          nearest = c;
        }
      }
      if (assignments[i] !== nearest) {
        assignments[i] = nearest;
        changed = true;
      }
    }

    const sumR = new Float64Array(centroids.length);
    const sumG = new Float64Array(centroids.length);
    const sumB = new Float64Array(centroids.length);
    const sumW = new Float64Array(centroids.length);

    for (let i = 0; i < bins.length; i++) {
      const c = assignments[i];
      const w = bins[i].count;
      sumR[c] += bins[i].r * w;
      sumG[c] += bins[i].g * w;
      sumB[c] += bins[i].b * w;
      sumW[c] += w;
    }

    for (let c = 0; c < centroids.length; c++) {
      if (sumW[c] > 0) {
        centroids[c] = {
          r: sumR[c] / sumW[c],
          g: sumG[c] / sumW[c],
          b: sumB[c] / sumW[c],
        };
      }
    }

    if (!changed) break;
  }

  // Score finalized clusters by combined area & vividness
  const clusters: Array<{ r: number; g: number; b: number; count: number; score: number }> = [];
  for (let c = 0; c < centroids.length; c++) {
    let count = 0;
    for (let i = 0; i < bins.length; i++) {
      if (assignments[i] === c) count += bins[i].count;
    }
    if (count === 0) continue;
    const { r, g, b } = centroids[c];
    const [, s, l] = rgbToHsl(r, g, b);
    const score = Math.pow(count, 0.72) * (0.55 + 1.25 * s) * (0.75 + 0.3 * (1 - Math.abs(l - 0.5) * 2));
    clusters.push({ r, g, b, count, score });
  }

  clusters.sort((a, b) => b.score - a.score || b.count - a.count);

  // Deduplicate overly close colors so extracted swatches stay visually distinct
  const MIN_DIST_SQ = 26 * 26 * 3;
  const distinct: Array<{ r: number; g: number; b: number }> = [];
  for (const cl of clusters) {
    const tooClose = distinct.some(
      (d) => perceptualDistSq(cl.r, cl.g, cl.b, d.r, d.g, d.b) < MIN_DIST_SQ
    );
    if (!tooClose) {
      distinct.push({ r: cl.r, g: cl.g, b: cl.b });
    }
    if (distinct.length >= targetCandidates) break;
  }

  const candidates = distinct.map((d) => rgbToHex(d.r, d.g, d.b));

  return {
    candidates,
    darkestHex,
    opaquePixelRatio: opaqueCount / totalPixels,
  };
}

function adaptColorForDarkStudio(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  const [h, s, l] = rgbToHsl(r, g, b);
  // Gently prevent harsh pure-white washout while keeping image identity vivid
  const nextL = clamp(l > 0.78 ? 0.72 : l < 0.14 ? 0.18 : l, 0.14, 0.74);
  const nextS = s > 0.08 ? clamp(s * 1.06, 0.24, 0.9) : s;
  return hslToHex(h, nextS, nextL);
}

function buildDarkStudioBack(darkestHex: string, primaryHex: string): string {
  const [dr, dg, db] = hexToRgb(darkestHex);
  const [dh, ds, dl] = rgbToHsl(dr, dg, db);
  const [pr, pg, pb] = hexToRgb(primaryHex);
  const [ph, ps] = rgbToHsl(pr, pg, pb);
  const useHue = ds > 0.12 ? dh : ps > 0.12 ? ph : 218;
  const sat = ds > 0.08 || ps > 0.08 ? clamp(Math.max(ds, ps * 0.65), 0.22, 0.5) : 0.16;
  const light = clamp(dl * 0.25, 0.045, 0.085);
  return hslToHex(useHue, sat, light);
}

/**
 * Ensures we always produce exact `count` (2..10) distinct colors even for monochrome/solid images.
 */
function ensureExactCount(baseColors: string[], count: number, mode: ImagePaletteMode): string[] {
  const out = baseColors.slice(0, count);
  if (out.length === 0) {
    return FALLBACK_COLORS.slice(0, count);
  }
  const anchor = out[0];
  const [baseH, baseS, baseL] = rgbToHsl(...hexToRgb(anchor));
  let step = 1;
  while (out.length < count) {
    const hueShift = step % 2 === 1 ? step * 24 : -step * 22;
    const lightShift =
      mode === 'dark-studio'
        ? step % 2 === 1
          ? -0.16
          : 0.14
        : step % 2 === 1
          ? -0.2
          : 0.18;
    const nextL = clamp(baseL + lightShift * Math.min(1.5, 0.7 + step * 0.25), 0.1, 0.85);
    const nextS = baseS > 0.08 ? clamp(baseS + (step % 2 === 0 ? -0.08 : 0.08), 0.18, 0.9) : baseS;
    const candidate = hslToHex(baseH + hueShift, nextS, nextL);
    out.push(candidate);
    step++;
  }
  return out;
}

/**
 * Selects the final `{ colorBack, colors }` from a pre-computed `ImagePaletteAnalysis`
 * respecting `count` (2..10), `mode` ('dark-studio' | 'faithful'), and `variantIndex`.
 */
export function selectPaletteFromAnalysis(
  analysis: ImagePaletteAnalysis,
  options: ExtractPaletteOptions = {}
): ExtractedImagePalette {
  const count = clamp(Math.round(options.count ?? 4), 2, 10);
  const mode: ImagePaletteMode = options.mode === 'faithful' ? 'faithful' : 'dark-studio';
  const variantIndex = Math.max(0, Math.floor(options.variantIndex ?? 0));

  const rawCandidates = analysis.candidates.length > 0 ? analysis.candidates : FALLBACK_COLORS.slice(0, 6);
  const shapedPool =
    mode === 'dark-studio'
      ? rawCandidates.map(adaptColorForDarkStudio)
      : rawCandidates.slice();

  // Build deterministic variant rotation/permutation from the same reference image's key colors
  const pool = ensureExactCount(shapedPool, Math.max(count, shapedPool.length), mode);
  const n = pool.length;
  const shift = variantIndex % n;
  const rotated = pool.map((_, idx) => pool[(idx + shift) % n]);

  // Every second cycle reverses accent order for extra variety when clicking "换个搭配"
  const ordered =
    Math.floor(variantIndex / n) % 2 === 1 ? rotated.slice().reverse() : rotated;

  const colors = ordered.slice(0, count);
  const colorBack =
    mode === 'dark-studio'
      ? buildDarkStudioBack(analysis.darkestHex, colors[0])
      : analysis.darkestHex;

  // For dark-studio, sort slightly darker anchor first when count >= 3 so gradients stay grounded
  if (mode === 'dark-studio' && variantIndex === 0 && colors.length >= 3) {
    colors.sort((a, b) => {
      const la = rgbToHsl(...hexToRgb(a))[2];
      const lb = rgbToHsl(...hexToRgb(b))[2];
      return la - lb;
    });
  }

  return {
    colorBack,
    colors,
    candidates: shapedPool.slice(0, 10),
    darkestHex: analysis.darkestHex,
    mode,
    variantIndex,
  };
}

/**
 * One-step pure pixel-to-palette helper (used by unit tests & browser pipeline).
 */
export function extractPaletteFromPixels(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  options: ExtractPaletteOptions = {}
): ExtractedImagePalette {
  const analysis = analyzeImagePixels(rgba, width, height, options.maxCandidates ?? 10);
  return selectPaletteFromAnalysis(analysis, options);
}

/**
 * Helper to respect a shader's real colorCapability when applying an image palette.
 */
export function applyImagePaletteWithCapability(
  analysis: ImagePaletteAnalysis,
  capability: ColorCapability,
  desiredCount: number,
  mode: ImagePaletteMode,
  variantIndex: number
): ExtractedImagePalette {
  const count = clamp(Math.round(desiredCount), capability.min, capability.max);
  return selectPaletteFromAnalysis(analysis, { count, mode, variantIndex });
}

const SAMPLE_MAX_DIM = 96;

/**
 * Browser-only local image decoder: scales image onto a 96×96 offscreen canvas
 * without touching any network, extracts RGBA pixels, and returns cached analysis + object URL.
 */
export async function analyzeImageFile(
  file: Blob
): Promise<{ analysis: ImagePaletteAnalysis; previewUrl: string }> {
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error('请选择图片文件（PNG / JPG / WebP / GIF 等）');
  }

  const previewUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('图片解码失败，文件可能已损坏或格式不受支持'));
      el.src = previewUrl;
    });

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) {
      throw new Error('无法读取图片尺寸');
    }

    const scale = Math.min(1, SAMPLE_MAX_DIM / Math.max(natW, natH));
    const w = Math.max(1, Math.round(natW * scale));
    const h = Math.max(1, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('无法初始化本地取色画布');
    }

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);
    const analysis = analyzeImagePixels(data, w, h, 10);
    canvas.width = canvas.height = 1;

    return { analysis, previewUrl };
  } catch (err) {
    URL.revokeObjectURL(previewUrl);
    throw err;
  }
}

import { ALL_PRESETS, PRESET_BY_ID } from '../data/presets';
import { drawCenterCover, pixelStats, sampleCanvas } from '../utils/exporter';
import { createExportSource } from '../utils/render-source';
import { getDefaultTuningState } from '../utils/storage';

export interface ThumbnailCaptureResult {
  id: string;
  width: number;
  height: number;
  mean: number;
  std: number;
  litRatio: number;
  mimeType: string;
  dataUrl: string;
}

declare global {
  interface Window {
    __THUMBNAIL_CAPTURE__?: {
      ready: boolean;
      listPresets: () => Array<{ id: string; engine: string; codeName: string; label: string }>;
      renderPreset: (
        presetId: string,
        width?: number,
        height?: number
      ) => Promise<ThumbnailCaptureResult>;
    };
  }
}

function showcaseCandidates(engine: string): Array<{ seconds: number; phase: number }> {
  if (engine === 'lumen') {
    return [
      { seconds: 12, phase: 0.34 },
      { seconds: 12, phase: 0.58 },
    ];
  }
  if (engine === 'cosmos') {
    return [
      { seconds: 12, phase: 0.28 },
      { seconds: 12, phase: 0.62 },
    ];
  }
  if (engine === 'gradient') {
    return [
      { seconds: 24.0, phase: 0.25 },
      { seconds: 31.5, phase: 0.5 },
    ];
  }
  // Paper Shaders: developed rich fluid / smoke / metal / ray showcase moments
  return [
    { seconds: 18.5, phase: 0.25 },
    { seconds: 28.0, phase: 0.5 },
    { seconds: 9.5, phase: 0.15 },
  ];
}

async function renderStaticPresetThumbnail(
  imageSrc: string,
  presetId: string,
  width: number,
  height: number
): Promise<ThumbnailCaptureResult> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(`Failed to load static wallpaper: ${imageSrc}`));
    el.src = imageSrc;
  });

  const output = document.createElement('canvas');
  output.width = width;
  output.height = height;
  const ctx = output.getContext('2d', { alpha: false })!;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const srcW = img.naturalWidth || width;
  const srcH = img.naturalHeight || height;
  const scale = Math.max(width / srcW, height / srcH);
  const sw = width / scale;
  const sh = height / scale;
  ctx.drawImage(img, (srcW - sw) / 2, (srcH - sh) / 2, sw, sh, 0, 0, width, height);

  const stats = pixelStats(sampleCanvas(output));
  let dataUrl = output.toDataURL('image/webp', 0.86);
  let mimeType = 'image/webp';
  if (!dataUrl.startsWith('data:image/webp')) {
    dataUrl = output.toDataURL('image/jpeg', 0.9);
    mimeType = 'image/jpeg';
  }
  output.width = output.height = 1;

  return {
    id: presetId,
    width,
    height,
    mean: Number(stats.mean.toFixed(2)),
    std: Number(stats.std.toFixed(2)),
    litRatio: Number(stats.lit.toFixed(3)),
    mimeType,
    dataUrl,
  };
}

async function renderPreset(
  presetId: string,
  width = 512,
  height = 288
): Promise<ThumbnailCaptureResult> {
  const preset = PRESET_BY_ID[presetId];
  if (!preset) throw new Error(`Unknown preset: ${presetId}`);
  if (preset.engine === 'static') {
    return renderStaticPresetThumbnail(preset.imageSrc, preset.id, width, height);
  }

  const def = getDefaultTuningState(preset);
  const source = await createExportSource(
    {
      preset,
      colors: def.colors,
      colorBack: def.colorBack,
      hasColorOverride: false,
      speed: def.speed,
      customParams: def.params,
    },
    width,
    height
  );

  const output = document.createElement('canvas');
  output.width = width;
  output.height = height;
  const ctx = output.getContext('2d', { alpha: false })!;

  try {
    const candidates = showcaseCandidates(preset.engine);
    let bestStats = { mean: 0, std: 0, opaque: 0, lit: 0 };
    let bestDataUrl = '';
    let bestMime = 'image/webp';

    for (const sample of candidates) {
      source.renderAt(sample.seconds, sample.phase);
      ctx.fillStyle = '#090e18';
      ctx.fillRect(0, 0, width, height);
      drawCenterCover(ctx, source.canvas, width, height);

      const stats = pixelStats(sampleCanvas(output));
      // Prefer the moment with richest visual contrast/brightness
      const score = stats.std + Math.min(stats.mean, 40) * 0.25;
      const bestScore = bestStats.std + Math.min(bestStats.mean, 40) * 0.25;

      if (!bestDataUrl || score > bestScore) {
        bestStats = stats;
        let dataUrl = output.toDataURL('image/webp', 0.82);
        let mimeType = 'image/webp';
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = output.toDataURL('image/jpeg', 0.86);
          mimeType = 'image/jpeg';
        }
        bestDataUrl = dataUrl;
        bestMime = mimeType;
      }

      // First showcase moment is already vivid — skip extra probe frames for speed
      if (bestStats.mean >= 6 && bestStats.std >= 12 && bestStats.lit >= 0.15) {
        break;
      }
    }

    return {
      id: preset.id,
      width,
      height,
      mean: Number(bestStats.mean.toFixed(2)),
      std: Number(bestStats.std.toFixed(2)),
      litRatio: Number(bestStats.lit.toFixed(3)),
      mimeType: bestMime,
      dataUrl: bestDataUrl,
    };
  } finally {
    output.width = output.height = 1;
    source.dispose();
  }
}

document.body.innerHTML =
  '<div style="background:#090e18;color:#94a3b8;font:13px monospace;padding:16px">Thumbnail capture runner ready</div>';

window.__THUMBNAIL_CAPTURE__ = {
  ready: true,
  listPresets: () =>
    ALL_PRESETS.map((p) => ({
      id: p.id,
      engine: p.engine,
      codeName: p.codeName,
      label: p.label,
    })),
  renderPreset,
};

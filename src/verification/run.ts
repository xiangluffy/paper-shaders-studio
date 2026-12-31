import { ALL_PRESETS, ENGINE_META, type LumenPreset } from '../data/presets';
import { createExportSource } from '../utils/render-source';
import {
  capturePngFrame,
  startLoopVideoRecording,
  sampleCanvas,
  pixelStats,
  pixelDifference,
  type ExportResolution,
} from '../utils/exporter';
import { getDefaultTuningState } from '../utils/storage';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function save(name: string, body: Blob | string) {
  const response = await fetch(`/__evidence__/${name}`, { method: 'POST', body });
  if (!response.ok) throw new Error(`证据写入失败 ${response.status}`);
}
const report: {
  status: string;
  current?: string;
  rows: unknown[];
  errors: string[];
  ua: string;
  hidden: boolean;
  counts: unknown;
} = {
  status: 'running',
  rows: [],
  errors: [],
  ua: navigator.userAgent,
  hidden: document.hidden,
  counts: ENGINE_META,
};
Object.assign(window, { verification: report });
const originalError = console.error;
console.error = (...args: unknown[]) => {
  report.errors.push(args.map(String).join(' '));
  originalError(...args);
};
window.addEventListener('error', (e) => report.errors.push(e.message));
window.addEventListener('unhandledrejection', (e) => report.errors.push(String(e.reason)));
const title = document.createElement('div');
title.style.cssText =
  'position:fixed;z-index:9999;inset:8px auto auto 8px;padding:12px;background:#090e18;color:white;font:14px monospace';
document.body.append(title);
const update = (s: string) => {
  report.current = s;
  title.textContent = s;
};
const mode = new URLSearchParams(location.search).get('verify') || 'matrix';

async function matrix() {
  const sheet = document.createElement('canvas');
  sheet.width = 1600;
  sheet.height = Math.ceil(ALL_PRESETS.length / 8) * 142;
  const ctx = sheet.getContext('2d')!;
  ctx.fillStyle = '#090e18';
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  const from = Number(new URLSearchParams(location.search).get('from') || 0);
  const to = Number(new URLSearchParams(location.search).get('to') || ALL_PRESETS.length);
  for (let i = from; i < to; i++) {
    const preset = ALL_PRESETS[i];
    update(`${i + 1}/${ALL_PRESETS.length} ${preset.id}`);
    const def = getDefaultTuningState(preset);
    const config = {
      preset,
      colors: def.colors,
      colorBack: def.colorBack,
      hasColorOverride: false,
      speed: Math.max(def.speed, 0.3),
      customParams: def.params,
    };
    let source;
    try {
      source = await createExportSource(config, 640, 360, true);
      await delay(300);
      const before = sampleCanvas(source.canvas);
      await delay(550);
      const after = sampleCanvas(source.canvas);
      const stats = pixelStats(after);
      const movement = pixelDifference(before, after);
      const gl = source.canvas.getContext('webgl2') || source.canvas.getContext('webgl');
      const row = {
        index: i + 1,
        id: preset.id,
        engine: preset.engine,
        material:
          preset.engine === 'paper'
            ? preset.component
            : preset.engine === 'gradient'
              ? preset.gradientType
              : preset.engine === 'lumen'
                ? preset.lumenKey
                : preset.engine === 'cosmos'
                  ? preset.cosmosMode
                  : 'static',
        width: source.canvas.width,
        height: source.canvas.height,
        ...stats,
        movement,
        glError: gl?.getError(),
        contextLost: gl?.isContextLost(),
        nonBlack: stats.mean > 0.1 && stats.std > 0.1 && stats.lit > 0.001,
        animated: movement > 0.01,
      };
      report.rows.push(row);
      const x = (i % 8) * 200;
      const y = Math.floor(i / 8) * 142;
      ctx.drawImage(source.canvas, x, y, 200, 112);
      ctx.fillStyle = row.nonBlack ? '#d9e7ff' : '#ff6666';
      ctx.font = '10px monospace';
      ctx.fillText(`${i + 1} ${row.material}`, x + 4, y + 124);
      ctx.fillText(`mean ${stats.mean.toFixed(1)} Δ ${movement.toFixed(2)}`, x + 4, y + 138);
    } catch (error) {
      report.rows.push({ index: i + 1, id: preset.id, error: String(error), nonBlack: false });
    } finally {
      source?.dispose();
    }
    await save(`matrix-progress-${from}.json`, JSON.stringify(report, null, 2));
  }
  await save(
    `matrix-${from}-${to}.png`,
    await new Promise<Blob>((resolve) => sheet.toBlob((b) => resolve(b!), 'image/png'))
  );
}

async function exports() {
  const targets: Array<{ index: number; resolution: ExportResolution; speed: number }> = [
    { index: 0, resolution: '1080p', speed: 1.5 }, // Paper MeshGradient (8.0s cycle)
    { index: 96, resolution: '1080p', speed: 1.5 }, // LUMEN Chrome (5.0s cycle)
    { index: 114, resolution: '1080p', speed: 1.5 }, // ShaderGradient waterPlane (8.0s cycle)
  ];
  for (const target of targets) {
    const preset = ALL_PRESETS[target.index];
    const def = getDefaultTuningState(preset);
    const acquireSource = (w: number, h: number) =>
      createExportSource(
        {
          preset,
          colors: def.colors,
          colorBack: def.colorBack,
          hasColorOverride: false,
          speed: target.speed,
          customParams: def.params,
        },
        w,
        h
      );
    update(`video ${preset.id} ${target.resolution} speed=${target.speed}x`);
    try {
      const result = await startLoopVideoRecording({
        acquireSource,
        engine: preset.engine,
        paperComponent: preset.engine === 'paper' ? preset.component : undefined,
        lumenBaseLoop:
          preset.engine === 'lumen' ? Number((preset as LumenPreset).lumenParams.loop ?? 7.5) : undefined,
        presetSlug: preset.id,
        resolution: target.resolution,
        download: false,
        speed: target.speed,
        defaultSpeed: preset.defaultSpeed,
        onProgress: (p) =>
          update(`${preset.id} ${p.phase} ${p.renderedFrames}/${p.totalFrames} ${p.mimeType}`),
      }).promise;
      await save(result.filename, result.blob);
      const { blob: _blob, ...meta } = result;
      report.rows.push({ kind: 'video', ...meta });
    } catch (error) {
      report.rows.push({ kind: 'video', ...target, error: String(error) });
    }
    update(`PNG ${preset.id}`);
    try {
      const result = await capturePngFrame({
        acquireSource,
        engine: preset.engine,
        presetSlug: preset.id,
        resolution: '4k',
        speed: target.speed,
        download: false,
      });
      await save(result.filename, result.blob);
      const { blob: _blob, ...meta } = result;
      report.rows.push({ kind: 'png', ...meta });
    } catch (error) {
      report.rows.push({ kind: 'png', index: target.index, error: String(error) });
    }
    await save('export-progress.json', JSON.stringify(report, null, 2));
  }
}

(async () => {
  try {
    if (mode === 'exports') await exports();
    else await matrix();
    report.status = 'done';
  } catch (error) {
    report.status = 'failed';
    report.errors.push(String(error));
  }
  update(`${report.status}: ${report.rows.length} results`);
  await save(`${mode}-final.json`, JSON.stringify(report, null, 2));
})();

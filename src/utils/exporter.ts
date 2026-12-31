import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import {
  ROTATIONAL_PAPER_COMPONENTS,
  type EngineId,
  type PaperComponentName,
} from '../data/presets';
import type { RenderSource } from './render-source';

export type ExportResolution = '1080p' | '4k';

export type LoopStrategy =
  | 'lumen-native'
  | 'shader-native-loop'
  | 'rotation-cycle'
  | 'dual-phase-crossfade';

export const EXPORT_FPS = 60;
export const CROSSFADE_BLEND_RATIO = 0.25;

/** FocusLab Helper Protocol 1.0 hard upload ceiling (250 MB). */
export const HELPER_MAX_VIDEO_BYTES = 250 * 1024 * 1024;
/**
 * Target ceiling (~91% of 250 MB) leaving ~9% safety headroom for H.264 VBR
 * rate-control overshoot and MP4 moov/container overhead on long loop cycles.
 */
export const SAFE_MAX_VIDEO_BYTES = 228 * 1024 * 1024;
export const MIN_SAFE_VIDEO_BITRATE = 8_000_000;

export const RESOLUTION_SPECS = {
  '1080p': {
    width: 1920,
    height: 1080,
    bitrate: 28_000_000,
    fps: EXPORT_FPS,
    label: '1080p',
    dimensionsText: '1920×1080',
  },
  '4k': {
    width: 3840,
    height: 2160,
    bitrate: 68_000_000,
    fps: EXPORT_FPS,
    label: '4K',
    dimensionsText: '3840×2160',
  },
} as const;

/**
 * Computes the effective target video bitrate, clamped so that even maximum
 * 45s slow-speed loops remain strictly within the 250 MB helper protocol limit:
 *   effectiveBitrate = min(targetBitrate, floor(SAFE_MAX_VIDEO_BYTES * 8 / cycleSec))
 */
export function computeSafeVideoBitrate(
  resolution: ExportResolution,
  cycleSec: number
): number {
  const targetBitrate = RESOLUTION_SPECS[resolution].bitrate;
  const safeDuration = Math.max(1, Number.isFinite(cycleSec) ? cycleSec : 12);
  const safeMaxBitrate = Math.floor((SAFE_MAX_VIDEO_BYTES * 8) / safeDuration);
  return Math.max(MIN_SAFE_VIDEO_BITRATE, Math.min(targetBitrate, safeMaxBitrate));
}

/**
 * Recommends 4K when the target physical display width exceeds 1920px (or when
 * unconnected, window.screen.width * window.devicePixelRatio > 1920).
 */
export function resolveRecommendedResolution(opts: {
  displays?: ReadonlyArray<{ id: string; width: number; isMain?: boolean }>;
  displayTarget?: string;
  screenWidth?: number;
  devicePixelRatio?: number;
} = {}): ExportResolution {
  const displays = opts.displays ?? [];
  if (displays.length > 0) {
    const target = opts.displayTarget ?? 'all';
    let matched = displays;
    if (target === 'main') {
      const main = displays.find((d) => d.isMain) ?? displays[0];
      matched = main ? [main] : displays;
    } else if (target !== 'all') {
      const specific = displays.find((d) => d.id === target);
      matched = specific ? [specific] : displays;
    }
    const maxWidth = matched.reduce((acc, d) => Math.max(acc, Number(d.width) || 0), 0);
    return maxWidth > 1920 ? '4k' : '1080p';
  }

  const screenW =
    opts.screenWidth ??
    (typeof window !== 'undefined' && window.screen ? window.screen.width : 0);
  const dpr =
    opts.devicePixelRatio ??
    (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
  const physicalWidth = screenW * dpr;
  if (physicalWidth > 0) {
    return physicalWidth > 1920 ? '4k' : '1080p';
  }
  return '4k';
}

export interface ExportProgress {
  ratio: number;
  elapsedSec: number;
  totalSec: number;
  renderedFrames: number;
  totalFrames: number;
  mimeType: string;
  phase?: 'preparing' | 'rendering' | 'encoding';
}

export interface VideoRecordResult {
  filename: string;
  mimeType: string;
  bytes: number;
  width: number;
  height: number;
  durationSec: number;
  blob: Blob;
  frames: number;
  seam: number;
  strategy: LoopStrategy;
  encoderPath: 'webcodecs-mp4' | 'ffmpeg-fallback-mp4';
}

export interface VideoRecorderController {
  promise: Promise<VideoRecordResult>;
  cancel: () => void;
}

export interface LoopCycleInfo {
  cycleSec: number;
  effectiveSpeed: number;
  wasPausedFallback: boolean;
  strategy: LoopStrategy;
  totalFrames: number;
  fps: number;
}

export function resolveLoopStrategy(
  engine: EngineId,
  paperComponent?: PaperComponentName
): LoopStrategy {
  if (engine === 'lumen') return 'lumen-native';
  if (engine === 'cosmos') return 'shader-native-loop';
  if (engine === 'paper' && paperComponent && ROTATIONAL_PAPER_COMPONENTS.has(paperComponent)) {
    return 'rotation-cycle';
  }
  return 'dual-phase-crossfade';
}

/**
 * Computes the unique natural full-loop cycle duration strictly from current speed.
 * - LUMEN: clamp(lumenBaseLoop / effectiveSpeed, 3, 45)
 * - Paper & ShaderGradient: clamp(12 / effectiveSpeed, 4, 45)
 */
export function computeLoopCycleDuration(opts: {
  engine: EngineId;
  speed: number;
  defaultSpeed?: number;
  isPlaying?: boolean;
  lumenBaseLoop?: number;
  paperComponent?: PaperComponentName;
  fps?: number;
  customDurationSec?: number | null;
}): LoopCycleInfo {
  const fps = opts.fps ?? EXPORT_FPS;
  const speedInvalid = !Number.isFinite(opts.speed) || opts.speed <= 0.05;
  const wasPausedFallback = speedInvalid || opts.isPlaying === false;
  const fallbackSpeed = Math.max(0.1, opts.defaultSpeed ?? 0.8);
  const effectiveSpeed = Number(
    (speedInvalid ? fallbackSpeed : Math.max(0.1, Math.min(2.0, opts.speed))).toFixed(2)
  );

  let rawSec: number;
  let clampedSec: number;
  if (opts.engine === 'lumen') {
    const baseLoop = Math.max(2, opts.lumenBaseLoop ?? 7.5);
    rawSec = baseLoop / effectiveSpeed;
    clampedSec = Math.max(3, Math.min(45, rawSec));
  } else {
    rawSec = 12 / effectiveSpeed;
    clampedSec = Math.max(4, Math.min(45, rawSec));
  }

  const custom = opts.customDurationSec;
  const cycleSec = Number((typeof custom === 'number' && Number.isFinite(custom) ? Math.max(3, Math.min(60, custom)) : clampedSec).toFixed(1));
  const totalFrames = Math.max(30, Math.round(cycleSec * fps));
  const strategy = resolveLoopStrategy(opts.engine, opts.paperComponent);

  return {
    cycleSec,
    effectiveSpeed,
    wasPausedFallback,
    strategy,
    totalFrames,
    fps,
  };
}

export interface UnidirectionalSample {
  phase: number;
  primaryTime: number;
  secondaryTime: number | null;
  alpha: number; // 0 = 100% primary, 1 = 100% secondary
}

export function smoothstep01(u: number): number {
  const x = Math.max(0, Math.min(1, u));
  return x * x * (3 - 2 * x);
}

/**
 * Pure unidirectional loop sampler (NO reversal / ping-pong).
 * For dual-phase crossfade:
 * - t0 >= 24 and t0 > travel so (t0 + (p - 1) * travel) > 0 everywhere.
 * - p in [0, 1 - blendRatio): renders t0 + p * travel with alpha = 0.
 * - p in [1 - blendRatio, 1]: crossfades t0 + p * travel -> t0 + (p - 1) * travel with smoothstep(u).
 * - At p = 0: primaryTime = t0, alpha = 0.
 * - At p = 1: alpha = 1, secondaryTime = t0 -> mathematically closes onto p = 0!
 */
export function computeUnidirectionalSample(opts: {
  phase: number;
  cycleSec: number;
  effectiveSpeed: number;
  strategy: LoopStrategy;
  blendRatio?: number;
}): UnidirectionalSample {
  const phase = Math.max(0, Math.min(1, opts.phase));

  if (
    opts.strategy === 'lumen-native' ||
    opts.strategy === 'shader-native-loop' ||
    opts.strategy === 'rotation-cycle'
  ) {
    return {
      phase,
      primaryTime: phase * opts.cycleSec,
      secondaryTime: null,
      alpha: 0,
    };
  }

  const blendRatio = opts.blendRatio ?? CROSSFADE_BLEND_RATIO;
  const travel = Math.max(0.5, opts.cycleSec * Math.max(0.1, opts.effectiveSpeed));
  const t0 = Math.max(24, travel + 4);
  const primaryTime = t0 + phase * travel;
  const blendStart = 1 - blendRatio;

  if (phase < blendStart) {
    return { phase, primaryTime, secondaryTime: null, alpha: 0 };
  }

  const u = (phase - blendStart) / blendRatio;
  const alpha = smoothstep01(u);
  const secondaryTime = t0 + (phase - 1) * travel;
  return { phase, primaryTime, secondaryTime, alpha };
}

export async function detectContainer(blob: Blob): Promise<'mp4' | 'webm'> {
  const h = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  if (String.fromCharCode(...h.slice(4, 8)) === 'ftyp') return 'mp4';
  if (h[0] === 0x1a && h[1] === 0x45 && h[2] === 0xdf && h[3] === 0xa3) return 'webm';
  throw new Error('编码器未产生有效 MP4 容器');
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 5000);
}

function slug(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'wallpaper';
}

export function drawCenterCover(
  ctx: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  w: number,
  h: number
): boolean {
  if (!source.width || !source.height) return false;
  const scale = Math.max(w / source.width, h / source.height);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(source, (source.width - sw) / 2, (source.height - sh) / 2, sw, sh, 0, 0, w, h);
  return true;
}

export function sampleCanvas(source: HTMLCanvasElement): Uint8ClampedArray {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 36;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, 64, 36);
  return ctx.getImageData(0, 0, 64, 36).data;
}

export function pixelStats(pixels: ArrayLike<number>) {
  let sum = 0;
  let sq = 0;
  let opaque = 0;
  let lit = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const v = (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3;
    sum += v;
    sq += v * v;
    opaque += Number(pixels[i + 3] > 250);
    lit += Number(v > 4);
  }
  const n = pixels.length / 4;
  return {
    mean: sum / n,
    std: Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2)),
    opaque: opaque / n,
    lit: lit / n,
  };
}

export function pixelDifference(a: ArrayLike<number>, b: ArrayLike<number>) {
  let difference = 0;
  for (let i = 0; i < a.length; i++) {
    if (i % 4 !== 3) difference += Math.abs(a[i] - b[i]);
  }
  return difference / (a.length * 0.75);
}

function assertFrame(canvas: HTMLCanvasElement) {
  const stats = pixelStats(sampleCanvas(canvas));
  if (stats.mean < 0.1 || stats.opaque < 0.99 || stats.lit < 0.001) {
    throw new Error('GPU 尚未生成有效画面，请稍后重试；若持续失败请切换预设。');
  }
}

interface ExportOptions {
  customDurationSec?: number | null;
  acquireSource: (width: number, height: number) => Promise<RenderSource>;
  engine: EngineId;
  paperComponent?: PaperComponentName;
  lumenBaseLoop?: number;
  presetSlug: string;
  resolution: ExportResolution;
  download?: boolean;
  time?: number;
  speed: number;
  defaultSpeed?: number;
  isPlaying?: boolean;
}

export async function capturePngFrame(opts: ExportOptions) {
  const { width, height } = RESOLUTION_SPECS[opts.resolution];
  const source = await opts.acquireSource(width, height);
  try {
    const isPhaseEngine = opts.engine === 'lumen' || opts.engine === 'cosmos';
    source.renderAt(opts.time ?? 24, isPhaseEngine ? opts.time ?? 0 : 0);
    const output = document.createElement('canvas');
    output.width = width;
    output.height = height;
    const ctx = output.getContext('2d', { alpha: false })!;
    ctx.fillStyle = '#090e18';
    ctx.fillRect(0, 0, width, height);
    drawCenterCover(ctx, source.canvas, width, height);
    assertFrame(output);
    const blob = await new Promise<Blob>((resolve, reject) =>
      output.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG 编码失败'))), 'image/png')
    );
    const filename = `deskcanvas-${opts.engine}-${slug(opts.presetSlug)}-${opts.resolution}.png`;
    if (opts.download !== false) triggerDownload(blob, filename);
    return { filename, width, height, bytes: blob.size, blob };
  } finally {
    source.dispose();
  }
}

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

export function isPngBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < PNG_MAGIC.length) return false;
  for (let i = 0; i < PNG_MAGIC.length; i++) {
    if (bytes[i] !== PNG_MAGIC[i]) return false;
  }
  return true;
}

async function resizePngBlobOffscreen(
  sourceBlob: Blob,
  width: number,
  height: number
): Promise<Blob> {
  const output = document.createElement('canvas');
  output.width = width;
  output.height = height;
  const ctx = output.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('无法初始化离屏 2D 画布');

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const drawCover = (source: CanvasImageSource, srcW: number, srcH: number) => {
    const scale = Math.max(width / srcW, height / srcH);
    const sw = width / scale;
    const sh = height / scale;
    ctx.drawImage(source, (srcW - sw) / 2, (srcH - sh) / 2, sw, sh, 0, 0, width, height);
  };

  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(sourceBlob);
    try {
      drawCover(bitmap, bitmap.width, bitmap.height);
    } finally {
      bitmap.close();
    }
  } else {
    const url = URL.createObjectURL(sourceBlob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('静态壁纸解码失败'));
        el.src = url;
      });
      drawCover(img, img.naturalWidth || width, img.naturalHeight || height);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  return new Promise<Blob>((resolve, reject) =>
    output.toBlob(
      (b) => {
        output.width = output.height = 1;
        if (b) resolve(b);
        else reject(new Error('1080p PNG 缩放编码失败'));
      },
      'image/png'
    )
  );
}

export interface StaticWallpaperExportOptions {
  imageSrc: string;
  presetSlug: string;
  resolution: ExportResolution;
  download?: boolean;
  fetchImpl?: typeof fetch;
  resizeToPngBlob?: (sourceBlob: Blob, width: number, height: number) => Promise<Blob>;
}

export interface StaticWallpaperExportResult {
  filename: string;
  width: number;
  height: number;
  bytes: number;
  blob: Blob;
  passthrough: boolean;
}

/**
 * Exports a static 4K wallpaper as clean UI-free 16:9 PNG:
 * - 4K (3840x2160): returns the exact original source PNG bytes with zero re-encoding loss.
 * - 1080p (1920x1080): scales proportionally offscreen onto an exact 1920x1080 PNG.
 */
export async function exportStaticWallpaperPng(
  opts: StaticWallpaperExportOptions
): Promise<StaticWallpaperExportResult> {
  const { width, height } = RESOLUTION_SPECS[opts.resolution];
  const fetchFn = opts.fetchImpl ?? fetch;
  const response = await fetchFn(opts.imageSrc);
  if (!response.ok) {
    throw new Error(`静态壁纸原图读取失败 (${response.status})`);
  }
  const rawBuffer = await response.arrayBuffer();
  const rawBytes = new Uint8Array(rawBuffer);
  if (!isPngBytes(rawBytes)) {
    throw new Error('静态壁纸资源不是有效的 PNG 文件');
  }
  const originalBlob = new Blob([rawBuffer], { type: 'image/png' });
  const passthrough = opts.resolution === '4k';
  const blob = passthrough
    ? originalBlob
    : await (opts.resizeToPngBlob ?? resizePngBlobOffscreen)(originalBlob, width, height);

  const filename = `deskcanvas-static-${slug(opts.presetSlug)}-${opts.resolution}.png`;
  if (opts.download !== false) {
    triggerDownload(blob, filename);
  }
  return {
    filename,
    width,
    height,
    bytes: blob.size,
    blob,
    passthrough,
  };
}

/**
 * Creates a reusable dual-buffer painter that executes true unidirectional rendering
 * (native LUMEN phase, 360° rotational cycle, or smoothstep dual-phase crossfade).
 */
function createLoopPainter(
  source: RenderSource,
  width: number,
  height: number,
  cycle: LoopCycleInfo
) {
  const output = document.createElement('canvas');
  output.width = width;
  output.height = height;
  const outCtx = output.getContext('2d', { alpha: false })!;

  let bufA: HTMLCanvasElement | null = null;
  let ctxA: CanvasRenderingContext2D | null = null;
  let bufB: HTMLCanvasElement | null = null;
  let ctxB: CanvasRenderingContext2D | null = null;

  if (cycle.strategy === 'dual-phase-crossfade') {
    bufA = document.createElement('canvas');
    bufA.width = width;
    bufA.height = height;
    ctxA = bufA.getContext('2d', { alpha: false })!;
    bufB = document.createElement('canvas');
    bufB.width = width;
    bufB.height = height;
    ctxB = bufB.getContext('2d', { alpha: false })!;
  }

  const paintPhase = (phase: number) => {
    const sample = computeUnidirectionalSample({
      phase,
      cycleSec: cycle.cycleSec,
      effectiveSpeed: cycle.effectiveSpeed,
      strategy: cycle.strategy,
    });

    if (cycle.strategy !== 'dual-phase-crossfade' || sample.secondaryTime === null || sample.alpha <= 0.0001) {
      source.renderAt(sample.primaryTime, sample.phase);
      outCtx.globalAlpha = 1;
      drawCenterCover(outCtx, source.canvas, width, height);
      return;
    }

    // Render primary frame into buffer A, then secondary wrap frame into buffer B
    source.renderAt(sample.primaryTime, sample.phase);
    drawCenterCover(ctxA!, source.canvas, width, height);

    source.renderAt(sample.secondaryTime, sample.phase);
    drawCenterCover(ctxB!, source.canvas, width, height);

    outCtx.globalAlpha = 1;
    outCtx.drawImage(bufA!, 0, 0);
    outCtx.globalAlpha = sample.alpha;
    outCtx.drawImage(bufB!, 0, 0);
    outCtx.globalAlpha = 1;
  };

  const dispose = () => {
    output.width = output.height = 1;
    if (bufA) bufA.width = bufA.height = 1;
    if (bufB) bufB.width = bufB.height = 1;
  };

  return { output, paintPhase, dispose };
}

async function pickWebCodecsH264Config(
  width: number,
  height: number,
  bitrate: number,
  fps: number
): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }

  // H.264 High Profile:
  // - 4K @ 60fps requires Level 5.2 (avc1.640034, max 2,073,600 MB/s)
  // - 1080p @ 60fps requires Level 4.2 (avc1.64002a, max 522,240 MB/s)
  // Both are universally hardware-decoded by macOS AVPlayer & Win11 IMFMediaEngine.
  const codecs =
    width >= 3840
      ? fps > 30
        ? ['avc1.640034', 'avc1.640033', 'avc1.4d4034', 'avc1.4d4033', 'avc1.420034', 'avc1.420033']
        : ['avc1.640033', 'avc1.640034', 'avc1.4d4033', 'avc1.420033']
      : fps > 30
        ? ['avc1.64002a', 'avc1.640032', 'avc1.640033', 'avc1.4d402a', 'avc1.42002a', 'avc1.640028']
        : ['avc1.640028', 'avc1.64002a', 'avc1.4d4028', 'avc1.420028', 'avc1.640033', 'avc1.42E01E'];

  const accelModes: HardwareAcceleration[] = [
    'prefer-hardware',
    'no-preference',
    'prefer-software',
  ];

  // Prefer quality-oriented VBR first, then fall back to minimal config if a browser rejects hints.
  const qualityProfiles: Array<Partial<VideoEncoderConfig>> = [
    { bitrateMode: 'variable', latencyMode: 'quality' },
    { bitrateMode: 'variable' },
    {},
  ];

  for (const hardwareAcceleration of accelModes) {
    for (const codec of codecs) {
      for (const extra of qualityProfiles) {
        const config: VideoEncoderConfig = {
          codec,
          width,
          height,
          bitrate,
          framerate: fps,
          hardwareAcceleration,
          avc: { format: 'avc' },
          ...extra,
        };
        try {
          const support = await VideoEncoder.isConfigSupported(config);
          if (support.supported) {
            return support.config ?? config;
          }
        } catch {
          // try next option
        }
      }
    }
  }
  return null;
}

/** Ensures standard Rec.709 (bt709/bt709/bt709 tv range) colr metadata in the MP4 container. */
function normalizeBt709Metadata(
  meta?: EncodedVideoChunkMetadata
): EncodedVideoChunkMetadata | undefined {
  if (!meta?.decoderConfig) return meta;
  return {
    ...meta,
    decoderConfig: {
      ...meta.decoderConfig,
      colorSpace: {
        primaries: 'bt709',
        transfer: 'bt709',
        matrix: 'bt709',
        fullRange: false,
      },
    },
  };
}

async function encodeViaWebCodecsMp4(
  painter: ReturnType<typeof createLoopPainter>,
  width: number,
  height: number,
  bitrate: number,
  cycle: LoopCycleInfo,
  signal: AbortSignal,
  onProgress?: (p: ExportProgress) => void
): Promise<Blob> {
  const config = await pickWebCodecsH264Config(width, height, bitrate, cycle.fps);
  if (!config) {
    throw new Error('WEBCODECS_UNAVAILABLE');
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
      frameRate: cycle.fps,
    },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  let encodeError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, normalizeBt709Metadata(meta));
    },
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });

  encoder.configure(config);
  const frameDurationUs = Math.round(1_000_000 / cycle.fps);

  try {
    for (let i = 0; i < cycle.totalFrames; i++) {
      if (signal.aborted) throw new Error('CANCELLED');
      if (encodeError) throw encodeError;

      // Phase i / N (i = 0 .. N-1): never duplicates closing frame
      const phase = i / cycle.totalFrames;
      painter.paintPhase(phase);

      if (i === 0 || i % 60 === 0) {
        assertFrame(painter.output);
      }

      const timestamp = Math.round((i * 1_000_000) / cycle.fps);
      const frame = new VideoFrame(painter.output, {
        timestamp,
        duration: frameDurationUs,
      });

      const keyFrame = i === 0 || i % (cycle.fps * 2) === 0;
      encoder.encode(frame, { keyFrame });
      frame.close();

      while (encoder.encodeQueueSize > 4) {
        if (signal.aborted) throw new Error('CANCELLED');
        if (encodeError) throw encodeError;
        await new Promise((r) => setTimeout(r, 4));
      }

      if (i % 3 === 0 || i === cycle.totalFrames - 1) {
        const renderedFrames = i + 1;
        onProgress?.({
          ratio: (renderedFrames / cycle.totalFrames) * 0.94,
          elapsedSec: Number((renderedFrames / cycle.fps).toFixed(1)),
          totalSec: cycle.cycleSec,
          renderedFrames,
          totalFrames: cycle.totalFrames,
          mimeType: 'video/mp4',
          phase: 'rendering',
        });
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    if (signal.aborted) throw new Error('CANCELLED');
    onProgress?.({
      ratio: 0.97,
      elapsedSec: cycle.cycleSec,
      totalSec: cycle.cycleSec,
      renderedFrames: cycle.totalFrames,
      totalFrames: cycle.totalFrames,
      mimeType: 'video/mp4',
      phase: 'encoding',
    });

    await encoder.flush();
    if (encodeError) throw encodeError;
    muxer.finalize();
    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    if (blob.size < 1024) {
      throw new Error('WEBCODECS_EMPTY');
    }
    return blob;
  } finally {
    try {
      if (encoder.state !== 'closed') encoder.close();
    } catch {
      // ignore
    }
  }
}

async function encodeViaLocalFfmpegFallback(
  painter: ReturnType<typeof createLoopPainter>,
  width: number,
  height: number,
  bitrate: number,
  cycle: LoopCycleInfo,
  signal: AbortSignal,
  onProgress?: (p: ExportProgress) => void
): Promise<Blob> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('当前浏览器既不支持 WebCodecs 也不支持 MediaRecorder');
  }

  const candidateMimes = [
    'video/mp4;codecs=avc1.640033',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const mimeType = candidateMimes.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';

  const stream = painter.output.captureStream(0);
  const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined;
  const recorder = new MediaRecorder(
    stream,
    mimeType ? { mimeType, videoBitsPerSecond: bitrate } : { videoBitsPerSecond: bitrate }
  );
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const stopped = new Promise<Blob>((resolve, reject) => {
    recorder.onerror = () => reject(new Error('临时录制流中断'));
    recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || mimeType }));
  });

  recorder.start(250);
  const frameIntervalMs = 1000 / cycle.fps;

  try {
    for (let i = 0; i < cycle.totalFrames; i++) {
      if (signal.aborted) {
        recorder.stop();
        throw new Error('CANCELLED');
      }
      painter.paintPhase(i / cycle.totalFrames);
      track?.requestFrame?.();
      if (i % 3 === 0 || i === cycle.totalFrames - 1) {
        onProgress?.({
          ratio: ((i + 1) / cycle.totalFrames) * 0.85,
          elapsedSec: Number(((i + 1) / cycle.fps).toFixed(1)),
          totalSec: cycle.cycleSec,
          renderedFrames: i + 1,
          totalFrames: cycle.totalFrames,
          mimeType: 'video/mp4',
          phase: 'rendering',
        });
      }
      await new Promise((r) => setTimeout(r, frameIntervalMs));
    }
    recorder.stop();
    const rawBlob = await stopped;
    if (signal.aborted) throw new Error('CANCELLED');

    // If browser already produced an MP4 container, still verify container magic
    onProgress?.({
      ratio: 0.92,
      elapsedSec: cycle.cycleSec,
      totalSec: cycle.cycleSec,
      renderedFrames: cycle.totalFrames,
      totalFrames: cycle.totalFrames,
      mimeType: 'video/mp4',
      phase: 'encoding',
    });

    const resp = await fetch(
      `/api/encode-mp4?fps=${cycle.fps}&width=${width}&height=${height}`,
      {
        method: 'POST',
        body: rawBlob,
        signal,
      }
    );
    if (!resp.ok) {
      let detail = `本地 MP4 封装失败 (${resp.status})`;
      try {
        const body = (await resp.json()) as { message?: string };
        if (body?.message) detail = body.message;
      } catch {
        // ignore non-JSON body
      }
      throw new Error(detail);
    }
    return await resp.blob();
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

export function startLoopVideoRecording(
  opts: ExportOptions & {
    onProgress?: (progress: ExportProgress) => void;
    forceFallback?: boolean;
  }
): VideoRecorderController {
  const abort = new AbortController();
  const spec = RESOLUTION_SPECS[opts.resolution];
  const cycle = computeLoopCycleDuration({
    engine: opts.engine,
    speed: opts.speed,
    defaultSpeed: opts.defaultSpeed,
    isPlaying: opts.isPlaying,
    lumenBaseLoop: opts.lumenBaseLoop,
    paperComponent: opts.paperComponent,
    fps: spec.fps,
    customDurationSec: opts.customDurationSec,
  });

  const promise = (async (): Promise<VideoRecordResult> => {
    let source: RenderSource | undefined;
    let painter: ReturnType<typeof createLoopPainter> | undefined;
    try {
      opts.onProgress?.({
        ratio: 0,
        elapsedSec: 0,
        totalSec: cycle.cycleSec,
        renderedFrames: 0,
        totalFrames: cycle.totalFrames,
        mimeType: 'video/mp4',
        phase: 'preparing',
      });

      source = await opts.acquireSource(spec.width, spec.height);
      if (abort.signal.aborted) throw new Error('CANCELLED');

      painter = createLoopPainter(source, spec.width, spec.height, cycle);

      // Verify exact seam closure (phase 0 vs virtual closing phase 1)
      painter.paintPhase(0);
      assertFrame(painter.output);
      const firstSample = sampleCanvas(painter.output);
      painter.paintPhase(1);
      const closeSample = sampleCanvas(painter.output);
      const seam = pixelDifference(firstSample, closeSample);
      painter.paintPhase(0);

      let blob: Blob;
      let encoderPath: 'webcodecs-mp4' | 'ffmpeg-fallback-mp4' = 'webcodecs-mp4';
      const targetBitrate = computeSafeVideoBitrate(opts.resolution, cycle.cycleSec);

      if (opts.forceFallback) {
        encoderPath = 'ffmpeg-fallback-mp4';
        blob = await encodeViaLocalFfmpegFallback(
          painter,
          spec.width,
          spec.height,
          targetBitrate,
          cycle,
          abort.signal,
          opts.onProgress
        );
      } else {
        try {
          blob = await encodeViaWebCodecsMp4(
            painter,
            spec.width,
            spec.height,
            targetBitrate,
            cycle,
            abort.signal,
            opts.onProgress
          );
          // Safety net: if VBR overshoot ever pushed a very long noisy loop past 250 MB,
          // re-encode once at a strictly scaled bitrate so protocol upload never fails.
          if (blob.size > HELPER_MAX_VIDEO_BYTES && !abort.signal.aborted) {
            const tighterBitrate = Math.max(
              MIN_SAFE_VIDEO_BITRATE,
              Math.floor(targetBitrate * (SAFE_MAX_VIDEO_BYTES / blob.size) * 0.92)
            );
            blob = await encodeViaWebCodecsMp4(
              painter,
              spec.width,
              spec.height,
              tighterBitrate,
              cycle,
              abort.signal,
              opts.onProgress
            );
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg === 'CANCELLED' || abort.signal.aborted) throw new Error('CANCELLED');
          // Seamless fallback to local ffmpeg MP4 encoder — NEVER outputs WebM!
          encoderPath = 'ffmpeg-fallback-mp4';
          blob = await encodeViaLocalFfmpegFallback(
            painter,
            spec.width,
            spec.height,
            targetBitrate,
            cycle,
            abort.signal,
            opts.onProgress
          );
        }
      }

      if (abort.signal.aborted) throw new Error('CANCELLED');
      const container = await detectContainer(blob);
      if (container !== 'mp4') {
        throw new Error('输出容器校验失败，未生成标准 MP4');
      }

      opts.onProgress?.({
        ratio: 1,
        elapsedSec: cycle.cycleSec,
        totalSec: cycle.cycleSec,
        renderedFrames: cycle.totalFrames,
        totalFrames: cycle.totalFrames,
        mimeType: 'video/mp4',
        phase: 'encoding',
      });

      const filename = `deskcanvas-${opts.engine}-${slug(opts.presetSlug)}-${opts.resolution}-${cycle.cycleSec}s.mp4`;
      if (opts.download !== false) triggerDownload(blob, filename);

      return {
        filename,
        mimeType: 'video/mp4',
        bytes: blob.size,
        width: spec.width,
        height: spec.height,
        durationSec: cycle.cycleSec,
        blob,
        frames: cycle.totalFrames,
        seam,
        strategy: cycle.strategy,
        encoderPath,
      };
    } finally {
      painter?.dispose();
      source?.dispose();
    }
  })();

  return { promise, cancel: () => abort.abort() };
}

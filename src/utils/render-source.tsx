import { createRoot } from 'react-dom/client';
import { WallpaperStage, type WallpaperStageHandle } from '../components/WallpaperStage';
import type { WallpaperPreset } from '../data/presets';

export interface RenderSource {
  canvas: HTMLCanvasElement;
  renderAt: (seconds: number, phase: number) => void;
  dispose: () => void;
}

export interface WallpaperConfig {
  preset: WallpaperPreset;
  colors: string[];
  colorBack: string;
  hasColorOverride: boolean;
  speed: number;
  customParams: Record<string, unknown>;
}

/** One disposable engine at an exact physical resolution; never captures DOM/HUD. */
export async function createExportSource(
  config: WallpaperConfig,
  width: number,
  height: number,
  previewProbe = false
): Promise<RenderSource> {
  const host = document.createElement('div');
  Object.assign(host.style, {
    position: 'fixed',
    inset: '0 auto auto 0',
    width: `${width}px`,
    height: `${height}px`,
    opacity: '0',
    pointerEvents: 'none',
    zIndex: '-1',
  });
  host.setAttribute('aria-hidden', 'true');
  document.body.append(host);
  const root = createRoot(host);
  let handle: WallpaperStageHandle | null = null;
  let disposed = false;
  const dispose = () => {
    if (!disposed) {
      disposed = true;
      root.unmount();
      host.remove();
    }
  };

  root.render(
    <WallpaperStage
      {...config}
      ref={(value) => {
        handle = value;
      }}
      isPlaying={previewProbe}
      isPageVisible={true}
      lumenNativeUI={false}
      lumenExportInteractive={false}
      exportSize={previewProbe ? undefined : { width, height }}
    />
  );

  try {
    const deadline = performance.now() + 20000;
    while (performance.now() < deadline) {
      await new Promise(requestAnimationFrame);
      const stage = handle as WallpaperStageHandle | null;
      const canvas = stage?.getSourceCanvas();
      const gl =
        !previewProbe && canvas
          ? canvas.getContext('webgl2') || canvas.getContext('webgl')
          : null;
      const drawingBufferExact =
        !gl || (gl.drawingBufferWidth === width && gl.drawingBufferHeight === height);
      if (
        canvas &&
        (previewProbe || (canvas.width === width && canvas.height === height && drawingBufferExact)) &&
        stage?.isReady()
      ) {
        // Warm GPU pipeline & textures before stepping frames
        for (let i = 0; i < 3; i++) {
          if (!previewProbe) stage.renderAt(24, 0);
          await new Promise(requestAnimationFrame);
        }
        return {
          canvas,
          renderAt: (seconds, phase) => stage.renderAt(seconds, phase),
          dispose,
        };
      }
    }
    throw new Error('引擎预热超时。请重试或选择 1080p；4K 需要更多显存。');
  } catch (error) {
    dispose();
    throw error;
  }
}

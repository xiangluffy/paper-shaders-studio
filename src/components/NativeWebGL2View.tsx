import { useCallback, useEffect, useRef } from 'react';
import type { CosmosPreset } from '../data/presets';
import { COSMOS_FRAGMENT_SHADER, COSMOS_MODE_INDEX } from '../shaders/cosmosShaders';
import {
  createWebGL2Quad,
  hexToRgbNorm,
  packColorSlots,
  type WebGL2QuadContext,
} from '../shaders/webgl2Runner';

export interface NativeShaderController {
  canvas: HTMLCanvasElement;
  isReady: () => boolean;
  renderAt: (phase: number) => void;
  currentPhase: () => number;
}

interface NativeWebGL2ViewProps {
  preset: CosmosPreset;
  colors: string[];
  colorBack: string;
  speed: number;
  customParams: Record<string, unknown>;
  isPlaying: boolean;
  exportSize?: { width: number; height: number };
  onControllerReady: (ctrl: NativeShaderController | null) => void;
}

export function NativeWebGL2View({
  preset,
  colors,
  colorBack,
  speed,
  customParams,
  isPlaying,
  exportSize,
  onControllerReady,
}: NativeWebGL2ViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const quadRef = useRef<WebGL2QuadContext | null>(null);
  const phaseRef = useRef(0);
  const propsRef = useRef({ preset, colors, colorBack, speed, customParams });
  propsRef.current = { preset, colors, colorBack, speed, customParams };

  const renderFrame = useCallback((phaseValue: number, finishGpu = false) => {
    const canvas = canvasRef.current;
    const quad = quadRef.current;
    if (!canvas || !quad || canvas.width <= 0 || canvas.height <= 0) return;

    const { gl, program, vao, uniform } = quad;
    const cur = propsRef.current;
    const wrappedPhase = ((phaseValue % 1) + 1) % 1;

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(program);
    gl.bindVertexArray(vao);

    gl.uniform2f(uniform('u_resolution'), canvas.width, canvas.height);
    gl.uniform1f(uniform('u_phase'), wrappedPhase);

    const [br, bg, bb] = hexToRgbNorm(cur.colorBack, [0.02, 0.04, 0.08]);
    gl.uniform3f(uniform('u_colorBack'), br, bg, bb);

    const packedColors = packColorSlots(cur.colors);
    gl.uniform3fv(uniform('u_colors[0]'), packedColors);
    gl.uniform1f(uniform('u_colorCount'), Math.max(2, Math.min(5, cur.colors.length)));

    const merged = { ...cur.preset.cosmosParams, ...cur.customParams } as Record<string, unknown>;
    gl.uniform1i(uniform('u_cosmosMode'), COSMOS_MODE_INDEX[cur.preset.cosmosMode]);
    gl.uniform1f(uniform('u_seed'), Number(cur.preset.cosmosParams.seed ?? 1.0));

    // Aurora uniforms
    gl.uniform1f(uniform('u_curtainLayers'), Number(merged.curtainLayers ?? 3.0));
    gl.uniform1f(uniform('u_foldScale'), Number(merged.foldScale ?? 1.0));
    gl.uniform1f(uniform('u_shimmer'), Number(merged.shimmer ?? 0.9));
    gl.uniform1f(uniform('u_horizonGlow'), Number(merged.horizonGlow ?? 0.7));
    gl.uniform1f(uniform('u_elevation'), Number(merged.elevation ?? 0.5));

    // Deep space / Nebula / Singularity uniforms
    gl.uniform1f(uniform('u_starDensity'), Number(merged.starDensity ?? 1.0));
    gl.uniform1f(uniform('u_depthLayers'), Number(merged.depthLayers ?? 7.0));
    gl.uniform1f(uniform('u_nebulaIntensity'), Number(merged.nebulaIntensity ?? 1.0));
    gl.uniform1f(uniform('u_twinkle'), Number(merged.twinkle ?? 0.8));
    gl.uniform1f(uniform('u_glow'), Number(merged.glow ?? 1.0));
    gl.uniform1f(uniform('u_coreScale'), Number(merged.coreScale ?? 1.0));

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (finishGpu) {
      gl.finish();
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const quad = createWebGL2Quad(canvas, COSMOS_FRAGMENT_SHADER);
    quadRef.current = quad;

    const syncCanvasSize = () => {
      if (exportSize) {
        if (canvas.width !== exportSize.width || canvas.height !== exportSize.height) {
          canvas.width = exportSize.width;
          canvas.height = exportSize.height;
        }
      } else {
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const w = Math.max(2, Math.round(rect.width * dpr));
        const h = Math.max(2, Math.round(rect.height * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
      }
      renderFrame(phaseRef.current);
    };

    syncCanvasSize();

    let ro: ResizeObserver | null = null;
    if (!exportSize && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => syncCanvasSize());
      ro.observe(canvas);
    }

    const controller: NativeShaderController = {
      canvas,
      isReady: () => Boolean(quadRef.current) && canvas.width > 0,
      renderAt: (phase: number) => {
        phaseRef.current = ((phase % 1) + 1) % 1;
        renderFrame(phaseRef.current, true);
      },
      currentPhase: () => phaseRef.current,
    };
    onControllerReady(controller);

    return () => {
      onControllerReady(null);
      ro?.disconnect();
      quad.dispose();
      quadRef.current = null;
    };
  }, [exportSize?.width, exportSize?.height, onControllerReady, renderFrame]);

  useEffect(() => {
    renderFrame(phaseRef.current);
  }, [preset, colors, colorBack, customParams, renderFrame]);

  useEffect(() => {
    if (!isPlaying || exportSize) return;
    let raf = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;
      const curSpeed = Math.max(0.1, Math.min(2.0, propsRef.current.speed || 0.8));
      const cycleSec = Math.max(4.0, Math.min(45.0, 12.0 / curSpeed));
      phaseRef.current = (phaseRef.current + dtSec / cycleSec) % 1.0;
      renderFrame(phaseRef.current);
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, exportSize, renderFrame]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: '100%', height: '100%', display: 'block' }}
    />
  );
}

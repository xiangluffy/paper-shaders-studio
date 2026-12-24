import { useCallback, useEffect, useRef } from 'react';
import type { CosmosPreset, RainPreset } from '../data/presets';
import { COSMOS_FRAGMENT_SHADER, COSMOS_MODE_INDEX } from '../shaders/cosmosShaders';
import { RAIN_FRAGMENT_SHADER } from '../shaders/rainShaders';
import {
  createPlaceholderTexture,
  createWebGL2Quad,
  hexToRgbNorm,
  packColorSlots,
  uploadLocalImageTexture,
  type WebGL2QuadContext,
} from '../shaders/webgl2Runner';

export interface NativeShaderController {
  canvas: HTMLCanvasElement;
  isReady: () => boolean;
  renderAt: (phase: number) => void;
  currentPhase: () => number;
}

interface NativeWebGL2ViewProps {
  preset: RainPreset | CosmosPreset;
  colors: string[];
  colorBack: string;
  speed: number;
  customParams: Record<string, unknown>;
  isPlaying: boolean;
  exportSize?: { width: number; height: number };
  rainBackgroundUrl?: string | null;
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
  rainBackgroundUrl,
  onControllerReady,
}: NativeWebGL2ViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const quadRef = useRef<WebGL2QuadContext | null>(null);
  const bgTexRef = useRef<WebGLTexture | null>(null);
  const placeholderTexRef = useRef<WebGLTexture | null>(null);
  const hasBgTexRef = useRef(false);
  const bgAspectRef = useRef(16 / 9);
  const bgLoadingRef = useRef(false);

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

    if (cur.preset.engine === 'rain') {
      const merged = { ...cur.preset.rainParams, ...cur.customParams } as Record<string, unknown>;
      gl.uniform1f(uniform('u_rainAmount'), Number(merged.rainAmount ?? 0.9));
      gl.uniform1f(uniform('u_dropScale'), Number(merged.dropScale ?? 1.0));
      gl.uniform1f(uniform('u_fogBlur'), Number(merged.fogBlur ?? 0.65));
      gl.uniform1f(uniform('u_refraction'), Number(merged.refraction ?? 1.2));
      gl.uniform1f(uniform('u_bokehIntensity'), Number(merged.bokehIntensity ?? 1.1));
      gl.uniform1f(uniform('u_windAngle'), Number(merged.windAngle ?? 0.0));
      gl.uniform1f(uniform('u_trails'), Number(merged.trails ?? 0.8));
      gl.uniform1f(uniform('u_stormPulse'), Number(cur.preset.rainParams.stormPulse ?? 0));
      gl.uniform1f(uniform('u_chromaShift'), Number(cur.preset.rainParams.chromaShift ?? 0));
      gl.uniform1f(uniform('u_seed'), Number(cur.preset.rainParams.seed ?? 1.0));

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(
        gl.TEXTURE_2D,
        hasBgTexRef.current && bgTexRef.current ? bgTexRef.current : placeholderTexRef.current
      );
      gl.uniform1i(uniform('u_bgTex'), 0);
      gl.uniform1f(uniform('u_hasBgTex'), hasBgTexRef.current ? 1.0 : 0.0);
      gl.uniform1f(uniform('u_bgAspect'), bgAspectRef.current);
    } else {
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
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (finishGpu) {
      gl.finish();
    }
  }, []);

  // Initialize WebGL2 program for current engine (rain or cosmos)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const fragmentSrc = preset.engine === 'rain' ? RAIN_FRAGMENT_SHADER : COSMOS_FRAGMENT_SHADER;
    const quad = createWebGL2Quad(canvas, fragmentSrc);
    quadRef.current = quad;

    if (preset.engine === 'rain') {
      placeholderTexRef.current = createPlaceholderTexture(quad.gl);
    }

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
      isReady: () => Boolean(quadRef.current) && !bgLoadingRef.current && canvas.width > 0,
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
      if (bgTexRef.current) {
        quad.gl.deleteTexture(bgTexRef.current);
        bgTexRef.current = null;
      }
      if (placeholderTexRef.current) {
        quad.gl.deleteTexture(placeholderTexRef.current);
        placeholderTexRef.current = null;
      }
      hasBgTexRef.current = false;
      quad.dispose();
      quadRef.current = null;
    };
  }, [preset.engine, exportSize?.width, exportSize?.height, onControllerReady, renderFrame]);

  // Upload optional local user background photo for rain window refraction
  useEffect(() => {
    if (preset.engine !== 'rain') return;
    if (!rainBackgroundUrl) {
      hasBgTexRef.current = false;
      bgLoadingRef.current = false;
      renderFrame(phaseRef.current);
      return;
    }

    let cancelled = false;
    bgLoadingRef.current = true;
    const img = new Image();
    img.onload = () => {
      if (cancelled || !quadRef.current) return;
      try {
        const uploaded = uploadLocalImageTexture(quadRef.current.gl, bgTexRef.current, img);
        bgTexRef.current = uploaded.texture;
        bgAspectRef.current = uploaded.aspect;
        hasBgTexRef.current = true;
      } catch {
        hasBgTexRef.current = false;
      } finally {
        bgLoadingRef.current = false;
        renderFrame(phaseRef.current);
      }
    };
    img.onerror = () => {
      if (cancelled) return;
      hasBgTexRef.current = false;
      bgLoadingRef.current = false;
      renderFrame(phaseRef.current);
    };
    img.src = rainBackgroundUrl;

    return () => {
      cancelled = true;
      bgLoadingRef.current = false;
    };
  }, [preset.engine, rainBackgroundUrl, renderFrame]);

  // Re-render immediately whenever preset, colors, or params change (especially when paused)
  useEffect(() => {
    renderFrame(phaseRef.current);
  }, [preset, colors, colorBack, customParams, renderFrame]);

  // Continuous unidirectional RAF loop synced to natural 12s / speed cycle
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

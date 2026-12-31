import React, {
  Component,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ColorPanels,
  Dithering,
  DotGrid,
  DotOrbit,
  FlutedGlass,
  GemSmoke,
  GodRays,
  GrainGradient,
  Heatmap,
  LiquidMetal,
  MeshGradient,
  Metaballs,
  NeuroNoise,
  PerlinNoise,
  PulsingBorder,
  SimplexNoise,
  SmokeRing,
  Spiral,
  Swirl,
  Voronoi,
  Warp,
  Water,
  Waves,
} from '@paper-design/shaders-react';
import { ShaderGradient } from '@shadergradient/react';
import { Canvas, useThree, type RootState } from '@react-three/fiber';
import { ShaderChunk, type Material, type Mesh } from 'three';
import {
  ROTATIONAL_PAPER_COMPONENTS,
  blendHex,
  buildProceduralTextureUri,
  type CosmosPreset,
  type GradientPreset,
  type LumenPreset,
  type PaperComponentName,
  type PaperPreset,
  type StaticWallpaperPreset,
  type WallpaperPreset,
} from '../data/presets';
import {
  NativeWebGL2View,
  type NativeShaderController,
} from './NativeWebGL2View';

// Three r169 compatibility aliases used by upstream ShaderGradientCanvas.
for (const name of ['uv2_pars_vertex', 'uv2_vertex', 'uv2_pars_fragment', 'encodings_fragment']) {
  (ShaderChunk as Record<string, string>)[name] ??= '';
}

export interface LumenLiveSnapshot {
  mode: number;
  colors: string[];
  bg: string;
  params: Record<string, number | boolean>;
}

export interface WallpaperStageHandle {
  getSourceCanvas: () => HTMLCanvasElement | null;
  isReady: (expectedPresetId?: string) => boolean;
  renderAt: (seconds: number, phase: number) => void;
  currentTime: () => number;
  openLumenNativeExport: (kind?: 'video' | 'png' | 'gif') => void;
  resetDefaults: () => void;
  isLumenModified: () => boolean;
  getLumenLiveState: () => LumenLiveSnapshot | null;
}

interface WallpaperStageProps {
  exportSize?: { width: number; height: number };
  preset: WallpaperPreset;
  colors: string[];
  colorBack: string;
  hasColorOverride: boolean;
  speed: number;
  customParams: Record<string, unknown>;
  isPlaying: boolean;
  isPageVisible: boolean;
  lumenNativeUI: boolean;
  lumenExportInteractive: boolean;
}

interface LumenStudioAPI {
  applyPreset: (cfg: {
    presetId?: string;
    mode?: number;
    colors?: string[];
    bg?: string;
    speed?: number;
    playing?: boolean;
    params?: Record<string, number | boolean>;
  }) => void;
  setColors: (colors: string[], bg: string) => void;
  setSpeed: (speed: number) => void;
  setPlaying: (playing: boolean) => void;
  resetPreset: (cfg: {
    presetId?: string;
    mode?: number;
    colors?: string[];
    bg?: string;
    speed?: number;
    playing?: boolean;
    params?: Record<string, number | boolean>;
  }) => void;
  isModified: () => boolean;
  getLiveState?: () => LumenLiveSnapshot | null;
  setNativeUI: (show: boolean) => void;
  openNativeExport: (kind?: 'video' | 'png' | 'gif') => void;
  getCanvas: () => HTMLCanvasElement | null;
  isReady: (expectedPresetId?: string) => boolean;
  renderAt: (phase: number) => void;
  currentPhase: () => number;
}

interface LumenWindow extends Window {
  LUMEN_STUDIO?: LumenStudioAPI;
}

const WEBGL_ATTRS: WebGLContextAttributes = {
  preserveDrawingBuffer: true,
  antialias: true,
  alpha: false,
  powerPreference: 'high-performance',
};

const FULL_STYLE: React.CSSProperties = {
  width: '100%',
  height: '100%',
  display: 'block',
};

const PAPER_COMPONENTS: Record<PaperComponentName, React.ComponentType<Record<string, unknown>>> = {
  MeshGradient: MeshGradient as React.ComponentType<Record<string, unknown>>,
  GrainGradient: GrainGradient as React.ComponentType<Record<string, unknown>>,
  ColorPanels: ColorPanels as React.ComponentType<Record<string, unknown>>,
  SmokeRing: SmokeRing as React.ComponentType<Record<string, unknown>>,
  GemSmoke: GemSmoke as React.ComponentType<Record<string, unknown>>,
  Heatmap: Heatmap as unknown as React.ComponentType<Record<string, unknown>>,
  Metaballs: Metaballs as React.ComponentType<Record<string, unknown>>,
  SimplexNoise: SimplexNoise as React.ComponentType<Record<string, unknown>>,
  DotOrbit: DotOrbit as React.ComponentType<Record<string, unknown>>,
  Spiral: Spiral as React.ComponentType<Record<string, unknown>>,
  PulsingBorder: PulsingBorder as React.ComponentType<Record<string, unknown>>,
  Dithering: Dithering as React.ComponentType<Record<string, unknown>>,
  LiquidMetal: LiquidMetal as React.ComponentType<Record<string, unknown>>,
  GodRays: GodRays as React.ComponentType<Record<string, unknown>>,
  Warp: Warp as React.ComponentType<Record<string, unknown>>,
  NeuroNoise: NeuroNoise as React.ComponentType<Record<string, unknown>>,
  Voronoi: Voronoi as React.ComponentType<Record<string, unknown>>,
  Swirl: Swirl as React.ComponentType<Record<string, unknown>>,
  Waves: Waves as React.ComponentType<Record<string, unknown>>,
  PerlinNoise: PerlinNoise as React.ComponentType<Record<string, unknown>>,
  DotGrid: DotGrid as React.ComponentType<Record<string, unknown>>,
  FlutedGlass: FlutedGlass as React.ComponentType<Record<string, unknown>>,
  Water: Water as React.ComponentType<Record<string, unknown>>,
};

class StageErrorBoundary extends Component<
  { resetKey: string; children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { resetKey: string; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'WebGL 渲染异常' };
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, message: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#090E18] text-slate-300">
          <div className="studio-glass rounded-2xl px-6 py-4 text-center">
            <p className="text-sm font-medium text-slate-100">渲染失败，可切换预设重试</p>
            <p className="mt-1 text-xs text-slate-400">{this.state.message}</p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function PaperShaderView({
  preset,
  colors,
  colorBack,
  hasColorOverride,
  speed,
  customParams,
  maxPixels,
}: {
  maxPixels?: number;
  preset: PaperPreset;
  colors: string[];
  colorBack: string;
  hasColorOverride: boolean;
  speed: number;
  customParams: Record<string, unknown>;
}) {
  const ShaderComponent = PAPER_COMPONENTS[preset.component];
  const wrapper = useRef<HTMLDivElement>(null);
  const isRotational = ROTATIONAL_PAPER_COMPONENTS.has(preset.component);
  const mergedBaseParams = useMemo(
    () => ({ ...preset.params, ...customParams }),
    [preset.params, customParams]
  );

  // Enforce exact target pixel budget during export even for upstream wrappers
  // (e.g. Waves) that omit forwarding maxPixelCount to ShaderMount.
  useEffect(() => {
    if (!maxPixels) return;
    const element = wrapper.current?.querySelector('[data-paper-shader]') as
      | (HTMLElement & {
          paperShaderMount?: {
            setMaxPixelCount?: (value: number) => void;
            setMinPixelRatio?: (value: number) => void;
          };
        })
      | null;
    element?.paperShaderMount?.setMinPixelRatio?.(1);
    element?.paperShaderMount?.setMaxPixelCount?.(maxPixels);
  }, [preset.component, maxPixels]);

  // Continuous unidirectional rotation for pure rotational materials (matches 0° -> 360° export)
  useEffect(() => {
    if (!isRotational || speed === 0) return;
    let raf = 0;
    const start = performance.now();
    const baseRot = Number(mergedBaseParams.rotation) || 0;
    const tick = (now: number) => {
      const element = wrapper.current?.querySelector('[data-paper-shader]') as
        | (HTMLElement & { paperShaderMount?: { setUniforms(value: Record<string, number>): void } })
        | null;
      const elapsedSec = (now - start) / 1000;
      const deg = (baseRot + elapsedSec * speed * 30) % 360;
      element?.paperShaderMount?.setUniforms({ u_rotation: deg });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isRotational, preset.id, mergedBaseParams.rotation, speed]);

  // Offline procedural SVG Data URI for image-backed shaders (Heatmap, FlutedGlass, Water)
  const proceduralImage = useMemo(() => {
    if (!preset.imageStyle) return undefined;
    const effectiveBack =
      preset.colorCapability.fixed && colors.length >= 2 ? colors[1] : colorBack;
    return buildProceduralTextureUri(colors, effectiveBack, preset.imageStyle);
  }, [preset.imageStyle, preset.colorCapability.fixed, colors, colorBack]);

  const props: Record<string, unknown> = {
    ...mergedBaseParams,
    style: FULL_STYLE,
    webGlContextAttributes: WEBGL_ATTRS,
    minPixelRatio: 1,
    maxPixelCount: maxPixels ?? 1920 * 1080,
  };

  if (preset.supportsSpeed) {
    props.speed = isRotational ? 0 : speed;
  } else {
    delete props.speed;
  }

  if (proceduralImage) {
    props.image = proceduralImage;
  }

  const c0 = colors[0] || '#38BDF8';
  const c1 = colors[1] || '#2563EB';
  const c2 = colors[2] || blendHex(c0, c1, 0.5);

  switch (preset.colorMode) {
    case 'multi':
      props.colors = colors;
      props.colorBack = colorBack;
      break;
    case 'multiNoBack':
      props.colors = colors;
      delete props.colorBack;
      break;
    case 'frontBack':
      props.colorFront = c0;
      props.colorBack = colors[1] || colorBack;
      break;
    case 'triad':
      props.colorFront = c0;
      props.colorMid = c1;
      props.colorBack = colors.length >= 3 ? colors[2] : colorBack;
      break;
    case 'tintBack':
      props.colorTint = c0;
      props.colorBack = colors[1] || colorBack;
      break;
    case 'voronoi':
      props.colors = colors;
      if (hasColorOverride) {
        props.colorGlow = c0;
        props.colorGap = colorBack;
      }
      break;
    case 'dotGrid':
      props.colorFill = c0;
      props.colorStroke = c1;
      props.colorBack = colors.length >= 3 ? colors[2] : colorBack;
      break;
    case 'godRays':
      props.colors = colors;
      props.colorBack = colorBack;
      if (hasColorOverride) {
        props.colorBloom = c2;
      }
      break;
    case 'gemSmoke':
      props.colors = colors;
      props.colorBack = colorBack;
      if (hasColorOverride) {
        props.colorInner = colorBack;
      }
      break;
    case 'proceduralImage':
      props.colorBack = preset.colorCapability.fixed ? colors[1] || colorBack : colorBack;
      if (hasColorOverride) {
        props.colorHighlight = c0;
        if (preset.component === 'FlutedGlass') {
          props.colorShadow = colorBack;
        }
      }
      break;
  }

  return (
    <div ref={wrapper} style={FULL_STYLE}>
      <ShaderComponent key={preset.component} {...props} />
    </div>
  );
}

function GradientBridge({ onReady }: { onReady: (state: RootState | null) => void }) {
  const state = useThree();
  useEffect(() => {
    onReady(state);
    return () => onReady(null);
  }, [state, onReady]);
  return null;
}

function ShaderGradientView({
  preset,
  colors,
  colorBack,
  speed,
  customParams,
  isPlaying,
  exportSize,
  onReady,
}: {
  exportSize?: { width: number; height: number };
  onReady: (state: RootState | null) => void;
  preset: GradientPreset;
  colors: string[];
  colorBack: string;
  speed: number;
  customParams: Record<string, unknown>;
  isPlaying: boolean;
}) {
  const gp = useMemo(
    () => ({ ...preset.gradientProps, ...customParams }),
    [preset.gradientProps, customParams]
  );
  const meshType =
    customParams.type === 'waterPlane' ||
    customParams.type === 'plane' ||
    customParams.type === 'sphere'
      ? customParams.type
      : preset.gradientType;
  const dpr = exportSize ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);

  const c1 = colors[0] || '#0B1F4D';
  const c2 = colors[1] || '#2563EB';
  const c3 = colors.length >= 3 ? colors[2] : blendHex(c1, c2, 0.5);

  return (
    <div className="relative h-full w-full" style={{ backgroundColor: colorBack }}>
      <Canvas
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
        dpr={dpr}
        camera={{ fov: 45 }}
        linear
        flat
        frameloop={exportSize || !isPlaying ? 'never' : 'always'}
        gl={{ preserveDrawingBuffer: true, powerPreference: 'high-performance', alpha: false }}
      >
        <color attach="background" args={[colorBack]} />
        <GradientBridge onReady={onReady} />
        <ShaderGradient
          key={`${preset.id}-${meshType}`}
          control="props"
          type={meshType}
          animate={!exportSize && isPlaying ? 'on' : 'off'}
          uTime={24}
          uSpeed={Math.max(0.05, speed * 0.42)}
          uStrength={Number(gp.uStrength)}
          uDensity={Number(gp.uDensity)}
          uFrequency={Number(gp.uFrequency)}
          uAmplitude={Number(gp.uAmplitude)}
          positionX={Number(gp.positionX)}
          positionY={Number(gp.positionY)}
          positionZ={Number(gp.positionZ)}
          rotationX={Number(gp.rotationX)}
          rotationY={Number(gp.rotationY)}
          rotationZ={Number(gp.rotationZ)}
          cAzimuthAngle={Number(gp.cAzimuthAngle)}
          cPolarAngle={Number(gp.cPolarAngle)}
          cDistance={Number(gp.cDistance)}
          cameraZoom={Number(gp.cameraZoom)}
          color1={c1}
          color2={c2}
          color3={c3}
          lightType="3d"
          brightness={Number(gp.brightness)}
          reflection={Number(gp.reflection)}
          grain={gp.grain === 'off' ? 'off' : 'on'}
          shader={String(gp.shader || 'defaults')}
          enableTransition={false}
        />
      </Canvas>
    </div>
  );
}

function StaticWallpaperView({
  preset,
  onReadyChange,
}: {
  preset: StaticWallpaperPreset;
  onReadyChange: (ready: boolean) => void;
}) {
  const [activeSrc, setActiveSrc] = useState(preset.imageSrc);
  const [previousSrc, setPreviousSrc] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (preset.imageSrc !== activeSrc) {
      setPreviousSrc(activeSrc);
      setActiveSrc(preset.imageSrc);
    }
  }, [preset.imageSrc, activeSrc]);

  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setLoadedSrc(activeSrc);
      onReadyChange(true);
    } else {
      onReadyChange(false);
    }
  }, [activeSrc, onReadyChange]);

  const isCurrentLoaded = loadedSrc === activeSrc;

  return (
    <div
      data-testid="static-wallpaper-stage"
      className="relative h-full w-full overflow-hidden bg-[#000000]"
    >
      {previousSrc && !isCurrentLoaded && (
        <img
          src={previousSrc}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover object-center select-none"
        />
      )}
      <img
        ref={imgRef}
        key={activeSrc}
        src={activeSrc}
        alt={preset.label}
        data-testid="static-wallpaper-image"
        decoding="async"
        draggable={false}
        onLoad={() => {
          setLoadedSrc(activeSrc);
          setPreviousSrc(null);
          onReadyChange(true);
        }}
        onError={() => {
          onReadyChange(false);
        }}
        className={`absolute inset-0 h-full w-full object-cover object-center select-none transition-opacity duration-300 ${
          isCurrentLoaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
}

export const WallpaperStage = forwardRef<WallpaperStageHandle, WallpaperStageProps>(
  function WallpaperStage(
    {
      exportSize,
      preset,
      colors,
      colorBack,
      hasColorOverride,
      speed,
      customParams,
      isPlaying,
      isPageVisible,
      lumenNativeUI,
      lumenExportInteractive,
    },
    ref
  ) {
    const stageRef = useRef<HTMLDivElement | null>(null);
    const lumenIframeRef = useRef<HTMLIFrameElement | null>(null);
    const [lumenReady, setLumenReady] = useState(false);
    const [staticReady, setStaticReady] = useState(false);
    const [stageStatus, setStageStatus] = useState('正在加载着色器…');
    const gradientState = useRef<RootState | null>(null);
    const nativeCtrlRef = useRef<NativeShaderController | null>(null);
    const onGradientReady = useCallback((state: RootState | null) => {
      gradientState.current = state;
      if (state) state.advance(performance.now(), true);
    }, []);
    const onNativeReady = useCallback((ctrl: NativeShaderController | null) => {
      nativeCtrlRef.current = ctrl;
    }, []);
    const onStaticReadyChange = useCallback((ready: boolean) => {
      setStaticReady(ready);
    }, []);

    const effectivePlaying = isPlaying && isPageVisible && !exportSize;
    const effectiveSpeed = effectivePlaying && !exportSize ? speed : 0;

    const getLumenAPI = useCallback((): LumenStudioAPI | null => {
      try {
        const win = lumenIframeRef.current?.contentWindow as LumenWindow | null;
        return win?.LUMEN_STUDIO ?? null;
      } catch {
        return null;
      }
    }, []);

    useEffect(() => {
      if (preset.engine === 'static') {
        setStageStatus('');
        return;
      }
      setStageStatus('正在加载着色器…');
      const start = performance.now();
      const timer = window.setInterval(() => {
        const canvas =
          preset.engine === 'lumen'
            ? getLumenAPI()?.getCanvas()
            : stageRef.current?.querySelector('canvas');
        const ready =
          preset.engine === 'lumen'
            ? getLumenAPI()?.isReady()
            : preset.engine === 'cosmos'
              ? Boolean(nativeCtrlRef.current?.isReady())
              : preset.engine === 'gradient'
                ? Boolean(gradientState.current)
                : Boolean(
                    (
                      stageRef.current?.querySelector('[data-paper-shader]') as
                        | (HTMLElement & { paperShaderMount?: unknown })
                        | null
                    )?.paperShaderMount
                  );
        if (canvas?.width && ready) {
          setStageStatus('');
          clearInterval(timer);
        } else if (performance.now() - start > 16000) {
          setStageStatus('加载超时，请切换预设重试，或检查浏览器 WebGL。');
          clearInterval(timer);
        }
      }, 120);
      return () => clearInterval(timer);
    }, [preset.id, preset.engine, getLumenAPI]);

    useEffect(() => {
      const onMessage = (e: MessageEvent) => {
        if (
          e.source === lumenIframeRef.current?.contentWindow &&
          e.origin === window.location.origin &&
          e.data?.type === 'LUMEN_STUDIO_READY'
        ) {
          setLumenReady(true);
        }
      };
      window.addEventListener('message', onMessage);
      return () => window.removeEventListener('message', onMessage);
    }, []);

    useEffect(() => {
      if (preset.engine !== 'lumen') {
        setLumenReady(false);
      }
    }, [preset.engine]);

    // Sync LUMEN preset, custom open-source params, colors, speed, play state
    useEffect(() => {
      if (preset.engine !== 'lumen') return;
      const lumenPreset = preset as LumenPreset;
      const api = getLumenAPI();
      if (!api) return;
      const mergedLumenParams: Record<string, number | boolean> = { ...lumenPreset.lumenParams };
      for (const [k, v] of Object.entries(customParams)) {
        if (typeof v === 'number' || typeof v === 'boolean') {
          mergedLumenParams[k] = v;
        }
      }
      api.applyPreset({
        presetId: preset.id,
        mode: lumenPreset.lumenMode,
        params: mergedLumenParams,
        colors,
        bg: colorBack,
        speed,
        playing: effectivePlaying,
      });
    }, [preset, colors, colorBack, speed, customParams, effectivePlaying, lumenReady, getLumenAPI]);

    useEffect(() => {
      if (preset.engine !== 'lumen') return;
      const api = getLumenAPI();
      if (!api) return;
      api.setNativeUI(lumenNativeUI);
    }, [preset.engine, lumenNativeUI, lumenReady, getLumenAPI]);

    useImperativeHandle(
      ref,
      () => ({
        getSourceCanvas() {
          if (preset.engine === 'static') {
            return null;
          }
          if (preset.engine === 'lumen') {
            const api = getLumenAPI();
            const fromApi = api?.getCanvas();
            if (fromApi) return fromApi;
            try {
              return lumenIframeRef.current?.contentDocument?.querySelector('canvas') ?? null;
            } catch {
              return null;
            }
          }
          if (preset.engine === 'cosmos') {
            return nativeCtrlRef.current?.canvas ?? stageRef.current?.querySelector('canvas') ?? null;
          }
          return stageRef.current?.querySelector('canvas') ?? null;
        },
        isReady() {
          if (preset.engine === 'static') return staticReady;
          if (preset.engine === 'lumen') return Boolean(getLumenAPI()?.isReady(preset.id));
          if (preset.engine === 'cosmos') {
            return Boolean(nativeCtrlRef.current?.isReady());
          }
          if (preset.engine === 'gradient') {
            let ready = false;
            gradientState.current?.scene.traverse((object) => {
              const material = (object as Mesh).material as Material | undefined;
              if (material?.userData?.uTime) ready = true;
            });
            return ready;
          }
          return Boolean(
            (
              stageRef.current?.querySelector('[data-paper-shader]') as
                | (HTMLElement & { paperShaderMount?: unknown })
                | null
            )?.paperShaderMount
          );
        },
        currentTime() {
          if (preset.engine === 'static') return 0;
          if (preset.engine === 'lumen') return getLumenAPI()?.currentPhase() ?? 0;
          if (preset.engine === 'cosmos') {
            return nativeCtrlRef.current?.currentPhase() ?? 0;
          }
          const el = stageRef.current?.querySelector('[data-paper-shader]') as
            | (HTMLElement & { paperShaderMount?: { getCurrentFrame(): number } })
            | null;
          return (el?.paperShaderMount?.getCurrentFrame() ?? 24000) / 1000;
        },
        renderAt(seconds, phase) {
          if (preset.engine === 'static') {
            return;
          }
          if (preset.engine === 'lumen') {
            getLumenAPI()?.renderAt(phase);
            return;
          }
          if (preset.engine === 'cosmos') {
            nativeCtrlRef.current?.renderAt(phase);
            return;
          }
          if (preset.engine === 'gradient') {
            const state = gradientState.current;
            if (!state) throw new Error('3D 引擎仍在加载');
            state.scene.traverse((object) => {
              const material = (object as Mesh).material as Material | undefined;
              if (material?.userData?.uTime) material.userData.uTime.value = seconds;
            });
            state.advance(performance.now(), true);
            state.gl.getContext().finish();
            return;
          }
          const el = stageRef.current?.querySelector('[data-paper-shader]') as
            | (HTMLElement & {
                paperShaderMount?: {
                  setFrame(value: number): void;
                  setUniforms(value: Record<string, number>): void;
                };
              })
            | null;
          el?.paperShaderMount?.setFrame(seconds * 1000);
          if (preset.engine === 'paper' && ROTATIONAL_PAPER_COMPONENTS.has(preset.component)) {
            const baseRot = Number(customParams.rotation ?? preset.params.rotation) || 0;
            // Exact unidirectional 0° -> 360° wrap across the full cycle phase
            el?.paperShaderMount?.setUniforms({ u_rotation: (baseRot + phase * 360) % 360 });
          }
          const canvas = stageRef.current?.querySelector('canvas');
          canvas?.getContext('webgl2')?.finish();
        },
        openLumenNativeExport(kind = 'video') {
          getLumenAPI()?.openNativeExport(kind);
        },
        resetDefaults() {
          if (preset.engine !== 'lumen') return;
          const lumenPreset = preset as LumenPreset;
          getLumenAPI()?.resetPreset({
            presetId: preset.id,
            mode: lumenPreset.lumenMode,
            params: lumenPreset.lumenParams,
            colors: preset.colors,
            bg: preset.colorBack,
            speed: preset.defaultSpeed,
            playing: effectivePlaying,
          });
        },
        isLumenModified() {
          return preset.engine === 'lumen' ? Boolean(getLumenAPI()?.isModified()) : false;
        },
        getLumenLiveState() {
          return preset.engine === 'lumen' ? getLumenAPI()?.getLiveState?.() ?? null : null;
        },
      }),
      [preset, customParams, getLumenAPI, effectivePlaying, staticReady]
    );

    const interactiveLumen = lumenNativeUI || lumenExportInteractive;

    return (
      <div
        ref={stageRef}
        data-wallpaper-stage={preset.id}
        className={`absolute inset-0 overflow-hidden ${
          preset.engine === 'static' ? 'bg-[#000000]' : 'bg-[#090E18]'
        }`}
        style={exportSize ? { width: exportSize.width, height: exportSize.height } : undefined}
      >
        {!exportSize && stageStatus && (
          <div
            role="status"
            className="studio-glass absolute top-1/2 left-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-xl px-4 py-3 text-sm text-slate-300"
          >
            {stageStatus}
          </div>
        )}
        <StageErrorBoundary resetKey={preset.id}>
          {preset.engine === 'paper' && (
            <PaperShaderView
              preset={preset}
              colors={colors}
              colorBack={colorBack}
              hasColorOverride={hasColorOverride}
              speed={effectiveSpeed}
              customParams={customParams}
              maxPixels={exportSize ? exportSize.width * exportSize.height : undefined}
            />
          )}

          {preset.engine === 'lumen' && (
            <iframe
              ref={lumenIframeRef}
              src={
                exportSize
                  ? `/lumen/index.html?embed=1&export=1&width=${exportSize.width}&height=${exportSize.height}`
                  : '/lumen/index.html?embed=1'
              }
              title="LUMEN Shaders Stage"
              onLoad={() => {
                const api = getLumenAPI();
                if (api?.isReady()) {
                  setLumenReady(true);
                }
              }}
              className={`h-full w-full border-0 bg-[#090E18] ${
                interactiveLumen ? 'pointer-events-auto' : 'pointer-events-none'
              }`}
            />
          )}

          {preset.engine === 'gradient' && (
            <ShaderGradientView
              preset={preset}
              colors={colors}
              colorBack={colorBack}
              speed={speed}
              customParams={customParams}
              isPlaying={effectivePlaying}
              exportSize={exportSize}
              onReady={onGradientReady}
            />
          )}

          {preset.engine === 'cosmos' && (
            <NativeWebGL2View
              key="cosmos"
              preset={preset as CosmosPreset}
              colors={colors}
              colorBack={colorBack}
              speed={speed}
              customParams={customParams}
              isPlaying={effectivePlaying}
              exportSize={exportSize}
              onControllerReady={onNativeReady}
            />
          )}

          {preset.engine === 'static' && (
            <StaticWallpaperView
              preset={preset as StaticWallpaperPreset}
              onReadyChange={onStaticReadyChange}
            />
          )}
        </StageErrorBoundary>
      </div>
    );
  }
);

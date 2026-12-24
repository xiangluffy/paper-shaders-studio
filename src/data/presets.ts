import {
  colorPanelsPresets,
  ditheringPresets,
  dotGridPresets,
  dotOrbitPresets,
  flutedGlassPresets,
  gemSmokePresets,
  godRaysPresets,
  grainGradientPresets,
  heatmapPresets,
  liquidMetalPresets,
  meshGradientPresets,
  metaballsPresets,
  neuroNoisePresets,
  perlinNoisePresets,
  pulsingBorderPresets,
  simplexNoisePresets,
  smokeRingPresets,
  spiralPresets,
  swirlPresets,
  voronoiPresets,
  warpPresets,
  waterPresets,
  wavesPresets,
} from '@paper-design/shaders-react';

export type EngineId = 'paper' | 'lumen' | 'gradient' | 'rain' | 'cosmos';

export type PaperComponentName =
  | 'MeshGradient'
  | 'GrainGradient'
  | 'ColorPanels'
  | 'SmokeRing'
  | 'GemSmoke'
  | 'Heatmap'
  | 'Metaballs'
  | 'SimplexNoise'
  | 'DotOrbit'
  | 'Spiral'
  | 'PulsingBorder'
  | 'Dithering'
  | 'LiquidMetal'
  | 'GodRays'
  | 'Warp'
  | 'NeuroNoise'
  | 'Voronoi'
  | 'Swirl'
  | 'Waves'
  | 'PerlinNoise'
  | 'DotGrid'
  | 'FlutedGlass'
  | 'Water';

export type PaperColorMode =
  | 'multi'
  | 'multiNoBack'
  | 'frontBack'
  | 'triad'
  | 'tintBack'
  | 'voronoi'
  | 'dotGrid'
  | 'godRays'
  | 'gemSmoke'
  | 'proceduralImage';

export interface ColorCapability {
  min: 2;
  max: number;
  defaultCount: number;
  fixed?: boolean;
}

export interface BasePreset {
  id: string;
  engine: EngineId;
  group: string;
  codeName: string;
  label: string;
  colors: string[];
  colorBack: string;
  colorCapability: ColorCapability;
  defaultSpeed: number;
}

export interface PaperPreset extends BasePreset {
  engine: 'paper';
  component: PaperComponentName;
  colorMode: PaperColorMode;
  supportsSpeed: boolean;
  imageStyle?: 'aurora' | 'prism' | 'ember' | 'lagoon' | 'heatmap';
  params: Record<string, unknown>;
}

export interface LumenPreset extends BasePreset {
  engine: 'lumen';
  lumenMode: number;
  lumenKey: string;
  lumenParams: Record<string, number | boolean>;
}

export interface GradientPreset extends BasePreset {
  engine: 'gradient';
  gradientType: 'waterPlane' | 'plane' | 'sphere';
  gradientProps: {
    uStrength: number;
    uDensity: number;
    uFrequency: number;
    uAmplitude: number;
    positionX: number;
    positionY: number;
    positionZ: number;
    rotationX: number;
    rotationY: number;
    rotationZ: number;
    cAzimuthAngle: number;
    cPolarAngle: number;
    cDistance: number;
    cameraZoom: number;
    brightness: number;
    reflection: number;
    grain: 'on' | 'off';
    shader: string;
  };
}

export interface RainPreset extends BasePreset {
  engine: 'rain';
  rainParams: {
    rainAmount: number;
    dropScale: number;
    fogBlur: number;
    refraction: number;
    bokehIntensity: number;
    windAngle: number;
    trails: number;
    stormPulse?: number;
    chromaShift?: number;
    seed: number;
  };
}

export interface CosmosPreset extends BasePreset {
  engine: 'cosmos';
  cosmosMode: 'aurora' | 'starfield' | 'nebula' | 'singularity';
  cosmosParams: Record<string, number>;
}

export type WallpaperPreset =
  | PaperPreset
  | LumenPreset
  | GradientPreset
  | RainPreset
  | CosmosPreset;

/** Exact upstream shader color slot upper bounds (never fabricated). */
export const PAPER_COLOR_MAX: Record<PaperComponentName, { max: number; fixed?: boolean }> = {
  MeshGradient: { max: 10 },
  SimplexNoise: { max: 10 },
  SmokeRing: { max: 10 },
  DotOrbit: { max: 10 },
  Heatmap: { max: 10 },
  Swirl: { max: 10 },
  Warp: { max: 10 },
  Metaballs: { max: 8 },
  ColorPanels: { max: 7 },
  GrainGradient: { max: 7 },
  GemSmoke: { max: 6 },
  GodRays: { max: 5 },
  PulsingBorder: { max: 5 },
  Voronoi: { max: 5 },
  NeuroNoise: { max: 3 },
  DotGrid: { max: 3 },
  FlutedGlass: { max: 3 },
  Spiral: { max: 2, fixed: true },
  Dithering: { max: 2, fixed: true },
  LiquidMetal: { max: 2, fixed: true },
  Waves: { max: 2, fixed: true },
  PerlinNoise: { max: 2, fixed: true },
  Water: { max: 2, fixed: true },
};

/** Pure rotational-cycle Paper materials (0° -> 360° exact unidirectional wrap). */
export const ROTATIONAL_PAPER_COMPONENTS = new Set<PaperComponentName>([
  'Waves',
  'DotGrid',
  'FlutedGlass',
]);

export function blendHex(hexA: string, hexB: string, t = 0.5): string {
  const parse = (hex: string): [number, number, number] => {
    const clean = hex.replace('#', '');
    if (clean.length < 6) return [37, 99, 235];
    const num = parseInt(clean.slice(0, 6), 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  };
  const [r1, g1, b1] = parse(hexA);
  const [r2, g2, b2] = parse(hexB);
  const mix = (a: number, b: number) =>
    Math.round(a + (b - a) * t)
      .toString(16)
      .padStart(2, '0');
  return `#${mix(r1, r2)}${mix(g1, g2)}${mix(b1, b2)}`;
}

/**
 * Generates an offline procedural SVG Data URI so image-driven shaders
 * (Heatmap, FlutedGlass, Water) never hit external URLs or taint WebGL canvases.
 */
export function buildProceduralTextureUri(
  colors: string[],
  colorBack: string,
  style: 'aurora' | 'prism' | 'ember' | 'lagoon' | 'heatmap' = 'aurora'
): string {
  const c0 = colors[0] || '#1D4ED8';
  const c1 = colors[1] || '#38BDF8';
  const c2 = colors[2] || blendHex(c0, c1, 0.5);
  const c3 = colors[3] || c1;
  const bg = colorBack && colorBack !== '#00000000' ? colorBack : '#090E18';

  if (style === 'heatmap') {
    return (
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
          <defs>
            <radialGradient id="core" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="#ffffff" stop-opacity="1"/>
              <stop offset="52%" stop-color="#d4d4d4" stop-opacity="0.88"/>
              <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
            </radialGradient>
          </defs>
          <circle cx="256" cy="256" r="196" fill="url(#core)"/>
          <ellipse cx="188" cy="232" rx="112" ry="74" transform="rotate(-24 188 232)" fill="#ffffff" opacity="0.74"/>
          <ellipse cx="326" cy="284" rx="106" ry="68" transform="rotate(20 326 284)" fill="#ffffff" opacity="0.70"/>
        </svg>`
      )
    );
  }

  if (style === 'prism') {
    return (
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 576" width="1024" height="576">
          <defs>
            <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="${bg}"/>
              <stop offset="45%" stop-color="${c0}"/>
              <stop offset="100%" stop-color="${bg}"/>
            </linearGradient>
            <radialGradient id="g1" cx="30%" cy="35%" r="55%">
              <stop offset="0%" stop-color="${c1}" stop-opacity="0.95"/>
              <stop offset="65%" stop-color="${c2}" stop-opacity="0.45"/>
              <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
            </radialGradient>
            <radialGradient id="g2" cx="76%" cy="62%" r="52%">
              <stop offset="0%" stop-color="${c3}" stop-opacity="0.92"/>
              <stop offset="55%" stop-color="${c0}" stop-opacity="0.45"/>
              <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
            </radialGradient>
          </defs>
          <rect width="1024" height="576" fill="url(#bg)"/>
          <rect width="1024" height="576" fill="url(#g1)"/>
          <rect width="1024" height="576" fill="url(#g2)"/>
          <polygon points="140,520 510,56 890,520" fill="${c1}" opacity="0.22"/>
          <circle cx="520" cy="290" r="190" fill="${c2}" opacity="0.24"/>
        </svg>`
      )
    );
  }

  if (style === 'ember') {
    return (
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 576" width="1024" height="576">
          <defs>
            <linearGradient id="base" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stop-color="${bg}"/>
              <stop offset="40%" stop-color="${c0}"/>
              <stop offset="78%" stop-color="${c1}"/>
              <stop offset="100%" stop-color="${c2}"/>
            </linearGradient>
            <radialGradient id="orb" cx="62%" cy="42%" r="48%">
              <stop offset="0%" stop-color="${c3}" stop-opacity="0.95"/>
              <stop offset="50%" stop-color="${c1}" stop-opacity="0.42"/>
              <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
            </radialGradient>
          </defs>
          <rect width="1024" height="576" fill="url(#base)"/>
          <ellipse cx="420" cy="340" rx="440" ry="200" transform="rotate(-14 420 340)" fill="${c0}" opacity="0.55"/>
          <rect width="1024" height="576" fill="url(#orb)"/>
        </svg>`
      )
    );
  }

  if (style === 'lagoon') {
    return (
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 576" width="1024" height="576">
          <defs>
            <linearGradient id="sea" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stop-color="${bg}"/>
              <stop offset="48%" stop-color="${c0}"/>
              <stop offset="100%" stop-color="${c1}"/>
            </linearGradient>
            <radialGradient id="glow1" cx="26%" cy="28%" r="50%">
              <stop offset="0%" stop-color="${c2}" stop-opacity="0.88"/>
              <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
            </radialGradient>
            <radialGradient id="glow2" cx="78%" cy="74%" r="54%">
              <stop offset="0%" stop-color="${c3}" stop-opacity="0.82"/>
              <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
            </radialGradient>
          </defs>
          <rect width="1024" height="576" fill="url(#sea)"/>
          <rect width="1024" height="576" fill="url(#glow1)"/>
          <rect width="1024" height="576" fill="url(#glow2)"/>
          <path d="M0,340 Q260,210 512,320 T1024,270 L1024,576 L0,576 Z" fill="${c1}" opacity="0.32"/>
        </svg>`
      )
    );
  }

  return (
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 576" width="1024" height="576">
        <defs>
          <linearGradient id="sky" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="${bg}"/>
            <stop offset="50%" stop-color="${c0}"/>
            <stop offset="100%" stop-color="${bg}"/>
          </linearGradient>
          <radialGradient id="a1" cx="32%" cy="42%" r="54%">
            <stop offset="0%" stop-color="${c1}" stop-opacity="0.92"/>
            <stop offset="55%" stop-color="${c0}" stop-opacity="0.38"/>
            <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
          </radialGradient>
          <radialGradient id="a2" cx="72%" cy="38%" r="48%">
            <stop offset="0%" stop-color="${c2}" stop-opacity="0.86"/>
            <stop offset="60%" stop-color="${c3}" stop-opacity="0.3"/>
            <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
          </radialGradient>
        </defs>
        <rect width="1024" height="576" fill="url(#sky)"/>
        <rect width="1024" height="576" fill="url(#a1)"/>
        <rect width="1024" height="576" fill="url(#a2)"/>
        <ellipse cx="520" cy="460" rx="460" ry="150" fill="${c1}" opacity="0.24"/>
      </svg>`
    )
  );
}

type OfficialPaperPreset = { name: string; params: Record<string, unknown> };

const LABEL_MAP: Record<string, string> = {
  'MeshGradient:Default': '深海极光',
  'MeshGradient:Ink': '水墨流云',
  'MeshGradient:Purple': '暮紫星云',
  'MeshGradient:Beach': '暖金海湾',
  'GrainGradient:Default': '胶片暗角',
  'GrainGradient:Wave': '胶片颗粒波浪',
  'GrainGradient:Dots': '微粒星斑',
  'GrainGradient:Truchet': '几何流纹',
  'GrainGradient:Ripple': '颗粒涟漪',
  'GrainGradient:Blob': '柔焦光团',
  'ColorPanels:Default': '流动玻璃彩片',
  'ColorPanels:Glass': '棱镜玻璃',
  'ColorPanels:Gradient': '光谱折片',
  'ColorPanels:Opening': '幕启流光',
  'SmokeRing:Default': '午夜烟环',
  'SmokeRing:Line': '细雾流线',
  'SmokeRing:Solar': '日冕烟环',
  'SmokeRing:Cloud': '霓雾星云',
  'GemSmoke:Default': '宝石薄雾',
  'GemSmoke:Fire': '炽焰晶雾',
  'GemSmoke:Fluorescent': '荧光翡翠',
  'GemSmoke:Infrared': '红外棱烟',
  'Heatmap:Default': '热感流光',
  'Heatmap:Sepia': '鎏金热像',
  'Metaballs:Default': '液态融合球',
  'Metaballs:Ink Drops': '墨滴融汇',
  'Metaballs:Solar': '熔日液珠',
  'Metaballs:Background': '柔和气泡场',
  'SimplexNoise:Default': '噪声丝绸',
  'SimplexNoise:Spots': '星点流纹',
  'SimplexNoise:First contact': '深空初遇',
  'SimplexNoise:Bubblegum': '霓虹云波',
  'DotOrbit:Default': '星轨点阵',
  'DotOrbit:Bubbles': '浮光泡泡',
  'DotOrbit:Shine': '微光星尘',
  'DotOrbit:Hallucinatory': '迷幻旋点',
  'Spiral:Default': '极光旋涡',
  'Spiral:Jungle': '幽林螺旋',
  'Spiral:Droplet': '水滴旋纹',
  'Spiral:Swirl': '幻影旋臂',
  'PulsingBorder:Default': '呼吸光环',
  'PulsingBorder:Circle': '脉动圆环',
  'PulsingBorder:Northern lights': '北极光框',
  'PulsingBorder:Solid line': '霓虹细框',
  'Dithering:Default': '球体抖动',
  'Dithering:Warp': '复古抖动光场',
  'Dithering:Sine Wave': '正弦像素波',
  'Dithering:Ripple': '复古涟漪',
  'Dithering:Bugs': '像素星群',
  'Dithering:Swirl': '抖动旋涡',
  'LiquidMetal:Default': '液态菱镜',
  'LiquidMetal:Noir': '暗夜铬银',
  'LiquidMetal:Backdrop': '全域液金',
  'LiquidMetal:Stripes': '流银光环',
  'GodRays:Default': '星穹圣光',
  'GodRays:Warp': '扭曲光柱',
  'GodRays:Linear': '线性丁达尔',
  'GodRays:Ether': '以太辉光',
  'Warp:Default': '时空格纹',
  'Warp:Cauldron Pot': '秘境漩涡',
  'Warp:Live Ink': '流动墨韵',
  'Warp:Kelp': '深海海藻',
  'Warp:Nectar': '琥珀花蜜',
  'Warp:Passion': '绯红扭曲',
  'NeuroNoise:Default': '神经脉络',
  'NeuroNoise:Sensation': '电光感知',
  'NeuroNoise:Bloodstream': '绯红光流',
  'NeuroNoise:Ghost': '幽灵银网',
  'Voronoi:Default': '晶格折射',
  'Voronoi:Lights': '碎光晶壁',
  'Voronoi:Cells': '有机细胞',
  'Voronoi:Bubbles': '液态泡沫',
  'Swirl:Default': '赤焰旋流',
  'Swirl:007': '特工光旋',
  'Swirl:Opening': '序幕彩涡',
  'Swirl:Candy': '糖果旋带',
  'Waves:Default': '极简金浪',
  'Waves:Groovy': '复古律动',
  'Waves:Tangled up': '交织波纹',
  'Waves:Ride the wave': '逐浪线条',
  'PerlinNoise:Default': '紫雾柏林',
  'PerlinNoise:Nintendo Water': '像素水波',
  'PerlinNoise:Moss': '苔藓纹理',
  'PerlinNoise:Worms': '有机丝缕',
  'DotGrid:Default': '星空点格',
  'DotGrid:Triangles': '极简三角阵',
  'DotGrid:Tree line': '林影点阵',
  'DotGrid:Wallpaper': '几何壁纸格',
  'FlutedGlass:Default': '长虹极光',
  'FlutedGlass:Abstract': '棱镜流彩',
  'FlutedGlass:Waves': '波纹长虹',
  'FlutedGlass:Folds': '熔金折玻',
  'Water:Default': '深海焦散',
  'Water:Slow-mo': '静谧慢波',
  'Water:Abstract': '琉璃水影',
  'Water:Streaming': '急流光波',
};

function sanitizeHex(value: unknown, fallback: string): string {
  if (typeof value !== 'string' || !value.startsWith('#')) return fallback;
  if (value.length === 9 && value.endsWith('00')) return fallback;
  return value.length === 9 ? value.slice(0, 7) : value;
}

function slugId(parts: string[]): string {
  return parts
    .join('-')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function sanitizeOfficialParams(raw: Record<string, unknown>): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k === 'image' && typeof v === 'string' && /^https?:\/\//i.test(v)) {
      continue;
    }
    cleaned[k] = v;
  }
  return cleaned;
}

interface PaperCatalogSpec {
  component: PaperComponentName;
  presets: OfficialPaperPreset[];
  colorMode: PaperColorMode;
  supportsSpeed?: boolean;
  customize?: (
    official: OfficialPaperPreset,
    index: number
  ) => {
    colors?: string[];
    colorBack?: string;
    defaultSpeed?: number;
    imageStyle?: PaperPreset['imageStyle'];
    paramOverrides?: Record<string, unknown>;
  };
}

const FLUTED_PALETTES: Array<{
  back: string;
  colors: string[];
  style: PaperPreset['imageStyle'];
}> = [
  { back: '#070C18', colors: ['#154B8A', '#38BDF8', '#6366F1'], style: 'aurora' },
  { back: '#090714', colors: ['#4C1D95', '#38BDF8', '#EC4899'], style: 'prism' },
  { back: '#061016', colors: ['#0E7490', '#22D3EE', '#3B82F6'], style: 'lagoon' },
  { back: '#100806', colors: ['#9A3412', '#F59E0B', '#FB7185'], style: 'ember' },
];

const WATER_PALETTES: Array<{
  back: string;
  colors: string[];
  style: PaperPreset['imageStyle'];
}> = [
  { back: '#060D1A', colors: ['#38BDF8', '#0C4A6E'], style: 'lagoon' },
  { back: '#070B16', colors: ['#60A5FA', '#1E3A8A'], style: 'aurora' },
  { back: '#0A0716', colors: ['#A855F7', '#3B0764'], style: 'prism' },
  { back: '#061214', colors: ['#14B8A6', '#065F46'], style: 'lagoon' },
];

const PAPER_SPECS: PaperCatalogSpec[] = [
  {
    component: 'MeshGradient',
    presets: meshGradientPresets as OfficialPaperPreset[],
    colorMode: 'multiNoBack',
    customize: (_off, idx) =>
      idx === 0
        ? {
            colorBack: '#090E18',
            colors: ['#090E18', '#154B8A', '#1E7EC8', '#3B429F'],
            defaultSpeed: 0.8,
            paramOverrides: {
              distortion: 0.72,
              swirl: 0.28,
              grainMixer: 0.08,
              grainOverlay: 0.06,
              scale: 1.08,
            },
          }
        : {},
  },
  {
    component: 'GrainGradient',
    presets: grainGradientPresets as OfficialPaperPreset[],
    colorMode: 'multi',
  },
  {
    component: 'ColorPanels',
    presets: colorPanelsPresets as OfficialPaperPreset[],
    colorMode: 'multi',
  },
  {
    component: 'SmokeRing',
    presets: smokeRingPresets as OfficialPaperPreset[],
    colorMode: 'multi',
  },
  {
    component: 'GemSmoke',
    presets: gemSmokePresets as OfficialPaperPreset[],
    colorMode: 'gemSmoke',
    customize: (_off, idx) =>
      idx === 0
        ? {
            colorBack: '#070A12',
            colors: ['#2563EB', '#38BDF8', '#C084FC'],
            defaultSpeed: 0.85,
            paramOverrides: {
              colorInner: '#090E18',
              outerGlow: 0.85,
              innerGlow: 0.9,
              scale: 0.85,
            },
          }
        : {},
  },
  {
    component: 'Heatmap',
    presets: heatmapPresets as OfficialPaperPreset[],
    colorMode: 'multi',
    customize: () => ({
      imageStyle: 'heatmap',
      paramOverrides: {
        scale: 1.05,
      },
    }),
  },
  {
    component: 'Metaballs',
    presets: metaballsPresets as OfficialPaperPreset[],
    colorMode: 'multi',
  },
  {
    component: 'SimplexNoise',
    presets: simplexNoisePresets as OfficialPaperPreset[],
    colorMode: 'multiNoBack',
  },
  {
    component: 'DotOrbit',
    presets: dotOrbitPresets as OfficialPaperPreset[],
    colorMode: 'multi',
  },
  {
    component: 'Spiral',
    presets: spiralPresets as OfficialPaperPreset[],
    colorMode: 'frontBack',
  },
  {
    component: 'PulsingBorder',
    presets: pulsingBorderPresets as OfficialPaperPreset[],
    colorMode: 'multi',
  },
  {
    component: 'Dithering',
    presets: ditheringPresets as OfficialPaperPreset[],
    colorMode: 'frontBack',
  },
  {
    component: 'LiquidMetal',
    presets: liquidMetalPresets as OfficialPaperPreset[],
    colorMode: 'tintBack',
    customize: (_off, idx) =>
      idx === 0
        ? {
            colorBack: '#090E18',
            colors: ['#93C5FD', '#090E18'],
            paramOverrides: { scale: 0.85 },
          }
        : {},
  },
  {
    component: 'GodRays',
    presets: godRaysPresets as OfficialPaperPreset[],
    colorMode: 'godRays',
  },
  {
    component: 'Warp',
    presets: warpPresets as OfficialPaperPreset[],
    colorMode: 'multiNoBack',
  },
  {
    component: 'NeuroNoise',
    presets: neuroNoisePresets as OfficialPaperPreset[],
    colorMode: 'triad',
  },
  {
    component: 'Voronoi',
    presets: voronoiPresets as OfficialPaperPreset[],
    colorMode: 'voronoi',
  },
  {
    component: 'Swirl',
    presets: swirlPresets as OfficialPaperPreset[],
    colorMode: 'multi',
  },
  {
    component: 'Waves',
    presets: wavesPresets as OfficialPaperPreset[],
    colorMode: 'frontBack',
    supportsSpeed: false,
  },
  {
    component: 'PerlinNoise',
    presets: perlinNoisePresets as OfficialPaperPreset[],
    colorMode: 'frontBack',
  },
  {
    component: 'DotGrid',
    presets: dotGridPresets as OfficialPaperPreset[],
    colorMode: 'dotGrid',
    supportsSpeed: false,
  },
  {
    component: 'FlutedGlass',
    presets: flutedGlassPresets as OfficialPaperPreset[],
    colorMode: 'proceduralImage',
    customize: (_off, idx) => {
      const pal = FLUTED_PALETTES[idx % FLUTED_PALETTES.length];
      return {
        colorBack: pal.back,
        colors: pal.colors,
        imageStyle: pal.style,
        defaultSpeed: 0.5,
        paramOverrides: {
          fit: 'cover',
          scale: 1,
          colorBack: pal.back,
          highlights: 0.18,
          shadows: 0.3,
        },
      };
    },
  },
  {
    component: 'Water',
    presets: waterPresets as OfficialPaperPreset[],
    colorMode: 'proceduralImage',
    customize: (off, idx) => {
      const pal = WATER_PALETTES[idx % WATER_PALETTES.length];
      const rawSpeed = typeof off.params.speed === 'number' ? off.params.speed : 0.8;
      return {
        colorBack: pal.back,
        colors: pal.colors,
        imageStyle: pal.style,
        defaultSpeed: Math.max(0.2, Math.min(1.6, rawSpeed)),
        paramOverrides: {
          fit: 'cover',
          scale: 1,
          colorBack: pal.back,
          highlights: 0.14,
          caustic: 0.18,
        },
      };
    },
  },
];

function extractSwatches(
  params: Record<string, unknown>,
  colorMode: PaperColorMode,
  maxColors: number
): { colors: string[]; colorBack: string } {
  const colorBack = sanitizeHex(params.colorBack, '#090E18');

  if (Array.isArray(params.colors) && params.colors.length > 0) {
    const cleanList = (params.colors as unknown[])
      .map((c) => sanitizeHex(c, '#3B82F6'))
      .slice(0, maxColors);
    if (cleanList.length < 2) {
      // Upstream single-color preset (e.g. SmokeRing Default): clamp default count to 2
      cleanList.push(blendHex(cleanList[0], '#38BDF8', 0.45));
    }
    return { colors: cleanList, colorBack };
  }

  switch (colorMode) {
    case 'frontBack': {
      const front = sanitizeHex(params.colorFront, '#38BDF8');
      return { colors: [front, colorBack], colorBack };
    }
    case 'triad': {
      const front = sanitizeHex(params.colorFront, '#F8FAFC');
      const mid = sanitizeHex(params.colorMid, '#38BDF8');
      return { colors: [front, mid, colorBack], colorBack };
    }
    case 'tintBack': {
      const tint = sanitizeHex(params.colorTint, '#E2E8F0');
      return { colors: [tint, colorBack], colorBack };
    }
    case 'dotGrid': {
      const fill = sanitizeHex(params.colorFill, '#F8FAFC');
      const stroke = sanitizeHex(params.colorStroke, '#38BDF8');
      return { colors: [fill, stroke, colorBack], colorBack };
    }
    default:
      return { colors: ['#2563EB', '#38BDF8', '#818CF8'].slice(0, maxColors), colorBack };
  }
}

export const PAPER_PRESETS: PaperPreset[] = PAPER_SPECS.flatMap((spec) => {
  const cap = PAPER_COLOR_MAX[spec.component];
  return spec.presets.map((official, idx) => {
    const baseParams = sanitizeOfficialParams(official.params || {});
    const custom = spec.customize ? spec.customize(official, idx) : {};
    const mergedParams = { ...baseParams, ...(custom.paramOverrides || {}) };
    const extracted = extractSwatches(mergedParams, spec.colorMode, cap.max);

    const rawColors = (custom.colors ?? extracted.colors).slice(0, cap.max);
    const colors =
      rawColors.length >= 2
        ? rawColors
        : [rawColors[0] || '#38BDF8', extracted.colorBack || '#090E18'];
    const colorBack = custom.colorBack ?? extracted.colorBack;
    const rawSpeed =
      custom.defaultSpeed ??
      (typeof mergedParams.speed === 'number' && mergedParams.speed > 0
        ? Math.min(2.0, Math.max(0.2, mergedParams.speed))
        : 0.8);

    const labelKey = `${spec.component}:${official.name}`;
    const label = LABEL_MAP[labelKey] ?? official.name;

    const colorCapability: ColorCapability = {
      min: 2,
      max: cap.max,
      defaultCount: Math.max(2, Math.min(cap.max, colors.length)),
      ...(cap.fixed ? { fixed: true } : {}),
    };

    return {
      id: slugId(['paper', spec.component, official.name]),
      engine: 'paper',
      group: spec.component,
      component: spec.component,
      colorMode: spec.colorMode,
      supportsSpeed: spec.supportsSpeed ?? true,
      imageStyle: custom.imageStyle,
      codeName: spec.component,
      label,
      colors,
      colorBack,
      colorCapability,
      defaultSpeed: Number(rawSpeed.toFixed(1)),
      params: mergedParams,
    };
  });
});

// 18 LUMEN Presets: 9 native artistic modes × 2 contrasting moods (2–4 colors)
export const LUMEN_PRESETS: LumenPreset[] = [
  {
    id: 'lumen-chrome-abyss',
    engine: 'lumen',
    group: 'LUMEN · Chrome',
    lumenMode: 0,
    lumenKey: 'chrome',
    codeName: 'LUMEN · Chrome',
    label: '深海液态铬金',
    colorBack: '#030608',
    colors: ['#38BDF8', '#1D4ED8', '#9FD4E8', '#0E3A5C'],
    colorCapability: { min: 2, max: 4, defaultCount: 4 },
    defaultSpeed: 0.8,
    lumenParams: {
      scale: 1.65, complex: 4.1, warp: 1.25, flow: 0.52, stretch: 0.4,
      light: 1.48, gloss: 68, irid: 0.45, glow: 0.32, grain: 0.04,
      contrast: 1.08, sat: 1.12, travel: 0.65, loop: 7.5, seed: 1408,
    },
  },
  {
    id: 'lumen-chrome-inferno',
    engine: 'lumen',
    group: 'LUMEN · Chrome',
    lumenMode: 0,
    lumenKey: 'chrome',
    codeName: 'LUMEN · Chrome',
    label: '熔岩铬银',
    colorBack: '#050507',
    colors: ['#E0220A', '#FF5A1F', '#1F8CFF', '#BFE7FF'],
    colorCapability: { min: 2, max: 4, defaultCount: 4 },
    defaultSpeed: 0.8,
    lumenParams: {
      scale: 1.88, complex: 4.4, warp: 1.55, flow: 0.68, stretch: 0.52,
      light: 1.62, gloss: 82, irid: 0.62, glow: 0.38, grain: 0.05,
      contrast: 1.16, sat: 1.18, travel: 0.72, loop: 7.0, seed: 3192,
    },
  },
  {
    id: 'lumen-silk-aurora',
    engine: 'lumen',
    group: 'LUMEN · Silk',
    lumenMode: 1,
    lumenKey: 'silk',
    codeName: 'LUMEN · Silk',
    label: '极光丝绸波带',
    colorBack: '#070A16',
    colors: ['#60A5FA', '#3B82F6', '#A855F7', '#131D3B'],
    colorCapability: { min: 2, max: 4, defaultCount: 4 },
    defaultSpeed: 0.8,
    lumenParams: {
      scale: 1.55, complex: 3.8, warp: 0.68, flow: 0.36, stretch: 0.24,
      lines: 64, light: 1.35, gloss: 54, irid: 0.38, glow: 0.35,
      grain: 0.04, contrast: 1.06, sat: 1.15, travel: 0.55, loop: 8.0, seed: 2812,
    },
  },
  {
    id: 'lumen-silk-neon',
    engine: 'lumen',
    group: 'LUMEN · Silk',
    lumenMode: 1,
    lumenKey: 'silk',
    codeName: 'LUMEN · Silk',
    label: '霓虹绯缎',
    colorBack: '#040406',
    colors: ['#19E3E3', '#FF2D78', '#FF7A1A', '#7A2DFF'],
    colorCapability: { min: 2, max: 4, defaultCount: 4 },
    defaultSpeed: 0.85,
    lumenParams: {
      scale: 1.72, complex: 4.2, warp: 0.84, flow: 0.48, stretch: 0.32,
      lines: 78, light: 1.48, gloss: 64, irid: 0.54, glow: 0.44,
      grain: 0.035, contrast: 1.12, sat: 1.2, travel: 0.62, loop: 7.2, seed: 5041,
    },
  },
  {
    id: 'lumen-bloom-deep',
    engine: 'lumen',
    group: 'LUMEN · Bloom',
    lumenMode: 2,
    lumenKey: 'bloom',
    codeName: 'LUMEN · Bloom',
    label: '柔焦深海光晕',
    colorBack: '#070C17',
    colors: ['#38BDF8', '#2563EB', '#6366F1', '#0E2447'],
    colorCapability: { min: 2, max: 4, defaultCount: 4 },
    defaultSpeed: 0.75,
    lumenParams: {
      scale: 1.18, complex: 3.5, warp: 0.85, flow: 0.35, soft: 1.22,
      light: 0.45, glow: 0.25, grain: 0.03, contrast: 1.02, sat: 1.08,
      travel: 0.72, loop: 8.5, seed: 3904,
    },
  },
  {
    id: 'lumen-bloom-dusk',
    engine: 'lumen',
    group: 'LUMEN · Bloom',
    lumenMode: 2,
    lumenKey: 'bloom',
    codeName: 'LUMEN · Bloom',
    label: '天鹅绒暮光',
    colorBack: '#08050C',
    colors: ['#FF3D2E', '#FF8C5A', '#5A1EB8', '#1A0A3C'],
    colorCapability: { min: 2, max: 4, defaultCount: 4 },
    defaultSpeed: 0.7,
    lumenParams: {
      scale: 1.32, complex: 3.8, warp: 1.08, flow: 0.42, soft: 1.35,
      light: 0.36, glow: 0.28, grain: 0.04, contrast: 1.04, sat: 1.12,
      travel: 0.82, loop: 9.0, seed: 6420,
    },
  },
  {
    id: 'lumen-aura-rings',
    engine: 'lumen',
    group: 'LUMEN · Aura',
    lumenMode: 3,
    lumenKey: 'aura',
    codeName: 'LUMEN · Aura',
    label: '极光光环',
    colorBack: '#060A15',
    colors: ['#22D3EE', '#3B82F6', '#8B5CF6', '#101B38'],
    colorCapability: { min: 2, max: 4, defaultCount: 4 },
    defaultSpeed: 0.8,
    lumenParams: {
      scale: 1.25, complex: 3.6, warp: 0.62, flow: 0.28, soft: 1.32,
      light: 0.52, glow: 0.34, grain: 0.03, contrast: 1.04, sat: 1.06,
      travel: 0.58, loop: 8.0, seed: 4721,
    },
  },
  {
    id: 'lumen-aura-ultraviolet',
    engine: 'lumen',
    group: 'LUMEN · Aura',
    lumenMode: 3,
    lumenKey: 'aura',
    codeName: 'LUMEN · Aura',
    label: '紫外星环',
    colorBack: '#06040C',
    colors: ['#2440FF', '#8A2BFF', '#E22BD0', '#FF5470'],
    colorCapability: { min: 2, max: 4, defaultCount: 4 },
    defaultSpeed: 0.75,
    lumenParams: {
      scale: 1.42, complex: 3.9, warp: 0.78, flow: 0.34, soft: 1.24,
      light: 0.44, glow: 0.38, grain: 0.035, contrast: 1.06, sat: 1.14,
      travel: 0.68, loop: 8.5, seed: 7105,
    },
  },
  {
    id: 'lumen-rays-tyndall',
    engine: 'lumen',
    group: 'LUMEN · Rays',
    lumenMode: 4,
    lumenKey: 'rays',
    codeName: 'LUMEN · Rays',
    label: '丁达尔深蓝光束',
    colorBack: '#060A14',
    colors: ['#60A5FA', '#2563EB', '#06B6D4', '#0F1B3A'],
    colorCapability: { min: 2, max: 4, defaultCount: 4 },
    defaultSpeed: 0.75,
    lumenParams: {
      scale: 1.15, complex: 3.8, warp: 0.72, lines: 52, glow: 0.42,
      light: 0.88, grain: 0.04, contrast: 1.08, sat: 1.16,
      travel: 0.48, loop: 8.5, seed: 5519,
    },
  },
  {
    id: 'lumen-rays-acid',
    engine: 'lumen',
    group: 'LUMEN · Rays',
    lumenMode: 4,
    lumenKey: 'rays',
    codeName: 'LUMEN · Rays',
    label: '荧光翡翠射线',
    colorBack: '#04070A',
    colors: ['#B8FF2E', '#1FD9A4', '#0A7A5C', '#EAFFD0'],
    colorCapability: { min: 2, max: 4, defaultCount: 4 },
    defaultSpeed: 0.8,
    lumenParams: {
      scale: 1.34, complex: 4.1, warp: 0.88, lines: 68, glow: 0.46,
      light: 0.76, grain: 0.045, contrast: 1.12, sat: 1.18,
      travel: 0.56, loop: 7.8, seed: 8210,
    },
  },
  {
    id: 'lumen-halftone-retro',
    engine: 'lumen',
    group: 'LUMEN · Halftone',
    lumenMode: 5,
    lumenKey: 'halftone',
    codeName: 'LUMEN · Halftone',
    label: '复古赛博半调',
    colorBack: '#070B15',
    colors: ['#38BDF8', '#6366F1', '#EC4899', '#111C38'],
    colorCapability: { min: 2, max: 4, defaultCount: 4 },
    defaultSpeed: 0.85,
    lumenParams: {
      scale: 1.3, complex: 3.6, warp: 0.9, cell: 92, grain: 0.025,
      contrast: 1.06, sat: 1.12, ca: 0.12, travel: 0.68, loop: 7.5, seed: 6188,
    },
  },
  {
    id: 'lumen-halftone-ghost',
    engine: 'lumen',
    group: 'LUMEN · Halftone',
    lumenMode: 5,
    lumenKey: 'halftone',
    codeName: 'LUMEN · Halftone',
    label: '幽灵单色网点',
    colorBack: '#030304',
    colors: ['#F2F2F4', '#9A9AA6', '#3C3C46', '#C8C8D2'],
    colorCapability: { min: 2, max: 4, defaultCount: 4 },
    defaultSpeed: 0.75,
    lumenParams: {
      scale: 1.52, complex: 3.9, warp: 1.12, cell: 118, grain: 0.03,
      contrast: 1.12, sat: 0.95, ca: 0.06, travel: 0.6, loop: 8.2, seed: 2944,
    },
  },
  {
    id: 'lumen-glyphs-signal',
    engine: 'lumen',
    group: 'LUMEN · Glyphs',
    lumenMode: 6,
    lumenKey: 'glyphs',
    codeName: 'LUMEN · Glyphs',
    label: '深蓝数据图腾',
    colorBack: '#050912',
    colors: ['#22D3EE', '#3B82F6', '#6366F1', '#0A1933'],
    colorCapability: { min: 2, max: 4, defaultCount: 4 },
    defaultSpeed: 0.85,
    lumenParams: {
      scale: 1.18, complex: 4.0, warp: 0.92, cell: 108, glow: 0.56,
      grain: 0.05, contrast: 1.14, sat: 1.2, ca: 0.24, vig: 0.35,
      travel: 0.62, loop: 7.0, seed: 7342,
    },
  },
  {
    id: 'lumen-glyphs-telemetry',
    engine: 'lumen',
    group: 'LUMEN · Glyphs',
    lumenMode: 6,
    lumenKey: 'glyphs',
    codeName: 'LUMEN · Glyphs',
    label: '赤红遥测矩阵',
    colorBack: '#0A0202',
    colors: ['#FF2414', '#C81204', '#FF7A5C', '#5C0A02'],
    colorCapability: { min: 2, max: 4, defaultCount: 4 },
    defaultSpeed: 0.9,
    lumenParams: {
      scale: 1.36, complex: 4.3, warp: 1.15, cell: 126, glow: 0.62,
      grain: 0.06, contrast: 1.18, sat: 1.22, ca: 0.32, vig: 0.42,
      travel: 0.7, loop: 6.5, seed: 9120,
    },
  },
  {
    id: 'lumen-reeded-ember',
    engine: 'lumen',
    group: 'LUMEN · Reeded',
    lumenMode: 7,
    lumenKey: 'reeded',
    codeName: 'LUMEN · Reeded',
    label: '余烬长虹玻璃',
    colorBack: '#070403',
    colors: ['#FF6A00', '#FFB347', '#A81C00', '#3D0C02'],
    colorCapability: { min: 2, max: 4, defaultCount: 4 },
    defaultSpeed: 0.8,
    lumenParams: {
      scale: 0.86, complex: 5.4, warp: 1.06, flow: 0.24, stretch: -0.08,
      light: 1.12, gloss: 46, irid: 0.05, glow: 0.42, lines: 66,
      grain: 0.024, ca: 0.02, vig: 0.12, soft: 1.12, travel: 0.7,
      loop: 7.5, seed: 9015,
    },
  },
  {
    id: 'lumen-reeded-tangerine',
    engine: 'lumen',
    group: 'LUMEN · Reeded',
    lumenMode: 7,
    lumenKey: 'reeded',
    codeName: 'LUMEN · Reeded',
    label: '冷灰暖橙压花',
    colorBack: '#12151C',
    colors: ['#FF7A14', '#E8E4DC', '#3A3E46', '#FFB066'],
    colorCapability: { min: 2, max: 4, defaultCount: 4 },
    defaultSpeed: 0.75,
    lumenParams: {
      scale: 1.12, complex: 4.6, warp: 1.24, flow: 0.34, stretch: 0.08,
      light: 0.96, gloss: 52, irid: 0.12, glow: 0.32, lines: 54,
      grain: 0.03, ca: 0.05, vig: 0.14, soft: 1.05, travel: 0.78,
      loop: 8.2, seed: 4088,
    },
  },
  {
    id: 'lumen-mosaic-bloom',
    engine: 'lumen',
    group: 'LUMEN · Mosaic',
    lumenMode: 8,
    lumenKey: 'mosaic',
    codeName: 'LUMEN · Mosaic',
    label: '深蓝像素光斑',
    colorBack: '#070B14',
    colors: ['#38BDF8', '#3B82F6', '#A855F7', '#0F1F42'],
    colorCapability: { min: 2, max: 4, defaultCount: 4 },
    defaultSpeed: 0.8,
    lumenParams: {
      scale: 1.12, complex: 3.5, warp: 0.78, cell: 74, soft: 1.1,
      grain: 0.025, contrast: 1.06, sat: 1.12, travel: 0.72, loop: 8.0, seed: 8420,
    },
  },
  {
    id: 'lumen-mosaic-solar',
    engine: 'lumen',
    group: 'LUMEN · Mosaic',
    lumenMode: 8,
    lumenKey: 'mosaic',
    codeName: 'LUMEN · Mosaic',
    label: '日耀像素彩窗',
    colorBack: '#0C0706',
    colors: ['#E8401C', '#FF8A2A', '#FFC04A', '#A82408'],
    colorCapability: { min: 2, max: 4, defaultCount: 4 },
    defaultSpeed: 0.85,
    lumenParams: {
      scale: 1.28, complex: 3.8, warp: 0.94, cell: 88, soft: 1.02,
      grain: 0.03, contrast: 1.1, sat: 1.16, travel: 0.8, loop: 7.4, seed: 6731,
    },
  },
];

// 12 ShaderGradient 3D fluid presets (2–3 colors, all lightType="3d" offline)
export const GRADIENT_PRESETS: GradientPreset[] = [
  {
    id: 'gradient-midnight-water',
    engine: 'gradient',
    group: 'Gradient · waterPlane',
    gradientType: 'waterPlane',
    codeName: 'waterPlane',
    label: '午夜液态蓝',
    colorBack: '#070B16',
    colors: ['#0B1F4D', '#2563EB', '#38BDF8'],
    colorCapability: { min: 2, max: 3, defaultCount: 3 },
    defaultSpeed: 0.8,
    gradientProps: {
      uStrength: 3.2, uDensity: 1.4, uFrequency: 5.2, uAmplitude: 0,
      positionX: 0, positionY: 0, positionZ: 0,
      rotationX: 52, rotationY: 0, rotationZ: -45,
      cAzimuthAngle: 180, cPolarAngle: 82, cDistance: 2.8, cameraZoom: 1,
      brightness: 1.1, reflection: 0.2, grain: 'on', shader: 'defaults',
    },
  },
  {
    id: 'gradient-amber-dusk',
    engine: 'gradient',
    group: 'Gradient · plane',
    gradientType: 'plane',
    codeName: 'plane',
    label: '琥珀暮光',
    colorBack: '#120A07',
    colors: ['#1E112A', '#B45309', '#F59E0B'],
    colorCapability: { min: 2, max: 3, defaultCount: 3 },
    defaultSpeed: 0.75,
    gradientProps: {
      uStrength: 3.6, uDensity: 1.35, uFrequency: 4.8, uAmplitude: 1.2,
      positionX: -0.2, positionY: 0, positionZ: 0,
      rotationX: 0, rotationY: 10, rotationZ: 45,
      cAzimuthAngle: 175, cPolarAngle: 95, cDistance: 3.1, cameraZoom: 1,
      brightness: 1.05, reflection: 0.15, grain: 'on', shader: 'defaults',
    },
  },
  {
    id: 'gradient-aurora-sphere',
    engine: 'gradient',
    group: 'Gradient · sphere',
    gradientType: 'sphere',
    codeName: 'sphere',
    label: '极光玻璃球',
    colorBack: '#060A16',
    colors: ['#1E3A8A', '#38BDF8', '#8B5CF6'],
    colorCapability: { min: 2, max: 3, defaultCount: 3 },
    defaultSpeed: 0.8,
    gradientProps: {
      uStrength: 1.8, uDensity: 1.6, uFrequency: 4.4, uAmplitude: 2.4,
      positionX: 0, positionY: 0, positionZ: 0,
      rotationX: 0, rotationY: 12, rotationZ: 28,
      cAzimuthAngle: 180, cPolarAngle: 88, cDistance: 3.6, cameraZoom: 9.2,
      brightness: 1.2, reflection: 0.28, grain: 'on', shader: 'defaults',
    },
  },
  {
    id: 'gradient-cyber-cyan',
    engine: 'gradient',
    group: 'Gradient · waterPlane',
    gradientType: 'waterPlane',
    codeName: 'waterPlane',
    label: '赛博青紫',
    colorBack: '#080716',
    colors: ['#06B6D4', '#4F46E5', '#9333EA'],
    colorCapability: { min: 2, max: 3, defaultCount: 3 },
    defaultSpeed: 0.85,
    gradientProps: {
      uStrength: 3.8, uDensity: 1.55, uFrequency: 5.5, uAmplitude: 0,
      positionX: 0, positionY: -0.1, positionZ: 0,
      rotationX: 46, rotationY: 14, rotationZ: -38,
      cAzimuthAngle: 185, cPolarAngle: 78, cDistance: 2.9, cameraZoom: 1,
      brightness: 1.15, reflection: 0.22, grain: 'on', shader: 'defaults',
    },
  },
  {
    id: 'gradient-mist-silver',
    engine: 'gradient',
    group: 'Gradient · plane',
    gradientType: 'plane',
    codeName: 'plane',
    label: '极简雾银',
    colorBack: '#090D14',
    colors: ['#0F172A', '#475569', '#94A3B8'],
    colorCapability: { min: 2, max: 3, defaultCount: 3 },
    defaultSpeed: 0.65,
    gradientProps: {
      uStrength: 2.6, uDensity: 1.15, uFrequency: 4.2, uAmplitude: 1.0,
      positionX: 0, positionY: 0, positionZ: 0,
      rotationX: 18, rotationY: -12, rotationZ: 30,
      cAzimuthAngle: 180, cPolarAngle: 92, cDistance: 3.2, cameraZoom: 1,
      brightness: 1.08, reflection: 0.18, grain: 'on', shader: 'defaults',
    },
  },
  {
    id: 'gradient-deep-prism',
    engine: 'gradient',
    group: 'Gradient · waterPlane',
    gradientType: 'waterPlane',
    codeName: 'waterPlane',
    label: '深蓝棱镜',
    colorBack: '#040814',
    colors: ['#0A193A', '#1D4ED8', '#22D3EE'],
    colorCapability: { min: 2, max: 3, defaultCount: 3 },
    defaultSpeed: 0.75,
    gradientProps: {
      uStrength: 4.1, uDensity: 1.8, uFrequency: 5.8, uAmplitude: 0,
      positionX: 0.1, positionY: -0.15, positionZ: 0,
      rotationX: 58, rotationY: -18, rotationZ: -62,
      cAzimuthAngle: 170, cPolarAngle: 74, cDistance: 2.6, cameraZoom: 1,
      brightness: 1.18, reflection: 0.26, grain: 'on', shader: 'defaults',
    },
  },
  {
    id: 'gradient-molten-silk',
    engine: 'gradient',
    group: 'Gradient · plane',
    gradientType: 'plane',
    codeName: 'plane',
    label: '熔岩丝绸',
    colorBack: '#140606',
    colors: ['#3B0A12', '#DC2626', '#FB923C'],
    colorCapability: { min: 2, max: 3, defaultCount: 3 },
    defaultSpeed: 0.8,
    gradientProps: {
      uStrength: 3.9, uDensity: 1.48, uFrequency: 5.1, uAmplitude: 1.5,
      positionX: 0, positionY: 0.1, positionZ: 0,
      rotationX: 28, rotationY: 22, rotationZ: -25,
      cAzimuthAngle: 192, cPolarAngle: 86, cDistance: 2.9, cameraZoom: 1,
      brightness: 1.12, reflection: 0.2, grain: 'on', shader: 'defaults',
    },
  },
  {
    id: 'gradient-emerald-sphere',
    engine: 'gradient',
    group: 'Gradient · sphere',
    gradientType: 'sphere',
    codeName: 'sphere',
    label: '极光翡翠',
    colorBack: '#041010',
    colors: ['#064E3B', '#10B981', '#38BDF8'],
    colorCapability: { min: 2, max: 3, defaultCount: 3 },
    defaultSpeed: 0.75,
    gradientProps: {
      uStrength: 2.1, uDensity: 1.75, uFrequency: 4.9, uAmplitude: 2.8,
      positionX: 0, positionY: 0, positionZ: 0,
      rotationX: 16, rotationY: -20, rotationZ: 40,
      cAzimuthAngle: 185, cPolarAngle: 84, cDistance: 3.5, cameraZoom: 9.0,
      brightness: 1.18, reflection: 0.26, grain: 'on', shader: 'defaults',
    },
  },
  {
    id: 'gradient-twilight-violet',
    engine: 'gradient',
    group: 'Gradient · plane',
    gradientType: 'plane',
    codeName: 'plane',
    label: '暮紫光晕',
    colorBack: '#0C0618',
    colors: ['#1E1B4B', '#7C3AED', '#EC4899'],
    colorCapability: { min: 2, max: 3, defaultCount: 3 },
    defaultSpeed: 0.7,
    gradientProps: {
      uStrength: 3.3, uDensity: 1.28, uFrequency: 4.5, uAmplitude: 1.1,
      positionX: -0.1, positionY: 0, positionZ: 0,
      rotationX: -14, rotationY: 16, rotationZ: 60,
      cAzimuthAngle: 178, cPolarAngle: 96, cDistance: 3.0, cameraZoom: 1,
      brightness: 1.14, reflection: 0.18, grain: 'on', shader: 'defaults',
    },
  },
  {
    id: 'gradient-obsidian-gold',
    engine: 'gradient',
    group: 'Gradient · waterPlane',
    gradientType: 'waterPlane',
    codeName: 'waterPlane',
    label: '黑曜石金',
    colorBack: '#0B0907',
    colors: ['#18181B', '#A16207', '#FACC15'],
    colorCapability: { min: 2, max: 3, defaultCount: 3 },
    defaultSpeed: 0.7,
    gradientProps: {
      uStrength: 3.0, uDensity: 1.32, uFrequency: 4.9, uAmplitude: 0,
      positionX: 0, positionY: 0, positionZ: 0,
      rotationX: 48, rotationY: 8, rotationZ: -32,
      cAzimuthAngle: 180, cPolarAngle: 80, cDistance: 2.85, cameraZoom: 1,
      brightness: 1.06, reflection: 0.24, grain: 'on', shader: 'defaults',
    },
  },
  {
    id: 'gradient-neon-tidal',
    engine: 'gradient',
    group: 'Gradient · sphere',
    gradientType: 'sphere',
    codeName: 'sphere',
    label: '霓虹海浪',
    colorBack: '#070618',
    colors: ['#2563EB', '#06B6D4', '#F43F5E'],
    colorCapability: { min: 2, max: 3, defaultCount: 3 },
    defaultSpeed: 0.9,
    gradientProps: {
      uStrength: 2.4, uDensity: 1.9, uFrequency: 5.2, uAmplitude: 3.1,
      positionX: 0, positionY: 0, positionZ: 0,
      rotationX: -22, rotationY: 28, rotationZ: 18,
      cAzimuthAngle: 176, cPolarAngle: 92, cDistance: 3.4, cameraZoom: 8.8,
      brightness: 1.22, reflection: 0.3, grain: 'on', shader: 'defaults',
    },
  },
  {
    id: 'gradient-frost-minimal',
    engine: 'gradient',
    group: 'Gradient · plane',
    gradientType: 'plane',
    codeName: 'plane',
    label: '冷白极简',
    colorBack: '#0E1525',
    colors: ['#1E293B', '#64748B', '#E2E8F0'],
    colorCapability: { min: 2, max: 3, defaultCount: 3 },
    defaultSpeed: 0.6,
    gradientProps: {
      uStrength: 2.2, uDensity: 1.08, uFrequency: 3.9, uAmplitude: 0.9,
      positionX: 0, positionY: 0, positionZ: 0,
      rotationX: 12, rotationY: -8, rotationZ: 18,
      cAzimuthAngle: 182, cPolarAngle: 90, cDistance: 3.3, cameraZoom: 1,
      brightness: 1.15, reflection: 0.16, grain: 'on', shader: 'defaults',
    },
  },
];

// 6 Rainy Night Glass Window Presets (WebGL2 optical raindrop refraction + bokeh + optional user photo)
export const RAIN_PRESETS: RainPreset[] = [
  {
    id: 'rain-tokyo-neon',
    engine: 'rain',
    group: '雨夜玻璃窗 · Rain',
    codeName: 'Rain',
    label: '东京雨夜霓虹',
    colorBack: '#060914',
    colors: ['#00E5FF', '#FF2E93', '#FFB020', '#3B82F6', '#7C3AED'],
    colorCapability: { min: 2, max: 5, defaultCount: 5 },
    defaultSpeed: 0.8,
    rainParams: {
      rainAmount: 0.95,
      dropScale: 1.05,
      fogBlur: 0.62,
      refraction: 1.25,
      bokehIntensity: 1.22,
      windAngle: -0.04,
      trails: 0.85,
      stormPulse: 0,
      chromaShift: 0.35,
      seed: 1.7,
    },
  },
  {
    id: 'rain-midnight-quiet',
    engine: 'rain',
    group: '雨夜玻璃窗 · Rain',
    codeName: 'Rain',
    label: '深夜静谧雨窗',
    colorBack: '#050912',
    colors: ['#3B82F6', '#60A5FA', '#94A3B8', '#1E3A8A'],
    colorCapability: { min: 2, max: 5, defaultCount: 4 },
    defaultSpeed: 0.7,
    rainParams: {
      rainAmount: 0.68,
      dropScale: 0.92,
      fogBlur: 0.72,
      refraction: 1.05,
      bokehIntensity: 0.78,
      windAngle: 0.0,
      trails: 0.75,
      stormPulse: 0,
      chromaShift: 0.08,
      seed: 4.3,
    },
  },
  {
    id: 'rain-warm-cafe',
    engine: 'rain',
    group: '雨夜玻璃窗 · Rain',
    codeName: 'Rain',
    label: '暖冬咖啡馆窗',
    colorBack: '#100A07',
    colors: ['#F59E0B', '#FB923C', '#FDE68A', '#92400E'],
    colorCapability: { min: 2, max: 5, defaultCount: 4 },
    defaultSpeed: 0.6,
    rainParams: {
      rainAmount: 0.62,
      dropScale: 1.32,
      fogBlur: 0.82,
      refraction: 1.18,
      bokehIntensity: 1.12,
      windAngle: 0.02,
      trails: 0.88,
      stormPulse: 0,
      chromaShift: 0.05,
      seed: 7.9,
    },
  },
  {
    id: 'rain-cyber-downpour',
    engine: 'rain',
    group: '雨夜玻璃窗 · Rain',
    codeName: 'Rain',
    label: '赛博霓虹骤雨',
    colorBack: '#050412',
    colors: ['#22D3EE', '#E879F9', '#F43F5E', '#6366F1'],
    colorCapability: { min: 2, max: 5, defaultCount: 4 },
    defaultSpeed: 1.1,
    rainParams: {
      rainAmount: 1.28,
      dropScale: 0.88,
      fogBlur: 0.48,
      refraction: 1.55,
      bokehIntensity: 1.38,
      windAngle: -0.22,
      trails: 0.92,
      stormPulse: 0,
      chromaShift: 0.85,
      seed: 12.4,
    },
  },
  {
    id: 'rain-forest-mist',
    engine: 'rain',
    group: '雨夜玻璃窗 · Rain',
    codeName: 'Rain',
    label: '森林薄雾细雨',
    colorBack: '#050E0C',
    colors: ['#34D399', '#2DD4BF', '#93C5FD', '#0F766E'],
    colorCapability: { min: 2, max: 5, defaultCount: 4 },
    defaultSpeed: 0.65,
    rainParams: {
      rainAmount: 0.56,
      dropScale: 0.84,
      fogBlur: 0.86,
      refraction: 0.95,
      bokehIntensity: 0.68,
      windAngle: 0.04,
      trails: 0.65,
      stormPulse: 0,
      chromaShift: 0.0,
      seed: 19.1,
    },
  },
  {
    id: 'rain-storm-thunder',
    engine: 'rain',
    group: '雨夜玻璃窗 · Rain',
    codeName: 'Rain',
    label: '风暴夜雨远雷',
    colorBack: '#04080F',
    colors: ['#38BDF8', '#94A3B8', '#CBD5E1', '#1E40AF'],
    colorCapability: { min: 2, max: 5, defaultCount: 4 },
    defaultSpeed: 1.2,
    rainParams: {
      rainAmount: 1.36,
      dropScale: 0.96,
      fogBlur: 0.54,
      refraction: 1.38,
      bokehIntensity: 0.62,
      windAngle: -0.26,
      trails: 0.95,
      stormPulse: 1.0,
      chromaShift: 0.15,
      seed: 25.8,
    },
  },
];

// 6 OLED Deep Space & Volumetric Aurora Presets (3 Aurora + 2 Deep Space/Nebula + 1 Singularity)
export const COSMOS_PRESETS: CosmosPreset[] = [
  {
    id: 'cosmos-aurora-iceland',
    engine: 'cosmos',
    group: '极光帷幕 · Aurora',
    cosmosMode: 'aurora',
    codeName: 'Aurora',
    label: '冰岛翡翠极光',
    colorBack: '#02050B',
    colors: ['#10B981', '#22D3EE', '#8B5CF6', '#34D399'],
    colorCapability: { min: 2, max: 5, defaultCount: 4 },
    defaultSpeed: 0.7,
    cosmosParams: {
      curtainLayers: 3.0,
      foldScale: 1.1,
      shimmer: 0.85,
      starDensity: 1.05,
      horizonGlow: 0.75,
      elevation: 0.48,
      seed: 1.4,
    },
  },
  {
    id: 'cosmos-aurora-midnight',
    engine: 'cosmos',
    group: '极光帷幕 · Aurora',
    cosmosMode: 'aurora',
    codeName: 'Aurora',
    label: '午夜蓝紫极光',
    colorBack: '#030612',
    colors: ['#38BDF8', '#3B82F6', '#818CF8', '#A855F7'],
    colorCapability: { min: 2, max: 5, defaultCount: 4 },
    defaultSpeed: 0.75,
    cosmosParams: {
      curtainLayers: 3.2,
      foldScale: 0.95,
      shimmer: 0.95,
      starDensity: 1.15,
      horizonGlow: 0.65,
      elevation: 0.52,
      seed: 5.2,
    },
  },
  {
    id: 'cosmos-aurora-storm',
    engine: 'cosmos',
    group: '极光帷幕 · Aurora',
    cosmosMode: 'aurora',
    codeName: 'Aurora',
    label: '太阳磁暴极光',
    colorBack: '#06030D',
    colors: ['#F43F5E', '#D946EF', '#10B981', '#FB7185'],
    colorCapability: { min: 2, max: 5, defaultCount: 4 },
    defaultSpeed: 0.9,
    cosmosParams: {
      curtainLayers: 3.6,
      foldScale: 1.38,
      shimmer: 1.25,
      starDensity: 0.95,
      horizonGlow: 0.9,
      elevation: 0.56,
      seed: 9.7,
    },
  },
  {
    id: 'cosmos-star-voyage',
    engine: 'cosmos',
    group: '深空星云 · Cosmos',
    cosmosMode: 'starfield',
    codeName: 'Cosmos',
    label: '深空星海穿梭',
    colorBack: '#02040A',
    colors: ['#60A5FA', '#38BDF8', '#E0F2FE', '#818CF8'],
    colorCapability: { min: 2, max: 5, defaultCount: 4 },
    defaultSpeed: 0.8,
    cosmosParams: {
      starDensity: 1.15,
      depthLayers: 8.0,
      nebulaIntensity: 0.65,
      twinkle: 0.85,
      glow: 1.05,
      coreScale: 1.0,
      seed: 3.3,
    },
  },
  {
    id: 'cosmos-orion-nebula',
    engine: 'cosmos',
    group: '深空星云 · Cosmos',
    cosmosMode: 'nebula',
    codeName: 'Cosmos',
    label: '猎户座星云',
    colorBack: '#03040A',
    colors: ['#F472B6', '#6366F1', '#38BDF8', '#C084FC'],
    colorCapability: { min: 2, max: 5, defaultCount: 4 },
    defaultSpeed: 0.65,
    cosmosParams: {
      starDensity: 1.1,
      depthLayers: 6.0,
      nebulaIntensity: 1.18,
      twinkle: 0.8,
      glow: 1.15,
      coreScale: 1.05,
      seed: 7.8,
    },
  },
  {
    id: 'cosmos-singularity-ring',
    engine: 'cosmos',
    group: '引力奇点 · Cosmos',
    cosmosMode: 'singularity',
    codeName: 'Cosmos',
    label: '奇点引力光环',
    colorBack: '#020307',
    colors: ['#F59E0B', '#FB923C', '#38BDF8', '#FEF3C7'],
    colorCapability: { min: 2, max: 5, defaultCount: 4 },
    defaultSpeed: 0.75,
    cosmosParams: {
      starDensity: 1.0,
      depthLayers: 6.0,
      nebulaIntensity: 1.15,
      twinkle: 0.7,
      glow: 1.2,
      coreScale: 1.05,
      seed: 11.2,
    },
  },
];

export const ALL_PRESETS: WallpaperPreset[] = [
  ...PAPER_PRESETS,
  ...LUMEN_PRESETS,
  ...GRADIENT_PRESETS,
  ...RAIN_PRESETS,
  ...COSMOS_PRESETS,
];

export const PRESET_BY_ID: Record<string, WallpaperPreset> = Object.fromEntries(
  ALL_PRESETS.map((p) => [p.id, p])
);

export const PRESET_INDEX_BY_ID: Record<string, number> = Object.fromEntries(
  ALL_PRESETS.map((p, idx) => [p.id, idx])
);

export const ENGINE_META: Record<EngineId, { label: string; count: number; firstIndex: number }> = {
  paper: { label: 'Paper', count: PAPER_PRESETS.length, firstIndex: 0 },
  lumen: { label: 'LUMEN', count: LUMEN_PRESETS.length, firstIndex: PAPER_PRESETS.length },
  gradient: {
    label: 'Gradient',
    count: GRADIENT_PRESETS.length,
    firstIndex: PAPER_PRESETS.length + LUMEN_PRESETS.length,
  },
  rain: {
    label: '雨夜',
    count: RAIN_PRESETS.length,
    firstIndex: PAPER_PRESETS.length + LUMEN_PRESETS.length + GRADIENT_PRESETS.length,
  },
  cosmos: {
    label: '深空',
    count: COSMOS_PRESETS.length,
    firstIndex:
      PAPER_PRESETS.length +
      LUMEN_PRESETS.length +
      GRADIENT_PRESETS.length +
      RAIN_PRESETS.length,
  },
};

const CURATED_DARK_PALETTES: Array<{ back: string; colors: string[] }> = [
  { back: '#080D18', colors: ['#0D2754', '#2563EB', '#38BDF8', '#6366F1'] },
  { back: '#090714', colors: ['#2E1065', '#6D28D9', '#38BDF8', '#C084FC'] },
  { back: '#051014', colors: ['#064E3B', '#0D9488', '#22D3EE', '#38BDF8'] },
  { back: '#12080A', colors: ['#4C0519', '#BE123C', '#FB7185', '#F59E0B'] },
  { back: '#0A0914', colors: ['#1E1B4B', '#4338CA', '#06B6D4', '#818CF8'] },
  { back: '#0C0A08', colors: ['#451A03', '#B45309', '#F59E0B', '#FDE68A'] },
  { back: '#060D12', colors: ['#0C4A6E', '#0284C7', '#14B8A6', '#7DD3FC'] },
  { back: '#0E0712', colors: ['#3B0764', '#9333EA', '#EC4899', '#60A5FA'] },
  { back: '#080C12', colors: ['#0F172A', '#334155', '#64748B', '#93C5FD'] },
  { back: '#071210', colors: ['#065F46', '#10B981', '#34D399', '#0EA5E9'] },
  { back: '#0B0816', colors: ['#1D4ED8', '#7C3AED', '#22D3EE', '#F472B6'] },
  { back: '#0E0A07', colors: ['#7C2D12', '#EA580C', '#FB923C', '#FBBF24'] },
];

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const light = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;
  let r = 0, g = 0, b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function hexToHsl(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length < 6) return [217, 78, 52];
  const num = parseInt(clean.slice(0, 6), 16);
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [217, 20, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s * 100, l * 100];
}

let lastCuratedIndex = -1;

/**
 * Generates a cohesive dark atmospheric palette of exact length `count` (2..10).
 */
export function generateHarmoniousPalette(count: number): { colorBack: string; colors: string[] } {
  const desiredCount = Math.max(2, Math.min(10, Math.round(count)));

  if (desiredCount <= 4 && Math.random() < 0.55) {
    let idx = Math.floor(Math.random() * CURATED_DARK_PALETTES.length);
    if (idx === lastCuratedIndex) {
      idx = (idx + 1) % CURATED_DARK_PALETTES.length;
    }
    lastCuratedIndex = idx;
    const picked = CURATED_DARK_PALETTES[idx];
    if (desiredCount === 2) {
      // Pick bright accent + deep anchor for clear contrast in 2-color mode
      return { colorBack: picked.back, colors: [picked.colors[2], picked.back] };
    }
    return {
      colorBack: picked.back,
      colors: picked.colors.slice(0, desiredCount),
    };
  }

  const baseHue = Math.floor(Math.random() * 360);
  const spread = 20 + Math.floor(Math.random() * 38);
  const colorBack = hslToHex(baseHue, 42, 6);

  if (desiredCount === 2) {
    return {
      colorBack,
      colors: [hslToHex(baseHue + spread, 84, 60), colorBack],
    };
  }

  const colors: string[] = [];
  for (let i = 0; i < desiredCount; i++) {
    const t = desiredCount === 1 ? 0 : i / (desiredCount - 1);
    const hueOffset =
      i === desiredCount - 1 && desiredCount >= 4
        ? spread * 1.9 + (Math.random() < 0.5 ? 0 : 120)
        : t * spread * 1.75;
    const sat = 66 + Math.sin(t * Math.PI) * 20;
    const light = 24 + t * 38;
    colors.push(hslToHex(baseHue + hueOffset, sat, light));
  }
  return { colorBack, colors };
}

/**
 * Resizes an existing color palette to `nextCount` strictly clamped within `capability`.
 * Growing derives harmonious new colors in the current palette's HSL hue family.
 */
export function resizePalette(
  currentColors: string[],
  nextCount: number,
  capability: ColorCapability
): string[] {
  const target = Math.max(capability.min, Math.min(capability.max, Math.round(nextCount)));
  if (currentColors.length === target) return currentColors.slice();
  if (currentColors.length > target) {
    return currentColors.slice(0, target);
  }
  const out = currentColors.slice();
  const anchor = out[out.length - 1] || '#3B82F6';
  const [baseH, baseS, baseL] = hexToHsl(anchor);
  while (out.length < target) {
    const step = out.length - currentColors.length + 1;
    const nextH = (baseH + step * 28) % 360;
    const nextS = Math.max(48, Math.min(88, baseS + (step % 2 === 0 ? -8 : 10)));
    const nextL = Math.max(24, Math.min(68, baseL + (step % 2 === 0 ? 12 : -10)));
    out.push(hslToHex(nextH, nextS, nextL));
  }
  return out;
}

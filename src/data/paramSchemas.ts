import type { PaperComponentName, WallpaperPreset } from './presets';

export interface ParamFieldSchema {
  key: string;
  label: string;
  kind: 'range' | 'select' | 'boolean';
  min?: number;
  max?: number;
  step?: number;
  options?: Array<{ value: string | number; label: string }>;
}

const SCALE_FIELD: ParamFieldSchema = {
  key: 'scale',
  label: '缩放比例',
  kind: 'range',
  min: 0.3,
  max: 2.5,
  step: 0.05,
};

export const PAPER_PARAM_SCHEMAS: Record<PaperComponentName, ParamFieldSchema[]> = {
  MeshGradient: [
    { key: 'distortion', label: '扭曲强度', kind: 'range', min: 0, max: 1.5, step: 0.02 },
    { key: 'swirl', label: '旋涡力度', kind: 'range', min: 0, max: 1.5, step: 0.02 },
    { key: 'grainMixer', label: '边缘颗粒', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'grainOverlay', label: '胶片噪点', kind: 'range', min: 0, max: 1, step: 0.02 },
    SCALE_FIELD,
  ],
  GrainGradient: [
    {
      key: 'shape',
      label: '形态模式',
      kind: 'select',
      options: [
        { value: 'wave', label: '波浪 Wave' },
        { value: 'corners', label: '暗角 Corners' },
        { value: 'dots', label: '星斑 Dots' },
        { value: 'truchet', label: '几何 Truchet' },
        { value: 'ripple', label: '涟漪 Ripple' },
        { value: 'blob', label: '光团 Blob' },
        { value: 'sphere', label: '球体 Sphere' },
      ],
    },
    { key: 'softness', label: '柔和度', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'intensity', label: '混合强度', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'noise', label: '颗粒噪点', kind: 'range', min: 0, max: 1, step: 0.02 },
    SCALE_FIELD,
  ],
  ColorPanels: [
    { key: 'density', label: '彩片密度', kind: 'range', min: 0.5, max: 7, step: 0.1 },
    { key: 'angle1', label: '倾斜角 A', kind: 'range', min: -1, max: 1, step: 0.02 },
    { key: 'angle2', label: '倾斜角 B', kind: 'range', min: -1, max: 1, step: 0.02 },
    { key: 'length', label: '彩片长度', kind: 'range', min: 0.3, max: 3, step: 0.05 },
    { key: 'blur', label: '边缘柔焦', kind: 'range', min: 0, max: 0.5, step: 0.01 },
    { key: 'fadeIn', label: '中心渐入', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'fadeOut', label: '外缘渐出', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'gradient', label: '彩片渐变', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'edges', label: '高光边缘', kind: 'boolean' },
    SCALE_FIELD,
  ],
  SmokeRing: [
    { key: 'radius', label: '烟环半径', kind: 'range', min: 0.05, max: 1, step: 0.02 },
    { key: 'thickness', label: '烟环厚度', kind: 'range', min: 0.05, max: 1, step: 0.02 },
    { key: 'innerShape', label: '内环填充', kind: 'range', min: 0, max: 2, step: 0.05 },
    { key: 'noiseScale', label: '烟雾频率', kind: 'range', min: 0.5, max: 5, step: 0.1 },
    { key: 'noiseIterations', label: '细节层数', kind: 'range', min: 1, max: 8, step: 1 },
    SCALE_FIELD,
  ],
  GemSmoke: [
    {
      key: 'shape',
      label: '晶雾形态',
      kind: 'select',
      options: [
        { value: 'diamond', label: '菱晶 Diamond' },
        { value: 'circle', label: '圆形 Circle' },
        { value: 'daisy', label: '花瓣 Daisy' },
        { value: 'metaballs', label: '融球 Metaballs' },
        { value: 'none', label: '满屏 None' },
      ],
    },
    { key: 'outerGlow', label: '外圈辉光', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'innerGlow', label: '内核辉光', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'innerDistortion', label: '内部扭曲', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'outerDistortion', label: '外部扭曲', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'size', label: '晶核尺寸', kind: 'range', min: 0.2, max: 1.5, step: 0.02 },
    SCALE_FIELD,
  ],
  Heatmap: [
    { key: 'contour', label: '等温轮廓', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'angle', label: '流向角度', kind: 'range', min: 0, max: 360, step: 5 },
    { key: 'noise', label: '热噪点', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'innerGlow', label: '内发光', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'outerGlow', label: '外发光', kind: 'range', min: 0, max: 1, step: 0.02 },
    SCALE_FIELD,
  ],
  Metaballs: [
    { key: 'count', label: '融球数量', kind: 'range', min: 2, max: 20, step: 1 },
    { key: 'size', label: '球体尺寸', kind: 'range', min: 0.2, max: 1.4, step: 0.02 },
    SCALE_FIELD,
  ],
  SimplexNoise: [
    { key: 'stepsPerColor', label: '色阶细分', kind: 'range', min: 1, max: 4, step: 1 },
    { key: 'softness', label: '过渡柔和度', kind: 'range', min: 0, max: 1, step: 0.02 },
    SCALE_FIELD,
  ],
  DotOrbit: [
    { key: 'size', label: '星点尺寸', kind: 'range', min: 0.1, max: 1, step: 0.02 },
    { key: 'sizeRange', label: '大小随机', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'spreading', label: '轨道半径', kind: 'range', min: 0, max: 1.5, step: 0.02 },
    { key: 'stepsPerColor', label: '色阶细分', kind: 'range', min: 1, max: 4, step: 1 },
    SCALE_FIELD,
  ],
  Spiral: [
    { key: 'density', label: '旋臂密度', kind: 'range', min: 0.2, max: 3, step: 0.05 },
    { key: 'distortion', label: '旋涡扭曲', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'strokeWidth', label: '线条粗细', kind: 'range', min: 0.05, max: 1, step: 0.02 },
    { key: 'strokeTaper', label: '末端收尖', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'noise', label: '噪点扰动', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'noiseFrequency', label: '噪点频率', kind: 'range', min: 0.1, max: 2, step: 0.05 },
    { key: 'softness', label: '边缘柔和', kind: 'range', min: 0, max: 1, step: 0.02 },
    SCALE_FIELD,
  ],
  PulsingBorder: [
    { key: 'roundness', label: '光环圆角', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'thickness', label: '光环宽度', kind: 'range', min: 0.02, max: 0.5, step: 0.01 },
    { key: 'softness', label: '边缘柔和', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'intensity', label: '光斑亮度', kind: 'range', min: 0, max: 1.5, step: 0.05 },
    { key: 'bloom', label: '辉光溢出', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'spots', label: '光点数量', kind: 'range', min: 1, max: 4, step: 1 },
    { key: 'spotSize', label: '光点尺寸', kind: 'range', min: 0.1, max: 1, step: 0.02 },
    { key: 'pulse', label: '呼吸脉动', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'smoke', label: '烟雾弥散', kind: 'range', min: 0, max: 1, step: 0.02 },
    SCALE_FIELD,
  ],
  Dithering: [
    {
      key: 'shape',
      label: '底纹源',
      kind: 'select',
      options: [
        { value: 'warp', label: '扭曲 Warp' },
        { value: 'sphere', label: '球体 Sphere' },
        { value: 'wave', label: '波浪 Wave' },
        { value: 'dots', label: '圆点 Dots' },
        { value: 'ripple', label: '涟漪 Ripple' },
        { value: 'swirl', label: '旋涡 Swirl' },
        { value: 'simplex', label: '噪声 Simplex' },
      ],
    },
    {
      key: 'type',
      label: '抖动矩阵',
      kind: 'select',
      options: [
        { value: '2x2', label: '2×2 Bayer' },
        { value: '4x4', label: '4×4 Bayer' },
        { value: '8x8', label: '8×8 Bayer' },
        { value: 'random', label: '随机 Random' },
      ],
    },
    { key: 'size', label: '像素粒度', kind: 'range', min: 1, max: 12, step: 0.5 },
    SCALE_FIELD,
  ],
  LiquidMetal: [
    {
      key: 'shape',
      label: '金属轮廓',
      kind: 'select',
      options: [
        { value: 'diamond', label: '菱镜 Diamond' },
        { value: 'circle', label: '圆环 Circle' },
        { value: 'metaballs', label: '液球 Metaballs' },
        { value: 'daisy', label: '花瓣 Daisy' },
        { value: 'none', label: '全域背景 None' },
      ],
    },
    { key: 'distortion', label: '液态扭曲', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'repetition', label: '波纹密度', kind: 'range', min: 1, max: 10, step: 0.2 },
    { key: 'shiftRed', label: '红移色散', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'shiftBlue', label: '蓝移色散', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'contour', label: '轮廓锐度', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'softness', label: '高光柔和', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'angle', label: '光线角度', kind: 'range', min: 0, max: 360, step: 5 },
    SCALE_FIELD,
  ],
  GodRays: [
    { key: 'density', label: '光束密度', kind: 'range', min: 0.05, max: 1, step: 0.02 },
    { key: 'spotty', label: '散斑分布', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'midIntensity', label: '中心辉光', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'midSize', label: '中心尺寸', kind: 'range', min: 0.05, max: 1, step: 0.02 },
    { key: 'intensity', label: '光束强度', kind: 'range', min: 0.1, max: 1.5, step: 0.02 },
    { key: 'bloom', label: '泛光扩散', kind: 'range', min: 0, max: 1, step: 0.02 },
    SCALE_FIELD,
  ],
  Warp: [
    {
      key: 'shape',
      label: '基础图案',
      kind: 'select',
      options: [
        { value: 'checks', label: '格纹 Checks' },
        { value: 'stripes', label: '条纹 Stripes' },
        { value: 'edge', label: '边缘 Edge' },
      ],
    },
    { key: 'proportion', label: '比例分布', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'softness', label: '柔和过渡', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'distortion', label: '扭曲强度', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'swirl', label: '旋涡力度', kind: 'range', min: 0, max: 1.5, step: 0.02 },
    { key: 'swirlIterations', label: '旋涡迭代', kind: 'range', min: 1, max: 20, step: 1 },
    { key: 'shapeScale', label: '底纹缩放', kind: 'range', min: 0.02, max: 1, step: 0.02 },
    SCALE_FIELD,
  ],
  NeuroNoise: [
    { key: 'brightness', label: '脉络亮度', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'contrast', label: '对比锐度', kind: 'range', min: 0, max: 1, step: 0.02 },
    SCALE_FIELD,
  ],
  Voronoi: [
    { key: 'stepsPerColor', label: '色阶细分', kind: 'range', min: 1, max: 4, step: 1 },
    { key: 'distortion', label: '晶格扭曲', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'gap', label: '晶格缝隙', kind: 'range', min: 0, max: 0.5, step: 0.01 },
    { key: 'glow', label: '内核发光', kind: 'range', min: 0, max: 1, step: 0.02 },
    SCALE_FIELD,
  ],
  Swirl: [
    { key: 'bandCount', label: '色带数量', kind: 'range', min: 1, max: 12, step: 1 },
    { key: 'twist', label: '螺旋扭转', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'center', label: '中心汇聚', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'proportion', label: '带宽比例', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'softness', label: '边缘柔和', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'noise', label: '噪点扰动', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'noiseFrequency', label: '噪点频率', kind: 'range', min: 0.1, max: 2, step: 0.05 },
    SCALE_FIELD,
  ],
  Waves: [
    { key: 'shape', label: '波形形态', kind: 'range', min: 0, max: 3, step: 0.05 },
    { key: 'frequency', label: '波浪频率', kind: 'range', min: 0.1, max: 2, step: 0.05 },
    { key: 'amplitude', label: '波浪振幅', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'spacing', label: '条纹间距', kind: 'range', min: 0.2, max: 3, step: 0.05 },
    { key: 'proportion', label: '线宽占比', kind: 'range', min: 0.02, max: 0.9, step: 0.02 },
    { key: 'softness', label: '柔和抗锯齿', kind: 'range', min: 0, max: 1, step: 0.02 },
    SCALE_FIELD,
  ],
  PerlinNoise: [
    { key: 'proportion', label: '前景占比', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'softness', label: '柔和边界', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'octaveCount', label: '噪声倍频', kind: 'range', min: 1, max: 8, step: 1 },
    { key: 'persistence', label: '细节持续', kind: 'range', min: 0.2, max: 1, step: 0.02 },
    { key: 'lacunarity', label: '频率倍率', kind: 'range', min: 1, max: 3, step: 0.05 },
    SCALE_FIELD,
  ],
  DotGrid: [
    {
      key: 'shape',
      label: '点阵形状',
      kind: 'select',
      options: [
        { value: 'circle', label: '圆形 Circle' },
        { value: 'diamond', label: '菱形 Diamond' },
        { value: 'square', label: '方形 Square' },
        { value: 'triangle', label: '三角 Triangle' },
      ],
    },
    { key: 'size', label: '点阵尺寸', kind: 'range', min: 1, max: 20, step: 0.5 },
    { key: 'gapX', label: '水平间距', kind: 'range', min: 8, max: 80, step: 2 },
    { key: 'gapY', label: '垂直间距', kind: 'range', min: 8, max: 80, step: 2 },
    { key: 'strokeWidth', label: '描边宽度', kind: 'range', min: 0, max: 6, step: 0.5 },
    { key: 'sizeRange', label: '大小起伏', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'opacityRange', label: '透明度起伏', kind: 'range', min: 0, max: 1, step: 0.02 },
    SCALE_FIELD,
  ],
  FlutedGlass: [
    {
      key: 'shape',
      label: '玻璃棱纹',
      kind: 'select',
      options: [
        { value: 'lines', label: '竖条 Lines' },
        { value: 'linesIrregular', label: '不规则棱纹' },
        { value: 'wave', label: '波纹 Wave' },
        { value: 'zigzag', label: '折线 Zigzag' },
        { value: 'pattern', label: '格纹 Pattern' },
      ],
    },
    {
      key: 'distortionShape',
      label: '折射截面',
      kind: 'select',
      options: [
        { value: 'prism', label: '棱镜 Prism' },
        { value: 'lens', label: '透镜 Lens' },
        { value: 'contour', label: '轮廓 Contour' },
        { value: 'cascade', label: '阶梯 Cascade' },
        { value: 'flat', label: '平折 Flat' },
      ],
    },
    { key: 'size', label: '棱柱密度', kind: 'range', min: 0.1, max: 1, step: 0.02 },
    { key: 'angle', label: '棱纹角度', kind: 'range', min: 0, max: 180, step: 2 },
    { key: 'distortion', label: '折射强度', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'shadows', label: '暗部阴影', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'highlights', label: '高光反射', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'blur', label: '磨砂模糊', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'edges', label: '边缘强化', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'grainOverlay', label: '磨砂噪点', kind: 'range', min: 0, max: 0.5, step: 0.02 },
  ],
  Water: [
    { key: 'highlights', label: '水面高光', kind: 'range', min: 0, max: 0.5, step: 0.01 },
    { key: 'layering', label: '波层叠加', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'edges', label: '波纹边缘', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'waves', label: '水波幅度', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'caustic', label: '焦散光网', kind: 'range', min: 0, max: 1, step: 0.02 },
    { key: 'size', label: '波纹尺度', kind: 'range', min: 0.2, max: 3, step: 0.05 },
    SCALE_FIELD,
  ],
};

export const LUMEN_PARAM_SCHEMA: ParamFieldSchema[] = [
  { key: 'scale', label: '构图缩放', kind: 'range', min: 0.4, max: 2.6, step: 0.04 },
  { key: 'complex', label: '细节复杂度', kind: 'range', min: 1, max: 7, step: 0.1 },
  { key: 'warp', label: '流体扭曲', kind: 'range', min: 0, max: 2.2, step: 0.04 },
  { key: 'flow', label: '湍流强度', kind: 'range', min: 0, max: 1.2, step: 0.02 },
  { key: 'light', label: '主光强度', kind: 'range', min: 0, max: 2.2, step: 0.04 },
  { key: 'gloss', label: '镜面光泽', kind: 'range', min: 4, max: 100, step: 2 },
  { key: 'irid', label: '虹彩色散', kind: 'range', min: 0, max: 1, step: 0.02 },
  { key: 'glow', label: '辉光泛散', kind: 'range', min: 0, max: 1, step: 0.02 },
  { key: 'grain', label: '胶片颗粒', kind: 'range', min: 0, max: 0.16, step: 0.005 },
  { key: 'contrast', label: '对比度', kind: 'range', min: 0.8, max: 1.4, step: 0.02 },
  { key: 'sat', label: '饱和度', kind: 'range', min: 0.4, max: 1.6, step: 0.02 },
  { key: 'travel', label: '流动幅度', kind: 'range', min: 0.1, max: 1.5, step: 0.02 },
  { key: 'seed', label: '随机种子', kind: 'range', min: 1, max: 9999, step: 1 },
];

export const GRADIENT_PARAM_SCHEMA: ParamFieldSchema[] = [
  {
    key: 'type',
    label: '3D 几何体',
    kind: 'select',
    options: [
      { value: 'waterPlane', label: '液态海面 waterPlane' },
      { value: 'plane', label: '丝绸曲面 plane' },
      { value: 'sphere', label: '流体球体 sphere' },
    ],
  },
  { key: 'uStrength', label: '起伏强度', kind: 'range', min: 0.5, max: 6, step: 0.1 },
  { key: 'uDensity', label: '波纹密度', kind: 'range', min: 0.4, max: 3, step: 0.05 },
  { key: 'uFrequency', label: '空间频率', kind: 'range', min: 1, max: 8, step: 0.1 },
  { key: 'uAmplitude', label: '表面振幅', kind: 'range', min: 0, max: 4.5, step: 0.1 },
  { key: 'cDistance', label: '相机距离', kind: 'range', min: 1.5, max: 6, step: 0.1 },
  { key: 'cPolarAngle', label: '俯仰角', kind: 'range', min: 20, max: 160, step: 2 },
  { key: 'cAzimuthAngle', label: '方位角', kind: 'range', min: 0, max: 360, step: 5 },
  { key: 'brightness', label: '光照亮度', kind: 'range', min: 0.5, max: 2, step: 0.05 },
  { key: 'reflection', label: '表面反射', kind: 'range', min: 0, max: 0.6, step: 0.02 },
  {
    key: 'grain',
    label: '微粒质感',
    kind: 'select',
    options: [
      { value: 'on', label: '开启 On' },
      { value: 'off', label: '关闭 Off' },
    ],
  },
];

export const RAIN_PARAM_SCHEMA: ParamFieldSchema[] = [
  { key: 'rainAmount', label: '雨量密度', kind: 'range', min: 0.2, max: 1.5, step: 0.05 },
  { key: 'dropScale', label: '水珠大小', kind: 'range', min: 0.6, max: 1.8, step: 0.05 },
  { key: 'fogBlur', label: '玻璃雾气', kind: 'range', min: 0.0, max: 1.0, step: 0.02 },
  { key: 'refraction', label: '折射强度', kind: 'range', min: 0.2, max: 2.0, step: 0.05 },
  { key: 'bokehIntensity', label: '窗外光斑亮度', kind: 'range', min: 0.0, max: 1.6, step: 0.05 },
  { key: 'windAngle', label: '风向斜雨', kind: 'range', min: -0.35, max: 0.35, step: 0.02 },
  { key: 'trails', label: '滑落水痕', kind: 'range', min: 0.0, max: 1.0, step: 0.02 },
];

export const COSMOS_AURORA_PARAM_SCHEMA: ParamFieldSchema[] = [
  { key: 'curtainLayers', label: '光幕层数', kind: 'range', min: 1.0, max: 4.0, step: 0.2 },
  { key: 'foldScale', label: '褶皱起伏', kind: 'range', min: 0.4, max: 2.0, step: 0.05 },
  { key: 'shimmer', label: '光柱闪烁', kind: 'range', min: 0.0, max: 1.5, step: 0.05 },
  { key: 'starDensity', label: '星空密度', kind: 'range', min: 0.2, max: 1.8, step: 0.05 },
  { key: 'horizonGlow', label: '地平线辉光', kind: 'range', min: 0.0, max: 1.2, step: 0.05 },
  { key: 'elevation', label: '极光高度', kind: 'range', min: 0.15, max: 0.85, step: 0.02 },
];

export const COSMOS_SPACE_PARAM_SCHEMA: ParamFieldSchema[] = [
  { key: 'starDensity', label: '星点密度', kind: 'range', min: 0.2, max: 1.8, step: 0.05 },
  { key: 'depthLayers', label: '纵深层次', kind: 'range', min: 3.0, max: 10.0, step: 1.0 },
  { key: 'nebulaIntensity', label: '星云/光环浓度', kind: 'range', min: 0.2, max: 1.6, step: 0.05 },
  { key: 'twinkle', label: '星光闪烁', kind: 'range', min: 0.0, max: 1.5, step: 0.05 },
  { key: 'glow', label: '辉光扩散', kind: 'range', min: 0.2, max: 1.8, step: 0.05 },
  { key: 'coreScale', label: '核心/光环缩放', kind: 'range', min: 0.5, max: 1.8, step: 0.05 },
];

export function getParamSchemaForPreset(preset: WallpaperPreset): ParamFieldSchema[] {
  if (preset.engine === 'paper') {
    return PAPER_PARAM_SCHEMAS[preset.component];
  }
  if (preset.engine === 'lumen') {
    return LUMEN_PARAM_SCHEMA;
  }
  if (preset.engine === 'rain') {
    return RAIN_PARAM_SCHEMA;
  }
  if (preset.engine === 'cosmos') {
    return preset.cosmosMode === 'aurora'
      ? COSMOS_AURORA_PARAM_SCHEMA
      : COSMOS_SPACE_PARAM_SCHEMA;
  }
  return GRADIENT_PARAM_SCHEMA;
}

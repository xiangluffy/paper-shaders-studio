/**
 * WebGL2 Cinematic Rainy Night Glass Window Shader
 *
 * Visual layers:
 * 1. Multi-layer gravity-shaped sliding raindrops (heavy teardrop silhouettes + meandering wiggle)
 * 2. Beaded secondary trail droplets + cleared-mist water tracks behind sliding drops
 * 3. Fine static micro-condensation layer gently breathing on glass
 * 4. Multi-depth out-of-focus bokeh night cityscape (or mipmapped local user photo) with optical refraction
 * 5. Exact mathematical periodicity in u_phase in [0, 1) for 100% unidirectional seamless MP4 looping
 */

export interface RainShaderUniforms {
  phase: number;
  width: number;
  height: number;
  colorBack: string;
  colors: string[];
  colorCount: number;
  rainAmount: number;
  dropScale: number;
  fogBlur: number;
  refraction: number;
  bokehIntensity: number;
  windAngle: number;
  trails: number;
  stormPulse: number;
  chromaShift: number;
  seed: number;
}

export const RAIN_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform vec2 u_resolution;
uniform float u_phase;          // [0, 1) exact closed cycle
uniform vec3 u_colorBack;
uniform vec3 u_colors[5];
uniform float u_colorCount;

uniform float u_rainAmount;     // 0.2 .. 1.5
uniform float u_dropScale;      // 0.6 .. 1.8
uniform float u_fogBlur;        // 0.0 .. 1.0
uniform float u_refraction;     // 0.2 .. 2.0
uniform float u_bokehIntensity; // 0.0 .. 1.6
uniform float u_windAngle;      // -0.35 .. 0.35
uniform float u_trails;         // 0.0 .. 1.0
uniform float u_stormPulse;     // 0.0 or 1.0 (distant storm lightning glow)
uniform float u_chromaShift;    // 0.0 .. 1.0 (subtle chromatic dispersion on cyber rain)
uniform float u_seed;

uniform sampler2D u_bgTex;
uniform float u_hasBgTex;
uniform float u_bgAspect;

const float TAU = 6.28318530718;

float hash12(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec3 hash32(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yzz) * p3.zyx);
}

vec3 paletteColor(float t) {
  float n = max(2.0, min(5.0, u_colorCount));
  float idx = fract(t) * n;
  int i0 = int(floor(idx)) % int(n);
  int i1 = (i0 + 1) % int(n);
  float f = smoothstep(0.0, 1.0, fract(idx));
  return mix(u_colors[i0], u_colors[i1], f);
}

// Sawtooth wave with smooth ramp for periodic stick-slip drop motion (exact 1-cycle periodic)
float saw(float b, float t) {
  return smoothstep(0.0, b, t) * smoothstep(1.0, b, t);
}

// Fine stationary micro-condensation droplets on the glass pane
float staticDrops(vec2 uv, float phase, float density) {
  vec2 st = uv * 34.0;
  vec2 id = floor(st);
  vec2 gv = fract(st) - 0.5;
  vec3 n = hash32(id + u_seed * 13.7);
  vec2 p = (n.xy - 0.5) * 0.72;
  float d = length(gv - p);

  // Periodic breath over integer cycles of u_phase
  float fade = 0.5 + 0.5 * sin(TAU * (phase + n.z));
  fade = smoothstep(0.08, 0.85, fade);
  float mask = smoothstep(0.88 - density * 0.45, 0.96 - density * 0.45, n.z);
  float r = mix(0.055, 0.14, n.x);
  return smoothstep(r, r * 0.15, d) * fade * mask;
}

// One layer of sliding gravity-shaped teardrops + beaded trail + cleared mist wake.
// Strictly periodic in u_phase in [0, 1) because:
// - Vertical scroll shifts by integer periodY cells per full cycle
// - Cell row ID is wrapped modulo periodY
// - Stick-slip motion uses TAU * (phase * slipCycles + hash)
vec3 dropLayer(vec2 uv, float phase, float scale, float periodY, float slipCycles, float layerSeed) {
  vec2 aspect = vec2(2.0, 1.0);
  vec2 st = uv * scale * aspect;

  // Scroll cell grid downward by exact integer periodY per 0..1 cycle
  st.y += phase * periodY;

  // Stagger alternate columns
  float colShift = hash12(vec2(floor(st.x), layerSeed)) * 0.75;
  st.y += colShift;

  vec2 rawId = floor(st);
  vec2 id = vec2(rawId.x, mod(rawId.y, periodY));
  vec2 gv = fract(st) - 0.5;

  vec3 n = hash32(id + vec2(layerSeed * 17.3, u_seed * 7.1));

  // Periodic stick-slip vertical motion within cell
  float t = TAU * (phase * slipCycles + n.z);
  float w = uv.y * 10.0 + n.x * TAU;
  float x = (n.x - 0.5) * 0.68;
  x += (0.36 - abs(x)) * sin(3.0 * w) * pow(sin(w), 6.0) * 0.42;

  // Drop sticks briefly then accelerates downward (smoothly periodic over t in [0, TAU])
  float y = -sin(t + sin(t + sin(t) * 0.48)) * 0.42;
  // Pear/teardrop gravity sag (heavier bottom, tapered top)
  float sag = (gv.x - x) * (gv.x - x);
  y -= sag * 0.85;

  vec2 dropPos = (gv - vec2(x, y)) / aspect;
  float dropDist = length(dropPos);
  float dropRadius = mix(0.036, 0.062, n.y);
  float drop = smoothstep(dropRadius, dropRadius * 0.22, dropDist);

  // Beaded water trail left above the main sliding droplet
  vec2 trailPos = (gv - vec2(x, phase * periodY * 0.0)) / aspect;
  trailPos.y = (fract(trailPos.y * 8.0) - 0.5) / 8.0;
  float trailBead = length(trailPos);
  float aboveMask = smoothstep(-0.02, 0.03, gv.y - y);
  float upperFade = smoothstep(0.5, y, gv.y);
  float trailRadius = 0.024 * clamp(upperFade, 0.0, 1.0);
  float trail = smoothstep(trailRadius, trailRadius * 0.2, trailBead) * aboveMask * upperFade * u_trails;

  // Cleared glass-fog channel behind the falling teardrop
  float fogTrail = smoothstep(-0.04, 0.05, gv.y - y);
  fogTrail *= smoothstep(0.5, y, gv.y);
  fogTrail *= smoothstep(0.058, 0.014, abs(gv.x - x));
  fogTrail *= u_trails;

  // Secondary micro droplets near the main drop
  float sideBead = smoothstep(0.018, 0.004, length((gv - vec2(x + (n.z - 0.5) * 0.14, y + 0.18)) / aspect))
                 * aboveMask * 0.65 * u_trails;

  float presence = smoothstep(1.0 - clamp(u_rainAmount * 0.68, 0.12, 0.96), 1.0, n.y + 0.22);
  float height = (drop + trail * 0.55 + sideBead * 0.4) * presence;
  float cleared = clamp((drop * 1.2 + fogTrail * 0.82 + trail * 0.6) * presence, 0.0, 1.0);

  return vec3(height, cleared, drop * presence);
}

// Evaluate combined droplet heightfield & mist-clearing mask at any UV (for analytic gradients)
vec3 evalRainField(vec2 uv, float phase) {
  // Apply wind slant to raindrop coordinates
  vec2 ruv = uv;
  ruv.x += (uv.y - 0.5) * u_windAngle;
  // Aspect-normalized coordinates for circular drops
  float aspect = u_resolution.x / max(1.0, u_resolution.y);
  ruv.x *= aspect;

  float invScale = 1.0 / max(0.45, u_dropScale);

  // Layer 1: Hero foreground gravity drops (4 cells per cycle)
  vec3 l1 = dropLayer(ruv, phase, 2.35 * invScale, 4.0, 1.0, 1.0);
  // Layer 2: Medium mid-plane drops (6 cells per cycle)
  vec3 l2 = dropLayer(ruv + vec2(0.37, 0.19), phase, 4.15 * invScale, 6.0, 2.0, 2.0);
  // Layer 3: Smaller faster rain drops (8 cells per cycle)
  vec3 l3 = dropLayer(ruv + vec2(0.71, 0.63), phase, 6.40 * invScale, 8.0, 2.0, 3.0);

  // Stationary fine condensation layer
  float sDrops = staticDrops(ruv * invScale, phase, u_rainAmount) * 0.48;

  float h = clamp(l1.x * 1.0 + l2.x * 0.72 + l3.x * 0.46 + sDrops, 0.0, 1.5);
  float cleared = clamp(l1.y * 1.0 + l2.y * 0.75 + l3.y * 0.45 + sDrops * 0.55, 0.0, 1.0);
  float heroDrop = clamp(l1.z + l2.z * 0.65, 0.0, 1.0);
  return vec3(h, cleared, heroDrop);
}

// Rich procedural rainy night cityscape bokeh & window reflection backdrop
vec3 renderProceduralCity(vec2 uv, float blurAmount, float phase) {
  float aspect = u_resolution.x / max(1.0, u_resolution.y);
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  // Deep atmospheric night sky & distant wet horizon gradient
  float vGrad = smoothstep(-0.55, 0.55, p.y);
  vec3 skyTop = u_colorBack * 0.62;
  vec3 skyMid = mix(u_colorBack, u_colors[0] * 0.24, 0.45);
  vec3 streetGlow = mix(u_colorBack, u_colors[1] * 0.34, 0.52);
  vec3 col = mix(streetGlow, skyMid, smoothstep(-0.5, 0.05, p.y));
  col = mix(col, skyTop, smoothstep(-0.05, 0.55, p.y));

  // Subtle vertical urban skyline silhouette haze in lower-mid third
  float buildingX = floor((p.x + 1.5) * 9.0);
  float bHeight = -0.18 + hash12(vec2(buildingX, u_seed + 3.0)) * 0.36;
  float silhouette = smoothstep(bHeight + 0.08 + blurAmount * 0.14, bHeight - 0.04, p.y);
  col = mix(col, u_colorBack * 0.45, silhouette * 0.45);

  // Multi-depth soft neon bokeh orbs (distant streetlamps, signage, headlights, reflections)
  float bokehScale = u_bokehIntensity;
  if (bokehScale > 0.001) {
    for (int i = 0; i < 26; i++) {
      float fi = float(i);
      vec3 h = hash32(vec2(fi * 1.73 + u_seed * 5.0, fi * 2.91 + 11.0));

      // Distribute across street level (denser lower half) and mid skyline
      float bx = (h.x - 0.5) * aspect * 1.18;
      float by = mix(-0.46, 0.34, pow(h.y, 1.35));

      // Gentle periodic bokeh sway (0.000 seam)
      float ang = TAU * phase + h.z * TAU;
      bx += cos(ang) * (0.012 + 0.015 * h.z);
      by += sin(ang) * (0.007 + 0.009 * h.x);

      float d = length(p - vec2(bx, by));
      // Blur controls bokeh disc diameter & edge softness
      float baseRadius = mix(0.022, 0.088, h.z * h.z);
      float radius = baseRadius * mix(0.58, 1.48, blurAmount);
      float softness = mix(0.28, 0.85, blurAmount);

      // Authentic lens bokeh: slightly brighter outer ring when sharper, creamy Gaussian when fogged
      float disc = smoothstep(radius, radius * (1.0 - softness), d);
      float ring = smoothstep(radius * 1.02, radius * 0.72, d) * smoothstep(radius * 0.35, radius * 0.88, d);
      float shape = mix(disc + ring * 0.32, disc * 0.88, blurAmount);

      // Subtle periodic city shimmer
      float pulse = 0.84 + 0.16 * sin(TAU * (phase * (1.0 + floor(h.x * 2.0)) + h.z));
      vec3 orbCol = paletteColor(h.x * 0.92 + fi * 0.13);

      // Slightly dimmer when heavily diffused across large radius (energy conservation)
      float energy = mix(1.05, 0.46, blurAmount) * mix(0.42, 1.0, h.y);
      col += orbCol * shape * pulse * energy * bokehScale * 0.44;
    }

    // Soft elongated horizontal wet-road reflections near bottom
    float roadMask = smoothstep(-0.08, -0.48, p.y);
    for (int j = 0; j < 6; j++) {
      float fj = float(j);
      vec3 h = hash32(vec2(fj * 4.1 + u_seed, 31.0));
      float rx = (h.x - 0.5) * aspect * 1.1 + sin(TAU * phase + h.y * TAU) * 0.02;
      float ry = mix(-0.22, -0.47, h.y);
      vec2 rd = (p - vec2(rx, ry)) * vec2(0.45, 2.2);
      float streak = exp(-dot(rd, rd) * mix(38.0, 12.0, blurAmount));
      col += paletteColor(h.z + fj * 0.2) * streak * roadMask * bokehScale * 0.28;
    }
  }

  // Optional distant storm cloud sheet-lightning pulse (strictly periodic in u_phase)
  if (u_stormPulse > 0.01) {
    float f1 = pow(max(0.0, sin(TAU * phase + 0.7)), 26.0);
    float f2 = pow(max(0.0, sin(TAU * phase * 2.0 + 2.4)), 42.0) * 0.65;
    float flash = (f1 + f2) * u_stormPulse;
    float cloudBand = smoothstep(-0.1, 0.48, p.y) * exp(-abs(p.x - 0.22) * 1.3);
    col += mix(vec3(0.68, 0.84, 1.0), u_colors[0], 0.35) * flash * (0.28 + cloudBand * 0.72);
  }

  return col;
}

// Sample optional user-uploaded local photo with center-cover + mipmap glass frost blur
vec3 sampleUserPhoto(vec2 uv, float blurAmount) {
  float canvasAspect = u_resolution.x / max(1.0, u_resolution.y);
  vec2 coverUv = uv - 0.5;
  if (canvasAspect > u_bgAspect) {
    coverUv.y *= u_bgAspect / canvasAspect;
  } else {
    coverUv.x *= canvasAspect / u_bgAspect;
  }
  coverUv += 0.5;
  coverUv = clamp(coverUv, vec2(0.002), vec2(0.998));

  float lod = blurAmount * 4.8;
  float r = blurAmount * 0.016;
  vec3 acc = textureLod(u_bgTex, coverUv, lod).rgb * 0.32;
  // 8-tap disc blur for buttery smooth frosted window glass
  for (int i = 0; i < 8; i++) {
    float a = float(i) * (TAU / 8.0);
    vec2 offs = vec2(cos(a), sin(a)) * r * vec2(1.0 / max(0.5, canvasAspect), 1.0);
    acc += textureLod(u_bgTex, clamp(coverUv + offs, vec2(0.002), vec2(0.998)), lod).rgb * 0.085;
  }
  // Subtle night glass mood tint so bright photos still sit harmoniously behind dark raindrops
  vec3 tinted = mix(acc, acc * mix(vec3(1.0), u_colorBack * 2.2 + vec3(0.45), 0.35), blurAmount * 0.35);
  return tinted;
}

vec3 sampleBackdrop(vec2 uv, float blurAmount, float phase) {
  if (u_hasBgTex > 0.5) {
    return sampleUserPhoto(uv, blurAmount);
  }
  return renderProceduralCity(uv, blurAmount, phase);
}

void main() {
  vec2 uv = v_uv;

  // Evaluate raindrop heightfield + analytic central-difference normal (resolution-independent)
  vec3 field = evalRainField(uv, u_phase);
  float eps = 0.0022;
  float hx = evalRainField(uv + vec2(eps, 0.0), u_phase).x;
  float hy = evalRainField(uv + vec2(0.0, eps), u_phase).x;
  vec2 normal = vec2(field.x - hx, field.x - hy) * 11.5;

  // Droplets act like convex lenses: refract background & clear local glass condensation mist
  float cleared = field.y;
  float effectiveBlur = clamp(u_fogBlur * (1.0 - cleared * 0.88), 0.0, 1.0);
  vec2 refractOffset = normal * u_refraction * 0.065;

  vec3 col;
  if (u_chromaShift > 0.01 && length(refractOffset) > 0.0005) {
    float cs = u_chromaShift * 0.24;
    col.r = sampleBackdrop(uv + refractOffset * (1.0 + cs), effectiveBlur, u_phase).r;
    col.g = sampleBackdrop(uv + refractOffset, effectiveBlur, u_phase).g;
    col.b = sampleBackdrop(uv + refractOffset * (1.0 - cs), effectiveBlur, u_phase).b;
  } else {
    col = sampleBackdrop(uv + refractOffset, effectiveBlur, u_phase);
  }

  // Subtle frosted glass condensation veil where trails haven't wiped clear
  float mistVeil = u_fogBlur * (1.0 - cleared * 0.92) * 0.22;
  vec3 mistTint = mix(u_colorBack + vec3(0.05, 0.07, 0.11), u_colors[0] * 0.28 + vec3(0.06), 0.28);
  col = mix(col, mistTint, mistVeil);

  // Realistic optical rim highlight & lower internal caustic crescent on hero raindrops
  vec2 nDir = normalize(normal + vec2(0.0001));
  float nMag = clamp(length(normal) * 1.4, 0.0, 1.0);
  float topRim = pow(max(0.0, dot(nDir, normalize(vec2(-0.55, 0.84)))), 4.0) * nMag;
  float bottomCaustic = pow(max(0.0, dot(nDir, normalize(vec2(0.25, -0.96)))), 3.0) * nMag;

  vec3 glintColor = mix(vec3(0.86, 0.93, 1.0), u_colors[0], 0.35);
  col += glintColor * topRim * (0.28 + field.z * 0.32);
  col += mix(u_colors[1], vec3(1.0), 0.45) * bottomCaustic * (0.14 + field.z * 0.18);

  // Subtle dark contact rim around large droplets for tactile glass depth
  col *= 1.0 - field.z * smoothstep(0.35, 0.95, nMag) * 0.16;

  // Gentle cinematic vignette
  vec2 vig = uv - 0.5;
  col *= 1.0 - dot(vig, vig) * 0.42;

  // Filmic tone curve to prevent harsh neon clipping
  col = col / (1.0 + col * 0.22);
  col = pow(max(col, vec3(0.0)), vec3(0.95));

  fragColor = vec4(col, 1.0);
}
`;

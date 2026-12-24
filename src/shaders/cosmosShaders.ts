/**
 * WebGL2 OLED Deep Space & Volumetric Aurora Shader Family
 *
 * Sub-modes (u_cosmosMode):
 * 0 = Aurora Curtains (volumetric multi-sheet northern lights + shimmering rays + twinkling stars + alpine horizon)
 * 1 = Deep Space Star Voyage (multi-layer 3D parallax starfield continuously flying forward + cosmic dust)
 * 2 = Orion Volumetric Nebula (multi-octave glowing ionized dust clouds + star cluster + foreground starfield)
 * 3 = Gravitational Singularity (OLED black event horizon + relativistic swirling accretion disk + lensed photon ring)
 *
 * All modes are 100% mathematically periodic in u_phase in [0, 1) with strictly unidirectional motion.
 */

export type CosmosSubMode = 'aurora' | 'starfield' | 'nebula' | 'singularity';

export const COSMOS_MODE_INDEX: Record<CosmosSubMode, number> = {
  aurora: 0,
  starfield: 1,
  nebula: 2,
  singularity: 3,
};

export const COSMOS_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform vec2 u_resolution;
uniform float u_phase;          // [0, 1) exact closed cycle
uniform int u_cosmosMode;       // 0=aurora, 1=starfield, 2=nebula, 3=singularity
uniform vec3 u_colorBack;
uniform vec3 u_colors[5];
uniform float u_colorCount;
uniform float u_seed;

// Aurora params
uniform float u_curtainLayers;  // 1.0 .. 4.0
uniform float u_foldScale;      // 0.4 .. 2.0
uniform float u_shimmer;        // 0.0 .. 1.5
uniform float u_horizonGlow;    // 0.0 .. 1.2
uniform float u_elevation;      // 0.15 .. 0.85

// Deep Space / Nebula / Singularity params
uniform float u_starDensity;    // 0.2 .. 1.8
uniform float u_depthLayers;    // 3.0 .. 10.0
uniform float u_nebulaIntensity;// 0.2 .. 1.6
uniform float u_twinkle;        // 0.0 .. 1.5
uniform float u_glow;           // 0.2 .. 1.8
uniform float u_coreScale;      // 0.5 .. 1.8

const float TAU = 6.28318530718;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 hash32(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yzz) * p3.zyx);
}

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);

  float n000 = hash13(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash13(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);
  float nxy0 = mix(nx00, nx10, f.y);
  float nxy1 = mix(nx01, nx11, f.y);
  return mix(nxy0, nxy1, f.z);
}

// Closed-loop 3D fBM using a circular trajectory in Z-offset space (exact u_phase periodicity)
float periodicFbm(vec2 p, float phase, float radius, float seed) {
  float ang = TAU * phase;
  vec3 q = vec3(p, seed);
  vec3 loopShift = vec3(cos(ang) * radius, sin(ang) * radius, sin(ang * 2.0 + 0.8) * radius * 0.45);
  float val = 0.0;
  float amp = 0.52;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    val += amp * noise3(q + loopShift);
    q.xy = rot * q.xy * 2.04 + vec2(17.1, 31.7);
    q.z = q.z * 1.65 + 4.3;
    loopShift *= 1.35;
    amp *= 0.5;
  }
  return val;
}

vec3 samplePalette(float t) {
  float n = max(2.0, min(5.0, u_colorCount));
  float x = clamp(t, 0.0, 0.9999) * (n - 1.0);
  int i0 = int(floor(x));
  int i1 = min(int(n) - 1, i0 + 1);
  return mix(u_colors[i0], u_colors[i1], smoothstep(0.0, 1.0, fract(x)));
}

// Crisp multi-magnitude twinkling night-sky starfield (strictly periodic in u_phase)
vec3 renderStarfieldLayer(vec2 p, float scale, float density, float phase, float twinkleAmt, float seed) {
  vec2 gv = fract(p * scale) - 0.5;
  vec2 id = floor(p * scale);
  vec3 h = hash32(id + vec2(seed * 19.3, u_seed * 7.7));

  float threshold = clamp(1.0 - density * 0.24, 0.48, 0.96);
  if (h.z < threshold) return vec3(0.0);

  vec2 pos = (h.xy - 0.5) * 0.78;
  float d = length(gv - pos);
  float mag = (h.z - threshold) / (1.0 - threshold);

  // Pinpoint star core + subtle diffraction halo on brightest stars
  float size = mix(0.012, 0.055, mag * mag);
  float core = exp(-d * d / max(0.00008, size * size * 0.25));
  float halo = exp(-d / max(0.015, size * 1.4)) * 0.28 * mag;

  // Subtle 4-point diffraction cross on top 15% brightest stars
  float crossSpike = 0.0;
  if (mag > 0.78) {
    vec2 dp = abs(gv - pos);
    crossSpike = (exp(-dp.x * 110.0) * exp(-dp.y * 12.0) + exp(-dp.y * 110.0) * exp(-dp.x * 12.0)) * (mag - 0.78) * 1.8;
  }

  float twCycles = 1.0 + floor(h.x * 3.0);
  float tw = mix(1.0, 0.62 + 0.38 * sin(TAU * (phase * twCycles + h.y)), twinkleAmt);

  // Realistic stellar temperature tint (blue-white to warm gold)
  vec3 starCol = mix(vec3(0.74, 0.86, 1.0), vec3(1.0, 0.92, 0.78), h.x);
  return starCol * (core + halo + crossSpike) * tw * (0.45 + mag * 0.95);
}

vec3 backgroundStars(vec2 p, float density, float phase, float twinkleAmt) {
  vec3 stars = vec3(0.0);
  stars += renderStarfieldLayer(p, 22.0, density, phase, twinkleAmt, 1.0) * 1.0;
  stars += renderStarfieldLayer(p + vec2(3.1, 1.7), 44.0, density * 1.1, phase, twinkleAmt * 0.85, 2.0) * 0.65;
  stars += renderStarfieldLayer(p + vec2(7.4, 5.2), 78.0, density * 1.2, phase, twinkleAmt * 0.6, 3.0) * 0.38;
  return stars;
}

// =========================================================================
// SUB-MODE 0: VOLUMETRIC NORTHERN LIGHTS (AURORA CURTAINS)
// =========================================================================
vec3 renderAurora(vec2 uv, float aspect) {
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

  // OLED pure-dark arctic zenith -> subtle atmospheric horizon glow
  vec3 zenith = u_colorBack * 0.65;
  vec3 horizonTint = mix(u_colorBack * 1.5, u_colors[0] * 0.24, 0.55);
  vec3 col = mix(horizonTint, zenith, smoothstep(-0.36, 0.42, p.y));
  col += u_colors[0] * exp(-max(0.0, p.y + 0.36) * 5.2) * 0.16 * u_horizonGlow;

  // Crisp stars in upper sky (masked below mountain silhouette)
  float mtnH = -0.37
             + sin(p.x * 2.1 + u_seed) * 0.045
             + sin(p.x * 5.3 + u_seed * 2.1) * 0.022
             + sin(p.x * 11.7 + 1.4) * 0.008;
  float skyMask = smoothstep(mtnH - 0.004, mtnH + 0.006, p.y);
  col += backgroundStars(p, u_starDensity, u_phase, 0.75) * skyMask * smoothstep(-0.34, 0.12, p.y);

  // Volumetric multi-sheet aurora raymarching onto curved polar sky dome
  int sheets = int(clamp(round(u_curtainLayers * 6.0), 6.0, 24.0));
  vec3 auroraAcc = vec3(0.0);
  float elevShift = (u_elevation - 0.48) * 0.65;

  for (int i = 0; i < 24; i++) {
    if (i >= sheets) break;
    float fi = float(i) / float(sheets);
    float depth = mix(0.65, 3.2, fi);

    // Perspective projection onto high-altitude ionospheric curtain plane
    float py = max(0.04, (uv.y - 0.14 - elevShift * 0.45) + 0.32 * fi);
    vec2 planePos = vec2(p.x * depth * 0.92, depth * 0.72);

    // Undulating sinuous ribbon fold with exact periodic horizontal flow + vertical wave
    float wave1 = sin(planePos.x * (1.35 * u_foldScale) + TAU * u_phase + fi * 4.2 + u_seed);
    float wave2 = sin(planePos.x * (2.65 * u_foldScale) - TAU * u_phase * 2.0 + fi * 2.7 + u_seed * 1.9) * 0.52;
    float foldNoise = periodicFbm(planePos * vec2(0.55 * u_foldScale, 0.35), u_phase, 0.42, u_seed + fi * 1.7);
    float ribbonCenter = 0.22 + elevShift * 0.45 + (wave1 * 0.11 + wave2 * 0.065) + (foldNoise - 0.5) * 0.32;

    // Curtain distance & vertical luminous drop-off (bright sharp bottom edge, airy rising top)
    float dist = uv.y - ribbonCenter;
    float bottomEdge = smoothstep(-0.045, 0.035, dist);
    float topFade = exp(-max(0.0, dist) * mix(4.2, 7.6, fi));
    float curtainShape = bottomEdge * topFade;

    // Fine vertical magnetic field ray striations shimmering smoothly
    float rayFreq = mix(14.0, 32.0, fi) * u_foldScale;
    float ray1 = 0.5 + 0.5 * sin(planePos.x * rayFreq + foldNoise * 9.0 + TAU * u_phase * 2.0);
    float ray2 = 0.5 + 0.5 * sin(planePos.x * (rayFreq * 1.73) - TAU * u_phase * 3.0 + fi * 6.0);
    float striations = mix(1.0, pow(ray1 * 0.65 + ray2 * 0.35, 1.55) * 1.65, clamp(u_shimmer, 0.0, 1.5) * 0.75);

    // Horizontal ribbon continuity mask so curtains arch organically across the sky
    float archMask = smoothstep(-0.15, 0.65, foldNoise) * exp(-p.x * p.x * 0.32);

    // Altitude-driven color transition: bright emerald/cyan bottom -> violet/crimson upper altitudes
    float altT = clamp(dist * 2.3 + fi * 0.45, 0.0, 1.0);
    vec3 sheetCol = samplePalette(altT);

    float density = curtainShape * striations * archMask * (1.0 - fi * 0.55) * (1.0 / (0.65 + py));
    auroraAcc += sheetCol * density * (1.85 / float(sheets));
  }

  col += auroraAcc * skyMask * 1.45;

  // Subtle arctic alpine mountain silhouette & faint aurora reflection on snow mist
  vec3 mtnCol = u_colorBack * 0.38 + auroraAcc * 0.045;
  float ridgeRim = smoothstep(0.018, 0.0, abs(p.y - mtnH)) * 0.22 * u_horizonGlow;
  col = mix(mtnCol, col, skyMask);
  col += u_colors[0] * ridgeRim;

  return col;
}

// =========================================================================
// SUB-MODE 1: DEEP SPACE STAR VOYAGE (3D PARALLAX WARP)
// =========================================================================
vec3 renderStarVoyage(vec2 uv, float aspect) {
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
  vec3 col = u_colorBack * 0.55;

  // Subtle distant cosmic dust ribbon drifting periodically behind the starfield
  float dust = periodicFbm(p * 1.9 + vec2(u_seed, 0.0), u_phase, 0.35, u_seed + 4.0);
  float dust2 = periodicFbm(p * 3.6 - vec2(0.0, u_seed), u_phase, 0.45, u_seed + 9.0);
  float band = exp(-pow(p.y * 1.6 + p.x * 0.45 + (dust - 0.5) * 0.6, 2.0) * 3.2);
  vec3 nebulaCol = mix(u_colors[0], u_colors[1], dust2);
  col += nebulaCol * pow(dust * dust2, 1.35) * (0.35 + band * 0.85) * u_nebulaIntensity * 0.65;

  // Multi-layer 3D starfield streaming continuously forward toward the camera
  int layers = int(clamp(round(u_depthLayers), 3.0, 10.0));
  for (int i = 0; i < 10; i++) {
    if (i >= layers) break;
    float fi = float(i) / float(layers);

    // Strict unidirectional forward depth wrap: fract(fi - u_phase) goes 1 -> 0 seamlessly
    float depth = fract(fi - u_phase);
    float scale = mix(14.0, 0.9, depth) / max(0.5, u_coreScale);
    float fade = smoothstep(0.0, 0.14, depth) * smoothstep(1.0, 0.72, depth);

    // Slight gentle parallax camera sway (exact 1-cycle closed orbit)
    vec2 sway = vec2(cos(TAU * u_phase), sin(TAU * u_phase)) * 0.025 * (1.0 - depth);
    vec2 lp = (p + sway) * scale + vec2(float(i) * 19.37 + u_seed * 5.0, float(i) * 7.13);

    vec2 id = floor(lp);
    vec2 gv = fract(lp) - 0.5;

    // Check 3x3 neighborhood so nearby stars' glows never clip at cell borders
    for (int oy = -1; oy <= 1; oy++) {
      for (int ox = -1; ox <= 1; ox++) {
        vec2 offs = vec2(float(ox), float(oy));
        vec2 cid = id + offs;
        vec3 h = hash32(cid + vec2(float(i) * 3.1, u_seed));
        float thresh = clamp(1.0 - u_starDensity * 0.36, 0.35, 0.92);
        if (h.z < thresh) continue;

        vec2 starPos = offs + (h.xy - 0.5) * 0.76 - gv;
        float d = length(starPos);
        float mag = (h.z - thresh) / (1.0 - thresh);

        float r = mix(0.007, 0.028, mag * mag) * u_glow;
        float core = exp(-d * d / max(0.00003, r * r * 0.32));
        float halo = (r * 0.16) / max(0.004, d * d + r * 0.22) * smoothstep(0.42, 0.02, d);
        float star = core * 1.15 + halo * 0.55;

        float tw = mix(1.0, 0.72 + 0.28 * sin(TAU * (u_phase * (1.0 + floor(h.x * 2.0)) + h.y)), u_twinkle);
        vec3 tint = mix(vec3(0.92, 0.96, 1.0), samplePalette(h.x), 0.45);

        col += tint * star * fade * tw * (0.28 + mag * 0.55);
      }
    }
  }

  return col;
}

// =========================================================================
// SUB-MODE 2: ORION VOLUMETRIC NEBULA
// =========================================================================
vec3 renderOrionNebula(vec2 uv, float aspect) {
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
  vec3 col = u_colorBack * 0.45;

  // Deep background starfield
  col += backgroundStars(p * 1.15, u_starDensity, u_phase, u_twinkle) * 0.85;

  // Domain-warped volumetric ionized gas nebula (closed periodic sampling)
  vec2 np = p * (1.65 / max(0.5, u_coreScale));
  float w1 = periodicFbm(np + vec2(1.2, -0.8), u_phase, 0.36, u_seed + 1.0);
  float w2 = periodicFbm(np * 1.45 + vec2(w1 * 1.35, -w1 * 1.15), u_phase, 0.42, u_seed + 5.0);
  float w3 = periodicFbm(np * 2.3 - vec2(w2 * 1.1, w1 * 0.9), u_phase, 0.48, u_seed + 11.0);

  // Radial stellar nursery envelope + dark foreground cosmic dust filaments (OLED high contrast)
  float radial = exp(-dot(p * vec2(0.95, 1.18), p * vec2(0.95, 1.18)) * (2.35 / max(0.5, u_coreScale)));
  float rawCloud = smoothstep(0.32, 0.86, w2 * 0.62 + w3 * 0.44);
  float cloudDensity = pow(rawCloud, 1.9) * (0.08 + radial * 1.25);
  float dustLane = smoothstep(0.36, 0.72, w1 * w3 * 2.05);

  vec3 cOuter = samplePalette(clamp(w1 * 0.88, 0.0, 1.0));
  vec3 cInner = samplePalette(clamp(0.45 + w2 * 0.55, 0.0, 1.0));
  vec3 nebula = mix(cOuter, cInner, smoothstep(0.28, 0.78, w2)) * cloudDensity * u_nebulaIntensity * 1.45;

  // Carve dramatic dark absorption pillars through the ionized gas
  nebula *= (1.0 - dustLane * 0.82);
  col += nebula;

  // Luminous Trapezium-style young star cluster core
  float coreDist = length(p - vec2(0.04, -0.02));
  float coreGlow = exp(-coreDist * (5.5 / max(0.5, u_coreScale))) * u_glow;
  col += mix(u_colors[0], vec3(1.0, 0.96, 0.92), 0.62) * coreGlow * 0.52 * u_nebulaIntensity;

  // Bright foreground stars shining in front of the nebula
  col += renderStarfieldLayer(p + vec2(0.4, 0.2), 14.0, u_starDensity * 0.75, u_phase, u_twinkle, 9.0) * 1.15;

  return col;
}

// =========================================================================
// SUB-MODE 3: SCI-FI GRAVITATIONAL SINGULARITY (BLACK HOLE + ACCRETION DISK)
// =========================================================================
vec3 renderSingularity(vec2 uv, float aspect) {
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
  float r = length(p);
  float rs = 0.145 * u_coreScale; // Event horizon radius

  // Gravitational lensing deflection of background starfield around the Einstein ring
  vec2 dir = p / max(0.0001, r);
  float bend = (rs * rs * 1.45) / max(0.002, r * r + rs * rs * 0.35);
  vec2 lensedP = p - dir * bend * 0.42;

  vec3 col = u_colorBack * 0.35;
  col += backgroundStars(lensedP, u_starDensity, u_phase, u_twinkle) * smoothstep(rs * 0.96, rs * 1.35, r);

  // Subtle relativistic halo around the event horizon
  float einsteinHalo = exp(-abs(r - rs * 1.12) * (18.0 / max(0.5, u_coreScale))) * u_glow;
  col += mix(u_colors[0], u_colors[1], 0.5) * einsteinHalo * 0.42;

  // Swirling 3D tilted accretion disk (foreground equatorial plane)
  float tiltAngle = -0.18;
  mat2 rot = mat2(cos(tiltAngle), -sin(tiltAngle), sin(tiltAngle), cos(tiltAngle));
  vec2 dp = rot * p;

  // Equatorial disk flattened vertically
  vec2 diskCoord = vec2(dp.x, dp.y * 4.4);
  float diskR = length(diskCoord);
  float diskTheta = atan(diskCoord.y, diskCoord.x);

  // Exact integer angular rotation (2 full turns per cycle -> strictly unidirectional & 0 seam)
  float swirl1 = sin(diskTheta * 3.0 - TAU * u_phase * 2.0 + diskR * 22.0);
  float swirl2 = sin(diskTheta * 5.0 - TAU * u_phase * 3.0 + diskR * 38.0);
  float ringNoise = periodicFbm(
    vec2(cos(diskTheta - TAU * u_phase) * 2.2 + diskR * 4.5, sin(diskTheta - TAU * u_phase) * 2.2),
    u_phase,
    0.3,
    u_seed + 2.0
  );

  float innerEdge = smoothstep(rs * 1.04, rs * 1.32, diskR);
  float outerEdge = exp(-max(0.0, diskR - rs * 1.32) * (4.6 / max(0.5, u_coreScale)));
  float filaments = 0.55 + 0.45 * (swirl1 * 0.55 + swirl2 * 0.3 + (ringNoise - 0.5) * 0.9);
  float diskBand = innerEdge * outerEdge * max(0.12, filaments);

  // Relativistic Doppler beaming (approaching left side brighter & hotter)
  float doppler = mix(0.72, 1.42, smoothstep(0.35, -0.35, dp.x));
  vec3 diskCol = samplePalette(clamp((diskR - rs) * 2.2, 0.0, 1.0));
  diskCol = mix(diskCol, vec3(1.0, 0.96, 0.90), smoothstep(rs * 1.85, rs * 1.08, diskR) * 0.62);

  // Gravitationally lensed upper & lower arched photon-sphere image of the far side of the disk
  float lensedRadius = rs * 1.18;
  float archDist = abs(r - lensedRadius * (1.0 + 0.14 * abs(dp.x) / max(0.08, r)));
  float lensedDisk = exp(-archDist * (24.0 / max(0.5, u_coreScale))) * smoothstep(0.0, 0.25, abs(dp.y) / max(0.02, r));
  float lensedSwirl = 0.65 + 0.35 * sin(atan(dp.y, dp.x) * 4.0 - TAU * u_phase * 2.0 + r * 28.0);

  // Mask far side behind the black hole shadow, keep foreground equatorial belt crossing cleanly in front
  float inFrontOfShadow = smoothstep(-0.025, 0.028, -dp.y + 0.018) * smoothstep(rs * 2.6, rs * 0.75, abs(dp.x));
  float shadowMask = smoothstep(rs * 0.95, rs * 1.05, r);

  // Add lensed background arches (occluded only inside the sharp event horizon)
  vec3 lensedGlow = mix(u_colors[0], vec3(1.0, 0.94, 0.86), 0.45)
                  * lensedDisk * lensedSwirl * doppler * u_nebulaIntensity * u_glow * 1.15;
  col += lensedGlow * shadowMask;

  // Razor-sharp OLED pure-black event horizon shadow
  col *= mix(shadowMask, 1.0, inFrontOfShadow * clamp(diskBand * 1.6, 0.0, 1.0));

  // Foreground luminous equatorial accretion disk crossing cleanly across the black sphere
  float diskMask = mix(shadowMask, 1.0, inFrontOfShadow);
  col += diskCol * diskBand * doppler * u_nebulaIntensity * (0.95 + u_glow * 0.55) * diskMask;

  // Thin crisp photon ring right on the horizon boundary
  float photonRing = exp(-abs(r - rs * 1.03) * (82.0 / max(0.5, u_coreScale)));
  col += mix(u_colors[0], vec3(1.0), 0.72) * photonRing * u_glow * 0.85;

  return col;
}

void main() {
  float aspect = u_resolution.x / max(1.0, u_resolution.y);
  vec3 col;

  if (u_cosmosMode == 0) {
    col = renderAurora(v_uv, aspect);
  } else if (u_cosmosMode == 1) {
    col = renderStarVoyage(v_uv, aspect);
  } else if (u_cosmosMode == 2) {
    col = renderOrionNebula(v_uv, aspect);
  } else {
    col = renderSingularity(v_uv, aspect);
  }

  // Gentle OLED-friendly tone mapping (preserves true deep blacks while keeping highlights luminous)
  col = col / (1.0 + col * 0.28);
  vec2 vig = v_uv - 0.5;
  col *= 1.0 - dot(vig, vig) * 0.24;

  fragColor = vec4(max(col, vec3(0.0)), 1.0);
}
`;

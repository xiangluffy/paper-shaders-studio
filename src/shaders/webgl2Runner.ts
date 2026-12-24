export function hexToRgbNorm(hex: string, fallback: [number, number, number] = [0.1, 0.2, 0.4]): [number, number, number] {
  const clean = (hex || '').trim().replace('#', '');
  if (clean.length < 6) return fallback;
  const num = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(num)) return fallback;
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

export function packColorSlots(colors: string[], fallbackHex = '#38BDF8'): Float32Array {
  const out = new Float32Array(5 * 3);
  const safe = colors.length > 0 ? colors : [fallbackHex];
  for (let i = 0; i < 5; i++) {
    const hex = safe[i % safe.length] || fallbackHex;
    const [r, g, b] = hexToRgbNorm(hex);
    out[i * 3] = r;
    out[i * 3 + 1] = g;
    out[i * 3 + 2] = b;
  }
  return out;
}

export const FULLSCREEN_VERTEX_SHADER = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);
out vec2 v_uv;
void main() {
  vec2 p = POS[gl_VertexID];
  v_uv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

export interface WebGL2QuadContext {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  uniform: (name: string) => WebGLUniformLocation | null;
  dispose: () => void;
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('无法创建 WebGL2 着色器对象');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(`WebGL2 着色器编译失败: ${info}`);
  }
  return shader;
}

export function createWebGL2Quad(
  canvas: HTMLCanvasElement,
  fragmentSource: string
): WebGL2QuadContext {
  const gl = canvas.getContext('webgl2', {
    preserveDrawingBuffer: true,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  if (!gl) {
    throw new Error('当前浏览器不支持 WebGL2，无法渲染此引擎。');
  }

  const vs = compileShader(gl, gl.VERTEX_SHADER, FULLSCREEN_VERTEX_SHADER);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error('无法创建 WebGL2 Program');
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program) || 'Unknown program link error';
    gl.deleteProgram(program);
    throw new Error(`WebGL2 程序链接失败: ${info}`);
  }

  const vao = gl.createVertexArray();
  if (!vao) {
    gl.deleteProgram(program);
    throw new Error('无法创建 WebGL2 VAO');
  }

  const locCache = new Map<string, WebGLUniformLocation | null>();
  const uniform = (name: string) => {
    if (!locCache.has(name)) {
      locCache.set(name, gl.getUniformLocation(program, name));
    }
    return locCache.get(name) ?? null;
  };

  return {
    gl,
    program,
    vao,
    uniform,
    dispose() {
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      locCache.clear();
    },
  };
}

/**
 * Creates a power-of-two WebGL2 texture from a local HTMLImageElement so hardware mipmaps
 * (`textureLod`) work reliably for realistic frosted glass mist and crisp raindrop refraction.
 */
export function uploadLocalImageTexture(
  gl: WebGL2RenderingContext,
  existingTex: WebGLTexture | null,
  img: HTMLImageElement
): { texture: WebGLTexture; aspect: number } {
  const tex = existingTex ?? gl.createTexture();
  if (!tex) throw new Error('无法创建背景纹理');

  const maxDim = Math.min(2048, gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048);
  const w = Math.max(1, img.naturalWidth || img.width || 1);
  const h = Math.max(1, img.naturalHeight || img.height || 1);
  const aspect = w / h;

  // Draw onto an offscreen canvas with flipped Y (WebGL texture origin at bottom-left)
  // and clamp to maxDim so mipmaps are always valid and lightweight.
  const scale = Math.min(1, maxDim / Math.max(w, h));
  const tw = Math.max(2, Math.round(w * scale));
  const th = Math.max(2, Math.round(h * scale));
  const tmp = document.createElement('canvas');
  tmp.width = tw;
  tmp.height = th;
  const ctx = tmp.getContext('2d')!;
  ctx.translate(0, th);
  ctx.scale(1, -1);
  ctx.drawImage(img, 0, 0, tw, th);

  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tmp);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.bindTexture(gl.TEXTURE_2D, null);

  tmp.width = tmp.height = 1;
  return { texture: tex, aspect };
}

export function createPlaceholderTexture(gl: WebGL2RenderingContext): WebGLTexture {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array([9, 14, 24, 255])
  );
  gl.bindTexture(gl.TEXTURE_2D, null);
  return tex;
}

import fs from 'node:fs';
import path from 'node:path';

function isExecutableFile(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    if (process.platform === 'win32') return true;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function findOnSystemPath(binaryName) {
  const rawPath = process.env.PATH || process.env.Path || '';
  if (!rawPath) return null;

  const dirs = rawPath.split(path.delimiter).filter(Boolean);
  const exts =
    process.platform === 'win32'
      ? (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM')
          .split(';')
          .filter(Boolean)
          .map((e) => e.toLowerCase())
      : [''];

  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, `${binaryName}${ext}`);
      if (isExecutableFile(candidate)) return candidate;
    }
  }
  return null;
}

/**
 * Resolves `ffmpeg` or `ffprobe` gracefully without requiring native binary packages:
 * 1. Explicit env override (`FFMPEG_PATH` / `FFPROBE_PATH`)
 * 2. System PATH lookup (macOS / Windows / Linux)
 * 3. Optional lazy import of `@ffmpeg-installer/ffmpeg` or `@ffprobe-installer/ffprobe`
 */
export async function resolveBinary(tool) {
  const envVar = tool === 'ffprobe' ? 'FFPROBE_PATH' : 'FFMPEG_PATH';
  const fromEnv = process.env[envVar]?.trim();
  if (fromEnv && isExecutableFile(fromEnv)) {
    return fromEnv;
  }

  const fromPath = findOnSystemPath(tool);
  if (fromPath) {
    return fromPath;
  }

  const pkgName =
    tool === 'ffprobe' ? '@ffprobe-installer/ffprobe' : '@ffmpeg-installer/ffmpeg';
  try {
    const mod = await import(pkgName);
    const resolved = mod?.default?.path || mod?.path;
    if (typeof resolved === 'string' && isExecutableFile(resolved)) {
      return resolved;
    }
  } catch {
    // Optional package not installed; return null gracefully
  }

  return null;
}

export async function resolveMediaTools() {
  const [ffmpeg, ffprobe] = await Promise.all([
    resolveBinary('ffmpeg'),
    resolveBinary('ffprobe'),
  ]);
  return { ffmpeg, ffprobe };
}

export const FFMPEG_INSTALL_HINTS = {
  macOS: 'brew install ffmpeg',
  windows: 'winget install Gyan.FFmpeg',
  linux: 'sudo apt install ffmpeg',
};

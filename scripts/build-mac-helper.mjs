import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

export const HELPER_SOURCE_PATH = path.join(PROJECT_ROOT, 'macos', 'WallpaperHelper.swift');

export function getMacAppSupportDir(homeDir = os.homedir()) {
  return path.join(homeDir, 'Library', 'Application Support', 'PaperShadersStudio');
}

export function getMacHelperPaths(homeDir = os.homedir()) {
  const appSupportDir = getMacAppSupportDir(homeDir);
  const binDir = path.join(appSupportDir, 'bin');
  return {
    appSupportDir,
    binDir,
    binaryPath: path.join(binDir, 'PaperShadersWallpaperHelper'),
    hashPath: path.join(binDir, 'source.sha256'),
  };
}

export function ensureMacWallpaperHelper(options = {}) {
  const platform = options.platform ?? process.platform;
  if (platform !== 'darwin') {
    return { supported: false, platform, compiled: false, binaryPath: null };
  }

  const sourcePath = options.sourcePath ?? HELPER_SOURCE_PATH;
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`未找到 macOS 原生伴侣源码：${sourcePath}`);
  }

  const swiftcPath = options.swiftcPath ?? '/usr/bin/swiftc';
  const { binDir, binaryPath, hashPath } = getMacHelperPaths(options.homeDir);
  fs.mkdirSync(binDir, { recursive: true });

  const sourceBytes = fs.readFileSync(sourcePath);
  const sourceHash = crypto.createHash('sha256').update(sourceBytes).digest('hex');

  const existingHash = fs.existsSync(hashPath)
    ? fs.readFileSync(hashPath, 'utf8').trim()
    : '';

  if (existingHash === sourceHash && fs.existsSync(binaryPath)) {
    return {
      supported: true,
      platform,
      compiled: false,
      binaryPath,
      sha256: sourceHash,
    };
  }

  if (!fs.existsSync(swiftcPath)) {
    throw new Error(
      '未检测到 /usr/bin/swiftc。请先运行 xcode-select --install 安装 Apple Command Line Tools。'
    );
  }

  const tmpBin = `${binaryPath}.tmp.${process.pid}`;
  try {
    execFileSync(
      swiftcPath,
      [
        '-O',
        '-framework',
        'AppKit',
        '-framework',
        'AVFoundation',
        '-framework',
        'CoreMedia',
        '-framework',
        'CoreVideo',
        '-framework',
        'CoreGraphics',
        '-framework',
        'Network',
        sourcePath,
        '-o',
        tmpBin,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
    fs.chmodSync(tmpBin, 0o755);
    fs.renameSync(tmpBin, binaryPath);
    fs.writeFileSync(hashPath, `${sourceHash}\n`, 'utf8');
  } catch (err) {
    try {
      fs.rmSync(tmpBin, { force: true });
    } catch {
      // ignore
    }
    const detail = err?.stderr ? String(err.stderr) : err instanceof Error ? err.message : String(err);
    throw new Error(`macOS 伴侣编译失败：${detail}`);
  }

  return {
    supported: true,
    platform,
    compiled: true,
    binaryPath,
    sha256: sourceHash,
  };
}

// Allow direct CLI execution (`npm run build:mac-helper`)
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  try {
    const res = ensureMacWallpaperHelper();
    console.log(JSON.stringify(res, null, 2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { ensureMacWallpaperHelper, getMacAppSupportDir } from './build-mac-helper.mjs';

const execFileAsync = promisify(execFile);

export function makeTimestampedFilename(prefix, ext, nowMs = Date.now()) {
  const cleanExt = ext.replace(/^\./, '');
  const rand = Math.random().toString(36).slice(2, 6);
  return `${prefix}-${nowMs}-${rand}.${cleanExt}`;
}

export function pruneOldFiles(dir, prefix, keepCount = 2) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs
    .readdirSync(dir)
    .filter((name) => name.startsWith(`${prefix}-`))
    .map((name) => {
      const fullPath = path.join(dir, name);
      const stat = fs.statSync(fullPath);
      return { name, fullPath, mtimeMs: stat.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));

  const removed = [];
  for (const item of entries.slice(Math.max(1, keepCount))) {
    try {
      fs.unlinkSync(item.fullPath);
      removed.push(item.name);
    } catch {
      // ignore
    }
  }
  return removed;
}

export function resolveTargetDisplays(displays, target) {
  if (!Array.isArray(displays) || displays.length === 0) return [];
  if (!target || target === 'all') return displays.slice();
  if (target === 'main') {
    const main = displays.find((d) => d.isMain) ?? displays[0];
    return [main];
  }
  const exact = displays.find((d) => String(d.id) === String(target));
  return exact ? [exact] : [displays.find((d) => d.isMain) ?? displays[0]];
}

async function runHelperJson(binaryPath, args) {
  const { stdout } = await execFileAsync(binaryPath, args, {
    timeout: 15000,
    maxBuffer: 4 * 1024 * 1024,
  });
  const text = stdout.trim();
  return text ? JSON.parse(text) : {};
}

export async function getMacosWallpaperStatus(options = {}) {
  const platform = options.platform ?? process.platform;
  if (platform !== 'darwin') {
    return { supported: false, platform, displays: [], live: null };
  }
  const helper = ensureMacWallpaperHelper({ platform, homeDir: options.homeDir });
  if (!helper.supported || !helper.binaryPath) {
    return { supported: false, platform, displays: [], live: null };
  }
  const [displays, live] = await Promise.all([
    runHelperJson(helper.binaryPath, ['--list-displays']),
    runHelperJson(helper.binaryPath, ['--status']),
  ]);
  return {
    supported: true,
    platform,
    displays,
    live,
  };
}

export async function applyMacosStaticWallpaper({
  imagePath,
  target = 'all',
  keepLive = false,
  homeDir,
}) {
  const helper = ensureMacWallpaperHelper({ homeDir });
  if (!helper.supported || !helper.binaryPath) {
    throw new Error('仅 macOS 支持一键设为系统桌面壁纸');
  }
  const args = ['--set-static', '--image', imagePath, '--target', target];
  if (keepLive) args.push('--keep-live');
  const applied = await runHelperJson(helper.binaryPath, args);
  const status = await getMacosWallpaperStatus({ homeDir });
  return { ok: Boolean(applied?.ok ?? true), applied, status };
}

export async function applyMacosLiveWallpaper({
  videoPath,
  target = 'all',
  resolution = '4k',
  presetTitle = '',
  studioUrl = 'http://127.0.0.1:5173',
  homeDir,
}) {
  const helper = ensureMacWallpaperHelper({ homeDir });
  if (!helper.supported || !helper.binaryPath) {
    throw new Error('仅 macOS 支持一键设为动态桌面壁纸');
  }

  const appDir = getMacAppSupportDir(homeDir);
  fs.mkdirSync(appDir, { recursive: true });

  const configPath = path.join(appDir, 'live-config.json');
  const liveConfig = {
    videoPath,
    target,
    resolution,
    presetTitle,
    studioUrl,
    paused: false,
  };
  fs.writeFileSync(configPath, JSON.stringify(liveConfig, null, 2), 'utf8');

  const beforeStatus = await runHelperJson(helper.binaryPath, ['--status']);
  if (beforeStatus?.running) {
    await runHelperJson(helper.binaryPath, ['--reload']);
  } else {
    const child = spawn(helper.binaryPath, ['--daemon'], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
  }

  // Wait until helper confirms daemon is running with the updated videoPath
  const deadline = Date.now() + 8000;
  let finalLive = null;
  while (Date.now() < deadline) {
    const st = await runHelperJson(helper.binaryPath, ['--status']);
    if (st?.running && st.videoPath === videoPath) {
      finalLive = st;
      break;
    }
    await new Promise((r) => setTimeout(r, 120));
  }

  if (!finalLive || !finalLive.running) {
    throw new Error('macOS 动态壁纸守护进程未能正常启动，请重试');
  }

  const status = await getMacosWallpaperStatus({ homeDir });
  return { ok: true, status };
}

export async function controlMacosLiveWallpaper(action, options = {}) {
  if (!['pause', 'resume', 'stop'].includes(action)) {
    throw new Error(`不支持的控制指令：${action}`);
  }
  const helper = ensureMacWallpaperHelper({ homeDir: options.homeDir });
  if (!helper.supported || !helper.binaryPath) {
    throw new Error('仅 macOS 支持控制动态壁纸');
  }
  await runHelperJson(helper.binaryPath, [`--${action}`]);
  const status = await getMacosWallpaperStatus({ homeDir: options.homeDir });
  return { ok: true, status };
}

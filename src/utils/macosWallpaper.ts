import type { ExportResolution } from './exporter';

export interface MacDisplayInfo {
  id: string;
  name: string;
  width: number;
  height: number;
  scale: number;
  isMain: boolean;
}

export interface MacLiveState {
  running: boolean;
  pid?: number;
  paused: boolean;
  autoPaused: boolean;
  resolution: string;
  presetTitle: string;
  target: string;
  videoPath: string;
  studioUrl?: string;
  updatedAt?: string;
}

export interface MacWallpaperStatus {
  supported: boolean;
  platform: string;
  displays: MacDisplayInfo[];
  live: MacLiveState | null;
}

export interface DisplayTargetOption {
  value: string;
  label: string;
}

export const UNSUPPORTED_MAC_STATUS: MacWallpaperStatus = {
  supported: false,
  platform: 'unknown',
  displays: [],
  live: null,
};

/**
 * Pure helper controlling whether the "应用到 Mac" tab & macOS controls are shown.
 * Always returns false on Windows, Linux, or static preview builds.
 */
export function shouldShowMacWallpaperTab(status: MacWallpaperStatus | null | undefined): boolean {
  return Boolean(status && status.supported === true);
}

/**
 * Builds compact target display selector options from real NSScreen metadata.
 */
export function buildDisplayTargetOptions(displays: MacDisplayInfo[]): DisplayTargetOption[] {
  if (!Array.isArray(displays) || displays.length === 0) {
    return [{ value: 'all', label: '当前显示器' }];
  }
  if (displays.length === 1) {
    const only = displays[0];
    return [{ value: 'all', label: only.name || '当前显示器' }];
  }
  const options: DisplayTargetOption[] = [
    { value: 'all', label: '全部显示器' },
    { value: 'main', label: '主显示器' },
  ];
  for (const d of displays) {
    options.push({
      value: d.id,
      label: d.name || `显示器 ${d.id}`,
    });
  }
  return options;
}

export async function fetchMacWallpaperStatus(signal?: AbortSignal): Promise<MacWallpaperStatus> {
  try {
    const resp = await fetch('/api/macos-wallpaper/status', {
      method: 'GET',
      cache: 'no-store',
      signal,
    });
    if (!resp.ok) return UNSUPPORTED_MAC_STATUS;
    const data = (await resp.json()) as Partial<MacWallpaperStatus>;
    if (!data || data.supported !== true) {
      return {
        supported: false,
        platform: typeof data?.platform === 'string' ? data.platform : 'unknown',
        displays: [],
        live: null,
      };
    }
    return {
      supported: true,
      platform: data.platform || 'darwin',
      displays: Array.isArray(data.displays) ? data.displays : [],
      live: data.live ?? null,
    };
  } catch {
    return UNSUPPORTED_MAC_STATUS;
  }
}

export async function uploadMacStaticWallpaper(
  blob: Blob,
  opts: {
    target: string;
    presetTitle: string;
    keepLive?: boolean;
    signal?: AbortSignal;
  }
): Promise<MacWallpaperStatus> {
  const params = new URLSearchParams({
    target: opts.target || 'all',
    presetTitle: opts.presetTitle || '',
  });
  if (opts.keepLive) params.set('keepLive', '1');

  const resp = await fetch(`/api/macos-wallpaper/static?${params.toString()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/png' },
    body: blob,
    signal: opts.signal,
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(payload?.error || '设置 Mac 静态壁纸失败');
  }
  return (payload?.status as MacWallpaperStatus) ?? UNSUPPORTED_MAC_STATUS;
}

export async function uploadMacLiveWallpaper(
  blob: Blob,
  opts: {
    target: string;
    resolution: ExportResolution;
    presetTitle: string;
    studioUrl: string;
    signal?: AbortSignal;
  }
): Promise<MacWallpaperStatus> {
  const params = new URLSearchParams({
    target: opts.target || 'all',
    resolution: opts.resolution,
    presetTitle: opts.presetTitle || '',
    studioUrl: opts.studioUrl || window.location.origin,
  });

  const resp = await fetch(`/api/macos-wallpaper/live?${params.toString()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'video/mp4' },
    body: blob,
    signal: opts.signal,
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(payload?.error || '设置 Mac 动态壁纸失败');
  }
  return (payload?.status as MacWallpaperStatus) ?? UNSUPPORTED_MAC_STATUS;
}

export async function sendMacWallpaperControl(
  action: 'pause' | 'resume' | 'stop'
): Promise<MacWallpaperStatus> {
  const resp = await fetch('/api/macos-wallpaper/control', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }),
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(payload?.error || '控制 Mac 动态壁纸失败');
  }
  return (payload?.status as MacWallpaperStatus) ?? UNSUPPORTED_MAC_STATUS;
}

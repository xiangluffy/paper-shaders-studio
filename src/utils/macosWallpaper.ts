import type { ExportResolution } from './exporter';
import {
  helperClient,
  HelperClientError,
  wakeHelper,
  type HelperDisplay,
  type HelperOperation,
  type HelperPairingStatus,
  type HelperStatusData,
} from '../helperClient';

/** Compatibility name retained for existing App wiring; the protocol is shared by Mac and Windows. */
export type MacDisplayInfo = HelperDisplay;

export interface MacLiveState {
  running: boolean;
  pid?: number;
  paused: boolean;
  resolution: string;
  presetTitle: string;
  target: string;
  videoPath?: string;
  studioUrl?: string;
  updatedAt?: string;
}

export interface MacWallpaperStatus {
  supported: boolean;
  platform: string;
  version?: string;
  availability?: 'available' | 'unpaired' | 'unavailable' | 'error';
  paired?: boolean;
  state?: string;
  stateRevision?: number;
  displayTopologyRevision?: string;
  displays: MacDisplayInfo[];
  live: MacLiveState | null;
  launchAtLogin?: boolean;
  launchAtLoginSupported?: boolean;
  launchAtLoginBlockedReason?: 'app_translocated' | null;
  errorCode?: string;
}
export function detectHelperPlatform(ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''): 'darwin' | 'win32' | 'unknown' {
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return 'unknown';
  return /Windows NT/i.test(ua) ? 'win32' : /Macintosh/i.test(ua) ? 'darwin' : 'unknown';
}

export interface DisplayTargetOption { value: string; label: string; }

export const UNSUPPORTED_MAC_STATUS: MacWallpaperStatus = {
  supported: false,
  platform: 'unknown',
  version: undefined,
  availability: 'unavailable',
  paired: false,
  displays: [],
  live: null,
};

const LOCAL_HELPER_DOWNLOADS = {
  darwin: '/downloads/FocusLab-Wallpaper-Helper-macOS.zip',
  win32: '/downloads/FocusLab-Wallpaper-Helper-Windows-x64.zip',
} as const;

type HelperDownloadEnv = {
  VITE_HELPER_MAC_URL?: string;
  VITE_FOCUSLAB_MAC_HELPER_URL?: string;
  VITE_HELPER_WIN_URL?: string;
  VITE_FOCUSLAB_WINDOWS_HELPER_URL?: string;
};

/**
 * Local helper artifacts are the default so an offline share package works.
 * A deployment can override either URL at build time without changing the UI.
 */
export function getHelperDownloadUrl(platform: string, env?: HelperDownloadEnv): string | null {
  const resolvedEnv = env || (import.meta.env as unknown as HelperDownloadEnv | undefined) || {};
  const configured = platform === 'darwin'
    ? (resolvedEnv.VITE_HELPER_MAC_URL || resolvedEnv.VITE_FOCUSLAB_MAC_HELPER_URL)
    : platform === 'win32'
      ? (resolvedEnv.VITE_HELPER_WIN_URL || resolvedEnv.VITE_FOCUSLAB_WINDOWS_HELPER_URL)
      : undefined;
  if (typeof configured === 'string' && configured.trim()) return configured.trim();
  return platform === 'darwin' || platform === 'win32' ? LOCAL_HELPER_DOWNLOADS[platform] : null;
}

export function shouldShowMacWallpaperTab(status: MacWallpaperStatus | null | undefined): boolean {
  return Boolean(status?.supported === true && (status.platform === 'darwin' || status.platform === 'win32'));
}

export function shouldShowLaunchAtLoginToggle(status: MacWallpaperStatus | null | undefined): boolean {
  return Boolean(
    status?.supported === true &&
    status.availability === 'available' &&
    status.paired === true &&
    status.launchAtLoginSupported === true
  );
}

export function buildDisplayTargetOptions(displays: MacDisplayInfo[]): DisplayTargetOption[] {
  if (!Array.isArray(displays) || displays.length === 0) return [{ value: 'all', label: '当前显示器' }];
  if (displays.length === 1) return [{ value: 'all', label: displays[0].name || '当前显示器' }];
  return [
    { value: 'all', label: '全部显示器' },
    { value: 'main', label: '主显示器' },
    ...displays.map((d) => ({ value: d.id, label: d.name || `显示器 ${d.id}` })),
  ];
}

function statusFromHelper(status: HelperStatusData): MacWallpaperStatus {
  const liveDisplay = status.displays.find((d) => d.mode === 'live' || d.state === 'running' || d.state === 'paused');
  const live = liveDisplay || status.state === 'running' || status.state === 'paused'
    ? {
        running: status.state === 'running' || status.state === 'paused',
        paused: status.state === 'paused',
        resolution: liveDisplay?.resolution || '4k',
        presetTitle: liveDisplay?.presetTitle || '',
        target: 'all',
        updatedAt: status.updatedAt,
      }
    : null;
  return {
    supported: true,
    platform: status.platform,
    version: status.version,
    availability: status.paired ? 'available' : 'unpaired',
    paired: status.paired,
    state: status.state,
    stateRevision: status.stateRevision,
    displayTopologyRevision: status.displayTopologyRevision,
    displays: status.displays,
    live,
    launchAtLogin: status.launchAtLogin,
    launchAtLoginSupported: status.launchAtLoginSupported,
    launchAtLoginBlockedReason: status.launchAtLoginBlockedReason,
  };
}

function errorStatus(error: unknown): MacWallpaperStatus {
  const platform = detectHelperPlatform();
  return {
    ...UNSUPPORTED_MAC_STATUS,
    supported: platform !== 'unknown',
    platform,
    availability: error instanceof HelperClientError && error.code === 'helper_unavailable' ? 'unavailable' : error instanceof HelperClientError && error.code === 'unauthorized' ? 'unpaired' : 'error',
    errorCode: error instanceof HelperClientError ? error.code : 'helper_unavailable',
  };
}

export async function fetchMacWallpaperStatus(signal?: AbortSignal): Promise<MacWallpaperStatus> {
  try {
    const health = await helperClient.health(signal);
    if (!health || !health.ok) return UNSUPPORTED_MAC_STATUS;
    const expectedPlatform = detectHelperPlatform();
    if (expectedPlatform !== 'unknown' && health.platform !== expectedPlatform) {
      throw new HelperClientError({ code: 'protocol_version_unsupported', message: '本机端口响应的平台与当前系统不一致，请检查小助手。', retryable: false });
    }
    if (!helperClient.paired) {
      return { supported: true, platform: health.platform, version: health.version, availability: 'unpaired', paired: false, displays: [], live: null };
    }
    return statusFromHelper(await helperClient.status(signal));
  } catch (error) {
    return errorStatus(error);
  }
}

async function waitOperation(operation: HelperOperation, signal?: AbortSignal): Promise<HelperOperation> {
  const result = operation.state === 'completed' || operation.state === 'failed' || operation.state === 'cancelled'
    ? operation
    : await helperClient.waitForOperation(operation.id, { signal });
  if (result.state !== 'completed') {
    throw new HelperClientError(result.error || { code: 'helper_error', message: '壁纸操作未完成', retryable: false });
  }
  return result;
}

export async function uploadMacStaticWallpaper(blob: Blob, opts: {
  target: string; presetTitle: string; keepLive?: boolean; signal?: AbortSignal;
}): Promise<MacWallpaperStatus> {
  await waitOperation(await helperClient.applyStatic(blob, {
    target: opts.target, presetTitle: opts.presetTitle, signal: opts.signal,
  }), opts.signal);
  return fetchMacWallpaperStatus(opts.signal);
}

export async function uploadMacLiveWallpaper(blob: Blob, opts: {
  target: string; resolution: ExportResolution; presetTitle: string; studioUrl: string; fallbackBlob?: Blob; signal?: AbortSignal;
  onOperation?: (operation: HelperOperation) => void;
}): Promise<MacWallpaperStatus> {
  const operation = await helperClient.applyLive(blob, {
    target: opts.target, resolution: opts.resolution, presetTitle: opts.presetTitle, signal: opts.signal,
  });
  opts.onOperation?.(operation);
  await waitOperation(operation, opts.signal);
  if (opts.fallbackBlob && !opts.signal?.aborted) {
    const fallback = await helperClient.uploadFallbackFrame(opts.fallbackBlob, operation.id, {
      target: opts.target, presetTitle: opts.presetTitle, signal: opts.signal,
    });
    opts.onOperation?.(fallback);
    await waitOperation(fallback, opts.signal);
  }
  return fetchMacWallpaperStatus();
}

export function cancelMacWallpaperOperation(id: string, signal?: AbortSignal): Promise<HelperOperation> {
  return helperClient.cancelOperation(id, { signal });
}

export async function sendMacWallpaperControl(action: 'pause' | 'resume' | 'stop', target = 'all'): Promise<MacWallpaperStatus> {
  await waitOperation(await helperClient.control(action, { target }), undefined);
  return fetchMacWallpaperStatus();
}

export async function setMacLaunchAtLogin(enabled: boolean, signal?: AbortSignal): Promise<MacWallpaperStatus> {
  return statusFromHelper(await helperClient.setLaunchAtLogin(enabled, signal));
}

export const requestHelperPairing = (clientName?: string, signal?: AbortSignal) => helperClient.requestPairing(clientName, signal);
export const pollHelperPairingStatus = (pairingId: string, signal?: AbortSignal): Promise<HelperPairingStatus> => helperClient.pollPairingStatus(pairingId, signal);
export const cancelHelperPairing = (pairingId: string, signal?: AbortSignal): Promise<void> => helperClient.cancelPairing(pairingId, signal);
export const revokeHelperPairing = (signal?: AbortSignal) => helperClient.revokePairing({ signal });
export { helperClient, wakeHelper };

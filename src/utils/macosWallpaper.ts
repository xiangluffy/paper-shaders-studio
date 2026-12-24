import type { ExportResolution } from './exporter';
import {
  helperClient,
  HelperClientError,
  wakeHelper,
  type HelperDisplay,
  type HelperOperation,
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
  paired?: boolean;
  state?: string;
  stateRevision?: number;
  displayTopologyRevision?: string;
  displays: MacDisplayInfo[];
  live: MacLiveState | null;
  errorCode?: string;
}

export interface DisplayTargetOption { value: string; label: string; }

export const UNSUPPORTED_MAC_STATUS: MacWallpaperStatus = {
  supported: false,
  platform: 'unknown',
  paired: false,
  displays: [],
  live: null,
};

export function shouldShowMacWallpaperTab(status: MacWallpaperStatus | null | undefined): boolean {
  return Boolean(status?.supported === true && (status.platform === 'darwin' || status.platform === 'win32'));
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
    paired: status.paired,
    state: status.state,
    stateRevision: status.stateRevision,
    displayTopologyRevision: status.displayTopologyRevision,
    displays: status.displays,
    live,
  };
}

function errorStatus(error: unknown): MacWallpaperStatus {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const platform = /Windows/i.test(ua) ? 'win32' : /Macintosh|Mac OS X/i.test(ua) ? 'darwin' : 'unknown';
  return {
    ...UNSUPPORTED_MAC_STATUS,
    supported: platform !== 'unknown',
    platform,
    errorCode: error instanceof HelperClientError ? error.code : 'helper_unavailable',
  };
}

export async function fetchMacWallpaperStatus(signal?: AbortSignal): Promise<MacWallpaperStatus> {
  try {
    const health = await helperClient.health(signal);
    if (!health || !health.ok) return UNSUPPORTED_MAC_STATUS;
    if (!helperClient.paired) {
      return { supported: true, platform: health.platform, paired: false, displays: [], live: null };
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
  target: string; resolution: ExportResolution; presetTitle: string; studioUrl: string; signal?: AbortSignal;
}): Promise<MacWallpaperStatus> {
  const operation = await helperClient.applyLive(blob, {
    target: opts.target, resolution: opts.resolution, presetTitle: opts.presetTitle, signal: opts.signal,
  });
  await waitOperation(operation, opts.signal);
  return fetchMacWallpaperStatus(opts.signal);
}

export async function sendMacWallpaperControl(action: 'pause' | 'resume' | 'stop'): Promise<MacWallpaperStatus> {
  await waitOperation(await helperClient.control(action), undefined);
  return fetchMacWallpaperStatus();
}

export const requestHelperPairing = (clientName?: string, signal?: AbortSignal) => helperClient.requestPairing(clientName, signal);
export const completeHelperPairing = (pairingId: string, code: string, signal?: AbortSignal) => helperClient.completePairing(pairingId, code, signal);
export const revokeHelperPairing = (signal?: AbortSignal) => helperClient.revokePairing({ signal });
export { helperClient, wakeHelper };

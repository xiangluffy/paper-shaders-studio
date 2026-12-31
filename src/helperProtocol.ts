export const HELPER_PROTOCOL = '1.0' as const;
export const HELPER_VERSION = '1.1.0' as const;
export const HELPER_HOST = '127.0.0.1';
export const HELPER_PORT = 47321;
export const HELPER_BASE_URL = `http://${HELPER_HOST}:${HELPER_PORT}`;
export const HELPER_LIVE_MAX_BYTES = 250 * 1024 * 1024;
export const HELPER_PAIR_TTL_MS = 120_000;

export const HELPER_STATES = ['idle', 'uploading', 'applying', 'running', 'paused', 'stopping', 'error'] as const;
export type HelperState = (typeof HELPER_STATES)[number];
export const OPERATION_STATES = ['queued', 'uploading', 'applying', 'completed', 'failed', 'cancelled'] as const;
export type OperationState = (typeof OPERATION_STATES)[number];

export type HelperErrorCode =
  | 'unauthorized' | 'origin_forbidden' | 'invalid_host' | 'protocol_version_unsupported'
  | 'busy' | 'invalid_state' | 'invalid_media' | 'payload_too_large'
  | 'display_topology_changed' | 'display_not_found' | 'port_in_use' | 'pairing_denied'
  | 'pairing_expired' | 'app_translocated' | 'helper_error';

export interface HelperError { code: HelperErrorCode | string; message: string; retryable: boolean; requestId?: string; }
export interface HelperEnvelope<T = unknown> {
  ok: boolean;
  requestId: string;
  operationId?: string;
  data?: T;
  error?: HelperError;
}
export interface HelperDisplay {
  id: string;
  name: string;
  width: number;
  height: number;
  scale: number;
  isMain: boolean;
  state?: HelperState;
  mode?: 'static' | 'live';
  resolution?: '1080p' | '4k';
  presetTitle?: string;
  lastError?: string | null;
}
export interface HelperStatusData {
  protocol: typeof HELPER_PROTOCOL;
  version: string;
  platform: 'darwin' | 'win32';
  paired: boolean;
  state: HelperState;
  stateRevision: number;
  displayTopologyRevision: string;
  updatedAt: string;
  displays: HelperDisplay[];
  activeOperation: string | null;
  launchAtLogin?: boolean;
  launchAtLoginSupported?: boolean;
  launchAtLoginBlockedReason?: 'app_translocated' | null;
}
export interface HelperHealthData {
  ok: true;
  protocol: typeof HELPER_PROTOCOL;
  version: string;
  platform: 'darwin' | 'win32';
  paired: boolean;
}

export function isHelperHealth(value: unknown, expectedPlatform?: string): value is HelperHealthData {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<HelperHealthData>;
  return v.ok === true && v.protocol === HELPER_PROTOCOL && (v.platform === 'darwin' || v.platform === 'win32') &&
    (!expectedPlatform || v.platform === expectedPlatform);
}

export function isHelperStatus(value: unknown): value is HelperStatusData {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<HelperStatusData>;
  return v.protocol === HELPER_PROTOCOL && typeof v.stateRevision === 'number' &&
    typeof v.displayTopologyRevision === 'string' && Array.isArray(v.displays);
}

/** Compare numeric release versions; a newer installed helper is never stale. */
export function isHelperVersionStale(current: string | undefined, expected: string = HELPER_VERSION): boolean {
  const parse = (version: string) => /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(version);
  const lhs = current && parse(current);
  const rhs = parse(expected);
  if (!lhs || !rhs) return false;
  for (let i = 1; i <= 3; i += 1) {
    if (Number(lhs[i]) !== Number(rhs[i])) return Number(lhs[i]) < Number(rhs[i]);
  }
  return Boolean(current && current.includes('-') && !expected.includes('-'));
}

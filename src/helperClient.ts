import {
  HELPER_BASE_URL, HELPER_LIVE_MAX_BYTES, HELPER_PROTOCOL, HELPER_STATES, OPERATION_STATES,
  isHelperHealth, isHelperStatus,
  type HelperEnvelope, type HelperError, type HelperHealthData, type HelperStatusData,
  type OperationState,
} from './helperProtocol';

export type { HelperDisplay, HelperHealthData, HelperStatusData, HelperState } from './helperProtocol';

export interface HelperOperation {
  id: string;
  kind: 'static' | 'live' | 'fallback-frame' | 'control';
  state: OperationState;
  createdAt: string;
  updatedAt: string;
  error?: HelperError;
}

export interface HelperPairing { pairingId: string; expiresAt: string; }
export type HelperPairingState = 'pending' | 'approved' | 'denied' | 'expired';
export interface HelperPairingStatus {
  status: HelperPairingState;
  token?: string;
  expiresAt?: string;
}
export interface HelperMutationOptions {
  target?: string;
  signal?: AbortSignal;
  idempotencyKey?: string;
  topologyRevision?: string;
}
export interface HelperUploadOptions extends HelperMutationOptions {
  presetTitle?: string;
  resolution?: '1080p' | '4k';
}
export interface HelperClientOptions {
  fetch?: typeof globalThis.fetch;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  timeoutMs?: number;
}

export class HelperClientError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly requestId?: string;
  readonly status?: number;

  constructor(error: HelperError, status?: number) {
    super(error.message);
    this.name = 'HelperClientError';
    this.code = error.code;
    this.retryable = error.retryable;
    this.requestId = error.requestId;
    this.status = status;
  }
}

const TOKEN_KEY = 'focuslab-helper:pairing:v1';
const PNG_MAX_BYTES = 64 * 1024 * 1024;
const terminalStates = new Set<OperationState>(['completed', 'failed', 'cancelled']);

function clientError(code: string, message: string, retryable = false): HelperClientError {
  return new HelperClientError({ code, message, retryable });
}

function defaultStorage(): HelperClientOptions['storage'] {
  try { return globalThis.localStorage; } catch { return null; }
}

function uniqueKey(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (!globalThis.crypto?.getRandomValues) throw clientError('helper_error', 'Secure randomness is unavailable.');
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function validStatus(value: unknown): value is HelperStatusData {
  return isHelperStatus(value) && HELPER_STATES.includes(value.state) &&
    (value.platform === 'darwin' || value.platform === 'win32') && typeof value.paired === 'boolean' &&
    typeof value.version === 'string' && typeof value.updatedAt === 'string' &&
    Number.isSafeInteger(value.stateRevision) && value.stateRevision >= 0 &&
    (value.activeOperation === null || typeof value.activeOperation === 'string') &&
    (value.launchAtLogin === undefined || typeof value.launchAtLogin === 'boolean') &&
    (value.launchAtLoginSupported === undefined || typeof value.launchAtLoginSupported === 'boolean') &&
    (value.launchAtLoginBlockedReason === undefined || value.launchAtLoginBlockedReason === null || typeof value.launchAtLoginBlockedReason === 'string') &&
    value.displays.every((d) => typeof d.id === 'string' && typeof d.name === 'string' &&
      Number.isFinite(d.width) && Number.isFinite(d.height) && Number.isFinite(d.scale) &&
      typeof d.isMain === 'boolean' && (!d.state || HELPER_STATES.includes(d.state)));
}

function validOperation(value: unknown): value is HelperOperation {
  if (!value || typeof value !== 'object') return false;
  const op = value as HelperOperation;
  return typeof op.id === 'string' && ['static', 'live', 'fallback-frame', 'control'].includes(op.kind) &&
    OPERATION_STATES.includes(op.state) && typeof op.createdAt === 'string' && typeof op.updatedAt === 'string';
}

/** Fixed loopback endpoint. Tokens are only ever sent in Authorization headers. */
export class HelperClient {
  private readonly fetcher: typeof globalThis.fetch;
  private readonly storage: HelperClientOptions['storage'];
  private readonly timeoutMs: number;
  private token: string | null = null;
  private snapshot: HelperStatusData | null = null;

  constructor(options: HelperClientOptions = {}) {
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.storage = options.storage === undefined ? defaultStorage() : options.storage;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    try { this.token = this.storage?.getItem(TOKEN_KEY) || null; } catch { /* Memory-only pairing. */ }
  }

  get paired(): boolean { return Boolean(this.token); }
  get lastStatus(): HelperStatusData | null { return this.snapshot; }

  private saveToken(token: string | null): void {
    this.token = token;
    this.snapshot = null;
    try {
      if (token) this.storage?.setItem(TOKEN_KEY, token);
      else this.storage?.removeItem(TOKEN_KEY);
    } catch { /* A denied browser storage permission must not break pairing. */ }
  }

  private async request<T>(path: string, init: RequestInit = {}, auth = true, timeoutMs = this.timeoutMs): Promise<HelperEnvelope<T>> {
    if (init.signal?.aborted) throw init.signal.reason ?? new DOMException('Aborted', 'AbortError');
    if (auth && !this.token) throw clientError('unauthorized', 'Pair with the desktop helper first.');
    const controller = new AbortController();
    const onAbort = () => controller.abort(init.signal?.reason);
    init.signal?.addEventListener('abort', onAbort, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    const headers = new Headers(init.headers);
    headers.set('X-FocusLab-Protocol', HELPER_PROTOCOL);
    if (auth) headers.set('Authorization', `Bearer ${this.token}`);
    try {
      const response = await this.fetcher(`${HELPER_BASE_URL}${path}`, {
        ...init, headers, signal: controller.signal, mode: 'cors', credentials: 'omit',
        redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer',
      });
      const payload = await response.json().catch(() => null) as HelperEnvelope<T> | null;
      if (!payload || typeof payload.ok !== 'boolean' || typeof payload.requestId !== 'string') {
        throw clientError('protocol_version_unsupported', 'The local service is not a compatible FocusLab helper.');
      }
      if (!response.ok || !payload.ok) {
        const detail = payload.error;
        if (auth && (detail?.code === 'unauthorized' || response.status === 401)) this.saveToken(null);
        throw new HelperClientError({
          code: detail?.code ?? 'helper_error', message: detail?.message ?? `Helper request failed (${response.status}).`,
          retryable: detail?.retryable === true, requestId: detail?.requestId ?? payload.requestId,
        }, response.status);
      }
      return payload;
    } catch (error) {
      if (init.signal?.aborted) throw init.signal.reason ?? new DOMException('Aborted', 'AbortError');
      if (error instanceof HelperClientError) throw error;
      if (timedOut) throw clientError('helper_timeout', 'The desktop helper did not respond in time.', true);
      throw clientError('helper_unavailable', 'The desktop helper is unavailable. Open it and try again.', true);
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener('abort', onAbort);
    }
  }

  async health(signal?: AbortSignal): Promise<HelperHealthData> {
    const { data } = await this.request<HelperHealthData>('/health', { signal }, false, Math.min(this.timeoutMs, 2_000));
    if (!isHelperHealth(data) || typeof data.version !== 'string' || typeof data.paired !== 'boolean') {
      throw clientError('protocol_version_unsupported', 'Update the desktop helper to a compatible version.');
    }
    return data;
  }

  async status(signal?: AbortSignal): Promise<HelperStatusData> {
    const { data } = await this.request<HelperStatusData>('/status', { signal });
    if (!validStatus(data)) throw clientError('protocol_version_unsupported', 'The desktop helper returned an invalid status.');
    // Concurrent polling responses can arrive out of order.
    if (!this.snapshot || data.stateRevision >= this.snapshot.stateRevision) this.snapshot = data;
    return this.snapshot;
  }

  async requestPairing(clientName = 'FocusLab Studio', signal?: AbortSignal): Promise<HelperPairing> {
    const { data } = await this.request<HelperPairing>('/pair/request', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clientName }), signal,
    }, false);
    if (!data || typeof data.pairingId !== 'string' || typeof data.expiresAt !== 'string') {
      throw clientError('protocol_version_unsupported', 'The desktop helper returned an invalid pairing request.');
    }
    return data;
  }

  /** Read a pending pairing challenge. An approved token is accepted once and persisted immediately. */
  async pollPairingStatus(pairingId: string, signal?: AbortSignal): Promise<HelperPairingStatus> {
    if (!pairingId || pairingId.length > 256) throw clientError('invalid_state', 'Invalid pairing request.');
    const { data } = await this.request<HelperPairingStatus>(`/pair/status/${encodeURIComponent(pairingId)}`, { signal }, false, Math.min(this.timeoutMs, 4_000));
    if (!data || !['pending', 'approved', 'denied', 'expired'].includes(data.status)) {
      throw clientError('protocol_version_unsupported', 'The desktop helper returned an invalid pairing status.');
    }
    if (data.status === 'approved') {
      // The helper deliberately omits the token on every read after the one-time
      // delivery. Keep the already persisted token and accept that terminal state.
      if (data.token == null && this.token) return data;
      if (typeof data.token !== 'string' || data.token.length < 32 || /\s/.test(data.token)) {
        throw clientError('protocol_version_unsupported', 'The desktop helper returned an invalid pairing token.');
      }
      this.saveToken(data.token);
    } else if (data.token != null) {
      throw clientError('protocol_version_unsupported', 'The desktop helper returned an unexpected pairing token.');
    }
    return data;
  }

  /** Invalidate a pending challenge when the browser leaves or the user cancels. */
  async cancelPairing(pairingId: string, signal?: AbortSignal): Promise<void> {
    if (!pairingId || pairingId.length > 256) return;
    await this.request(`/pair/cancel/${encodeURIComponent(pairingId)}`, {
      method: 'POST', signal,
    }, false, Math.min(this.timeoutMs, 4_000));
  }

  private async mutationHeaders(options: HelperMutationOptions, contentType = 'application/json'): Promise<Headers> {
    const revision = options.topologyRevision ?? (await this.status(options.signal)).displayTopologyRevision;
    const headers = new Headers({
      'Content-Type': contentType,
      'Idempotency-Key': options.idempotencyKey ?? uniqueKey(),
      'X-FocusLab-Topology-Revision': revision,
    });
    return headers;
  }

  async revokePairing(options: HelperMutationOptions = {}): Promise<void> {
    const headers = await this.mutationHeaders(options);
    await this.request('/pair/revoke-all', { method: 'POST', headers, body: '{}', signal: options.signal });
    this.saveToken(null);
  }

  private async upload(kind: 'static' | 'live' | 'fallback-frame', blob: Blob, options: HelperUploadOptions, operationId?: string): Promise<HelperOperation> {
    const live = kind === 'live';
    if (blob.size === 0 || blob.type !== (live ? 'video/mp4' : 'image/png')) {
      throw clientError('invalid_media', live ? 'Upload an H.264 MP4 file.' : 'Upload a PNG image.');
    }
    if (blob.size > (live ? HELPER_LIVE_MAX_BYTES : PNG_MAX_BYTES)) {
      throw clientError('payload_too_large', live ? 'MP4 files must be at most 250 MB.' : 'PNG files must be at most 64 MB.');
    }
    const headers = await this.mutationHeaders(options, blob.type);
    if (operationId) headers.set('X-FocusLab-Operation-Id', operationId);
    const params = new URLSearchParams({ target: options.target || 'all', presetTitle: options.presetTitle || '' });
    if (live) params.set('resolution', options.resolution ?? '4k');
    let payload: HelperEnvelope<HelperOperation>;
    try {
      payload = await this.request<HelperOperation>(`/wallpaper/${kind}?${params}`, {
        method: 'POST', headers, body: blob, signal: options.signal,
      }, true, 5 * 60_000);
    } catch (error) {
      if (options.signal?.aborted) throw clientError('cancellation_unconfirmed', '上传已中断，尚未收到远端任务编号；请刷新小助手状态确认结果。', true);
      throw error;
    }
    const { data } = payload;
    if (!validOperation(data)) throw clientError('protocol_version_unsupported', 'The desktop helper returned an invalid operation.');
    return data;
  }

  applyStatic(blob: Blob, options: HelperUploadOptions = {}): Promise<HelperOperation> {
    return this.upload('static', blob, options);
  }

  applyLive(blob: Blob, options: HelperUploadOptions = {}): Promise<HelperOperation> {
    return this.upload('live', blob, options);
  }

  uploadFallbackFrame(blob: Blob, operationId: string, options: HelperUploadOptions = {}): Promise<HelperOperation> {
    if (!operationId) return Promise.reject(clientError('invalid_state', 'A live operation is required for its fallback frame.'));
    return this.upload('fallback-frame', blob, options, operationId);
  }

  async control(action: 'pause' | 'resume' | 'stop', options: HelperMutationOptions = {}): Promise<HelperOperation> {
    if (!['pause', 'resume', 'stop'].includes(action)) throw clientError('invalid_state', 'Unsupported wallpaper action.');
    const headers = await this.mutationHeaders(options);
    const { data } = await this.request<HelperOperation>('/wallpaper/control', {
      method: 'POST', headers, body: JSON.stringify({ action, target: options.target || 'all' }), signal: options.signal,
    });
    if (!validOperation(data)) throw clientError('protocol_version_unsupported', 'The desktop helper returned an invalid operation.');
    return data;
  }

  async setLaunchAtLogin(enabled: boolean, signal?: AbortSignal): Promise<HelperStatusData> {
    const { data } = await this.request<HelperStatusData>('/settings/launch-at-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: Boolean(enabled) }),
      signal,
    });
    if (!validStatus(data)) throw clientError('protocol_version_unsupported', 'The desktop helper returned an invalid status.');
    if (!this.snapshot || data.stateRevision >= this.snapshot.stateRevision) this.snapshot = data;
    return this.snapshot;
  }

  async getOperation(id: string, signal?: AbortSignal): Promise<HelperOperation> {
    const { data } = await this.request<HelperOperation>(`/operations/${encodeURIComponent(id)}`, { signal });
    if (!validOperation(data) || data.id !== id) throw clientError('protocol_version_unsupported', 'The desktop helper returned an invalid operation.');
    return data;
  }

  async cancelOperation(id: string, options: HelperMutationOptions = {}): Promise<HelperOperation> {
    const headers = await this.mutationHeaders(options);
    const { data } = await this.request<HelperOperation>(`/operations/${encodeURIComponent(id)}/cancel`, {
      method: 'POST', headers, body: '{}', signal: options.signal,
    });
    if (!validOperation(data) || data.id !== id) throw clientError('protocol_version_unsupported', 'The desktop helper returned an invalid operation.');
    return data;
  }

  async waitForOperation(id: string, options: { signal?: AbortSignal; timeoutMs?: number; intervalMs?: number } = {}): Promise<HelperOperation> {
    const deadline = Date.now() + (options.timeoutMs ?? 120_000);
    try {
      while (Date.now() < deadline) {
        const operation = await this.getOperation(id, options.signal);
        if (terminalStates.has(operation.state)) return operation;
        await new Promise<void>((resolve, reject) => {
          const onAbort = () => { clearTimeout(timer); reject(options.signal?.reason ?? new DOMException('Aborted', 'AbortError')); };
          const timer = setTimeout(() => { options.signal?.removeEventListener('abort', onAbort); resolve(); }, options.intervalMs ?? 250);
          if (options.signal?.aborted) onAbort();
          else options.signal?.addEventListener('abort', onAbort, { once: true });
        });
      }
      throw clientError('helper_timeout', 'The wallpaper operation has not finished yet. Check its status before retrying.', true);
    } catch (error) {
      if (options.signal?.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
        // Aborting the local render/upload must also release the helper's active operation.
        // The cancellation request intentionally uses a fresh request signal.
        try {
          const result = await this.cancelOperation(id);
          if (result.state === 'cancelled') throw clientError('operation_cancelled', '小助手已取消该任务。');
          if (result.state === 'completed' || result.state === 'failed') {
            throw clientError('cancellation_unconfirmed', '任务在取消确认前已结束，请刷新小助手状态后再确认结果。', true);
          }
          throw clientError('cancellation_unconfirmed', '已请求取消，任务仍在清理，请刷新小助手状态。', true);
        } catch (cancelError) {
          if (cancelError instanceof HelperClientError && ['operation_cancelled', 'cancellation_unconfirmed'].includes(cancelError.code)) throw cancelError;
          throw clientError('cancellation_unconfirmed', '无法确认远端任务已取消，请刷新小助手状态后再重试。', true);
        }
      }
      throw error;
    }
  }
}

export const helperClient = new HelperClient();

/** Call from a user gesture. The wake URI carries no pairing or apply parameters. */
export function wakeHelper(): void {
  if (typeof window !== 'undefined') window.location.assign('focuslab-helper://wake');
}

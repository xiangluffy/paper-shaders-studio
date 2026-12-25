import assert from 'node:assert/strict';
import test from 'node:test';
import { HelperClient, HelperClientError } from '../src/helperClient';

function storage() {
  const map = new Map<string, string>();
  return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => map.set(key, value), removeItem: (key: string) => map.delete(key), map };
}

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

test('helper client rejects stale health and never probes the legacy 47891 port', async () => {
  const urls: string[] = [];
  const client = new HelperClient({ fetch: async (url) => { urls.push(String(url)); return response({ ok: true, requestId: 'r', data: { ok: true, protocol: '0.9', version: '0.9.0', platform: 'darwin', paired: false } }); } });
  await assert.rejects(client.health(), (error: unknown) => error instanceof HelperClientError && error.code === 'protocol_version_unsupported');
  assert.equal(urls[0], 'http://127.0.0.1:47321/health');
  assert.equal(urls.some((url) => url.includes('47891')), false);
});

test('one-click pairing stores an approved token once and revoke clears it', async () => {
  const saved = storage();
  let statusReads = 0;
  const client = new HelperClient({ storage: saved, fetch: async (url) => {
    const path = new URL(String(url)).pathname;
    if (path === '/pair/request') return response({ ok: true, requestId: 'r1', data: { pairingId: 'pair_1', expiresAt: new Date(Date.now() + 120000).toISOString() } });
    if (path === '/pair/status/pair_1') {
      statusReads += 1;
      return response({ ok: true, requestId: `r2-${statusReads}`, data: statusReads === 1 ? { status: 'approved', token: 'a'.repeat(48) } : { status: 'approved' } });
    }
    if (path === '/status') return response({ ok: true, requestId: 'r3', data: { protocol: '1.0', version: '1.0.0', platform: 'darwin', paired: true, state: 'idle', stateRevision: 1, displayTopologyRevision: 'topo_1', updatedAt: new Date().toISOString(), displays: [], activeOperation: null } });
    return response({ ok: true, requestId: 'r4', data: {} });
  } });
  const pairing = await client.requestPairing();
  const status = await client.pollPairingStatus(pairing.pairingId);
  assert.equal(status.status, 'approved');
  assert.equal(client.paired, true);
  assert.equal(saved.map.size, 1);
  assert.equal((await client.pollPairingStatus(pairing.pairingId)).status, 'approved');
  await client.revokePairing({ topologyRevision: 'topo_1' });
  assert.equal(client.paired, false);
  assert.equal(saved.map.size, 0);
});

test('pending pairing can be cancelled without an Authorization header', async () => {
  const paths: string[] = [];
  const client = new HelperClient({ storage: storage(), fetch: async (url, init) => {
    paths.push(`${init?.method ?? 'GET'} ${new URL(String(url)).pathname}`);
    return response({ ok: true, requestId: 'r', data: { status: 'denied' } });
  } });
  await client.cancelPairing('pair_cancel');
  assert.deepEqual(paths, ['POST /pair/cancel/pair_cancel']);
});

test('upload rejects MIME and size before making a network request', async () => {
  const client = new HelperClient({ storage: storage(), fetch: async () => response({ ok: true, requestId: 'r', data: {} }) });
  await assert.rejects(client.applyLive(new Blob(['x'], { type: 'image/png' })), (error: unknown) => error instanceof HelperClientError && error.code === 'invalid_media');
  await assert.rejects(client.applyLive(new Blob([new Uint8Array(250 * 1024 * 1024 + 1)], { type: 'video/mp4' })), (error: unknown) => error instanceof HelperClientError && error.code === 'payload_too_large');
});

test('out of order status responses are discarded by stateRevision', async () => {
  const saved = storage();
  let call = 0;
  const client = new HelperClient({ storage: saved, fetch: async () => {
    call += 1;
    const revision = call === 1 ? 8 : 7;
    return response({ ok: true, requestId: `r${call}`, data: { protocol: '1.0', version: '1.0.0', platform: 'win32', paired: true, state: 'idle', stateRevision: revision, displayTopologyRevision: 'topo', updatedAt: new Date().toISOString(), displays: [], activeOperation: null } });
  } });
  (client as unknown as { token: string | null }).token = 'a'.repeat(48);
  const first = await client.status();
  const second = await client.status();
  assert.equal(first.stateRevision, 8);
  assert.equal(second.stateRevision, 8);
});

test('aborting an operation poll requests remote cancellation', async () => {
  const saved = storage();
  const paths: string[] = [];
  const client = new HelperClient({ storage: saved, fetch: async (url) => {
    const path = new URL(String(url)).pathname;
    paths.push(path);
    if (path === '/operations/op-1') {
      return response({ ok: true, requestId: `op-${paths.length}`, data: {
        id: 'op-1', kind: 'live', state: 'applying', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      } });
    }
    if (path === '/status') {
      return response({ ok: true, requestId: `status-${paths.length}`, data: {
        protocol: '1.0', version: '1.0.0', platform: 'darwin', paired: true, state: 'applying', stateRevision: 2,
        displayTopologyRevision: 'topology-1', updatedAt: new Date().toISOString(), displays: [], activeOperation: 'op-1',
      } });
    }
    if (path === '/operations/op-1/cancel') {
      return response({ ok: true, requestId: `cancel-${paths.length}`, data: {
        id: 'op-1', kind: 'live', state: 'cancelled', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      } });
    }
    throw new Error(`unexpected ${path}`);
  } });
  (client as unknown as { token: string | null }).token = 'a'.repeat(48);
  const abort = new AbortController();
  const pending = client.waitForOperation('op-1', { signal: abort.signal, intervalMs: 1000 });
  abort.abort();
  await assert.rejects(pending, (error: unknown) => error instanceof HelperClientError && error.code === 'operation_cancelled');
  assert.equal(paths.includes('/operations/op-1/cancel'), true);
});

test('cancelling before the helper returns an operation ID cannot report success', async () => {
  let calls = 0;
  const client = new HelperClient({ storage: storage(), fetch: async () => {
    calls += 1;
    return response({ ok: true, requestId: 'unexpected', data: {} });
  } });
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(
    client.applyLive(new Blob(['mp4'], { type: 'video/mp4' }), { signal: abort.signal }),
    (error: unknown) => error instanceof DOMException && error.name === 'AbortError'
  );
  assert.equal(calls, 0);
});

test('a remote completion race during cancellation is reported as unconfirmed, never success', async () => {
  const paths: string[] = [];
  const client = new HelperClient({ storage: storage(), fetch: async (url) => {
    const path = new URL(String(url)).pathname;
    paths.push(path);
    if (path === '/operations/op-race') {
      return response({ ok: true, requestId: 'op-race', data: {
        id: 'op-race', kind: 'live', state: 'applying', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      } });
    }
    if (path === '/status') {
      return response({ ok: true, requestId: 'status-race', data: {
        protocol: '1.0', version: '1.0.0', platform: 'darwin', paired: true, state: 'applying', stateRevision: 3,
        displayTopologyRevision: 'topology-race', updatedAt: new Date().toISOString(), displays: [], activeOperation: 'op-race',
      } });
    }
    if (path === '/operations/op-race/cancel') {
      return response({ ok: true, requestId: 'cancel-race', data: {
        id: 'op-race', kind: 'live', state: 'completed', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      } });
    }
    throw new Error(`unexpected ${path}`);
  } });
  (client as unknown as { token: string | null }).token = 'a'.repeat(48);
  const abort = new AbortController();
  const pending = client.waitForOperation('op-race', { signal: abort.signal, intervalMs: 1000 });
  abort.abort();
  await assert.rejects(pending, (error: unknown) => error instanceof HelperClientError && error.code === 'cancellation_unconfirmed');
  assert.equal(paths.includes('/operations/op-race/cancel'), true);
});

test('an interrupted upload without a remote operation ID reports an unconfirmed result', async () => {
  const abort = new AbortController();
  const client = new HelperClient({ storage: storage(), fetch: async () => {
    abort.abort(); throw new DOMException('Aborted', 'AbortError');
  } });
  (client as unknown as { token: string | null }).token = 'test-only-upload-token';
  await assert.rejects(client.applyLive(new Blob(['video'], { type: 'video/mp4' }), {
    signal: abort.signal, topologyRevision: 'fixture',
  }), (error: unknown) => error instanceof HelperClientError && error.code === 'cancellation_unconfirmed');
});

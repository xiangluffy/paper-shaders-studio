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

test('pairing validates six digit code, stores token, and revoke clears the origin token', async () => {
  const saved = storage();
  let calls = 0;
  const client = new HelperClient({ storage: saved, fetch: async (_url, init) => {
    calls += 1;
    if (calls === 1) return response({ ok: true, requestId: 'r1', data: { pairingId: 'pair_1', expiresAt: new Date(Date.now() + 120000).toISOString() } });
    if (calls === 2) return response({ ok: true, requestId: 'r2', data: { token: 'a'.repeat(48) } });
    return response({ ok: true, requestId: 'r3', data: {} });
  } });
  const pairing = await client.requestPairing();
  await assert.rejects(client.completePairing(pairing.pairingId, '123'), /six-digit/);
  await client.completePairing(pairing.pairingId, '123456');
  assert.equal(client.paired, true);
  assert.equal(saved.map.size, 1);
  await client.revokePairing({ topologyRevision: 'topo_1' });
  assert.equal(client.paired, false);
  assert.equal(saved.map.size, 0);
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

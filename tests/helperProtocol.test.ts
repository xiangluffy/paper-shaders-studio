import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HELPER_BASE_URL,
  HELPER_LIVE_MAX_BYTES,
  HELPER_PAIR_TTL_MS,
  HELPER_PORT,
  HELPER_PROTOCOL,
  isHelperHealth,
  isHelperStatus,
} from '../src/helperProtocol';

test('FocusLab helper protocol is pinned to the single loopback port and limits', () => {
  assert.equal(HELPER_PORT, 47321);
  assert.equal(HELPER_BASE_URL, 'http://127.0.0.1:47321');
  assert.equal(HELPER_PROTOCOL, '1.0');
  assert.equal(HELPER_LIVE_MAX_BYTES, 250 * 1024 * 1024);
  assert.equal(HELPER_PAIR_TTL_MS, 120_000);
});

test('health validation rejects stale protocol, platform, and false ok responses', () => {
  const good = { ok: true, protocol: '1.0', version: '1.0.0', platform: 'darwin', paired: false };
  assert.equal(isHelperHealth(good, 'darwin'), true);
  assert.equal(isHelperHealth({ ...good, ok: false }, 'darwin'), false);
  assert.equal(isHelperHealth({ ...good, protocol: '0.9' }, 'darwin'), false);
  assert.equal(isHelperHealth({ ...good, platform: 'linux' }, 'darwin'), false);
});

test('status validation requires monotonic revision fields and displays array', () => {
  const good = {
    protocol: '1.0', version: '1.0.0', platform: 'win32', paired: true,
    state: 'running', stateRevision: 4, displayTopologyRevision: 'topo_a',
    updatedAt: new Date().toISOString(), displays: [], activeOperation: null,
  };
  assert.equal(isHelperStatus(good), true);
  assert.equal(isHelperStatus({ ...good, stateRevision: '4' }), false);
  assert.equal(isHelperStatus({ ...good, displays: null }), false);
});

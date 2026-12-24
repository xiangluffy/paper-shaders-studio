import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { HelperClient } from '../src/helperClient.ts';

const filename = process.argv[2];
if (!filename) throw new Error('Pass the JSON fixture emitted by the published Windows helper.');
const text = (await fs.readFile(filename, 'utf8')).replace(/^\uFEFF/, '');
const payload = JSON.parse(text);
assert.equal(Object.hasOwn(payload.data, 'activeOperation'), true);
assert.equal(payload.data.activeOperation, null);
const client = new HelperClient({
  storage: { getItem: () => 'test-fixture-token-only', setItem() {}, removeItem() {} },
  fetch: async () => new Response(text, { headers: { 'Content-Type': 'application/json' } }),
});
const status = await client.status();
assert.equal(status.platform, 'win32');
assert.equal(status.state, 'idle');
console.log('Published Windows status passed the actual HelperClient schema.');

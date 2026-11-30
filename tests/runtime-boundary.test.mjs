import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { CdpConnection, verifyListener, publicFailure } = require('../src/runtime-ui.cjs');
const { RuntimeService } = require('../src/runtime-service.cjs');
test('runtime UI refuses remote or non-WebSocket debugger endpoints before connecting', () => {
  for (const url of [
    'ws://example.com/rpc',
    'ws://0.0.0.0:12345/rpc',
    'http://127.0.0.1:12345/rpc',
    'ws://user:password@127.0.0.1:12345/rpc',
    'ws://127.0.0.1:12345/rpc#fragment',
  ])
    assert.throws(() => new CdpConnection(url), /INVALID_DEBUG_ENDPOINT/);
});
test('listener verification rejects malformed process and port values without executing a helper', async () => {
  for (const [port, pid] of [
    [80, 1],
    [65536, 1],
    [12345, -1],
    ['12345', 1],
    [12345, '1'],
  ])
    await assert.rejects(verifyListener(port, pid, 'x'), /INVALID_GUI_IDENTITY/);
});
test('native errors cannot expose credential text through the menu response', () => {
  const result = publicFailure(Error('synthetic-token: sensitive material'));
  assert.equal(result.code, 'OPERATION_FAILED');
  assert.ok(!JSON.stringify(result).includes('sensitive'));
});
test('runtime actions validate an allowlist and account IDs before accessing the gate', async () => {
  const service = Object.create(RuntimeService.prototype);
  let calls = 0;
  service.gate = {
    requireEnabled: async () => {
      calls++;
    },
  };
  for (const [action, id] of [
    ['getAuthStatus'],
    ['../accounts.dpapi'],
    ['switch'],
    ['switch', '../x'],
    ['forget', 'not-a-uuid'],
  ])
    await assert.rejects(service.command(action, id), /INVALID_INPUT/);
  assert.equal(calls, 0);
});

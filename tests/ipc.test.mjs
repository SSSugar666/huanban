import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url),
  dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
function fixture() {
  let handler, report;
  const actualRequire = (name) =>
    name === 'electron'
      ? {
          app: { on() {} },
          ipcMain: {
            on(_name, h) {
              report = h;
            },
            handle(_name, h) {
              handler = h;
            },
          },
          shell: {},
          webContents: { getAllWebContents: () => [] },
        }
      : require(name.startsWith('./') ? path.join(dir, name) : name);
  const context = {
    require: actualRequire,
    module: { exports: {} },
    __dirname: dir,
    process,
    setTimeout,
    clearTimeout,
    Buffer,
    URL,
    console,
  };
  vm.runInNewContext(fs.readFileSync(path.join(dir, 'main.cjs'), 'utf8'), context);
  const contents = { getURL: () => 'app://-/index.html', mainFrame: {} };
  return { handler, report, event: { sender: contents, senderFrame: contents.mainFrame } };
}
test('credential IPC rejects remote origins and subframes before processing', async () => {
  const f = fixture();
  f.event.sender.getURL = () => 'https://example.invalid/';
  assert.equal((await f.handler(f.event, { action: 'list' })).code, 'UNTRUSTED_FRAME');
  f.event.sender.getURL = () => 'app://-/index.html';
  f.event.senderFrame = {};
  assert.equal((await f.handler(f.event, { action: 'list' })).code, 'UNTRUSTED_FRAME');
});
test('credential IPC rejects arbitrary RPC names, file paths and malformed identities', async () => {
  const f = fixture();
  for (const payload of [
    { action: 'getAuthStatus' },
    { action: '../accounts.dpapi' },
    { action: 'switch', id: '../x' },
    { action: 'switch' },
    { action: 'forget', id: 'not-a-uuid' },
  ])
    assert.equal((await f.handler(f.event, payload)).code, 'INVALID_INPUT');
});

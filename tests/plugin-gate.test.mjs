import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { PluginGate } = createRequire(import.meta.url)('../src/plugin-gate.cjs');
const response = (installed = true, enabled = true) => ({
  marketplaces: [
    { plugins: installed ? [{ name: 'codex-account-menu', installed: true, enabled }] : [] },
  ],
  marketplaceLoadErrors: [],
});
test('plugin installation, disablement, removal and reinstallation govern the feature', async () => {
  let value = response(),
    changes = [];
  const gate = new PluginGate({
    readInstalled: async () => value,
    onChange: (s) => changes.push(s),
    ttl: 0,
  });
  assert.equal(gate.enabled, false);
  assert.equal(await gate.refresh(), true);
  value = response(true, false);
  assert.equal(await gate.refresh(), false);
  await assert.rejects(gate.requireEnabled(), /PLUGIN_DISABLED/);
  value = response(false);
  assert.equal(await gate.refresh(), false);
  value = response();
  assert.equal(await gate.refresh(), true);
  assert.equal(changes.at(-1).enabled, true);
});
test('invalid or failed plugin inventory cannot enable account actions', async () => {
  for (const readInstalled of [
    async () => ({}),
    async () => {
      throw Error('network');
    },
    async () => ({ ...response(), marketplaceLoadErrors: [{}] }),
  ]) {
    const gate = new PluginGate({ readInstalled });
    await assert.rejects(gate.requireEnabled(), /PLUGIN_DISABLED/);
    assert.equal(gate.enabled, false);
    assert.equal(gate.known, false);
  }
});
test('a stale positive inventory cannot re-enable after an uninstall invalidation', async () => {
  let finish;
  const gate = new PluginGate({ readInstalled: () => new Promise((r) => (finish = r)) });
  const old = gate.refresh();
  gate.invalidate();
  finish(response());
  await old;
  assert.equal(gate.enabled, false);
  assert.equal(gate.known, false);
});
test('concurrent state checks share one in-flight inventory request', async () => {
  let calls = 0,
    finish;
  const gate = new PluginGate({
    readInstalled: () => {
      calls++;
      return new Promise((r) => (finish = r));
    },
  });
  const a = gate.refresh(),
    b = gate.refresh();
  finish(response());
  assert.deepEqual(await Promise.all([a, b]), [true, true]);
  assert.equal(calls, 1);
});

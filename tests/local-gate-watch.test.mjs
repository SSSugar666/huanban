import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
const { LocalGate } = createRequire(import.meta.url)('../src/local-gate.cjs');
test('local feature follows atomic replacements without invalidating unchanged settings', async () => {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'huanban-local-gate-'));
  const file = path.join(root, 'integration.json'),
    events = [];
  const replace = (enabled) => {
    const next = path.join(root, 'next.json');
    fs.writeFileSync(next, JSON.stringify({ format: 1, enabled }));
    fs.renameSync(next, file);
  };
  replace(true);
  const gate = new LocalGate(file, (value) => events.push(value));
  await gate.refresh();
  const watcher = gate.watch();
  try {
    replace(true);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.equal(events.length, 1);
    assert.equal(gate.enabled, true);
    replace(false);
    const deadline = Date.now() + 2500;
    while (gate.enabled && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(gate.enabled, false);
    assert.equal(gate.known, true);
  } finally {
    watcher.close();
    fs.rmSync(root, { recursive: true });
  }
});

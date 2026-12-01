import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { locations, agentPlist } = require('../src/macos-lifecycle.cjs');
const { sessionPlan } = require('../src/macos-launch.cjs');
test('Mac login agent uses explicit arguments and escapes paths without shell expansion', () => {
  const home = path.resolve('fixture home & <test>');
  const paths = locations(home),
    text = agentPlist(paths.root);
  assert.match(text, /community\.huanban\.companion/);
  assert.match(text, /&amp;/);
  assert.match(text, /&lt;test&gt;/);
  assert.doesNotMatch(text, /<string>(?:bash|sh|zsh|osascript)<\/string>/);
  assert.ok(
    paths.agent.endsWith(path.join('Library', 'LaunchAgents', 'community.huanban.companion.plist')),
  );
  assert.throws(() => agentPlist('relative'), /ABSOLUTE_RUNTIME_REQUIRED/);
});
test('Mac active markers cannot redirect the launcher outside its own session directory', () => {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'huanban-plan-test-'));
  try {
    const dir = path.join(root, 'session-a1b2');
    fs.mkdirSync(dir);
    const plan = path.join(dir, 'runtime-plan.json');
    fs.writeFileSync(plan, '{"format":1}');
    assert.equal(sessionPlan({ plan }, root).format, 1);
    for (const invalid of [
      path.join(root, 'runtime-plan.json'),
      path.join(root, 'other', 'runtime-plan.json'),
      path.join(root, 'session-a1b2', 'other.json'),
      path.join(root, 'session-a1b2', 'nested', 'runtime-plan.json'),
    ])
      assert.throws(() => sessionPlan({ plan: invalid }, root), /INVALID_ACTIVE_SESSION/);
  } finally {
    fs.rmSync(root, { recursive: true });
  }
});

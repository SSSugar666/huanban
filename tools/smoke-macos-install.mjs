import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
if (process.platform !== 'darwin' || process.env.GITHUB_ACTIONS !== 'true')
  throw Error('DISPOSABLE_MAC_CI_REQUIRED');
const bundle = process.env.MACOS_APP_BUNDLE;
if (!bundle || !path.isAbsolute(bundle)) throw Error('APP_BUNDLE_REQUIRED');
const installed = path.join(os.homedir(), 'Applications', 'Huanban.app');
const data = path.join(os.homedir(), 'Library', 'Application Support', 'Huanban');
// Never overwrite an existing installation or account directory, even in CI.
if (fs.existsSync(installed) || fs.existsSync(data)) throw Error('CLEAN_CI_HOME_REQUIRED');
const resources = path.join(bundle, 'Contents', 'Resources');
const run = (action) => {
  try {
    return JSON.parse(
      execFileSync(
        path.join(resources, 'runtime/node'),
        [path.join(resources, 'src/macos-lifecycle.cjs'), action],
        { encoding: 'utf8', timeout: 30000 },
      ),
    );
  } catch (error) {
    console.error(String(error.stderr || ''));
    throw error;
  }
};
try {
  assert.equal(run('--status').installed, false);
  for (let i = 0; i < 2; i++) {
    const result = run('--install');
    assert.equal(result.installed, true);
    assert.equal(result.enabled, true);
    assert.equal(result.running, true);
  }
  const original = path.join(data, 'Original');
  fs.mkdirSync(original, { mode: 0o700 });
  const sentinel = path.join(original, 'accounts.sealed');
  fs.writeFileSync(sentinel, 'opaque-ci-retention-fixture', { mode: 0o600 });
  assert.equal(run('--disable').enabled, false);
  assert.equal(run('--enable').enabled, true);
  assert.equal(run('--uninstall').installed, false);
  assert.equal(fs.readFileSync(sentinel, 'utf8'), 'opaque-ci-retention-fixture');
  assert.equal(fs.existsSync(installed), false);
  console.log(
    JSON.stringify({
      ok: true,
      firstInstall: true,
      repeatInstall: true,
      loginAgent: true,
      disableEnable: true,
      uninstall: true,
      accountDataRetained: true,
      originalTouched: false,
    }),
  );
} finally {
  if (fs.existsSync(installed)) run('--uninstall');
}

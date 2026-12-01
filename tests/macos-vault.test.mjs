import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
test(
  'Mac native vault authenticates ciphertext and persists its key in an isolated Keychain',
  { skip: process.platform !== 'darwin' || process.env.HUANBAN_MAC_KEYCHAIN_TESTS !== '1' },
  () => {
    const result = spawnSync(path.resolve('bin/VaultCrypt'), ['--self-test'], {
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.keychain, true);
    assert.equal(report.roundTrip, true);
    assert.equal(report.randomNonce, true);
    assert.equal(report.tamperRejected, true);
    assert.equal(report.isolatedTestKeychain, true);
  },
);

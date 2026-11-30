import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { files, verify } from '../tools/package-manifest.mjs';
test('bundle verification rejects modified and unexpected files', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cam-bundle-test-'));
  try {
    fs.writeFileSync(path.join(root, 'entry.js'), 'expected bytes');
    fs.writeFileSync(
      path.join(root, 'bundle-manifest.json'),
      JSON.stringify({ format: 1, version: 'test', files: files(root) }),
    );
    assert.equal(verify(root).verified, true);
    fs.writeFileSync(path.join(root, 'entry.js'), 'modified bytes');
    assert.throws(() => verify(root));
    fs.writeFileSync(path.join(root, 'entry.js'), 'expected bytes');
    fs.writeFileSync(path.join(root, 'unexpected.js'), 'extra');
    assert.throws(() => verify(root));
  } finally {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(root).startsWith('cam-bundle-test-'));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

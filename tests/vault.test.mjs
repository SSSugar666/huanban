import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const vault = require('../src/vault.cjs');
test(
  'Windows DPAPI encrypts, authenticates and decrypts without plaintext storage',
  { skip: process.platform !== 'win32' },
  async () => {
    const plain = Buffer.from('synthetic-test-value-only');
    const cipher = await vault.crypt('protect', plain);
    assert.ok(!cipher.includes(plain));
    assert.deepEqual(await vault.crypt('unprotect', cipher), plain);
    const bad = Buffer.from(cipher);
    bad[bad.length - 1] ^= 1;
    await assert.rejects(vault.crypt('unprotect', bad));
  },
);
test('atomic write replaces complete content and leaves no temporary file', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cam-atomic-'));
  try {
    const file = path.join(root, 'value');
    vault.atomic(file, 'one');
    vault.atomic(file, 'two');
    assert.equal(fs.readFileSync(file, 'utf8'), 'two');
    assert.deepEqual(fs.readdirSync(root), ['value']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
const source = fs.readFileSync(new URL('../src/bootstrap.cjs', import.meta.url), 'utf8');
function start(original) {
  const env = {
    LOCALAPPDATA: 'C:\\Local',
    CODEX_HOME: 'original-home',
    CODEX_SQLITE_HOME: 'original-db',
    OPENAI_API_KEY: 'synthetic-key',
    CODEX_ACCESS_TOKEN: 'synthetic-value',
  };
  const mkdir = [];
  vm.runInNewContext(source, {
    require: (name) =>
      name === 'node:path'
        ? path.win32
        : name === 'node:fs'
          ? { existsSync: () => original, mkdirSync: (p) => mkdir.push(p) }
          : undefined,
    __dirname: 'C:\\App\\resources\\app.asar\\account-menu',
    process: { env, resourcesPath: 'C:\\App\\resources' },
  });
  return { env, mkdir };
}
test('in-place bootstrap preserves the original native home and authentication environment', () => {
  const { env, mkdir } = start(true);
  assert.equal(env.CODEX_HOME, 'original-home');
  assert.equal(env.CODEX_SQLITE_HOME, 'original-db');
  assert.equal(env.OPENAI_API_KEY, 'synthetic-key');
  assert.equal(env.CODEX_ACCESS_TOKEN, 'synthetic-value');
  assert.equal(env.CODEX_SPARKLE_ENABLED, undefined);
  assert.equal(env.CAM_DATA_DIR, path.win32.join('C:\\Local', 'CodexAccountMenu', 'Original'));
  assert.equal(mkdir.length, 1);
});
test('legacy isolated bootstrap still keeps its native data separate', () => {
  const { env } = start(false);
  assert.equal(env.CODEX_HOME, path.win32.join('C:\\Local', 'CodexAccountMenu', 'home'));
  assert.equal(env.OPENAI_API_KEY, undefined);
});

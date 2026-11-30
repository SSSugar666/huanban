'use strict';
const path = require('node:path');
const fs = require('node:fs');
const original = fs.existsSync(path.join(__dirname, 'original-mode.json'));
const expected = path.join(
  process.env.LOCALAPPDATA,
  'CodexAccountMenu',
  ...(original ? ['Original'] : []),
);
if (original) process.env.CAM_DATA_DIR = expected;
const data = process.env.CAM_DATA_DIR || expected;
if (
  path.resolve(data).toLowerCase() !== path.resolve(expected).toLowerCase() &&
  !process.env.CAM_ISOLATED_TEST
)
  throw Error('Account Menu requires its private data directory.');
process.env.CAM_DATA_DIR = path.resolve(data);
process.env.CAM_ENGINE_PATH = path.join(process.resourcesPath, 'codex.exe');
fs.mkdirSync(data, { recursive: true, mode: 0o700 });
if (!original) {
  process.env.CODEX_HOME = path.join(data, 'home');
  process.env.CODEX_SQLITE_HOME = path.join(data, 'home');
  process.env.CODEX_SPARKLE_ENABLED = 'false';
  for (const key of ['OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN'])
    delete process.env[key];
  fs.mkdirSync(process.env.CODEX_HOME, { recursive: true, mode: 0o700 });
}
require('./main.cjs');

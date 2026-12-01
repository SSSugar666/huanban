import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { stagePublication } from '../tools/stage-publication.mjs';
function fixture() {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'huanban-publication-'));
  const version = '0.6.0-preview.21',
    commit = 'a'.repeat(40),
    inputs = {};
  for (const [target, extension, key] of [
    ['windows-x64', '.exe', 'windows'],
    ['macos-arm64', '.dmg', 'mac'],
  ]) {
    const dir = path.join(root, key);
    fs.mkdirSync(dir);
    inputs[key] = dir;
    const file = `Huanban-${version}-${target}${extension}`,
      bytes = Buffer.alloc(512);
    bytes.write(key === 'mac' ? 'koly' : 'MZ');
    fs.writeFileSync(path.join(dir, file), bytes);
    const entry = {
      target,
      file,
      bytes: bytes.length,
      sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
      codeSigned: false,
    };
    if (key === 'mac') Object.assign(entry, { signature: 'ad-hoc', notarized: false });
    fs.writeFileSync(
      path.join(dir, 'release-manifest.json'),
      JSON.stringify({
        product: 'Huanban',
        version,
        source: { repository: 'https://github.com/SSSugar666/huanban', commit },
        artifacts: [entry],
      }),
    );
  }
  return { root, options: { ...inputs, version, commit, output: path.join(root, 'out') } };
}
test('publication combines verified packages from the same source and creates five consistent assets', () => {
  const f = fixture();
  try {
    const result = stagePublication(f.options);
    assert.equal(result.artifacts.length, 2);
    assert.deepEqual(result.unavailableTargets, ['macos-x64']);
    assert.equal(fs.readdirSync(f.options.output).length, 5);
    for (const entry of result.artifacts)
      assert.match(
        fs.readFileSync(path.join(f.options.output, entry.file + '.sha256'), 'utf8'),
        new RegExp('^' + entry.sha256.toUpperCase()),
      );
    stagePublication(f.options);
  } finally {
    fs.rmSync(f.root, { recursive: true });
  }
});
test('a changed package or mismatched source prevents any publication output', () => {
  for (const kind of ['digest', 'source', 'path']) {
    const f = fixture();
    try {
      const file = path.join(f.options.mac, 'release-manifest.json'),
        value = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (kind === 'digest')
        fs.appendFileSync(path.join(f.options.mac, value.artifacts[0].file), 'changed');
      if (kind === 'source') value.source.commit = 'b'.repeat(40);
      if (kind === 'path') value.artifacts[0].file = '../private-file';
      fs.writeFileSync(file, JSON.stringify(value));
      assert.throws(() => stagePublication(f.options), /PUBLICATION_/);
      assert.equal(fs.existsSync(f.options.output), false);
    } finally {
      fs.rmSync(f.root, { recursive: true });
    }
  }
});

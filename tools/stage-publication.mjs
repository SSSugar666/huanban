import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const repository = 'https://github.com/SSSugar666/huanban';
function findManifest(root) {
  const found = [];
  const walk = (dir, depth) => {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, item.name);
      if (item.isSymbolicLink()) throw Error('REDIRECTED_PUBLICATION_INPUT');
      if (item.isDirectory() && depth < 2) walk(file, depth + 1);
      else if (item.isFile() && item.name === 'release-manifest.json') found.push(file);
    }
  };
  if (fs.lstatSync(root).isSymbolicLink()) throw Error('REDIRECTED_PUBLICATION_INPUT');
  walk(root, 0);
  if (found.length !== 1) throw Error('AMBIGUOUS_PUBLICATION_MANIFEST');
  return found[0];
}
export function stagePublication({ windows, mac, output, version, commit }) {
  if (!/^\d+\.\d+\.\d+-preview\.\d+$/.test(version) || !/^[a-f0-9]{40}$/.test(commit))
    throw Error('INVALID_RELEASE_SOURCE');
  const artifacts = [],
    files = [];
  for (const [root, target, extension] of [
    [windows, 'windows-x64', '.exe'],
    [mac, 'macos-arm64', '.dmg'],
  ]) {
    const manifestFile = findManifest(path.resolve(root)),
      manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    if (
      manifest.product !== 'Huanban' ||
      manifest.version !== version ||
      manifest.source?.commit !== commit ||
      manifest.source?.repository !== repository ||
      manifest.artifacts?.length !== 1
    )
      throw Error('PUBLICATION_SOURCE_MISMATCH');
    const entry = manifest.artifacts[0],
      name = `Huanban-${version}-${target}${extension}`;
    if (
      entry.target !== target ||
      entry.file !== name ||
      !Number.isInteger(entry.bytes) ||
      entry.bytes < 512 ||
      entry.bytes > 150 * 1024 * 1024 ||
      !/^[a-f0-9]{64}$/.test(entry.sha256)
    )
      throw Error('PUBLICATION_ARTIFACT_MISMATCH');
    const input = path.join(path.dirname(manifestFile), name),
      bytes = fs.readFileSync(input);
    if (
      fs.lstatSync(input).isSymbolicLink() ||
      bytes.length !== entry.bytes ||
      crypto.createHash('sha256').update(bytes).digest('hex') !== entry.sha256
    )
      throw Error('PUBLICATION_DIGEST_MISMATCH');
    if (target === 'windows-x64' && bytes.toString('ascii', 0, 2) !== 'MZ')
      throw Error('INVALID_PE');
    if (
      target === 'macos-arm64' &&
      (bytes.toString('ascii', bytes.length - 512, bytes.length - 508) !== 'koly' ||
        entry.notarized !== false ||
        entry.signature !== 'ad-hoc')
    )
      throw Error('INVALID_MAC_PREVIEW');
    artifacts.push(entry);
    files.push([name, bytes], [name + '.sha256', entry.sha256.toUpperCase() + '  ' + name + '\n']);
  }
  const manifest = {
    schemaVersion: 1,
    product: 'Huanban',
    version,
    channel: 'preview',
    source: { repository, commit },
    artifacts,
    unavailableTargets: ['macos-x64'],
  };
  files.push(['release-manifest.json', JSON.stringify(manifest, null, 2) + '\n']);
  fs.mkdirSync(output, { recursive: true });
  for (const [name, data] of files) {
    const file = path.join(output, name);
    if (fs.existsSync(file) && !fs.readFileSync(file).equals(Buffer.from(data)))
      throw Error('PUBLICATION_OUTPUT_EXISTS');
    fs.writeFileSync(file, data);
  }
  return manifest;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
  const manifest = stagePublication({
    windows: '.release/windows',
    mac: '.release/mac',
    output: '.release/publish',
    version,
    commit: process.env.GITHUB_SHA,
  });
  console.log(JSON.stringify(manifest));
}

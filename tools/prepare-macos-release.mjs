import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
if (process.platform !== 'darwin' || process.arch !== 'arm64')
  throw Error('MAC_ARM_BUILD_HOST_REQUIRED');
const root = process.cwd(),
  version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
const app = path.resolve(process.env.MACOS_APP_BUNDLE || ''),
  input = path.resolve(process.env.MACOS_DMG_FILE || '');
const inside = (file) => file.startsWith(path.join(root, 'dist') + path.sep);
if (!inside(app) || !inside(input) || !/^\d+\.\d+\.\d+-preview\.\d+$/.test(version))
  throw Error('MAC_RELEASE_BOUNDARY');
const run = (exe, args) =>
  execFileSync(exe, args, { encoding: 'utf8', timeout: 30000, maxBuffer: 65536 });
run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
const info = JSON.parse(
  run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', path.join(app, 'Contents', 'Info.plist')]),
);
if (
  info.CFBundleIdentifier !== 'community.huanban.desktop' ||
  info.CFBundleShortVersionString !== version.split('-')[0] ||
  JSON.parse(fs.readFileSync(path.join(app, 'Contents', 'Resources', 'package.json'), 'utf8'))
    .version !== version
)
  throw Error('MAC_BUNDLE_VERSION_MISMATCH');
for (const file of [
  'MacOS/Huanban',
  'Resources/runtime/node',
  'Resources/bin/RuntimeHost',
  'Resources/bin/RuntimeShim',
  'Resources/bin/RuntimeLock',
  'Resources/bin/VaultCrypt',
]) {
  const executable = path.join(app, 'Contents', file);
  if (
    fs.lstatSync(executable).isSymbolicLink() ||
    run('/usr/bin/lipo', ['-archs', executable]).trim() !== 'arm64'
  )
    throw Error('MAC_ARCHITECTURE_MISMATCH');
}
if (!fs.statSync(path.join(app, 'Contents', 'Resources', 'runtime', 'LICENSE')).size)
  throw Error('NODE_LICENSE_REQUIRED');
for (let attempt = 0; ; attempt++) {
  try {
    run('/usr/bin/hdiutil', ['verify', input]);
    break;
  } catch (error) {
    if (
      attempt >= 10 ||
      !/Resource temporarily unavailable|Resource busy/i.test(String(error.stderr || ''))
    )
      throw error;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}
const bytes = fs.readFileSync(input);
if (
  bytes.length < 512 ||
  bytes.toString('ascii', bytes.length - 512, bytes.length - 508) !== 'koly'
)
  throw Error('INVALID_DMG');
const commit = run('git', ['rev-parse', 'HEAD']).trim();
if (!/^[a-f0-9]{40}$/.test(commit)) throw Error('SOURCE_COMMIT_REQUIRED');
const file = `Huanban-${version}-macos-arm64.dmg`,
  sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
const out = path.join(root, 'dist', 'macos-release');
fs.mkdirSync(out, { recursive: true });
const manifest = {
  schemaVersion: 1,
  product: 'Huanban',
  version,
  channel: 'preview',
  source: { repository: 'https://github.com/SSSugar666/huanban', commit },
  artifacts: [
    {
      target: 'macos-arm64',
      file,
      bytes: bytes.length,
      sha256,
      codeSigned: false,
      signature: 'ad-hoc',
      notarized: false,
      minimumOS: '14.0',
    },
  ],
  unavailableTargets: ['macos-x64'],
};
for (const [name, data] of [
  [file, bytes],
  [file + '.sha256', sha256.toUpperCase() + '  ' + file + '\n'],
  ['release-manifest.json', JSON.stringify(manifest, null, 2) + '\n'],
]) {
  const target = path.join(out, name);
  if (fs.existsSync(target) && !fs.readFileSync(target).equals(Buffer.from(data)))
    throw Error('RELEASE_ASSET_ALREADY_EXISTS');
  fs.writeFileSync(target, data);
}
console.log(JSON.stringify(manifest));

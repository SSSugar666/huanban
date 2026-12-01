import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const platforms = JSON.parse(fs.readFileSync(path.join(root, 'release/platforms.json')));

export function verifyTarget(bytes, target) {
  const spec = platforms.targets[target];
  if (!spec || spec.status !== 'preview' || !spec.extension) throw Error('PLATFORM_NOT_RELEASED');
  if (bytes.length < 128 || bytes.toString('ascii', 0, 2) !== 'MZ') throw Error('INVALID_PE');
  const offset = bytes.readUInt32LE(0x3c);
  if (offset < 64 || offset > bytes.length - 26 || bytes.toString('ascii', offset, offset + 4) !== 'PE\0\0') throw Error('INVALID_PE');
  if (bytes.readUInt16LE(offset + 4) !== spec.machine || bytes.readUInt16LE(offset + 24) !== 0x20b) throw Error('ARCHITECTURE_MISMATCH');
  return spec;
}

function put(file, bytes) {
  if (fs.existsSync(file) && !fs.readFileSync(file).equals(Buffer.from(bytes))) throw Error('RELEASE_ASSET_ALREADY_EXISTS');
  fs.writeFileSync(file, bytes, { flag: fs.existsSync(file) ? 'r+' : 'wx' });
}

export function prepare({ input, output, target = 'windows-x64' }) {
  const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'))).version;
  const source = fs.readFileSync(path.join(root, 'install/RuntimeSetup.cs'), 'utf8');
  if (!/^\d+\.\d+\.\d+-preview\.\d+$/.test(version) || !source.includes('const string Version="' + version + '"')) throw Error('VERSION_MISMATCH');
  const bytes = fs.readFileSync(input), spec = verifyTarget(bytes, target);
  if (process.platform !== 'win32') throw Error('WINDOWS_BUILD_HOST_REQUIRED');
  const probe = spawnSync(path.join(process.env.WINDIR, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', '[Diagnostics.FileVersionInfo]::GetVersionInfo([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()))).ProductVersion'],
    { input: Buffer.from(path.resolve(input), 'utf8').toString('base64'), encoding: 'utf8', windowsHide: true, timeout: 10000 });
  if (probe.status !== 0 || probe.stdout.trim() !== version) throw Error('INSTALLER_VERSION_MISMATCH');
  const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true });
  const commit = revision.stdout?.trim();
  if (revision.status !== 0 || !/^[a-f0-9]{40}$/.test(commit)) throw Error('SOURCE_COMMIT_REQUIRED');
  const name = `${platforms.product}-${version}-${target}${spec.extension}`;
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const manifest = {
    schemaVersion: 1, product: platforms.product, version, channel: 'preview',
    source: { repository: platforms.repository, commit },
    artifacts: [{ target, file: name, bytes: bytes.length, sha256, codeSigned: false }],
    unavailableTargets: Object.keys(platforms.targets).filter(key => platforms.targets[key].status === 'unimplemented'),
  };
  fs.mkdirSync(output, { recursive: true });
  put(path.join(output, name), bytes);
  put(path.join(output, name + '.sha256'), sha256.toUpperCase() + '  ' + name + '\n');
  put(path.join(output, 'release-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2), options = {};
    for (let i = 0; i < args.length; i += 2) {
      if (!['--input', '--output', '--target'].includes(args[i]) || !args[i + 1]) throw Error('INVALID_ARGUMENT');
      options[args[i].slice(2)] = args[i + 1];
    }
    if (!options.input || !options.output) throw Error('INPUT_AND_OUTPUT_REQUIRED');
    console.log(JSON.stringify(prepare(options), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

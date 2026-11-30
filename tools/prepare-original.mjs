import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as asar from '@electron/asar';
import { discover, apply } from './patcher.mjs';
import { updateFile } from './integrity.mjs';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const result = spawnSync(
  'powershell.exe',
  [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    "$p=Get-AppxPackage OpenAI.Codex|Sort-Object Version -Descending|Select-Object -First 1;if(!$p){throw 'Official Codex is not installed'};@{root=(Join-Path $p.InstallLocation 'app');package=$p.PackageFullName;version=$p.Version.ToString();sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value}|ConvertTo-Json -Compress",
  ],
  { encoding: 'utf8', windowsHide: true },
);
if (result.status !== 0) throw Error('Cannot locate the installed official Codex');
const source = JSON.parse(result.stdout);
const stateRoot = path.join(process.env.LOCALAPPDATA, 'CodexAccountMenu', 'OriginalPatch');
fs.mkdirSync(stateRoot, { recursive: true });
const acl = spawnSync(
  'icacls.exe',
  [stateRoot, '/inheritance:r', '/grant:r', `*${source.sid}:(OI)(CI)F`, '*S-1-5-18:(OI)(CI)F'],
  { windowsHide: true, stdio: 'ignore' },
);
if (acl.status !== 0) throw Error('Cannot secure the patch staging directory');
const privateRoot = path.join(process.env.LOCALAPPDATA, 'CodexAccountMenu', 'Original');
fs.mkdirSync(privateRoot, { recursive: true });
if (
  spawnSync(
    'icacls.exe',
    [privateRoot, '/inheritance:r', '/grant:r', `*${source.sid}:(OI)(CI)F`, '*S-1-5-18:(OI)(CI)F'],
    { windowsHide: true, stdio: 'ignore' },
  ).status !== 0
)
  throw Error('Cannot secure the account vault directory');
const pending = fs.mkdtempSync(path.join(stateRoot, 'pending-'));
const extracted = path.join(pending, 'extracted');
const sourceAsar = path.join(source.root, 'resources', 'app.asar');
const sourceExe = path.join(source.root, 'ChatGPT.exe');
const originals = { exe: sha(sourceExe), asar: sha(sourceAsar) };
console.log(
  'Preparing a reversible patch for official Codex ' +
    source.version +
    '. Original files are not being changed.',
);
try {
  asar.extractAll(sourceAsar, extracted);
  const contracts = discover(extracted);
  const changed = apply(extracted, contracts, { embedded: true });
  const runtime = path.join(extracted, 'account-menu');
  if (fs.existsSync(runtime))
    throw Error('The original archive already has an account-menu directory');
  fs.cpSync(path.join(repo, 'src'), runtime, { recursive: true });
  fs.writeFileSync(
    path.join(runtime, 'original-mode.json'),
    JSON.stringify({ format: 1, mode: 'original', revision: 'plugin-bound-v1' }),
  );
  const header = JSON.parse(asar.getRawHeader(sourceAsar).headerString);
  const unpacked = new Set(),
    unpackedDirs = new Set();
  function flags(node, prefix = '') {
    if (node.files) {
      if (node.unpacked) unpackedDirs.add(prefix);
      for (const [name, next] of Object.entries(node.files))
        flags(next, prefix ? prefix + '/' + name : name);
    } else if (node.unpacked) unpacked.add(prefix);
  }
  flags(header);
  const streams = [];
  function visit(dir) {
    for (const entry of fs
      .readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name),
        relative = path.relative(extracted, full).split(path.sep).join('/');
      if (entry.isDirectory()) {
        streams.push({ path: relative, type: 'directory', unpacked: unpackedDirs.has(relative) });
        visit(full);
      } else if (entry.isFile())
        streams.push({
          path: relative,
          type: 'file',
          stat: fs.statSync(full),
          unpacked: unpacked.has(relative),
          streamGenerator: () => fs.createReadStream(full),
        });
      else throw Error('Unexpected source symlink');
    }
  }
  visit(extracted);
  const targetAsar = path.join(pending, 'app.asar'),
    targetExe = path.join(pending, 'ChatGPT.exe');
  const cwd = process.cwd();
  try {
    process.chdir(extracted);
    await asar.createPackageFromStreams(targetAsar, streams);
  } finally {
    process.chdir(cwd);
  }
  const packedHeader = JSON.parse(asar.getRawHeader(targetAsar).headerString);
  for (const relative of [
    'package.json',
    ...changed,
    'account-menu/bootstrap.cjs',
    'account-menu/main.cjs',
    'account-menu/menu.js',
    'account-menu/vault.cjs',
  ]) {
    const entry = relative.split('/').reduce((n, key) => n.files[key], packedHeader);
    const bytes = asar.extractFile(targetAsar, relative.split('/').join(path.sep));
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== entry.integrity?.hash)
      throw Error('Generated archive integrity mismatch');
  }
  fs.copyFileSync(sourceExe, targetExe);
  updateFile(targetExe, sourceAsar, targetAsar);
  if (sha(sourceExe) !== originals.exe || sha(sourceAsar) !== originals.asar)
    throw Error('Original app changed during preparation');
  const plan = {
    format: 1,
    mode: 'original',
    ...source,
    stage: pending,
    originals,
    patched: { exe: sha(targetExe), asar: sha(targetAsar) },
    createdAt: new Date().toISOString(),
  };
  const planFile = path.join(pending, 'plan.json');
  fs.writeFileSync(planFile, JSON.stringify(plan, null, 2));
  fs.writeFileSync(path.join(stateRoot, 'latest-plan.txt'), planFile);
  console.log(
    'Prepared successfully. Applying requires administrator authorization and a fully closed original app.',
  );
  console.log('PLAN=' + planFile);
} finally {
  const target = path.resolve(extracted),
    parent = path.resolve(pending);
  if (
    path.dirname(target) !== parent ||
    path.basename(target) !== 'extracted' ||
    !parent.startsWith(path.resolve(stateRoot) + path.sep)
  )
    throw Error('Invalid cleanup boundary');
  if (fs.existsSync(target)) {
    if (fs.lstatSync(target).isSymbolicLink()) throw Error('Unexpected staging link');
    fs.rmSync(target, { recursive: true, force: true });
  }
}

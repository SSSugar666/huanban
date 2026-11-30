import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import * as asar from '@electron/asar';
import { discover, apply } from './patcher.mjs';
import { updateFile } from './integrity.mjs';
const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
if (process.platform !== 'win32') throw Error('Windows is supported in this release.');
function ps(script, args = []) {
  const r = spawnSync(
    'powershell.exe',
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script, ...args],
    { encoding: 'utf8', windowsHide: true },
  );
  if (r.status !== 0) throw Error('Windows operation failed: ' + r.stderr.slice(0, 400));
  return r.stdout.trim();
}
const source = JSON.parse(
  ps(
    "Get-AppxPackage -Name OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1 @{n='version';e={$_.Version.ToString()}},@{n='path';e={Join-Path $_.InstallLocation 'app'}} | ConvertTo-Json -Compress",
  ),
);
if (!source?.path) throw Error('Install the official Microsoft Store Codex first.');
const data = path.join(process.env.LOCALAPPDATA, 'CodexAccountMenu');
fs.mkdirSync(data, { recursive: true });
// Private ACL also covers short-lived native login homes, crash artifacts and vault.
ps(
  `$p='${data.replaceAll("'", "''")}';$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value;& icacls.exe $p /inheritance:r /grant:r ("*"+$sid+':(OI)(CI)F') '*S-1-5-18:(OI)(CI)F' | Out-Null;if($LASTEXITCODE -ne 0){exit 1}`,
);
const buildRoot = path.join(repo, '.build');
fs.mkdirSync(buildRoot, { recursive: true });
const extracted = fs.mkdtempSync(path.join(buildRoot, 'source-'));
const sourceAsar = path.join(source.path, 'resources', 'app.asar');
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const before = sha(sourceAsar);
console.log('Inspecting Codex ' + source.version + ' ...');
asar.extractAll(sourceAsar, extracted);
const contracts = discover(extracted);
console.log('Compatible native contracts found.');
if (process.argv.includes('--check')) {
  console.log(JSON.stringify({ source: source.version, sha256: before, contracts }));
  process.exit(0);
}
const changed = apply(extracted, contracts);
const install = path.join(process.env.LOCALAPPDATA, 'Programs', 'CodexAccountMenu');
const stage = install + '.stage-' + crypto.randomUUID();
if (fs.existsSync(install)) {
  const running = ps(
    `Get-CimInstance Win32_Process -Filter "Name='ChatGPT.exe'" | Where-Object {$_.ExecutablePath -eq '${path.join(install, 'ChatGPT.exe').replaceAll("'", "''")}'} | Measure-Object | Select-Object -ExpandProperty Count`,
  );
  if (Number(running) > 0)
    throw Error('Close the Account Menu app before updating it. The official app may stay open.');
}
fs.mkdirSync(stage, { recursive: true });
console.log('Creating isolated app copy ...');
const copied = spawnSync(
  'robocopy.exe',
  [source.path, stage, '/E', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'],
  { windowsHide: true, stdio: 'ignore' },
);
if (copied.status === null || copied.status >= 8) throw Error('Application copy failed.');
const targetAsar = path.join(stage, 'resources', 'app.asar');
// Preserve all unpacked entries. Native Electron modules keep their original location.
const nativeHeader = asar.getRawHeader(sourceAsar).headerString;
const header = JSON.parse(nativeHeader);
const unpacked = new Set(),
  unpackedDirs = new Set();
function walk(node, prefix = '') {
  if (node.files) {
    if (node.unpacked) unpackedDirs.add(prefix);
    for (const [name, next] of Object.entries(node.files))
      walk(next, prefix ? prefix + '/' + name : name);
  } else if (node.unpacked) unpacked.add(prefix);
}
walk(header);
const streams = [];
function streamTree(dir) {
  for (const entry of fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name),
      relative = path.relative(extracted, full).split(path.sep).join('/');
    if (entry.isDirectory()) {
      streams.push({ path: relative, type: 'directory', unpacked: unpackedDirs.has(relative) });
      streamTree(full);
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
streamTree(extracted);
// asar 4.2.1's small-file hashing reads relative paths. Package from the source
// directory so a same-named repository file cannot supply a different hash.
const oldCwd = process.cwd();
try {
  process.chdir(extracted);
  await asar.createPackageFromStreams(targetAsar, streams);
} finally {
  process.chdir(oldCwd);
}
for (const relative of ['package.json', ...changed]) {
  const entry = relative
    .split('/')
    .reduce((node, key) => node.files[key], JSON.parse(asar.getRawHeader(targetAsar).headerString));
  const packed = asar.extractFile(targetAsar, relative.split('/').join(path.sep));
  if (crypto.createHash('sha256').update(packed).digest('hex') !== entry.integrity?.hash)
    throw Error('Archive content integrity mismatch: ' + relative);
}
updateFile(path.join(stage, 'ChatGPT.exe'), sourceAsar, targetAsar);
fs.cpSync(path.join(repo, 'src'), path.join(stage, 'resources', 'account-menu'), {
  recursive: true,
});
const receipt = {
  version: JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')).version,
  sourceVersion: source.version,
  sourceSha256: before,
  patchedSha256: sha(targetAsar),
  changed,
  installedAt: new Date().toISOString(),
};
fs.writeFileSync(path.join(stage, 'account-menu-receipt.json'), JSON.stringify(receipt, null, 2));
if (sha(sourceAsar) !== before) throw Error('Official source changed during installation.');
if (fs.existsSync(install)) {
  const backup = install + '.previous';
  if (fs.existsSync(backup))
    throw Error('Previous installation backup exists; keep it or move it before updating.');
  // Absolute named targets stay under the dedicated Programs folder.
  const parent = path.resolve(process.env.LOCALAPPDATA, 'Programs') + path.sep;
  if (!path.resolve(install).startsWith(parent) || !path.resolve(backup).startsWith(parent))
    throw Error('Invalid install boundary');
  fs.renameSync(install, backup);
}
fs.renameSync(stage, install);
const launcher = path.join(data, 'Launch.ps1');
fs.copyFileSync(path.join(repo, 'install', 'Launch.ps1'), launcher);
ps(
  `$w=New-Object -ComObject WScript.Shell;$locations=@([Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('Programs'));foreach($dir in $locations){$s=$w.CreateShortcut((Join-Path $dir 'Codex 账号菜单.lnk'));$s.TargetPath=Join-Path $env:WINDIR 'System32\\WindowsPowerShell\\v1.0\\powershell.exe';$s.Arguments='-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "${launcher}"';$s.WorkingDirectory='${install}';$s.IconLocation='${path.join(install, 'ChatGPT.exe')},0';$s.Save()}`,
);
fs.writeFileSync(path.join(data, 'installation.json'), JSON.stringify(receipt, null, 2));
console.log('Installed: ' + install);
console.log('Desktop shortcut: Codex 账号菜单');

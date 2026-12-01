import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { listPackage, extractFile } from '@electron/asar';
const { checkCompatibility } = createRequire(import.meta.url)('../src/compatibility.cjs');
if (process.platform !== 'darwin') throw Error('MACOS_REQUIRED');
const [bundle, output] = process.argv.slice(2);
if (!bundle || !output) throw Error('PROBE_ARGUMENTS_REQUIRED');
const run = (exe, args) =>
  execFileSync(exe, args, { encoding: 'utf8', timeout: 20000, maxBuffer: 1024 * 1024 });
execFileSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle]);
const info = JSON.parse(
  run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', path.join(bundle, 'Contents/Info.plist')]),
);
if (!info.CFBundleExecutable || /[\\/]/.test(info.CFBundleExecutable))
  throw Error('INVALID_EXECUTABLE');
const exe = path.join(bundle, 'Contents/MacOS', info.CFBundleExecutable);
const resources = path.join(bundle, 'Contents/Resources');
const candidates = [];
function scan(dir, depth = 0) {
  if (depth > 7) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) scan(file, depth + 1);
    else if (entry.isFile() && /^(?:codex|codex-app-server)(?:-[a-z0-9_-]+)?$/i.test(entry.name))
      candidates.push(file);
  }
}
scan(resources);
console.log(
  JSON.stringify({
    bundleId: info.CFBundleIdentifier,
    version: info.CFBundleShortVersionString,
    resources: fs.readdirSync(resources),
    engineCandidates: candidates.map((file) => path.relative(bundle, file)),
  }),
);
// The signed bundle contains code-mode and voice hosts as well as two CLI
// entry points. Probe the real CLI inside its signed nested application.
const engine = path.join(resources, 'codex-cli', 'CodexCLI.app', 'Contents', 'MacOS', 'codex');
if (!candidates.includes(engine)) throw Error('ORIGINAL_ENGINE_PATH_UNCONFIRMED');
// codesign writes certificate metadata to stderr even on success.
const { spawnSync } = await import('node:child_process');
const signature = spawnSync('/usr/bin/codesign', ['-dv', '--verbose=4', bundle], {
  encoding: 'utf8',
}).stderr;
const team = signature.match(/^TeamIdentifier=(.+)$/m)?.[1];
if (!team || team === 'not set') throw Error('DEVELOPER_TEAM_REQUIRED');
const arch = run('/usr/bin/lipo', ['-archs', exe]).trim();
const engineArch = run('/usr/bin/lipo', ['-archs', engine]).trim();
console.log(
  JSON.stringify({
    bundleId: info.CFBundleIdentifier,
    version: info.CFBundleShortVersionString,
    team,
    arch,
    engineArch,
  }),
);
const archive = path.join(bundle, 'Contents/Resources/app.asar');
const findings = { cliOverride: false, rendererScheme: false };
const environmentNames = new Set();
for (const file of listPackage(archive).filter(
  (p) => /\.(?:c?js|mjs)$/.test(p) && !p.includes('/node_modules/'),
)) {
  const bytes = extractFile(archive, file.replace(/^\//, ''));
  if (bytes.length > 16 * 1024 * 1024) continue;
  const source = bytes.toString('utf8');
  for (const name of source.match(/\bCODEX_[A-Z_]+\b/g) || [])
    if (/CLI|APP_SERVER|RUNTIME/.test(name)) environmentNames.add(name);
  findings.cliOverride ||= source.includes('CODEX_CLI_PATH');
  findings.rendererScheme ||= source.includes('app://-');
}
if (!findings.cliOverride || !findings.rendererScheme) throw Error('DESKTOP_CONTRACT_MISSING');
const nativeArch = process.arch === 'arm64' ? 'arm64' : 'x86_64';
const runnable =
  engineArch.split(/\s+/).includes(nativeArch) && arch.split(/\s+/).includes(nativeArch);
const protocol = runnable
  ? await checkCompatibility(engine, path.join(path.dirname(output), 'compatibility'))
  : { skipped: true, reason: 'ORIGINAL_ARCHITECTURE_UNAVAILABLE' };
const report = {
  bundleId: info.CFBundleIdentifier,
  version: info.CFBundleShortVersionString,
  executable: info.CFBundleExecutable,
  team,
  arch,
  engineArch,
  findings,
  protocol,
  environmentNames: [...environmentNames].sort(),
};
fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
if (runnable && process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_ENV)
  fs.appendFileSync(process.env.GITHUB_ENV, 'CAM_NATIVE_TEST_ENGINE=' + engine + '\n');
console.log(JSON.stringify(report));

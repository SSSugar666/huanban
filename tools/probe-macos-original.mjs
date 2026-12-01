import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { listPackage, extractFile } from '@electron/asar';
import { parse } from 'acorn';
import { ancestor } from 'acorn-walk';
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
const transportComparisons = [];
for (const file of listPackage(archive).filter(
  (p) => /\.(?:c?js|mjs)$/.test(p) && !p.includes('/node_modules/'),
)) {
  const bytes = extractFile(archive, file.replace(/^\//, ''));
  if (bytes.length > 16 * 1024 * 1024) continue;
  const source = bytes.toString('utf8');
  if (
    source.includes('CODEX_APP_SERVER_USE_LOCAL_DAEMON') ||
    source.includes('CODEX_APP_SERVER_FORCE_CLI')
  ) {
    const record = (node, parents) => {
      const flag = node.type === 'Literal' ? node.value : node.name;
      if (!['CODEX_APP_SERVER_USE_LOCAL_DAEMON', 'CODEX_APP_SERVER_FORCE_CLI'].includes(flag))
        return;
      for (const parent of parents.slice(-5)) {
        if (parent.type !== 'BinaryExpression') continue;
        const other =
          parent.left.type === 'Literal'
            ? parent.left
            : parent.right.type === 'Literal'
              ? parent.right
              : null;
        if (other && ['0', '1', 'true', 'false', true, false].includes(other.value))
          transportComparisons.push({ flag, operator: parent.operator, value: other.value });
      }
    };
    try {
      ancestor(parse(source, { ecmaVersion: 'latest', sourceType: 'module' }), {
        Literal: record,
        Identifier: record,
      });
    } catch {}
  }
  for (const name of source.match(/\bCODEX_[A-Z_]+\b/g) || [])
    if (/^CODEX_(?:CLI_PATH$|APP_SERVER_|APP_RUNTIME_|TRACE_APP_SERVER_MANAGER$)/.test(name))
      environmentNames.add(name);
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
const engineVersion = runnable ? run(engine, ['--version']).trim() : null;
const report = {
  bundleId: info.CFBundleIdentifier,
  version: info.CFBundleShortVersionString,
  executable: info.CFBundleExecutable,
  team,
  arch,
  engineArch,
  engineVersion,
  findings,
  protocol,
  environmentNames: [...environmentNames].sort(),
  transportComparisons,
};
fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
if (runnable && process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_ENV)
  fs.appendFileSync(process.env.GITHUB_ENV, 'CAM_NATIVE_TEST_ENGINE=' + engine + '\n');
console.log(JSON.stringify(report));

import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
const { NativeRpc } = createRequire(import.meta.url)('../src/rpc.cjs');
const { PluginGate } = createRequire(import.meta.url)('../src/plugin-gate.cjs');
const located = spawnSync(
  'powershell.exe',
  [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    "$p=Get-AppxPackage -Name OpenAI.Codex|Sort-Object Version -Descending|Select-Object -First 1;if(!$p){exit 1};Join-Path $p.InstallLocation 'app\\resources\\codex.exe'",
  ],
  { encoding: 'utf8', windowsHide: true },
);
if (located.status !== 0) throw Error('Official Codex is not installed.');
const rpc = new NativeRpc(
  located.stdout.trim(),
  process.env.CODEX_HOME || path.join(os.homedir(), '.codex'),
  { pluginMetadataOnly: true },
);
try {
  await rpc.initialize();
  const gate = new PluginGate({ readInstalled: () => rpc.request('plugin/installed', {}, 12000) });
  if (!(await gate.refresh(true))) {
    console.log(
      'Upload and enable the codex-account-menu plugin ZIP in the original app first. No app files have been changed.',
    );
    process.exitCode = 1;
  } else console.log('The account menu plugin is installed and enabled.');
} catch {
  console.log('Cannot confirm the installed plugin. No app files have been changed.');
  process.exitCode = 1;
} finally {
  await rpc.close();
}

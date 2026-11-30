'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const planPath = process.env.CAM_RUNTIME_PLAN;
if (!planPath || !path.isAbsolute(planPath)) throw Error('RUNTIME_PLAN_REQUIRED');
const plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
if (plan.format !== 1 || !path.isAbsolute(plan.engine)) throw Error('INVALID_RUNTIME_PLAN');
const args = process.argv.slice(2);
const server = args.includes('app-server') && !args.includes('--print-startup-config') && process.env.CAM_RUNTIME_UI_OWNER==='1';
const env = { ...process.env };
for (const key of ['CODEX_CLI_PATH', 'CAM_RUNTIME_PLAN', 'CAM_RUNTIME_UI_OWNER', 'NODE_OPTIONS', 'NODE_PATH'])
  delete env[key];
env.CODEX_APP_RUNTIME_CLI_PATH = plan.engine;
const engineArgs =
  plan.runtimeEnabled && server
    ? ['-c', 'thread_unload_delay_secs=0', ...args]
    : args;
const child = spawn(plan.engine, engineArgs, {
  env,
  windowsHide: true,
  stdio: ['pipe', 'pipe', 'pipe'],
});
const log = (action, result) => {
  if (!plan.events) return;
  try {
    if (fs.existsSync(plan.events) && fs.statSync(plan.events).size > 200000)
      fs.renameSync(plan.events, plan.events + '.previous');
    fs.appendFileSync(
      plan.events,
      JSON.stringify({ at: new Date().toISOString(), action, result }) + '\n',
    );
  } catch {}
};
log('engine_spawn', server ? 'app-server' : 'helper');
let service, ui;
if (server && plan.runtimeEnabled) {
  process.env.CAM_ENGINE_PATH = plan.engine;
  process.env.CAM_DATA_DIR = plan.dataDir;
  fs.mkdirSync(plan.dataDir, { recursive: true, mode: 0o700 });
  const vault = require('./vault.cjs');
  const { RuntimeRelay } = require('./runtime-relay.cjs');
  const { RuntimeService } = require('./runtime-service.cjs');
  const { startUi } = require('./runtime-ui.cjs');
  const relay = new RuntimeRelay({
    child,
    input: process.stdin,
    output: process.stdout,
    refresh: (params) => vault.refresh(params),
  });
  relay.on('fault', (code) => log('relay', code));
  relay.once('ready', async () => {
    log('runtime', 'native_ready');
    service = new RuntimeService(relay, plan.pluginHome, log, {settingsFile:plan.integrationMode==='local'?plan.settingsFile:null});
    let started = false;
    ui = await startUi(planPath, service, log, () => {
      if (started) return;
      started = true;
      service.start().catch(() => log('restore', 'unconfirmed'));
    });
  });
} else {
  process.stdin.pipe(child.stdin);
  child.stdout.pipe(process.stdout);
}
child.stderr.pipe(process.stderr);
child.stdin.on('error', () => {});
child.on('error', () => process.exit(1));
let ending=false;
const finish=async (code) => {
  if(ending)return;ending=true;
  ui?.close();
  await service?.close();
  process.stdin.destroy();
  process.exitCode = code ?? 1;
};
// Descendants can retain stdio handles after the engine exits. Its 'exit'
// event must invalidate the bridge without waiting for all handles to close.
child.once('exit',finish);
child.once('close',finish);

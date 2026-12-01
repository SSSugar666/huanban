'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  net = require('node:net'),
  crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { atomic } = require('./vault.cjs');
const { platformPaths } = require('./platform.cjs');
const { host, acquireLock } = require('./macos-process.cjs');
const { checkCompatibility } = require('./compatibility.cjs');
const { verifyListener } = require('./runtime-ui.cjs');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function noLinks(file) {
  for (
    let current = path.resolve(file);
    current !== path.dirname(current);
    current = path.dirname(current)
  ) {
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink())
      throw Error('REDIRECTED_RUNTIME_PATH');
  }
}
function privateDirectory(file) {
  noLinks(file);
  fs.mkdirSync(file, { recursive: true, mode: 0o700 });
  const value = fs.statSync(file);
  if (value.uid !== process.getuid()) throw Error('RUNTIME_OWNER_MISMATCH');
  fs.chmodSync(file, 0o700);
}
function sessionPlan(active, sessions) {
  if (
    typeof active?.plan !== 'string' ||
    path.dirname(path.dirname(active.plan)) !== sessions ||
    path.basename(active.plan) !== 'runtime-plan.json' ||
    !/^session-[a-f0-9-]+$/.test(path.basename(path.dirname(active.plan)))
  )
    throw Error('INVALID_ACTIVE_SESSION');
  noLinks(active.plan);
  return JSON.parse(fs.readFileSync(active.plan, 'utf8'));
}
async function choosePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
async function prepareCompatibility(info) {
  const data = platformPaths().data;
  privateDirectory(data);
  const file = path.join(data, 'macos-compatibility.json'),
    engine = fs.statSync(info.engine);
  const key = JSON.stringify({
    version: require('../package.json').version,
    engine: info.engine,
    size: engine.size,
    mtime: engine.mtimeMs,
  });
  let cached;
  try {
    noLinks(file);
    cached = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {}
  if (cached?.key === key && cached?.verified === true) return;
  await checkCompatibility(info.engine, path.join(data, 'Compatibility'));
  atomic(file, JSON.stringify({ key, verified: true }));
}
async function restoreActive({ data = platformPaths().data, allowProbe = false } = {}) {
  const sessions = path.join(data, 'RuntimeSessions'),
    activeFile = path.join(sessions, 'active.json');
  let plan, active, ready;
  try {
    noLinks(activeFile);
    active = JSON.parse(fs.readFileSync(activeFile, 'utf8'));
    plan = sessionPlan(active, sessions);
    if (
      plan.format !== 1 ||
      !path.isAbsolute(plan.appExe) ||
      !Number.isInteger(plan.guiPid) ||
      active.guiCreated !== plan.guiCreated ||
      (!allowProbe && plan.probe)
    )
      return null;
    const file = path.join(path.dirname(active.plan), 'runtime-ready.json');
    noLinks(file);
    ready = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
  let identity;
  try {
    identity = await host('inspect-process', { pid: plan.guiPid });
  } catch {
    return null;
  }
  if (identity.path !== plan.appExe || identity.created !== plan.guiCreated) return null;
  if (ready.guiPid !== plan.guiPid || ready.guiCreated !== plan.guiCreated)
    throw Error('RUNTIME_ATTACHMENT_UNCONFIRMED');
  await verifyListener(plan.debugPort, plan.guiPid, plan.appExe, plan.guiCreated);
  const result = await host('activate', {
    pid: plan.guiPid,
    appExe: plan.appExe,
    created: plan.guiCreated,
  });
  return {
    ok: true,
    mode: 'existing-original-opened',
    runtimeVersion: plan.runtimeVersion,
    guiPid: plan.guiPid,
    foreground: result.activated,
  };
}
async function launchUnlocked({
  probe = false,
  automatic = null,
  root = path.resolve(__dirname, '..'),
  discover = require('./macos-discovery.cjs').discover,
} = {}) {
  if (process.platform !== 'darwin') throw Error('MACOS_REQUIRED');
  // The running GUI was signed and verified when this private, birth-bound
  // session was created. Restoring it must not repeat a full bundle scan.
  if (!probe) {
    const restored = await restoreActive();
    if (restored) return restored;
  }
  const apps = discover().filter(
    (app) =>
      app.vendorVerified &&
      app.enginePresent &&
      app.appExecutablePresent &&
      app.supportedArchitecture,
  );
  if (apps.length !== 1)
    throw Error(apps.length ? 'MULTIPLE_ORIGINAL_APPS' : 'VERIFIED_ORIGINAL_REQUIRED');
  const info = apps[0],
    data = platformPaths().data,
    sessions = path.join(data, 'RuntimeSessions'),
    activeFile = path.join(sessions, 'active.json');
  privateDirectory(data);
  privateDirectory(sessions);
  const stage = path.join(sessions, 'session-' + crypto.randomUUID());
  privateDirectory(stage);
  await prepareCompatibility(info);
  const inventory = await host('inventory', { appExe: info.appExe });
  if (inventory.processes.length) {
    if (probe) throw Error('ORIGINAL_ALREADY_RUNNING');
    // Installing the tool must not interrupt a pre-existing user session.
    // The watcher may attach only to the exact newly launched process.
    if (!automatic || inventory.processes.length !== 1) throw Error('ORIGINAL_RESTART_REQUIRED');
    const running = inventory.processes[0];
    if (
      running.pid !== automatic.pid ||
      running.created !== automatic.created ||
      Date.now() - running.started > 8000 ||
      Date.now() < running.started
    )
      throw Error('ORIGINAL_SESSION_PRESERVED');
    await host('quit', { pid: running.pid, appExe: info.appExe, created: running.created });
    const deadline = Date.now() + 5000;
    while ((await host('inventory', { appExe: info.appExe })).processes.length) {
      if (Date.now() > deadline) throw Error('NORMAL_RESTART_DECLINED');
      await sleep(100);
    }
  }
  const home = probe
    ? path.join(stage, 'home')
    : process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  const plan = {
    format: 1,
    runtimeVersion: require('../package.json').version,
    probe,
    appExe: info.appExe,
    engine: info.engine,
    node: process.execPath,
    entry: path.join(root, 'src', 'runtime-entry.cjs'),
    events: path.join(stage, 'events.jsonl'),
    runtimeEnabled: true,
    integrationMode: 'local',
    settingsFile: probe
      ? path.join(stage, 'integration.json')
      : path.join(data, 'integration.json'),
    pluginHome: home,
    dataDir: probe ? path.join(stage, 'accounts') : path.join(data, 'Original'),
    debugPort: await choosePort(),
  };
  privateDirectory(plan.dataDir);
  const planFile = path.join(stage, 'runtime-plan.json'),
    shim = path.join(stage, 'RuntimeShim');
  fs.copyFileSync(path.join(root, 'bin', 'RuntimeShim'), shim, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(shim, 0o700);
  if (probe) {
    privateDirectory(home);
    atomic(plan.settingsFile, JSON.stringify({ format: 1, enabled: true }));
  }
  atomic(planFile, JSON.stringify(plan));
  const env = { ...process.env, CODEX_CLI_PATH: shim, CAM_RUNTIME_PLAN: planFile };
  for (const key of ['NODE_OPTIONS', 'NODE_PATH', 'CAM_RUNTIME_UI_OWNER']) delete env[key];
  const args = [
    '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=' + plan.debugPort,
  ];
  if (probe) {
    env.CODEX_HOME = home;
    env.CODEX_SQLITE_HOME = home;
    env.CODEX_ELECTRON_USER_DATA_PATH = path.join(stage, 'ui');
    args.push('--user-data-dir=' + env.CODEX_ELECTRON_USER_DATA_PATH);
    for (const key of ['OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN']) delete env[key];
  }
  const errorFile = fs.openSync(path.join(stage, 'original-startup.log'), 'ax', 0o600);
  let child;
  try {
    child = spawn(info.appExe, args, {
      env,
      detached: true,
      stdio: ['ignore', 'ignore', errorFile],
    });
    await new Promise((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', reject);
    });
    child.unref();
  } finally {
    fs.closeSync(errorFile);
  }
  const identity = await host('inspect-process', { pid: child.pid });
  if (identity.path !== info.appExe) throw Error('LAUNCHED_IDENTITY_MISMATCH');
  plan.guiPid = child.pid;
  plan.guiCreated = identity.created;
  atomic(planFile, JSON.stringify(plan));
  // Persist immediately: a slow attachment must not cause a second launch.
  if (!probe) atomic(activeFile, JSON.stringify({ plan: planFile, guiCreated: identity.created }));
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    const events = fs.existsSync(plan.events) ? fs.readFileSync(plan.events, 'utf8') : '';
    if (
      events.includes('"result":"native_ready"') &&
      events.includes('"result":"renderer_attached"')
    ) {
      await verifyListener(plan.debugPort, plan.guiPid, plan.appExe, plan.guiCreated);
      atomic(
        path.join(stage, 'runtime-ready.json'),
        JSON.stringify({ guiPid: plan.guiPid, guiCreated: plan.guiCreated }),
      );
      return {
        ok: true,
        mode: probe ? 'isolated-original-verified' : 'original-runtime-loaded',
        plan: planFile,
      };
    }
    await sleep(250);
  }
  throw Error('RUNTIME_ATTACHMENT_UNCONFIRMED');
}
async function launch(options = {}) {
  if (process.platform !== 'darwin') throw Error('MACOS_REQUIRED');
  const data = platformPaths().data;
  privateDirectory(data);
  const lock = await acquireLock(path.join(data, 'launch.lock'), options);
  try {
    return await launchUnlocked(options);
  } finally {
    await lock.release();
  }
}
module.exports = {
  launch,
  noLinks,
  privateDirectory,
  sessionPlan,
  prepareCompatibility,
  restoreActive,
};
if (require.main === module)
  launch({ probe: process.argv.includes('--probe') })
    .then((result) => console.log(JSON.stringify(result)))
    .catch((error) => {
      console.log(JSON.stringify({ ok: false, code: error.message }));
      process.exitCode = 1;
    });

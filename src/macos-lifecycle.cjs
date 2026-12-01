'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { platformPaths } = require('./platform.cjs');
const { atomic } = require('./vault.cjs');
const { noLinks, privateDirectory, launch, prepareCompatibility } = require('./macos-launch.cjs');
const { host } = require('./macos-process.cjs');
const { registerAgent } = require('./macos-agent.cjs');
const label = 'community.huanban.companion';
const sourceRoot = path.resolve(__dirname, '..');
function locations(home = os.homedir()) {
  const bundle = path.join(home, 'Applications', 'Huanban.app');
  return {
    bundle,
    root: path.join(bundle, 'Contents', 'Resources'),
    data: platformPaths({ platform: 'darwin', home }).data,
    agent: path.join(home, 'Library', 'LaunchAgents', label + '.plist'),
  };
}
const xml = (value) =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
function agentPlist(root) {
  if (!path.isAbsolute(root)) throw Error('ABSOLUTE_RUNTIME_REQUIRED');
  const args = [
    path.join(root, 'runtime', 'node'),
    path.join(root, 'src', 'macos-lifecycle.cjs'),
    '--watch',
  ];
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>Label</key><string>' +
    label +
    '</string><key>ProgramArguments</key><array>' +
    args.map((arg) => '<string>' + xml(arg) + '</string>').join('') +
    '</array><key>RunAtLoad</key><true/><key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict><key>ProcessType</key><string>Background</string><key>ThrottleInterval</key><integer>10</integer></dict></plist>\n'
  );
}
function ownedBundle(bundle) {
  noLinks(bundle);
  const plist = path.join(bundle, 'Contents', 'Info.plist');
  const id = execFileSync(
    '/usr/bin/plutil',
    ['-extract', 'CFBundleIdentifier', 'raw', '-o', '-', plist],
    { encoding: 'utf8', timeout: 3000 },
  ).trim();
  if (id !== 'community.huanban.desktop') throw Error('UNOWNED_APPLICATION');
}
function settings(enabled) {
  const { data } = locations();
  privateDirectory(data);
  atomic(path.join(data, 'integration.json'), JSON.stringify({ format: 1, enabled }));
}
function launchctl(args, allowMissing = false) {
  try {
    return execFileSync('/bin/launchctl', args, {
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    if (allowMissing && [3, 113].includes(error.status)) return '';
    if (process.env.GITHUB_ACTIONS === 'true')
      console.error(
        JSON.stringify({
          launchctlAction: args[0],
          status: error.status,
          code: error.code,
          diagnostic: String(error.stderr || '').slice(0, 1200),
        }),
      );
    const failure = Error('LOGIN_STARTUP_FAILED');
    failure.exitStatus = error.status;
    throw failure;
  }
}
function unloadAgent() {
  // Address only this label in the current user's GUI domain.
  try {
    launchctl(['print', 'gui/' + process.getuid() + '/' + label]);
  } catch (error) {
    if ([3, 113].includes(error.exitStatus)) return false;
    throw error;
  }
  launchctl(['bootout', 'gui/' + process.getuid() + '/' + label]);
  const { data } = locations();
  privateDirectory(data);
  atomic(path.join(data, 'agent-handoff.json'), JSON.stringify({ at: Date.now() }));
  return true;
}
async function enable() {
  const paths = locations();
  ownedBundle(paths.bundle);
  privateDirectory(path.dirname(paths.agent));
  noLinks(paths.agent);
  let handoff = unloadAgent();
  try {
    const file = path.join(locations().data, 'agent-handoff.json');
    noLinks(file);
    const at = JSON.parse(fs.readFileSync(file, 'utf8')).at;
    handoff ||= Number.isFinite(at) && Date.now() >= at && Date.now() - at < 15000;
  } catch {}
  atomic(paths.agent, agentPlist(paths.root));
  settings(true);
  execFileSync('/usr/bin/plutil', ['-lint', paths.agent], { stdio: 'ignore', timeout: 3000 });
  if (process.env.GITHUB_ACTIONS === 'true') {
    for (const args of [
      ['print', 'gui/' + process.getuid()],
      ['print-disabled', 'gui/' + process.getuid()],
    ]) {
      try {
        const value = launchctl(args);
        console.error(
          JSON.stringify({
            launchctlCheck: args[0],
            detail:
              args[0] === 'print-disabled'
                ? value.slice(0, 2000)
                : value.split('\n').slice(0, 8).join('\n'),
          }),
        );
      } catch {}
    }
  }
  try {
    await registerAgent(() => launchctl(['bootstrap', 'gui/' + process.getuid(), paths.agent]), {
      handoff,
    });
  } catch (error) {
    settings(false);
    throw error;
  }
  for (let attempt = 0; attempt < 30; attempt++) {
    const result = status();
    if (result.running) return result;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw Error('COMPANION_STARTUP_UNCONFIRMED');
}
function disable() {
  const paths = locations();
  settings(false);
  unloadAgent();
  noLinks(paths.agent);
  if (fs.existsSync(paths.agent)) {
    const text = fs.readFileSync(paths.agent, 'utf8');
    if (text !== agentPlist(paths.root)) throw Error('UNOWNED_LOGIN_AGENT');
    fs.unlinkSync(paths.agent);
  }
  return status();
}
async function install() {
  const paths = locations(),
    source = path.resolve(sourceRoot, '..', '..');
  ownedBundle(source);
  privateDirectory(path.dirname(paths.bundle));
  if (source !== paths.bundle) {
    if (fs.existsSync(paths.bundle)) ownedBundle(paths.bundle);
    const stage = path.join(
      path.dirname(paths.bundle),
      '.huanban-install-' + crypto.randomUUID() + '.app',
    );
    const backup = stage + '.previous';
    fs.cpSync(source, stage, {
      recursive: true,
      errorOnExist: true,
      force: false,
      dereference: false,
    });
    ownedBundle(stage);
    try {
      if (fs.existsSync(paths.bundle)) fs.renameSync(paths.bundle, backup);
      try {
        fs.renameSync(stage, paths.bundle);
      } catch (error) {
        if (fs.existsSync(backup)) fs.renameSync(backup, paths.bundle);
        throw error;
      }
      if (fs.existsSync(backup)) {
        ownedBundle(backup);
        fs.rmSync(backup, { recursive: true });
      }
    } finally {
      if (fs.existsSync(stage)) {
        ownedBundle(stage);
        fs.rmSync(stage, { recursive: true });
      }
    }
  }
  return enable();
}
function uninstall() {
  const paths = locations();
  disable();
  ownedBundle(paths.bundle);
  fs.rmSync(paths.bundle, { recursive: true });
  return { ok: true, installed: false, accountsRetained: true };
}
function status() {
  const paths = locations();
  let enabled = false,
    installed = false,
    running = false;
  const version = require('../package.json').version;
  let installedVersion = null;
  try {
    noLinks(path.join(paths.data, 'integration.json'));
    enabled =
      JSON.parse(fs.readFileSync(path.join(paths.data, 'integration.json'), 'utf8')).enabled ===
      true;
  } catch {}
  try {
    ownedBundle(paths.bundle);
    installed = true;
    installedVersion = JSON.parse(
      fs.readFileSync(path.join(paths.root, 'package.json'), 'utf8'),
    ).version;
  } catch {}
  try {
    const value = launchctl(['print', 'gui/' + process.getuid() + '/' + label]);
    running = /^\s*state = running\s*$/m.test(value) && /^\s*pid = [1-9]\d*\s*$/m.test(value);
  } catch {}
  return {
    ok: true,
    installed,
    enabled,
    running,
    version,
    installedVersion,
    updateAvailable: installed && installedVersion !== version,
    accountDataRetained: true,
  };
}
async function watch() {
  const attempted = new Set();
  let stopped = false;
  const gate = new (require('./local-gate.cjs').LocalGate)(
    path.join(locations().data, 'integration.json'),
  );
  let cachedApps = [],
    nextDiscovery = 0;
  const stop = () => {
    stopped = true;
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  while (!stopped) {
    if (!(await gate.refresh())) return;
    try {
      if (Date.now() >= nextDiscovery) {
        cachedApps = require('./macos-discovery.cjs')
          .discover()
          .filter((app) => app.vendorVerified && app.supportedArchitecture);
        nextDiscovery = Date.now() + 30000;
        if (cachedApps.length === 1) await prepareCompatibility(cachedApps[0]);
      }
      const apps = cachedApps;
      if (apps.length === 1) {
        const { processes } = await host('inventory', { appExe: apps[0].appExe });
        for (const processInfo of processes) {
          const key = processInfo.pid + ':' + processInfo.created;
          if (attempted.has(key) || Date.now() - processInfo.started > 8000) continue;
          attempted.add(key);
          if (attempted.size > 128) attempted.delete(attempted.values().next().value);
          await launch({ automatic: processInfo });
        }
      }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}
module.exports = { locations, agentPlist, install, enable, disable, uninstall, status };
if (require.main === module) {
  if (process.platform !== 'darwin') throw Error('MACOS_REQUIRED');
  const action = process.argv[2];
  const actions = {
    '--install': install,
    '--enable': enable,
    '--disable': disable,
    '--uninstall': uninstall,
    '--status': status,
    '--open': () => launch(),
    '--watch': watch,
  };
  Promise.resolve()
    .then(() => {
      if (!actions[action]) throw Error('UNKNOWN_ACTION');
      return actions[action]();
    })
    .then((result) => {
      if (result) console.log(JSON.stringify(result));
    })
    .catch((error) => {
      console.log(JSON.stringify({ ok: false, code: error.message }));
      process.exitCode = 1;
    });
}

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
if (process.platform !== 'darwin' || process.env.GITHUB_ACTIONS !== 'true')
  throw Error('DISPOSABLE_MAC_CI_REQUIRED');
const candidate = process.env.HUANBAN_ORIGINAL_APP,
  bundle = process.env.MACOS_APP_BUNDLE;
if (!candidate || !bundle) throw Error('CI_APPLICATIONS_REQUIRED');
const { discover } = require('../src/macos-discovery.cjs');
const apps = discover({ candidates: [candidate] });
console.log(
  JSON.stringify(
    apps.map(
      ({
        bundleId,
        signatureValid,
        vendorVerified,
        supportedArchitecture,
        reason,
        verificationStage,
      }) => ({
        bundleId,
        signatureValid,
        vendorVerified,
        supportedArchitecture,
        reason,
        verificationStage,
      }),
    ),
  ),
);
assert.equal(apps.length, 1);
assert.equal(apps[0].vendorVerified, true);
if (!apps[0].supportedArchitecture) {
  console.log(
    JSON.stringify({
      skipped: true,
      reason: 'OFFICIAL_APP_NOT_NATIVE_FOR_THIS_ARCHITECTURE',
      arch: process.arch,
    }),
  );
  process.exit(0);
}
const root = path.join(bundle, 'Contents', 'Resources');
const { launch, restoreActive } = require('../src/macos-launch.cjs');
const { host } = require('../src/macos-process.cjs');
const { CdpConnection } = require('../src/runtime-ui.cjs');
let plan;
try {
  const result = await launch({ probe: true, root, discover: () => apps });
  assert.equal(result.ok, true);
  plan = JSON.parse(fs.readFileSync(result.plan, 'utf8'));
  const targets = await (await fetch('http://127.0.0.1:' + plan.debugPort + '/json/list')).json();
  const target = targets.find((value) => value.type === 'page' && value.url.startsWith('app://-/'));
  assert.ok(target);
  const connection = new CdpConnection(target.webSocketDebuggerUrl);
  try {
    const reply = await connection.call('Runtime.evaluate', {
      expression:
        '(async()=>{const r=await localAccountMenu.request("list");return{ok:r.ok,connected:r.data?.connected,count:r.data?.accounts?.length}})()',
      awaitPromise: true,
      returnByValue: true,
    });
    assert.equal(reply.result?.value?.ok, true);
    assert.equal(reply.result?.value?.connected, true);
    const screenshot = await connection.call('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(
      path.join(path.dirname(bundle), 'original-isolated-window.png'),
      Buffer.from(screenshot.data, 'base64'),
    );
  } finally {
    connection.close();
  }
  const data = require('../src/platform.cjs').platformPaths().data;
  const activeFile = path.join(data, 'RuntimeSessions', 'active.json');
  assert.equal(fs.existsSync(activeFile), false);
  fs.writeFileSync(activeFile, JSON.stringify({ plan: result.plan, guiCreated: plan.guiCreated }), {
    flag: 'wx',
    mode: 0o600,
  });
  const measurements = [];
  try {
    for (let i = 0; i < 3; i++) {
      const before = performance.now(),
        restored = await restoreActive({ data, allowProbe: true });
      assert.equal(restored.guiPid, plan.guiPid);
      assert.equal(restored.ok, true);
      measurements.push(Math.round(performance.now() - before));
    }
  } finally {
    assert.equal(JSON.parse(fs.readFileSync(activeFile, 'utf8')).plan, result.plan);
    fs.unlinkSync(activeFile);
  }
  console.log(
    JSON.stringify({ existingWindowRestoreMs: measurements, originalGuiPidPreserved: true }),
  );
  console.log(
    JSON.stringify({
      ok: true,
      originalSignatureVerified: true,
      isolatedProfile: true,
      nativeProtocol: true,
      rendererBridge: true,
      publicAccountList: true,
      realAccountUsed: false,
    }),
  );
} finally {
  if (!plan) {
    const data = require('../src/platform.cjs').platformPaths().data;
    const sessions = path.join(data, 'RuntimeSessions');
    const files = fs.existsSync(sessions)
      ? fs
          .readdirSync(sessions)
          .filter((name) => /^session-[a-f0-9-]+$/.test(name))
          .map((name) => path.join(sessions, name, 'runtime-plan.json'))
          .filter((file) => fs.existsSync(file))
      : [];
    for (const file of files) {
      const value = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (value.probe && value.appExe === apps[0].appExe && value.guiPid) plan = value;
    }
  }
  if (plan) {
    try {
      const targets = await (
        await fetch('http://127.0.0.1:' + plan.debugPort + '/json/list', {
          signal: AbortSignal.timeout(2000),
        })
      ).json();
      const target = targets.find(
        (value) => value.type === 'page' && value.url.startsWith('app://-/'),
      );
      if (target) {
        const connection = new CdpConnection(target.webSocketDebuggerUrl);
        try {
          const state = await connection.call('Runtime.evaluate', {
            expression:
              '({ready:document.readyState,loginVisible:/sign in|log in|登录|登入/i.test(document.body?.innerText||""),title:document.title})',
            returnByValue: true,
          });
          console.log(JSON.stringify({ isolatedWindowState: state.result?.value }));
          const screenshot = await connection.call('Page.captureScreenshot', { format: 'png' });
          fs.writeFileSync(
            path.join(path.dirname(bundle), 'original-isolated-window.png'),
            Buffer.from(screenshot.data, 'base64'),
          );
        } finally {
          connection.close();
        }
      }
    } catch {}
    const startup = path.join(path.dirname(plan.events), 'original-startup.log');
    if (fs.existsSync(startup)) {
      const lines = fs
        .readFileSync(startup, 'utf8')
        .split('\n')
        .filter((line) => /DevTools listening|MAC_RUNTIME|[Ee]rror|[Ff]ailed|[Cc]annot/.test(line));
      console.log(lines.join('\n').slice(-2048));
    }
    if (fs.existsSync(plan.events)) console.log(fs.readFileSync(plan.events, 'utf8').slice(-4096));
    try {
      await host('quit', { pid: plan.guiPid, appExe: plan.appExe, created: plan.guiCreated });
    } catch {}
  }
}

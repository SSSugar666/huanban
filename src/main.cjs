'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { app, ipcMain, shell, webContents } = require('electron');
const vault = require('./vault.cjs');
const { NativeRpc } = require('./rpc.cjs');
const { AccountController } = require('./controller.cjs');
const { PluginGate } = require('./plugin-gate.cjs');
const { watchPluginState } = require('./plugin-watch.cjs');
const os = require('node:os');
const originalMode = fs.existsSync(path.join(__dirname, 'original-mode.json'));
const channel = 'local-account-menu:v1';
const actions = new Set(['list', 'add', 'cancel', 'reconcile', 'switch', 'forget']);
const messages = {
  TASK_RUNNING: '请等所有任务完成后再切换账号。',
  BUSY_UNKNOWN: '暂时无法确认任务状态，未切换账号。',
  SWITCH_BUSY: '正在切换，请稍候。',
  SWITCH_UNCONFIRMED: '当前身份尚未核实。请点击「核实当前账号」，不要重复切换。',
  THREADS_STILL_LOADED: '仍有会话占用连接，请关闭其他会话后再试。',
  SIGN_IN_REQUIRED: '此账号需要重新登录。',
  IDENTITY_MISMATCH: '账号身份校验未通过。',
  IDENTITY_UNKNOWN: '当前登录不在已保存的账号中，请重新添加。',
  ACCOUNT_NOT_FOUND: '账号不存在，请刷新菜单。',
  VAULT_BUSY: '账号凭证正在更新，请稍后重试。',
  VAULT_UNAVAILABLE: 'Windows 无法解密凭证，请使用原 Windows 用户登录。',
  VAULT_CORRUPT: '凭证文件无法读取，已停止操作，请保留数据并检查备份。',
  NO_CONNECTION: '正在连接 Codex，请稍候再打开菜单。',
  LOGIN_PENDING: '请先完成或取消正在进行的账号登录。',
  ACTIVE_ACCOUNT: '请先切换到其他账号，再移除此账号。',
  ACCOUNT_LIMIT: '本机最多保存 30 个账号。',
  LOGIN_CANCELLED: '已取消添加账号。',
  LOGIN_FAILED: '登录未完成，请再试一次。',
  LOGIN_TIMEOUT: '登录已超时，请重新添加账号。',
  UNSUPPORTED: '当前 Codex 版本不支持此操作。',
  PLUGIN_DISABLED: '账号菜单插件已停用、已卸载或暂时无法核实。',
};
let connection,
  controller,
  login = null,
  changing = false,
  releaseChanges;
let changePromise = Promise.resolve();
let metadataRpc,
  metadataReady,
  metadataEpoch = 0,
  closing = false;
const originalHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
async function readInstalledPlugins() {
  if (closing) throw Error('APP_CLOSING');
  if (!metadataRpc || metadataRpc.closed) {
    metadataRpc = new NativeRpc(process.env.CAM_ENGINE_PATH, originalHome, {
      pluginMetadataOnly: true,
    });
    metadataReady = metadataRpc.initialize();
    metadataReady.catch(() => {});
  }
  const own = metadataRpc,
    epoch = metadataEpoch;
  await metadataReady;
  const result = await own.request('plugin/installed', {}, 12000);
  if (epoch !== metadataEpoch) throw Error('PLUGIN_STATE_CHANGED');
  return result;
}
const pluginGate = originalMode
  ? new PluginGate({
      readInstalled: readInstalledPlugins,
      onChange: ({ enabled, known }) => {
        if (!enabled) login?.cancel?.();
        log('plugin', !known ? 'unknown' : enabled ? 'enabled' : 'disabled');
        broadcast();
      },
    })
  : null;
function invalidatePluginBinding() {
  if (!pluginGate || closing) return;
  metadataEpoch++;
  const previous = metadataRpc;
  metadataRpc = metadataReady = null;
  previous?.close().catch(() => {});
  pluginGate.invalidate();
}
function refreshPluginBinding() {
  invalidatePluginBinding();
  if (!pluginGate || closing) return;
  void pluginGate.refresh(true);
}
const watchers = [];
if (originalMode) {
  watchers.push(
    watchPluginState(originalHome, {
      invalidate: invalidatePluginBinding,
      refresh: () => void pluginGate.refresh(true),
    }),
  );
}
function log(action, result) {
  try {
    const file = path.join(vault.root(), 'events.jsonl');
    if (fs.existsSync(file) && fs.statSync(file).size > 200000)
      fs.renameSync(file, file + '.previous');
    fs.appendFileSync(
      file,
      JSON.stringify({ at: new Date().toISOString(), action, result }) + '\n',
      { mode: 0o600 },
    );
  } catch {}
}
function publicError(error) {
  const code = String(error?.code ?? error?.message ?? '').split(':')[0];
  return {
    ok: false,
    code: Object.hasOwn(messages, code) ? code : 'OPERATION_FAILED',
    message: messages[code] ?? '操作未完成，请检查网络或重新登录。',
  };
}
log(
  'bootstrap',
  fs.existsSync(path.join(__dirname, 'original-mode.json'))
    ? 'original-plugin-bound-v1'
    : 'isolated-avatar-v2',
);
function trusted(contents) {
  try {
    const url = new URL(contents.getURL());
    return url.protocol === 'app:' && url.hostname === '-';
  } catch {
    return false;
  }
}
function broadcast() {
  const state = { enabled: pluginGate ? pluginGate.enabled : true };
  for (const c of webContents.getAllWebContents())
    if (trusted(c)) c.send(channel + ':changed', state);
}
function setChanging(value) {
  changing = value;
  if (value) changePromise = new Promise((r) => (releaseChanges = r));
  else releaseChanges?.();
  broadcast();
}
const admission = /^(turn\/(start|steer)|thread\/(start|resume|fork|realtime\/start))$/;
globalThis[Symbol.for('cam.attach')] = function attach(candidate) {
  if (
    !candidate ||
    candidate.id !== 'local' ||
    typeof candidate.sendAppServerRequest !== 'function'
  )
    return;
  log('connection', 'attached');
  if (connection === candidate) return;
  connection = candidate;
  for (const name of ['sendAppServerRequest', 'sendAppServerExtensionRequest']) {
    if (typeof candidate[name] !== 'function') continue;
    const original = candidate[name].bind(candidate);
    candidate[name] = async function (method, ...args) {
      if (admission.test(method) && changing) await changePromise;
      const result = await original(method, ...args);
      if (/^plugin\/(install|uninstall)$/.test(method)) refreshPluginBinding();
      return result;
    };
  }
  controller = new AccountController({
    vault,
    authorize: () => (pluginGate ? pluginGate.requireEnabled() : Promise.resolve()),
    rpc: async (method, params) => {
      if (connection !== candidate) throw Error('NO_CONNECTION');
      return candidate.sendAppServerRequest(method, params);
    },
  });
  // No login is copied from another Codex instance. Restore only this tool's
  // explicitly saved account, after native startup has established its client.
  const own = controller;
  setTimeout(async () => {
    try {
      if (pluginGate && !(await pluginGate.refresh(true))) return;
      const v = await vault.read();
      if (v.activeId && !v.uncertain && controller === own) {
        setChanging(true);
        try {
          await own.switch(v.activeId, { restore: true });
          log('restore', 'confirmed');
        } finally {
          setChanging(false);
        }
      }
    } catch (error) {
      log('restore', publicError(error).code);
      broadcast();
    }
  }, 2000).unref();
};
async function list() {
  const enabled = pluginGate ? await pluginGate.refresh() : true;
  if (!enabled)
    return {
      enabled: false,
      accounts: [],
      connected: !!connection,
      working: false,
      loginPending: false,
    };
  const data = controller
    ? await controller.list()
    : { activeId: null, uncertain: false, accounts: [], working: false };
  return {
    enabled: true,
    ...data,
    connected: !!connection,
    working: changing || data.working,
    loginPending: !!login,
  };
}
async function add() {
  if (login) throw Error('LOGIN_PENDING');
  // The helper owns a fresh official browser login, never a copied refresh token.
  return vault.temp(async (home) => {
    const rpc = new NativeRpc(process.env.CAM_ENGINE_PATH, home);
    const state = { rpc, loginId: null, cancelled: false };
    login = state;
    broadcast();
    let timer, listener;
    try {
      await rpc.initialize();
      const completion = new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(Error('LOGIN_TIMEOUT')), 15 * 60 * 1000);
        listener = (value) => {
          if (
            value.method === 'account/login/completed' &&
            value.params?.loginId === state.loginId
          ) {
            value.params.success ? resolve() : reject(Error('LOGIN_FAILED'));
          }
        };
        rpc.listeners.add(listener);
        state.cancel = () => {
          state.cancelled = true;
          reject(Error('LOGIN_CANCELLED'));
        };
      });
      // Keep the completion rejection handled even if opening the browser fails.
      completion.catch(() => {});
      if (pluginGate) await pluginGate.requireEnabled();
      const response = await rpc.request('account/login/start', { type: 'chatgpt' });
      state.loginId = response.loginId;
      const url = new URL(response.authUrl);
      if (
        url.protocol !== 'https:' ||
        url.hostname !== 'auth.openai.com' ||
        url.username ||
        url.password
      )
        throw Error('LOGIN_FAILED');
      if (state.cancelled) throw Error('LOGIN_CANCELLED');
      await shell.openExternal(url.href);
      await completion;
      if (pluginGate) await pluginGate.requireEnabled();
      const account = await rpc.request('account/read', { refreshToken: false });
      const auth = JSON.parse(fs.readFileSync(path.join(home, 'auth.json'), 'utf8'));
      const profile = vault.identity(auth);
      if (
        account.account?.type !== 'chatgpt' ||
        account.account.email?.toLowerCase() !== profile.email.toLowerCase()
      )
        throw Error('IDENTITY_MISMATCH');
      let savedId;
      await vault.locked(async () => {
        if (state.cancelled) throw Error('LOGIN_CANCELLED');
        if (pluginGate) await pluginGate.requireEnabled();
        const v = await vault.read();
        const existing = v.accounts.find(
          (a) => a.profile.userId === profile.userId && a.profile.accountId === profile.accountId,
        );
        savedId = existing?.id ?? crypto.randomUUID();
        if (existing) {
          existing.auth = auth;
          existing.profile = profile;
        } else {
          if (v.accounts.length >= 30) throw Error('ACCOUNT_LIMIT');
          v.accounts.push({ id: savedId, auth, profile });
        }
        await vault.save(v);
      });
      log('add', 'saved');
      broadcast();
      return { saved: true, id: savedId };
    } finally {
      clearTimeout(timer);
      if (listener) rpc.listeners.delete(listener);
      if (state.loginId)
        await rpc.request('account/login/cancel', { loginId: state.loginId }, 2500).catch(() => {});
      await rpc.close();
      if (login === state) login = null;
      broadcast();
    }
  });
}
async function command(action, id) {
  if (pluginGate && action !== 'list' && action !== 'cancel') await pluginGate.requireEnabled();
  switch (action) {
    case 'list':
      return list();
    case 'add':
      return add();
    case 'cancel':
      if (login) {
        login.cancel?.();
      }
      return { cancelled: true };
    case 'reconcile':
      if (!controller) throw Error('NO_CONNECTION');
      return controller.reconcile();
    case 'switch':
      if (!controller) throw Error('NO_CONNECTION');
      if (login) throw Error('LOGIN_PENDING');
      if (changing) throw Error('SWITCH_BUSY');
      setChanging(true);
      try {
        const result = await controller.switch(id);
        log('switch', 'confirmed');
        return result;
      } finally {
        setChanging(false);
      }
    case 'forget':
      if (changing || login) throw Error('SWITCH_BUSY');
      return vault.locked(async () => {
        const v = await vault.read();
        if (v.activeId === id) throw Error('ACTIVE_ACCOUNT');
        if (v.uncertain) throw Error('SWITCH_UNCONFIRMED');
        v.accounts = v.accounts.filter((a) => a.id !== id);
        await vault.save(v);
        log('forget', 'removed');
        broadcast();
        return { removed: true };
      });
    default:
      throw Error('INVALID_ACTION');
  }
}
const reported = new WeakMap();
ipcMain.on(channel + ':status', (event, status) => {
  if (
    !trusted(event.sender) ||
    event.senderFrame !== event.sender.mainFrame ||
    !['renderer_ready', 'avatar_controls_mounted'].includes(status)
  )
    return;
  let seen = reported.get(event.sender);
  if (!seen) reported.set(event.sender, (seen = new Set()));
  if (!seen.has(status)) {
    seen.add(status);
    log('ui', status);
  }
});
ipcMain.handle(channel, async (event, payload) => {
  if (!trusted(event.sender) || event.senderFrame !== event.sender.mainFrame)
    return { ok: false, code: 'UNTRUSTED_FRAME', message: '此页面无权访问账号。' };
  if (
    !payload ||
    !actions.has(payload.action) ||
    (payload.id !== undefined && !/^[a-f0-9-]{36}$/.test(payload.id)) ||
    (['switch', 'forget'].includes(payload.action) && !payload.id)
  )
    return { ok: false, code: 'INVALID_INPUT', message: '无效的账号操作。' };
  try {
    return { ok: true, data: await command(payload.action, payload.id) };
  } catch (error) {
    const result = publicError(error);
    log(payload.action, result.code);
    return result;
  }
});
const ui = fs.readFileSync(path.join(__dirname, 'menu.js'), 'utf8');
app.on('web-contents-created', (_event, contents) => {
  contents.on('did-finish-load', () => {
    if (trusted(contents))
      contents
        .executeJavaScript(
          ui +
            '\n;({installed:!!globalThis.__localAccountMenuInstalled,bridge:typeof globalThis.localAccountMenu,origin:location.origin})',
        )
        .then((result) => {
          if (result.installed && result.bridge === 'object') log('menu', 'ready');
          else log('menu', 'bridge_missing');
          if (process.env.CAM_DIAGNOSTICS === '1')
            vault.atomic(path.join(vault.root(), 'ui-smoke.json'), JSON.stringify(result));
        })
        .catch(() => log('menu', 'injection_failed'));
  });
});
app.on('before-quit', () => {
  closing = true;
  login?.cancel?.();
  for (const watcher of watchers) watcher.close();
  metadataRpc?.close().catch(() => {});
});
module.exports = { trusted, admission };

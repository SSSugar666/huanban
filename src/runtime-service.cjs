'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { loginUrl, openLogin } = require('./login-browser.cjs');
const { EventEmitter } = require('node:events');
const vault = require('./vault.cjs');
const { NativeRpc } = require('./rpc.cjs');
const { PluginGate } = require('./plugin-gate.cjs');
const { watchPluginState } = require('./plugin-watch.cjs');
const { AccountController } = require('./controller.cjs');
const { AccountUsage } = require('./usage.cjs');
const {LocalGate}=require('./local-gate.cjs');
const {NativeAccountSource}=require('./native-account.cjs');

class RuntimeService extends EventEmitter {
  constructor(relay, home, log = () => {}, options = {}) {
    super();
    this.relay = relay;
    this.log = log;
    this.changing = false;
    this.lane = Promise.resolve();
    this.login = null;
    this.metadataEpoch = 0;
    this.switchAuthorization = false;
    const onChange=({enabled,known})=>{
        if (!enabled) this.login?.cancel?.();
        if (!enabled) this.usage?.invalidate();
        this.emit('changed', { enabled });
        log(options.settingsFile?'feature':'plugin', !known ? 'unknown' : enabled ? 'enabled' : 'disabled');
      };
    this.gate=options.settingsFile?new LocalGate(options.settingsFile,onChange):new PluginGate({readInstalled:()=>this.inventory(home),onChange});
    this.nativeSource=new NativeAccountSource({engine:process.env.CAM_ENGINE_PATH,home,vault});
    vault.setNativeAccountProvider(entry=>this.nativeSource.resolve(entry));
    this.originalReady=null;
    this.controller = new AccountController({
      vault,
      rpc: (method, params, timeout) => relay.request(method, params, timeout),
      runningTurns: threadId => relay.turns?.has(threadId) ? [...relay.turns.get(threadId)] : null,
      authorize: () => {
        if (this.switchAuthorization && this.gate.enabled && this.gate.known) return;
        return this.gate.requireEnabled();
      },
    });
    this.usage = new AccountUsage({ relay, vault, engine: process.env.CAM_ENGINE_PATH,
      authorize: () => this.gate.requireEnabled(), onChange: () => this.emit('changed', { enabled: this.gate.enabled }) });
    relay.admit = () => this.lane;
    relay.on('native-account-change', (mode) => {
      if (mode === 'chatgptAuthTokens' || this.changing) return;
      if (mode == null) this.login?.cancel?.();
      void this.syncNativeIdentity(mode).catch(() => log('identity', 'unconfirmed'));
    });
    this.watcher = options.settingsFile?this.gate.watch():watchPluginState(home, {
      invalidate: () => {
        this.metadataEpoch++;
        this.metadata?.close().catch(() => {});
        this.metadata = null;
        this.gate.invalidate();
      },
      refresh: () => void this.gate.refresh(true),
    });
    void this.gate.refresh().catch(()=>{});
    void this.controller.list().catch(()=>{});
  }
  async inventory(home) {
    const epoch = this.metadataEpoch;
    if (!this.metadata || this.metadata.closed) {
      this.metadata = new NativeRpc(process.env.CAM_ENGINE_PATH, home, {
        pluginMetadataOnly: true,
      });
      this.metadataReady = this.metadata.initialize();
      this.metadataReady.catch(() => {});
    }
    const own = this.metadata;
    await this.metadataReady;
    const result = await own.request('plugin/installed', {}, 12000);
    if (epoch !== this.metadataEpoch) throw Error('PLUGIN_STATE_CHANGED');
    return result;
  }
  async start() {
    if (!(await this.gate.refresh(true))) return;
    await this.rememberOriginal();
    // Recover only the account explicitly selected through this tool before.
    const value = await vault.read();
    if (value.activeId && !value.uncertain) {
      try {
        await this.change(() => this.controller.switch(value.activeId, { restore: true }));
      } catch (error) {
        try{await this.controller.reconcile();}
        catch{await vault.locked(async()=>{const current=await vault.read();current.uncertain=true;await vault.save(current);});}
        throw error;
      }
    }
  }
  async syncNativeIdentity(mode) {
    this.usage.invalidate();
    if (mode !== 'chatgpt') {
      await vault.locked(async () => {
        const value = await vault.read();
        value.activeId = null;
        value.uncertain = false;
        await vault.save(value);
      });
      this.emit('changed', { enabled: this.gate.enabled });
      return;
    }
    try {
      await this.controller.reconcile();
    } catch (error) {
      if (error.message !== 'IDENTITY_UNKNOWN') throw error;
      await vault.locked(async () => {
        const value = await vault.read();
        value.activeId = null;
        value.uncertain = false;
        await vault.save(value);
      });
    }
    this.emit('changed', { enabled: this.gate.enabled });
  }
  async change(run) {
    if (this.changing) throw Error('SWITCH_BUSY');
    await this.gate.requireEnabled();
    if (this.changing) throw Error('SWITCH_BUSY');
    this.changing = true;
    this.switchAuthorization = true;
    let release;
    this.lane = new Promise((resolve) => {
      release = resolve;
    });
    this.emit('changed', { enabled: this.gate.enabled });
    try {
      await this.rememberOriginal();
      const result=await run();
      if(result?.confirmed&&result.id){const snapshot=await this.controller.list();this.usage.select(snapshot.accounts.find(account=>account.id===result.id));}
      else this.usage.select(null);
      return result;
    } finally {
      this.changing = false;
      this.switchAuthorization = false;
      release();
      this.emit('changed', { enabled: this.gate.enabled });
    }
  }
  async rememberOriginal(){
    if(!this.originalReady)this.originalReady=this.nativeSource.remember().catch(error=>{
      this.log('original_account','unavailable');this.originalReady=null;return null;
    });
    return this.originalReady;
  }
  async list() {
    // Presentation may use a confirmed snapshot while a metadata refresh runs.
    // Every mutation still waits for requireEnabled; config invalidation hides
    // controls immediately and an authoritative disabled inventory does too.
    const enabled = this.gate.known ? this.gate.enabled : await this.gate.refresh();
    if(this.gate.known)void this.gate.refresh().catch(()=>{});
    if (!enabled)
      return {
        enabled: false,
        accounts: [],
        working: false,
        connected: this.relay.ready&&!this.relay.closed,
        loginPending: false,
      };
    const snapshot = await this.controller.list();
    if (!this.changing) this.usage.refresh();
    return {
      enabled: true,
      ...snapshot,
      accounts: this.usage.rows(snapshot.accounts, snapshot.activeId),
      grouped: true,
      connected: this.relay.ready&&!this.relay.closed,
      working: this.changing,
      loginPending: !!this.login,
      loginReady: !!this.login?.url,
      loginOpenFailed: !!this.login?.openFailed,
    };
  }
  async add() {
    if (this.login || this.changing) throw Error('LOGIN_PENDING');
    return vault.temp(async (home) => {
      const rpc = new NativeRpc(process.env.CAM_ENGINE_PATH, home);
      let finish, fail, timer, loginId;
      const state = {
        cancelled: false,
        url: null,
        openFailed: false,
        cancel: () => {
          state.cancelled = true;
          fail?.(Error('LOGIN_CANCELLED'));
        },
      };
      this.login = state;
      this.emit('changed', { enabled: this.gate.enabled });
      const completed = new Promise((resolve, reject) => {
        finish = resolve;
        fail = reject;
      });
      completed.catch(() => {});
      const listener = (value) => {
        if (value.method === 'account/login/completed' && value.params?.loginId === loginId)
          value.params.success ? finish() : fail(Error('LOGIN_FAILED'));
      };
      try {
        await rpc.initialize();
        await this.gate.requireEnabled();
        rpc.listeners.add(listener);
        const result = await rpc.request('account/login/start', { type: 'chatgpt' });
        loginId = result.loginId;
        state.url = loginUrl(result.authUrl);
        this.log('login', 'authorization_ready');
        if (state.cancelled) throw Error('LOGIN_CANCELLED');
        timer = setTimeout(() => fail(Error('LOGIN_TIMEOUT')), 15 * 60 * 1000);
        await this.openLogin().catch(() => {});
        this.emit('changed', { enabled: this.gate.enabled });
        await completed;
        const actual = await rpc.request('account/read', { refreshToken: false });
        const auth = JSON.parse(fs.readFileSync(path.join(home, 'auth.json'), 'utf8'));
        const profile = vault.identity(auth);
        if (
          actual.account?.type !== 'chatgpt' ||
          actual.account.email?.toLowerCase() !== profile.email.toLowerCase()
        )
          throw Error('IDENTITY_MISMATCH');
        await vault.locked(async () => {
          await this.gate.requireEnabled();
          if (state.cancelled) throw Error('LOGIN_CANCELLED');
          const value = await vault.read();
          const existing = value.accounts.find(
            (a) => a.profile.userId === profile.userId && a.profile.accountId === profile.accountId,
          );
          if (existing) {
            existing.auth = auth;
            existing.profile = profile;
            delete existing.kind;
          } else {
            if (value.accounts.length >= 30) throw Error('ACCOUNT_LIMIT');
            value.accounts.push({ id: crypto.randomUUID(), auth, profile });
          }
          await vault.save(value);
        });
        return { saved: true };
      } finally {
        clearTimeout(timer);
        rpc.listeners.delete(listener);
        if (loginId) await rpc.request('account/login/cancel', { loginId }, 2500).catch(() => {});
        await rpc.close();
        this.login = null;
        this.usage.invalidate();
        this.emit('changed', { enabled: this.gate.enabled });
      }
    });
  }
  async openLogin() {
    const state = this.login;
    if (!state?.url || state.cancelled) throw Error('SIGN_IN_REQUIRED');
    await this.gate.requireEnabled();
    try {
      await openLogin(state.url);
      state.openFailed = false;
      this.log('login', 'browser_dispatch_accepted');
      return { opened: true };
    } catch {
      state.openFailed = true;
      this.log('login', 'browser_dispatch_failed');
      throw Error('BROWSER_OPEN_FAILED');
    } finally { this.emit('changed', { enabled: this.gate.enabled }); }
  }
  async command(action, id) {
    if (
      !['list', 'add', 'openLogin', 'cancel', 'reconcile', 'switch', 'forget'].includes(action) ||
      (id !== undefined && !/^[a-f0-9-]{36}$/.test(id)) ||
      (['switch', 'forget'].includes(action) && !id)
    )
      throw Error('INVALID_INPUT');
    if (action === 'list') return this.list();
    if (action === 'cancel') {
      this.login?.cancel?.();
      return { cancelled: true };
    }
    await this.gate.requireEnabled();
    if (action === 'openLogin') return this.openLogin();
    if (action === 'add') return this.add();
    if (this.login || this.changing) throw Error('SWITCH_BUSY');
    if (action === 'switch') return this.change(() => this.controller.switch(id));
    if (action === 'reconcile') return this.controller.reconcile();
    return vault.locked(async () => {
      await this.gate.requireEnabled();
      const value = await vault.read();
      if (value.activeId === id) throw Error('ACTIVE_ACCOUNT');
      if (value.uncertain) throw Error('SWITCH_UNCONFIRMED');
      value.accounts = value.accounts.filter((a) => a.id !== id);
      await vault.save(value);
      return { removed: true };
    });
  }
  async close() {
    this.watcher.close();
    await this.usage.close();
    this.login?.cancel?.();
    await this.metadata?.close().catch(() => {});
  }
}
module.exports = { RuntimeService };

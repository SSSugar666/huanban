'use strict';
const { identity, external } = require('./vault.cjs');
class AccountController {
  constructor({ vault, rpc, authorize = async () => {}, pause = (ms) => new Promise(resolve => setTimeout(resolve, ms)) }) {
    this.vault = vault;
    this.rpc = rpc;
    this.authorize = authorize;
    this.pause = pause;
    this.busy = false;
    this.lastOutcome = null;
  }
  async idleThreads() {
    const ids = [];
    let cursor = null;
    do {
      const page = await this.rpc('thread/loaded/list', { limit: 100, cursor });
      if (!Array.isArray(page.data)) throw Error('BUSY_UNKNOWN');
      ids.push(...page.data);
      cursor = page.nextCursor ?? null;
      if (ids.length > 500) throw Error('BUSY_UNKNOWN');
    } while (cursor);
    const loaded = [];
    for (const threadId of ids) {
      const r = await this.rpc('thread/read', { threadId, includeTurns: false });
      if (!['idle', 'notLoaded'].includes(r.thread?.status?.type)) throw Error('TASK_RUNNING');
      if (r.thread.status.type === 'idle') loaded.push(threadId);
    }
    return loaded;
  }
  async waitForUnload() {
    for (let attempt = 0; attempt <= 15; attempt++) {
      if (!(await this.idleThreads()).length) return;
      if (attempt === 15) throw Error('THREADS_STILL_LOADED');
      await this.pause(200);
    }
  }
  async list() {
    const version=this.vault.publicVersion?.();
    if(version&&this.publicCache?.version===version)return {...structuredClone(this.publicCache.value),working:this.busy,outcome:this.lastOutcome};
    const v = await this.vault.read();
    const result = {
      activeId: v.activeId,
      uncertain: v.uncertain,
      working: this.busy,
      accounts: v.accounts.map((a) => ({
        id: a.id,
        name: a.profile.name,
        email: a.profile.email,
        plan: a.profile.plan,
        source: a.kind==='native'?'native':'saved',
      })),
      outcome: this.lastOutcome,
    };
    if(version&&version===this.vault.publicVersion())this.publicCache={version,value:structuredClone(result)};
    return result;
  }
  async switch(id, { restore = false } = {}) {
    if (this.busy) throw Error('SWITCH_BUSY');
    this.busy = true;
    try {
      return await this.vault.locked(async () => {
        const v = await this.vault.read();
        if (v.uncertain) throw Error('SWITCH_UNCONFIRMED');
        const entry = await this.vault.freshEntry(v, id);
        await this.authorize();
        if (restore) {
          try {
            await this.verify(entry);
            return { confirmed: true, id };
          } catch (error) {
            // A normal native login may already be the selected account.
            // Avoid resetting its subscriptions and causing an extra UI refresh.
            if (!['IDENTITY_MISMATCH', 'SIGN_IN_REQUIRED'].includes(error.message)) throw error;
          }
        }
        if (v.activeId === id && !restore) {
          await this.verify(entry);
          return { confirmed: true, id };
        }
        const loaded = await this.idleThreads();
        await this.authorize();
        // Clear idle native subscriptions so an old websocket cannot keep billing
        // the departing account. Never send an interrupt, a prompt or logout.
        for (const threadId of loaded) await this.rpc('thread/unsubscribe', { threadId });
        await this.waitForUnload();
        await this.authorize();
        v.uncertain = true;
        await this.vault.save(v);
        let dispatched = false;
        try {
          await this.authorize();
          dispatched = true;
          const response = await this.rpc('account/login/start', external(entry.auth));
          if (response.type !== 'chatgptAuthTokens') throw Error('LOGIN_CONTRACT');
          await this.verify(entry);
          v.activeId = id;
          v.uncertain = false;
          await this.vault.save(v);
          this.lastOutcome = { confirmed: true, id, at: Date.now() };
          return this.lastOutcome;
        } catch (error) {
          if (!dispatched) {
            v.uncertain = false;
            await this.vault.save(v);
            throw error;
          }
          // A lost response is not a failed login. Reconcile identity without
          // replaying either account; leave mutations blocked if still unknown.
          if (dispatched) {
            try {
              await this.verify(entry);
              v.activeId = id;
              v.uncertain = false;
              await this.vault.save(v);
              return { confirmed: true, id };
            } catch {}
          }
          this.lastOutcome = { confirmed: false, at: Date.now() };
          throw Error('SWITCH_UNCONFIRMED');
        }
      });
    } finally {
      this.busy = false;
    }
  }
  async verify(entry) {
    const r = await this.rpc('getAuthStatus', { includeToken: true, refreshToken: false });
    const got = identity({ tokens: { access_token: r.authToken, refresh_token: 'identity-only' } });
    const wanted = identity(entry.auth);
    if (got.userId !== wanted.userId || got.accountId !== wanted.accountId)
      throw Error('IDENTITY_MISMATCH');
  }
  async reconcile() {
    return this.vault.locked(async () => {
      const v = await this.vault.read();
      const r = await this.rpc('getAuthStatus', { includeToken: true, refreshToken: false });
      if (r.authMethod === null && !r.authToken) {
        v.activeId = null;
        v.uncertain = false;
        await this.vault.save(v);
        return { confirmed: true, id: null };
      }
      const got = identity({
        tokens: { access_token: r.authToken, refresh_token: 'identity-only' },
      });
      const a = v.accounts.find(
        (a) => a.profile.userId === got.userId && a.profile.accountId === got.accountId,
      );
      if (!a) throw Error('IDENTITY_UNKNOWN');
      v.activeId = a.id;
      v.uncertain = false;
      await this.vault.save(v);
      return { confirmed: true, id: a.id };
    });
  }
}
module.exports = { AccountController };

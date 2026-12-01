'use strict';
const { identity, external } = require('./vault.cjs');
class AccountController {
  constructor({ vault, rpc, runningTurns, authorize = async () => {}, pause = (ms) => new Promise(resolve => setTimeout(resolve, ms)) }) {
    this.vault = vault;
    this.rpc = rpc;
    this.runningTurns = runningTurns;
    this.authorize = authorize;
    this.pause = pause;
    this.busy = false;
    this.lastOutcome = null;
  }
  async loadedThreads() {
    const ids = [];
    let cursor = null;
    do {
      const page = await this.rpc('thread/loaded/list', { limit: 100, cursor });
      if (!Array.isArray(page.data)) throw Error('BUSY_UNKNOWN');
      ids.push(...page.data);
      cursor = page.nextCursor ?? null;
      if (ids.length > 500) throw Error('BUSY_UNKNOWN');
    } while (cursor);
    return [...new Set(ids)];
  }
  async activeTurns(threadId) {
    const tracked = this.runningTurns?.(threadId);
    if (Array.isArray(tracked)) {
      if (tracked.some(id => typeof id !== 'string' || !id)) throw Error('BUSY_UNKNOWN');
      return [...new Set(tracked)];
    }
    const result = await this.rpc('thread/read', { threadId, includeTurns: true }, 4000);
    if (!Array.isArray(result.thread?.turns)) throw Error('BUSY_UNKNOWN');
    const active = result.thread.turns.filter(turn => turn.status === 'inProgress');
    if (active.some(turn => typeof turn.id !== 'string' || !turn.id)) throw Error('BUSY_UNKNOWN');
    return active.map(turn => turn.id);
  }
  async interruptThread(threadId) {
    const turns = await this.activeTurns(threadId);
    // A stale active flag without a running turn must not trap manual switching.
    for (const turnId of turns) {
      await this.authorize();
      try { await this.rpc('turn/interrupt', { threadId, turnId }, 4000); }
      catch (error) {
        if ((await this.activeTurns(threadId)).includes(turnId)) throw Error('TURN_INTERRUPT_FAILED');
      }
    }
    if (!turns.length) return;
    const deadline = Date.now() + 2500;
    for (let attempt = 0; attempt <= 20; attempt++) {
      if (!(await this.activeTurns(threadId)).length) return;
      if (attempt === 20 || Date.now() >= deadline) throw Error('TURN_INTERRUPT_PENDING');
      await this.pause(100);
    }
  }
  async idleThreads({ interrupt = false } = {}) {
    const loaded = [];
    for (const threadId of await this.loadedThreads()) {
      const r = await this.rpc('thread/read', { threadId, includeTurns: false });
      const status = r.thread?.status?.type;
      if (status === 'notLoaded') continue;
      if (status !== 'idle') {
        if (!interrupt) throw Error('TASK_RUNNING');
        await this.interruptThread(threadId);
      }
      loaded.push(threadId);
    }
    return loaded;
  }
  async waitForUnload() {
    for (let attempt = 0; attempt <= 15; attempt++) {
      if (!(await this.loadedThreads()).length) return;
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
        const loaded = await this.idleThreads({ interrupt: !restore });
        await this.authorize();
        // Manual selection stops the departing account's running turns first.
        // Startup restore never interrupts. No prompt or logout is dispatched.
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

'use strict';
const { NativeRpc } = require('./rpc.cjs');
const emailOf=account=>String(account?.profile?.email||account?.email||'').trim().toLowerCase();
function matchDisplayAccount(saved,current,activeId){
  const exact=saved.find(account=>account.id===current?.id);
  if(exact)return exact;
  if(current?.unmatchedPrincipal)return null;
  const email=emailOf(current);
  if(!email)return saved.find(account=>account.id===activeId)||null;
  const matches=saved.filter(account=>emailOf(account)===email);
  return matches.find(account=>account.id===activeId)||(matches.length===1?matches[0]:null);
}
function usageSnapshot(result, expectedAccountId) {
  if (result?.accountId && expectedAccountId && result.accountId !== expectedAccountId) throw Error('IDENTITY_MISMATCH');
  const bucket = result?.rateLimitsByLimitId?.codex || result?.rateLimits;
  if (!bucket) return { status: 'unavailable', fiveHour: null, weekly: null };
  const window = (minutes) => {
    const w = [bucket.primary, bucket.secondary].find(v => v?.windowDurationMins === minutes);
    if (!w || !Number.isFinite(w.usedPercent) || w.usedPercent < 0 || w.usedPercent > 100) return null;
    return { remainingPercent: 100 - w.usedPercent, resetsAt: Number.isFinite(w.resetsAt) ? w.resetsAt : null };
  };
  return { status: 'ready', fiveHour: window(300), weekly: window(10080), fetchedAt: Date.now() };
}
class AccountUsage {
  constructor({ relay, vault, engine, authorize, onChange = () => {}, createRpc = (home) => new NativeRpc(engine, home) }) {
    Object.assign(this, { relay, vault, authorize, onChange, createRpc });
    this.cache = new Map(); this.current = null; this.nextAt = 0; this.epoch = 0; this.helpers = new Set();
  }
  rows(saved, activeId = null) {
    const observed=this.current||{id:'@native',name:'当前账号',email:'',plan:''};
    const match=matchDisplayAccount(saved,observed,activeId);
    const native=match?{...observed,...match}:observed;
    // An email-only fallback cannot distinguish multiple workspaces. Retain
    // their real rows without inventing a third synthetic account or guessing
    // which workspace is selected.
    if(!match&&!observed.unmatchedPrincipal&&emailOf(observed)&&saved.some(account=>emailOf(account)===emailOf(observed)))
      return saved.map(account=>({...account,current:false,needsLogin:this.cache.get(account.id)?.status==='reauth',usage:this.cache.get(account.id)||{status:'loading'}}));
    const current = { ...native, current: true, usage: this.cache.get('@native') || { status: 'loading' } };
    const rows = saved.map(a => a.id === native.id ? current : ({ ...a, current: false, needsLogin:this.cache.get(a.id)?.status==='reauth',usage: this.cache.get(a.id) || { status: 'loading' } }));
    // Selection changes the green name, not the row's position under the pointer.
    return match ? rows : [current, ...rows];
  }
  invalidate() { this.epoch++; this.nextAt = 0; this.current = null; this.cache.clear(); }
  select(account) {
    const previous=this.current;
    if(previous?.id&&previous.id!=='@native'&&this.cache.has('@native'))this.cache.set(previous.id,this.cache.get('@native'));
    this.epoch++;this.nextAt=0;
    if(account){this.current={id:account.id,name:account.name,email:account.email,plan:account.plan};this.cache.set('@native',this.cache.get(account.id)||{status:'loading'});}
    else {this.current=null;this.cache.delete('@native');}
  }
  refresh() {
    if (this.closed || this.pending || Date.now() < this.nextAt) return;
    const epoch = this.epoch;
    this.nextAt = Date.now() + 60000;
    this.pending = this.load(epoch).catch(() => {}).finally(() => {
      this.pending = null;
      if(epoch===this.epoch&&[...this.cache.values()].some(value=>['unavailable','loading'].includes(value.status)))this.nextAt=Date.now()+15000;
      if (!this.closed) this.onChange();
    });
  }
  async load(epoch) {
    const live = () => !this.closed && epoch === this.epoch;
    await this.authorize();
    const stored = await this.vault.read();
    let principal;
    try {
      const r = await this.relay.request('getAuthStatus', { includeToken: true, refreshToken: false });
      principal = this.vault.identity({ tokens: { access_token: r.authToken, refresh_token: 'metadata-only' } });
      const match = stored.accounts.find(a => a.profile.userId === principal.userId && a.profile.accountId === principal.accountId);
      if (!live()) return;
      this.current = { id: match?.id || '@native', name: principal.name || '当前账号', email: principal.email, plan: principal.plan, unmatchedPrincipal:!match };
      this.onChange();
    } catch {
      if (!live()) return;
      try {
        const result = await this.relay.request('account/read', { refreshToken: false });
        if (result.account?.type !== 'chatgpt') throw Error('NO_CHATGPT_ACCOUNT');
        if (!live()) return;
        const email = result.account.email || '';
        const observed={id:'@native',name:email.split('@')[0]||'当前账号',email,plan:result.account.planType};
        const match=matchDisplayAccount(stored.accounts,observed,stored.activeId);
        this.current = { ...observed,id:match?.id||'@native' };
        principal = { accountId: null }; this.onChange();
      } catch { if (live()) this.cache.set('@native', { status: 'unavailable' }); }
    }
    if (principal) {
      try {
        await this.authorize();
        const result = await this.relay.request('account/rateLimits/read', {});
        if (!live()) return;
        this.cache.set('@native', usageSnapshot(result, principal.accountId));
      } catch { if (live()) this.cache.set('@native', { status: 'unavailable' }); }
      if (live()) this.onChange();
    }
    for (const entry of stored.accounts) {
      if (!live()) return;
      if (entry.id === this.current?.id) continue;
      try {
        await this.authorize();
        const external = await this.vault.locked(async () => {
          const value = await this.vault.read();
          const fresh = await this.vault.freshEntry(value, entry.id);
          return this.vault.external(fresh.auth);
        });
        if (!live()) return;
        const usage = await this.vault.temp(async home => {
          const rpc = this.createRpc(home); this.helpers.add(rpc);
          try {
            await rpc.initialize(); await this.authorize();
            const login = await rpc.request('account/login/start', external);
            if (login.type !== 'chatgptAuthTokens') throw Error('LOGIN_CONTRACT');
            const observed = await rpc.request('getAuthStatus', { includeToken: true, refreshToken: false });
            const identity = this.vault.identity({ tokens: { access_token: observed.authToken, refresh_token: 'metadata-only' } });
            if (identity.userId !== entry.profile.userId || identity.accountId !== entry.profile.accountId) throw Error('IDENTITY_MISMATCH');
            await this.authorize();
            return usageSnapshot(await rpc.request('account/rateLimits/read', {}), entry.profile.accountId);
          } finally { await rpc.close(); this.helpers.delete(rpc); }
        });
        if (live()) this.cache.set(entry.id, usage);
      } catch(error) { if (live()) this.cache.set(entry.id, { status: ['SIGN_IN_REQUIRED','ORIGINAL_ACCOUNT_CHANGED','ORIGINAL_ACCOUNT_UNAVAILABLE'].includes(error.message)?'reauth':'unavailable' }); }
      if (live()) this.onChange();
    }
  }
  async close() { this.closed = true; this.epoch++; await Promise.allSettled([...this.helpers].map(rpc => rpc.close())); }
}
module.exports = { usageSnapshot, AccountUsage };

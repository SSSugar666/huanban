import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { AccountController } = require('../src/controller.cjs');
const { identity } = require('../src/vault.cjs');
function account(id) {
  const claims = {
    sub: 'user-' + id,
    email: id + '@example.invalid',
    exp: 9999999999,
    'https://api.openai.com/auth': {
      chatgpt_user_id: 'user-' + id,
      chatgpt_account_id: 'workspace-' + id,
      chatgpt_plan_type: 'plus',
    },
  };
  const auth = {
    tokens: {
      access_token:
        'e30.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.synthetic',
      refresh_token: 'test-only',
      account_id: 'workspace-' + id,
    },
  };
  return { id, auth, profile: identity(auth) };
}
function fixture() {
  const a = account('a'),
    b = account('b');
  let stored = { version: 1, activeId: 'a', uncertain: false, accounts: [a, b] };
  let current = a.auth.tokens.access_token,
    loaded = ['thread-a'],
    status = 'idle';
  const calls = [];
  const requests = [];
  const vault = {
    read: async () => structuredClone(stored),
    save: async (v) => {
      stored = structuredClone(v);
    },
    locked: async (cb) => cb(),
    freshEntry: async (v, id) => {
      const e = v.accounts.find((a) => a.id === id);
      if (!e) throw Error('ACCOUNT_NOT_FOUND');
      return e;
    },
  };
  const rpc = async (method, p) => {
    calls.push(method);
    requests.push({ method, params: p });
    switch (method) {
      case 'thread/loaded/list':
        return { data: [...loaded] };
      case 'thread/read':
        return { thread: { status: { type: status }, ...(p.includeTurns ? { turns: [{ id: 'turn-a', status: status === 'active' ? 'inProgress' : 'completed', items: [] }] } : {}) } };
      case 'turn/interrupt':
        status = 'idle';
        return {};
      case 'thread/unsubscribe':
        loaded = loaded.filter((id) => id !== p.threadId);
        return { status: 'unsubscribed' };
      case 'account/login/start':
        current = p.accessToken;
        return { type: 'chatgptAuthTokens' };
      case 'getAuthStatus':
        return { authToken: current };
      default:
        throw Error('Unexpected method');
    }
  };
  return {
    controller: new AccountController({ vault, rpc }),
    calls,
    requests,
    vault,
    rpc,
    get state() {
      return stored;
    },
    get status() { return status; },
    setStatus: (v) => (status = v),
    setCurrent: (v) => (current = v),
  };
}
test('switch clears idle sessions before login and commits only verified identity', async () => {
  const f = fixture();
  const r = await f.controller.switch('b');
  assert.equal(r.confirmed, true);
  assert.equal(f.state.activeId, 'b');
  assert.equal(f.state.uncertain, false);
  assert.ok(f.calls.indexOf('thread/unsubscribe') < f.calls.indexOf('account/login/start'));
  assert.ok(!f.calls.some((m) => m === 'account/logout' || m === 'turn/start'));
});

test('startup restore of an already matching native identity does not reload login or subscriptions',async()=>{
  const f=fixture();
  assert.equal((await f.controller.switch('a',{restore:true})).confirmed,true);
  assert.deepEqual(f.calls,['getAuthStatus']);
  assert.equal(f.state.activeId,'a');assert.equal(f.state.uncertain,false);
});

test('startup restore still authenticates a different selected identity and stops on an unknown read error',async()=>{
  const f=fixture();
  assert.equal((await f.controller.switch('b',{restore:true})).confirmed,true);
  assert.equal(f.calls.filter(m=>m==='account/login/start').length,1);
  const unknown=fixture();unknown.controller.rpc=async()=>{throw Error('offline')};
  await assert.rejects(unknown.controller.switch('a',{restore:true}),/offline/);
  assert.ok(!unknown.calls.includes('account/login/start'));
});
test('manual switch interrupts active work before unloading and changing account', async () => {
  const f = fixture();f.setStatus('active');
  assert.equal((await f.controller.switch('b')).confirmed, true);
  assert.deepEqual(f.requests.find(r => r.method === 'turn/interrupt').params, { threadId: 'thread-a', turnId: 'turn-a' });
  assert.ok(f.calls.indexOf('turn/interrupt') < f.calls.indexOf('thread/unsubscribe'));
  assert.ok(f.calls.indexOf('thread/unsubscribe') < f.calls.indexOf('account/login/start'));
  assert.equal(f.state.activeId, 'b');
});

test('a stale active or error flag without a running turn does not trap manual selection', async () => {
  for (const status of ['active', 'systemError', 'new-status']) {
    const f = fixture();f.setStatus(status);
    f.controller.runningTurns = () => [];
    assert.equal((await f.controller.switch('b')).confirmed, true);
    assert.ok(!f.calls.includes('turn/interrupt'));
  }
});

test('live turn notifications avoid loading conversation history while interrupting', async () => {
  const f=fixture();f.setStatus('active');
  f.controller.runningTurns=()=>f.status==='active'?['turn-a']:[];
  assert.equal((await f.controller.switch('b')).confirmed,true);
  assert.ok(f.requests.filter(r=>r.method==='thread/read').every(r=>r.params.includeTurns===false));
});

test('automatic restore never interrupts running tasks', async () => {
  for (const status of ['active', 'systemError', 'new-status']) {
    const f = fixture();
    f.setStatus(status);
    await assert.rejects(f.controller.switch('b', {restore:true}), /TASK_RUNNING/);
    assert.equal(f.state.activeId, 'a');
    assert.ok(!f.calls.includes('turn/interrupt'));
    assert.ok(!f.calls.includes('account/login/start'));
  }
});

test('failed interruption does not change identity or mark the outcome uncertain', async () => {
  const f=fixture();f.setStatus('active');
  f.controller.rpc=async(m,p)=>{if(m==='turn/interrupt')throw Error('offline');return f.rpc(m,p)};
  await assert.rejects(f.controller.switch('b'),/TURN_INTERRUPT_FAILED/);
  assert.equal(f.state.activeId,'a');assert.equal(f.state.uncertain,false);
  assert.ok(!f.calls.includes('account/login/start'));
});

test('an interrupted task whose acknowledgement is lost can still finish switching', async () => {
  const f=fixture();f.setStatus('active');
  f.controller.rpc=async(m,p)=>{const result=await f.rpc(m,p);if(m==='turn/interrupt')throw Error('lost reply');return result};
  assert.equal((await f.controller.switch('b')).confirmed,true);
  assert.equal(f.calls.filter(m=>m==='turn/interrupt').length,1);
});

test('interruption acknowledgement is bounded rather than waiting for task completion forever', async () => {
  const f=fixture();f.setStatus('active');let pauses=0;
  f.controller.pause=async()=>{pauses++};
  f.controller.rpc=async(m,p)=>m==='turn/interrupt'?{}:f.rpc(m,p);
  await assert.rejects(f.controller.switch('b'),/TURN_INTERRUPT_PENDING/);
  assert.equal(pauses,20);assert.ok(!f.calls.includes('account/login/start'));
});
test('unchanged public snapshots do not decrypt credentials on each menu opening',async()=>{
  const f=fixture();let revision='1',reads=0;const read=f.vault.read;
  f.vault.read=async()=>{reads++;return read()};f.vault.publicVersion=()=>revision;
  const first=await f.controller.list();first.accounts[0].name='mutated presentation';
  const again=await f.controller.list();assert.equal(reads,1);assert.notEqual(again.accounts[0].name,'mutated presentation');
  f.controller.busy=true;assert.equal((await f.controller.list()).working,true);
  revision='2';await f.controller.list();assert.equal(reads,2);
  assert.ok(!JSON.stringify(again).includes('access_token'));
});

test('asynchronous idle unload is awaited before dispatching account login', async () => {
  const f=fixture();let pending=0,waits=0;
  f.controller.pause=async()=>{waits++;};
  f.controller.rpc=async(m,p)=>{if(m==='thread/unsubscribe'){pending=2;return {status:'unsubscribed'};}if(m==='thread/loaded/list'&&pending>0){pending--;return {data:['thread-a']};}if(m==='thread/loaded/list'&&waits)return {data:[]};return f.rpc(m,p);};
  assert.equal((await f.controller.switch('b')).confirmed,true);
  assert.equal(waits,2);assert.equal(f.state.activeId,'b');
});

test('a permanently retained idle session still blocks account login after bounded waiting', async () => {
  const f=fixture();let waits=0;f.controller.pause=async()=>{waits++;};
  f.controller.rpc=async(m,p)=>m==='thread/unsubscribe'?{status:'unsubscribed'}:f.rpc(m,p);
  await assert.rejects(f.controller.switch('b'),/THREADS_STILL_LOADED/);
  assert.equal(waits,15);assert.ok(!f.calls.includes('account/login/start'));assert.equal(f.state.activeId,'a');
});
test('lost login reply is reconciled without replaying login', async () => {
  const f = fixture();
  f.controller.rpc = async (m, p) => {
    const result = await f.rpc(m, p);
    if (m === 'account/login/start') throw Error('timeout');
    return result;
  };
  assert.equal((await f.controller.switch('b')).confirmed, true);
  assert.equal(f.calls.filter((m) => m === 'account/login/start').length, 1);
});
test('unknown login outcome blocks further mutations instead of guessing rollback', async () => {
  const f = fixture();
  f.controller.rpc = async (m, p) => {
    if (m === 'getAuthStatus') throw Error('offline');
    return f.rpc(m, p);
  };
  await assert.rejects(f.controller.switch('b'), /SWITCH_UNCONFIRMED/);
  assert.equal(f.state.uncertain, true);
  await assert.rejects(f.controller.switch('a'), /SWITCH_UNCONFIRMED/);
  assert.equal(f.calls.filter((m) => m === 'account/login/start').length, 1);
});
test('identity mismatch cannot be committed', async () => {
  const f = fixture();
  f.controller.rpc = async (m, p) => {
    if (m === 'getAuthStatus') return { authToken: account('stranger').auth.tokens.access_token };
    return f.rpc(m, p);
  };
  await assert.rejects(f.controller.switch('b'), /SWITCH_UNCONFIRMED/);
  assert.equal(f.state.activeId, 'a');
});
test('concurrent switch request is refused while first operation is pending', async () => {
  const f = fixture();
  let release;
  f.vault.freshEntry = () => new Promise((r) => (release = () => r(account('b'))));
  const first = f.controller.switch('b');
  await new Promise((r) => setImmediate(r));
  await assert.rejects(f.controller.switch('a'), /SWITCH_BUSY/);
  release();
  await first;
});

test('disablement during credential refresh prevents login from being dispatched', async () => {
  const f = fixture();
  let enabled = true;
  const fresh = f.vault.freshEntry;
  f.vault.freshEntry = async (...args) => {
    const entry = await fresh(...args);
    enabled = false;
    return entry;
  };
  f.controller.authorize = async () => {
    if (!enabled) throw Error('PLUGIN_DISABLED');
  };
  await assert.rejects(f.controller.switch('b'), /PLUGIN_DISABLED/);
  assert.equal(f.state.activeId, 'a');
  assert.equal(f.state.uncertain, false);
  assert.ok(!f.calls.includes('account/login/start'));
  assert.ok(!f.calls.includes('thread/unsubscribe'));
});

test('disablement after preparing the transaction does not dispatch or leave uncertainty', async () => {
  const f = fixture();
  let enabled = true;
  const save = f.vault.save;
  f.vault.save = async (value) => {
    await save(value);
    if (value.uncertain) enabled = false;
  };
  f.controller.authorize = async () => {
    if (!enabled) throw Error('PLUGIN_DISABLED');
  };
  await assert.rejects(f.controller.switch('b'), /PLUGIN_DISABLED/);
  assert.equal(f.state.activeId, 'a');
  assert.equal(f.state.uncertain, false);
  assert.ok(!f.calls.includes('account/login/start'));
});
test('reconcile resolves uncertainty from the actual engine identity', async () => {
  const f = fixture();
  const value = await f.vault.read();
  value.uncertain = true;
  await f.vault.save(value);
  f.setCurrent(account('b').auth.tokens.access_token);
  const r = await f.controller.reconcile();
  assert.equal(r.id, 'b');
  assert.equal(f.state.uncertain, false);
  assert.ok(!f.calls.includes('account/login/start'));
});
test('public listing never includes auth tokens', async () => {
  const f = fixture();
  const result = JSON.stringify(await f.controller.list());
  assert.ok(!result.includes('access_token'));
  assert.ok(!result.includes('refresh_token'));
  assert.ok(!result.includes('synthetic'));
  assert.ok(!result.includes('workspace-'));
  assert.ok(!result.includes('userId'));
});

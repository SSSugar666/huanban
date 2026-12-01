import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
const { RuntimeRelay, lines } = createRequire(import.meta.url)('../src/runtime-relay.cjs');
const tick = () => new Promise((resolve) => setImmediate(resolve));
function fixture(options = {}) {
  const input = new PassThrough(),
    output = new PassThrough();
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
  });
  const received = [],
    visible = [];
  output.on('data', (chunk) => visible.push(chunk));
  lines(child.stdin, (_raw, message) => {
    received.push(message);
    if (message?.method === 'initialize')
      child.stdout.write(JSON.stringify({ id: message.id, result: { ready: true } }) + '\n');
    else if (message?.method && message.id != null)
      child.stdout.write(
        JSON.stringify({ id: message.id, result: { accepted: message.method } }) + '\n',
      );
  });
  const relay = new RuntimeRelay({
    child,
    input,
    output,
    refresh: async () => ({ accessToken: 'synthetic-private' }),
    ...options,
  });
  relay.on('fault', () => {});
  return {
    relay,
    input,
    output,
    child,
    received,
    visible: () => Buffer.concat(visible).toString(),
    close: () => child.emit('close'),
  };
}

test('live turn tracking handles completion, new-start races and closed threads',async()=>{
  const f=fixture();
  const notice=(method,id)=>f.child.stdout.write(JSON.stringify({method,params:{threadId:'thread-a',turn:{id}}})+'\n');
  try{
    notice('turn/started','old');assert.deepEqual([...f.relay.turns.get('thread-a')],['old']);
    f.input.write('{"id":2,"method":"turn/start","params":{"threadId":"thread-a"}}\n');await tick();
    assert.equal(f.relay.turns.has('thread-a'),false);
    notice('turn/started','new');notice('turn/completed','old');
    assert.deepEqual([...f.relay.turns.get('thread-a')],['new']);
    notice('turn/completed','new');assert.equal(f.relay.turns.get('thread-a').size,0);
    notice('thread/closed','new');assert.equal(f.relay.turns.has('thread-a'),false);
  }finally{f.close();}
});
test('ordinary fragmented JSONL is preserved; correlated private replies stay private', async () => {
  const f = fixture();
  try {
    f.input.write('{"id":1,"method":"initi');
    f.input.write('alize","params":{}}\r\n');
    await tick();
    assert.equal(f.relay.ready, true);
    assert.deepEqual(await f.relay.request('account/read', {}), { accepted: 'account/read' });
    assert.ok(f.visible().includes('"id":1'));
    assert.ok(!f.visible().includes(f.relay.prefix));
    assert.ok(!f.visible().includes('account/read'));
    const raw = '{"method":"ordinary/notice","params":{"text":"你好"}}\r\n';
    f.child.stdout.write(raw);
    assert.ok(f.visible().endsWith(raw));
  } finally {
    f.close();
  }
});
test('owned refresh is answered without forwarding a credential payload to the GUI', async () => {
  const f = fixture();
  try {
    f.input.write('{"id":1,"method":"initialize","params":{}}\n');
    await tick();
    await f.relay.request('account/login/start', { type: 'chatgptAuthTokens' });
    f.child.stdout.write('{"id":90,"method":"account/chatgptAuthTokens/refresh","params":{}}\n');
    await tick();
    assert.equal(f.received.find((m) => m.id === 90)?.result?.accessToken, 'synthetic-private');
    assert.ok(!f.visible().includes('synthetic-private'));
    assert.ok(!f.visible().includes('chatgptAuthTokens/refresh'));
  } finally {
    f.close();
  }
});
test('switch admission holds new turns while private verification still uses the same backend', async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const f = fixture({ admit: () => gate });
  try {
    f.input.write('{"id":1,"method":"initialize","params":{}}\n');
    await tick();
    f.input.write('{"id":2,"method":"turn/start","params":{}}\n');
    await tick();
    assert.ok(!f.received.some((m) => m.method === 'turn/start'));
    assert.deepEqual(await f.relay.request('account/read', {}), { accepted: 'account/read' });
    release();
    await tick();
    assert.equal(f.received.filter((m) => m.method === 'turn/start').length, 1);
  } finally {
    release();
    f.close();
  }
});
test('ordinary native sign-out relinquishes refresh ownership', async () => {
  const f = fixture();
  try {
    f.input.write('{"id":1,"method":"initialize","params":{}}\n');
    await tick();
    await f.relay.request('account/login/start', { type: 'chatgptAuthTokens' });
    f.child.stdout.write('{"method":"account/updated","params":{"authMode":null}}\n');
    f.child.stdout.write('{"id":91,"method":"account/chatgptAuthTokens/refresh","params":{}}\n');
    assert.equal(f.relay.owned, false);
    assert.ok(f.visible().includes('"id":91'));
  } finally {
    f.close();
  }
});

test('a plan-only notification does not release auth ownership or claim a principal change', async () => {
  const f = fixture();
  try {
    f.input.write('{"id":1,"method":"initialize","params":{}}\n');
    await tick();
    await f.relay.request('account/login/start', { type: 'chatgptAuthTokens' });
    let changes = 0;
    f.relay.on('native-account-change', () => changes++);
    f.child.stdout.write('{"method":"account/updated","params":{"planType":"plus"}}\n');
    assert.equal(f.relay.owned, true);
    assert.equal(changes, 0);
  } finally {
    f.close();
  }
});

test('engine exit invalidates readiness and pending requests even if stdio remains open',async()=>{
  const f=fixture();
  try{
    f.input.write('{"id":1,"method":"initialize","params":{}}\n');await tick();
    let closed=0;f.relay.on('closed',()=>closed++);
    // Leave stdio open, reproducing an exited engine whose console descendant
    // kept its inherited handles. No actual child process needs terminating.
    f.child.stdin.removeAllListeners('data');
    const pending=f.relay.request('account/rateLimits/read',{},30000);
    f.child.emit('exit',1);
    await assert.rejects(pending,/RPC_CLOSED/);
    assert.equal(f.relay.ready,false);assert.equal(f.relay.closed,true);
    await assert.rejects(f.relay.request('account/read',{}),/NO_CONNECTION/);
    f.child.emit('close',1);assert.equal(closed,1);
  }finally{f.close();}
});

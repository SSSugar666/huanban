import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const { bridgeScript } = createRequire(import.meta.url)('../src/runtime-ui.cjs');
function fixture() {
  const sent = [];
  const context = vm.createContext({
    location: { protocol: 'app:', host: '-' },
    crypto,
    setTimeout: (f, n) => {
      const timer = setTimeout(f, n);
      timer.unref();
      return timer;
    },
    clearTimeout,
  });
  context.window = context;
  context.top = context;
  context.binding1 = (raw) => sent.push({ binding: 1, ...JSON.parse(raw) });
  context.binding2 = (raw) => sent.push({ binding: 2, ...JSON.parse(raw) });
  return {
    context,
    sent,
    run: (name, receiver, snapshot) => vm.runInContext(bridgeScript(name, receiver, snapshot), context),
  };
}
test('reconnection preserves the menu API reference and resolves old pending work without replay', async () => {
  const f = fixture();
  f.run('binding1', 'receiver1');
  const api = f.context.localAccountMenu;
  const old = api.request('switch', '11111111-1111-1111-1111-111111111111');
  const notifications = [];
  api.onChanged((value) => notifications.push(value));
  f.run('binding2', 'receiver2');
  assert.equal(f.context.localAccountMenu, api);
  assert.equal((await old).ok, false);
  assert.equal(f.sent.filter((x) => x.action === 'switch').length, 1);
  const next = api.request('list');
  const request = f.sent.at(-1);
  assert.equal(request.binding, 2);
  f.context.receiver2({
    type: 'response',
    requestId: request.requestId,
    result: { ok: true, data: { enabled: true } },
  });
  assert.equal((await next).data.enabled, true);
  f.context.receiver2({ type: 'changed', state: { enabled: false } });
  assert.equal(notifications.at(-1).enabled, false);
});

test('initial public snapshot is available before menu mount and tracks pushed changes', () => {
  const f = fixture();
  f.run('binding1', 'receiver1', {enabled:true,accounts:[{id:'example-public-id',name:'Example'}]});
  const api=f.context.localAccountMenu;
  assert.equal(api.getSnapshot().accounts.length,1);
  assert.equal(f.sent.length,0);
  f.context.receiver1({type:'changed',state:{enabled:false}});
  assert.equal(api.getSnapshot().enabled,false);
  assert.equal(api.getSnapshot().accounts,undefined);
});
test('bridge installation ignores subframes and remote documents', () => {
  for (const remote of [true, false]) {
    const f = fixture();
    if (remote) f.context.location = { protocol: 'https:', host: 'example.com' };
    else f.context.top = {};
    f.run('binding1', 'receiver1');
    assert.equal(f.context.localAccountMenu, undefined);
  }
});

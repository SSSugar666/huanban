import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { usageSnapshot, AccountUsage } = createRequire(import.meta.url)('../src/usage.cjs');
const snapshot = (id, used) => ({accountId:id,rateLimitsByLimitId:{codex:{primary:{windowDurationMins:300,usedPercent:used,resetsAt:2000000000},secondary:{windowDurationMins:10080,usedPercent:used+5,resetsAt:2000600000}}}});
test('quota windows are attributed by duration and displayed as remaining, never fabricated', () => {
  const r=usageSnapshot(snapshot('a',20),'a');assert.equal(r.fiveHour.remainingPercent,80);assert.equal(r.weekly.remainingPercent,75);
  assert.throws(()=>usageSnapshot(snapshot('b',20),'a'),/IDENTITY_MISMATCH/);
  assert.equal(usageSnapshot({}).fiveHour,null);
  assert.equal(usageSnapshot({rateLimits:{primary:{usedPercent:0}}}).fiveHour,null);
  assert.equal(usageSnapshot({rateLimits:{primary:{windowDurationMins:300,usedPercent:-1}}}).fiveHour,null);
});

test('a weekly-only account does not invent a five-hour quota',()=>{
  const result=usageSnapshot({rateLimits:{primary:{windowDurationMins:10080,usedPercent:32,resetsAt:2000000000},secondary:null}});
  assert.equal(result.status,'ready');assert.equal(result.fiveHour,null);assert.equal(result.weekly.remainingPercent,68);
});
function fixture() {
  const mainCalls=[],helperCalls=[];let closed=0;
  const profiles={a:{userId:'user-a',accountId:'workspace-a',name:'A',email:'a@example.invalid',plan:'plus'},b:{userId:'user-b',accountId:'workspace-b',name:'B',email:'b@example.invalid',plan:'plus'}};
  const accounts=Object.entries(profiles).map(([id,profile])=>({id,profile,auth:{tokens:{access_token:id}}}));
  const vault={read:async()=>({accounts}),identity:auth=>profiles[auth.tokens.access_token],locked:cb=>cb(),freshEntry:async(value,id)=>value.accounts.find(a=>a.id===id),external:auth=>({type:'chatgptAuthTokens',accessToken:auth.tokens.access_token}),temp:cb=>cb('synthetic-home')};
  const relay={request:async(method)=>{mainCalls.push(method);if(method==='getAuthStatus')return{authToken:'a'};if(method==='account/rateLimits/read')return snapshot('workspace-a',10);throw Error('Unexpected current-account mutation')}};
  const usage=new AccountUsage({relay,vault,authorize:async()=>{},createRpc:()=>({initialize:async()=>{},request:async(method,p)=>{helperCalls.push(method);if(method==='account/login/start'){assert.equal(p.accessToken,'b');return{type:'chatgptAuthTokens'}}if(method==='getAuthStatus')return{authToken:'b'};if(method==='account/rateLimits/read')return snapshot('workspace-b',80);throw Error('Unexpected helper call')},close:async()=>{closed++}})});
  return {usage,accounts,mainCalls,helperCalls,get closed(){return closed}};
}
test('each account gets its own quota and inactive reads never switch the original backend', async () => {
  const f=fixture();f.usage.refresh();await f.usage.pending;
  const rows=f.usage.rows(f.accounts.map(a=>({id:a.id,name:a.profile.name,email:a.profile.email})));
  assert.equal(rows.length,2);assert.equal(rows[0].id,'a');assert.equal(rows[0].current,true);
  assert.equal(rows[0].usage.fiveHour.remainingPercent,90);assert.equal(rows[1].usage.fiveHour.remainingPercent,20);
  assert.ok(!f.mainCalls.includes('account/login/start'));assert.equal(f.helperCalls.filter(x=>x==='account/login/start').length,1);assert.equal(f.closed,1);
  const count=f.helperCalls.length;f.usage.refresh();assert.equal(f.helperCalls.length,count);
  assert.ok(!JSON.stringify(rows).includes('access_token'));await f.usage.close();
});

test('a failed quota read can retry after fifteen seconds instead of waiting a full cache interval',async()=>{
  const f=fixture(),original=f.usage.relay.request;
  f.usage.relay.request=async(method,...args)=>{if(method==='account/rateLimits/read')throw Error('temporary network failure');return original(method,...args)};
  f.usage.refresh();await f.usage.pending;
  assert.equal(f.usage.cache.get('@native').status,'unavailable');
  assert.ok(f.usage.nextAt-Date.now()<=15000);
  f.usage.relay.request=original;f.usage.nextAt=0;f.usage.refresh();await f.usage.pending;
  assert.equal(f.usage.cache.get('@native').status,'ready');assert.equal(f.usage.cache.get('@native').fiveHour.remainingPercent,90);await f.usage.close();
});
test('invalidation clears the previous account display instead of retaining its quota', async () => {
  const f=fixture();f.usage.refresh();await f.usage.pending;f.usage.invalidate();
  const rows=f.usage.rows([]);assert.equal(rows[0].id,'@native');assert.equal(rows[0].usage.status,'loading');await f.usage.close();
});
test('selecting a saved identity immediately retains its own cached quota', async()=>{
  const f=fixture();f.usage.refresh();await f.usage.pending;
  f.usage.select({id:'b',name:'B',email:'b@example.invalid',plan:'plus'});
  const rows=f.usage.rows(f.accounts.map(a=>({id:a.id,name:a.profile.name,email:a.profile.email})));
  assert.deepEqual(rows.map(row=>row.id),['a','b']);
  assert.equal(rows[1].current,true);assert.equal(rows[1].usage.fiveHour.remainingPercent,20);
  assert.equal(rows[0].usage.fiveHour.remainingPercent,90);
  await f.usage.close();
});
test('while metadata loads, a known selected saved identity appears only once',()=>{
  const f=fixture();const rows=f.usage.rows([{id:'a',name:'A'},{id:'b',name:'B'}],'b');
  assert.equal(rows.length,2);assert.equal(rows[1].id,'b');assert.equal(rows[1].current,true);assert.equal(rows.filter(a=>a.current).length,1);
});
test('email-only native fallback reuses its unique saved row without a third account',async()=>{
  const f=fixture();
  f.usage.current={id:'@native',name:'native display',email:' A@EXAMPLE.INVALID ',plan:'plus'};
  const rows=f.usage.rows([{id:'a',name:'A',email:'a@example.invalid',source:'native'},{id:'b',name:'B',email:'b@example.invalid'}]);
  assert.equal(rows.length,2);assert.equal(rows[0].id,'a');assert.equal(rows[0].current,true);
  assert.equal(rows.filter(row=>row.current).length,1);assert.ok(!rows.some(row=>row.id==='@native'));await f.usage.close();
});
test('ambiguous email workspaces remain separate and do not create a synthetic duplicate',async()=>{
  const f=fixture();f.usage.current={id:'@native',name:'A',email:'a@example.invalid'};
  const saved=[{id:'workspace-a',email:'a@example.invalid'},{id:'workspace-b',email:'a@example.invalid'}];
  assert.equal(f.usage.rows(saved).length,2);assert.equal(f.usage.rows(saved).filter(row=>row.current).length,0);
  assert.equal(f.usage.rows(saved,'workspace-b')[1].current,true);
  f.usage.current.unmatchedPrincipal=true;assert.equal(f.usage.rows(saved).length,3);
  await f.usage.close();
});
test('account/read fallback matches the stored native reference when token metadata is unavailable',async()=>{
  const f=fixture();const original=f.usage.relay.request;
  f.usage.relay.request=async(method,...args)=>{if(method==='getAuthStatus')throw Error('Token metadata unavailable');if(method==='account/read')return{account:{type:'chatgpt',email:'a@example.invalid',planType:'plus'}};return original(method,...args)};
  f.usage.refresh();await f.usage.pending;
  assert.equal(f.usage.current.id,'a');const rows=f.usage.rows(f.accounts.map(a=>({id:a.id,name:a.profile.name,email:a.profile.email})));
  assert.equal(rows.length,2);assert.equal(rows[0].id,'a');assert.equal(rows[0].usage.fiveHour.remainingPercent,90);await f.usage.close();
});

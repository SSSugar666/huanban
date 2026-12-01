import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
const { loginUrl, openLogin } = createRequire(import.meta.url)('../src/login-browser.cjs');
const official = 'https://auth.openai.com/oauth/authorize?state=synthetic&code_challenge=synthetic';
test('browser opener accepts only the official HTTPS authorization endpoint', () => {
  assert.equal(loginUrl(official), official);
  for (const url of ['http://auth.openai.com/oauth/authorize','https://auth.openai.com.evil.invalid/oauth/authorize','https://user@auth.openai.com/oauth/authorize','https://auth.openai.com:444/oauth/authorize','https://auth.openai.com/oauth/authorize#token','file:///C:/x','https://auth.openai.com/other']) assert.throws(() => loginUrl(url), /LOGIN_FAILED/);
});
function fixture() {
  const child = new EventEmitter();child.stdin = new EventEmitter();
  const recorded = {};child.stdin.end = value => recorded.input = value;
  child.kill = () => recorded.killed = true;
  return { child, recorded, spawnProcess: (exe,args,options) => { Object.assign(recorded,{exe,args,options});return child; } };
}
test('opening waits for shell result and keeps OAuth query out of command text', async () => {
  const f=fixture();let done=false;
  const opening=openLogin(official,{platform:'win32',spawnProcess:f.spawnProcess}).then(()=>done=true);
  f.child.emit('spawn');await Promise.resolve();assert.equal(done,false);
  assert.equal(f.recorded.input,official);assert.ok(!f.recorded.args.join(' ').includes('synthetic'));
  const script=Buffer.from(f.recorded.args.at(-1),'base64').toString('utf16le');
  assert.ok(script.includes('UseShellExecute=$true'));assert.ok(script.includes('[Console]::In.ReadToEnd()'));
  f.child.emit('close',0);await opening;assert.equal(done,true);
});
test('a spawned helper with a failed Windows shell dispatch is reported as failure', async () => {
  const f=fixture();const opening=openLogin(official,{platform:'win32',spawnProcess:f.spawnProcess});
  f.child.emit('spawn');f.child.emit('close',1);
  await assert.rejects(opening,/BROWSER_OPEN_FAILED/);
});
test('a stalled shell helper times out and only terminates its own helper', async () => {
  const f=fixture();await assert.rejects(openLogin(official,{platform:'win32',spawnProcess:f.spawnProcess,timeout:10}),/BROWSER_OPEN_FAILED/);
  assert.equal(f.recorded.killed,true);
});

test('macOS opens the validated authorization URL without a shell',async()=>{
 const f=fixture();const opening=openLogin(official,{platform:'darwin',spawnProcess:f.spawnProcess});
 assert.equal(f.recorded.exe,'/usr/bin/open');assert.deepEqual(f.recorded.args,[official]);
 assert.equal(f.recorded.options.shell,undefined);f.child.emit('close',0);await opening;
 const failed=fixture();const rejected=openLogin(official,{platform:'darwin',spawnProcess:failed.spawnProcess});
 failed.child.emit('close',1);await assert.rejects(rejected,/BROWSER_OPEN_FAILED/);
});

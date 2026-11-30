import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import path from 'node:path';
import net from 'node:net';
import {spawnSync} from 'node:child_process';
import {PassThrough} from 'node:stream';
const require = createRequire(import.meta.url);
const { CdpConnection, verifyListener, publicFailure } = require('../src/runtime-ui.cjs');
const { RuntimeService } = require('../src/runtime-service.cjs');
const {NativeRpc}=require('../src/rpc.cjs');

test('native preparation reads the exact original and refuses ACL changes outside private component folders',
 {skip:process.platform!=='win32'||!process.env.CAM_NATIVE_TEST_ENGINE},async()=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'cam-host-helper-'));
  const helper=path.join(temp,'RuntimeHost.exe');
  const sessions=path.join(process.env.LOCALAPPDATA,'CodexAccountMenu','RuntimeSessions');
  const owned=path.join(sessions,'session-host-test-测试-'+crypto.randomUUID()),accounts=path.join(owned,'accounts');
  const appExe=path.join(path.dirname(path.dirname(process.env.CAM_NATIVE_TEST_ENGINE)),'ChatGPT.exe');
  try{
    const compiler=path.join(process.env.WINDIR,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
    const built=spawnSync(compiler,['/nologo','/target:exe','/platform:x64','/reference:System.Management.dll','/reference:System.Web.Extensions.dll','/out:'+helper,path.resolve('install/RuntimeHost.cs')],{windowsHide:true,encoding:'utf8',timeout:30000});
    assert.equal(built.status,0,built.stdout);
    const call=(action,input)=>spawnSync(helper,[action],{windowsHide:true,encoding:'utf8',timeout:8000,input:JSON.stringify(input)});
    const inventory=call('inventory',{appExe});assert.equal(inventory.status,0);
    const value=JSON.parse(inventory.stdout);assert.ok(Array.isArray(value.roots));assert.equal(typeof value.present,'boolean');
    let observed;
    if(value.roots.length){
      const info=call('inspect-process',{pid:value.roots[0].pid,appExe});assert.equal(info.status,0);
      const row=JSON.parse(info.stdout);if(row){observed={pid:value.roots[0].pid,created:row.created};assert.equal(row.path,appExe);assert.match(row.ticks,/^[1-9]\d{16,18}$/);assert.equal(row.session,row.currentSession);assert.ok(Number.isFinite(row.started));}
    }
    const gone=call('inspect-process',{pid:2147483647,appExe});assert.equal(gone.status,0);assert.equal(JSON.parse(gone.stdout),null);
    assert.notEqual(call('inspect-process',{pid:-1,appExe}).status,0);
    assert.notEqual(call('inventory',{appExe:'C:\\unrelated\\ChatGPT.exe'}).status,0);
    assert.notEqual(call('grant-private',{path:temp}).status,0);
    assert.notEqual(call('arbitrary-command',{}).status,0);
    const family=call('family',{appExe});assert.equal(family.status,0);assert.ok(Array.isArray(JSON.parse(family.stdout)));
    const goneFamily=call('wait-family',{processes:[{pid:2147483647,created:'2000-01-01T00:00:00Z'}],timeoutMs:1000});
    assert.equal(goneFamily.status,0);assert.equal(JSON.parse(goneFamily.stdout).quiet,true);
    if(observed){
      const live=call('wait-family',{processes:[observed],timeoutMs:100});assert.equal(live.status,0);assert.equal(JSON.parse(live.stdout).quiet,false);
      const reused=call('wait-family',{processes:[{...observed,created:'2000-01-01T00:00:00Z'}],timeoutMs:1000});assert.equal(reused.status,0);assert.equal(JSON.parse(reused.stdout).quiet,true);
    }
    fs.mkdirSync(accounts,{recursive:true});
    assert.equal(call('grant-private',{path:accounts}).status,0);
    const reuse=call('grant-private',{path:accounts});assert.equal(reuse.status,0);assert.equal(JSON.parse(reuse.stdout).reused,true);
    fs.writeFileSync(path.join(accounts,'test-only'),'private writable');
    assert.equal(fs.readFileSync(path.join(accounts,'test-only'),'utf8'),'private writable');
  }finally{
    assert.equal(path.dirname(owned),sessions);assert.ok(path.basename(owned).startsWith('session-host-test-'));
    if(fs.existsSync(owned))fs.rmSync(owned,{recursive:true,force:true});
    assert.equal(path.dirname(temp),path.resolve(os.tmpdir()));assert.ok(path.basename(temp).startsWith('cam-host-helper-'));
    fs.rmSync(temp,{recursive:true,force:true});
  }
 });

test('closing an exited private RPC client releases output pipes still held by descendants',async()=>{
  const rpc=Object.create(NativeRpc.prototype);
  rpc.pending=new Map();rpc.lines={close(){}};
  rpc.child={exitCode:0,stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough(),kill(){throw Error('Exited helper must not be killed again')}};
  await rpc.close();
  assert.equal(rpc.closed,true);
  for(const stream of [rpc.child.stdin,rpc.child.stdout,rpc.child.stderr])assert.equal(stream.destroyed,true);
});

test('compiled listener verification accepts its exact loopback owner and rejects wrong path, PID and birth',
  {skip:process.platform!=='win32'},async()=>{
    const home=fs.mkdtempSync(path.join(os.tmpdir(),'cam-listener-helper-'));
    const helper=path.join(home,'ListenerIdentity.exe');
    const server=net.createServer(socket=>socket.destroy());
    try{
      const compiler=path.join(process.env.WINDIR,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
      const built=spawnSync(compiler,['/nologo','/target:exe','/platform:x64','/reference:System.Web.Extensions.dll','/out:'+helper,path.resolve('install/ListenerIdentity.cs')],{windowsHide:true,encoding:'utf8',timeout:30000});
      assert.equal(built.status,0,built.stdout);
      await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
      const source=`(Get-CimInstance Win32_Process -Filter 'ProcessId=${process.pid}').CreationDate.ToUniversalTime().ToString('o')`;
      const born=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(source,'utf16le').toString('base64')],{windowsHide:true,encoding:'utf8',timeout:15000});
      assert.equal(born.status,0);
      const request={port:server.address().port,pid:process.pid,appExe:process.execPath,created:born.stdout.trim()};
      const verify=changes=>spawnSync(helper,[],{windowsHide:true,encoding:'utf8',timeout:5000,input:JSON.stringify({...request,...changes})}).status;
      assert.equal(verify({}),0);
      assert.notEqual(verify({pid:2147483647}),0);
      assert.notEqual(verify({appExe:path.join(home,'wrong.exe')}),0);
      assert.notEqual(verify({created:'2000-01-01T00:00:00.0000000Z'}),0);
      assert.notEqual(verify({port:80}),0);
    }finally{
      await new Promise(resolve=>server.close(resolve));
      assert.equal(path.dirname(home),path.resolve(os.tmpdir()));assert.ok(path.basename(home).startsWith('cam-listener-helper-'));
      fs.rmSync(home,{recursive:true,force:true});
    }
});
test('runtime UI refuses remote or non-WebSocket debugger endpoints before connecting', () => {
  for (const url of [
    'ws://example.com/rpc',
    'ws://0.0.0.0:12345/rpc',
    'http://127.0.0.1:12345/rpc',
    'ws://user:password@127.0.0.1:12345/rpc',
    'ws://127.0.0.1:12345/rpc#fragment',
  ])
    assert.throws(() => new CdpConnection(url), /INVALID_DEBUG_ENDPOINT/);
});
test('listener verification rejects malformed process and port values without executing a helper', async () => {
  for (const [port, pid] of [
    [80, 1],
    [65536, 1],
    [12345, -1],
    ['12345', 1],
    [12345, '1'],
  ])
    await assert.rejects(verifyListener(port, pid, 'x'), /INVALID_GUI_IDENTITY/);
});
test('native errors cannot expose credential text through the menu response', () => {
  const result = publicFailure(Error('synthetic-token: sensitive material'));
  assert.equal(result.code, 'OPERATION_FAILED');
  assert.ok(!JSON.stringify(result).includes('sensitive'));
});
test('runtime actions validate an allowlist and account IDs before accessing the gate', async () => {
  const service = Object.create(RuntimeService.prototype);
  let calls = 0;
  service.gate = {
    requireEnabled: async () => {
      calls++;
    },
  };
  for (const [action, id] of [
    ['getAuthStatus'],
    ['../accounts.dpapi'],
    ['switch'],
    ['switch', '../x'],
    ['forget', 'not-a-uuid'],
  ])
    await assert.rejects(service.command(action, id), /INVALID_INPUT/);
  assert.equal(calls, 0);
});

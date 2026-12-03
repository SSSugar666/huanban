import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import {createRequire} from 'node:module';
const originalRequire=createRequire(new URL('../src/runtime-launch.cjs',import.meta.url));
const source=fs.readFileSync(new URL('../src/runtime-launch.cjs',import.meta.url),'utf8');

async function restoreAfterFailure(snapshots){
  const root=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'huanban-recovery-'));
  const stage=path.join(root,'CodexAccountMenu','RuntimeSessions','session-test');
  fs.mkdirSync(stage,{recursive:true});
  const file=path.join(stage,'runtime-plan.json'),created='2026-12-03T00:00:00Z',appExe='C:\\original\\ChatGPT.exe';
  fs.writeFileSync(file,JSON.stringify({guiPid:123,guiCreated:created,appExe,debugPort:12345}));
  fs.writeFileSync(path.join(stage,'..','active.json'),JSON.stringify({plan:file,guiCreated:created}));
  const inspectFake=async()=>{
    const result=snapshots.shift();
    if(result instanceof Error)throw result;
    return result==='same'?{path:appExe,created}:result==='reused'?{path:appExe,created:'different-birth'}:result;
  };
  const module={exports:{}};
  const context={module,exports:module.exports,__dirname:path.resolve('src'),process:{env:{LOCALAPPDATA:root}},Buffer,setTimeout,clearTimeout,inspectFake,
    require(name){return name==='./runtime-ui.cjs'?{verifyListener:async()=>{throw Error('LISTENER_GONE');},CdpConnection:class{}}:originalRequire(name);}};
  try{
    vm.runInNewContext(source+'\ninspectProcess=inspectFake;module.exports.existing=existing;',context);
    return await module.exports.existing({appExe},{allowOlder:true});
  }finally{fs.rmSync(root,{recursive:true,force:true});}
}

test('an old GUI exiting during listener validation does not block a new launch',async()=>{
  assert.equal(await restoreAfterFailure(['same',null]),false);
  assert.equal(await restoreAfterFailure([Error('PROCESS_EXIT_RACE'),null]),false);
  assert.equal(await restoreAfterFailure(['same','reused']),false);
});
test('a live GUI or unreadable identity remains protected from duplicate startup',async()=>{
  for(const snapshots of [['same','same'],['same',Error('ACCESS_DENIED')]]){
    await assert.rejects(restoreAfterFailure(snapshots),e=>e.message==='MANAGED_SESSION_UNCONFIRMED'&&e.preserveSession);
  }
});

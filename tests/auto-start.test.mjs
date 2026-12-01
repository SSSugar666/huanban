import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
const {eligible,managed,inspect}=createRequire(import.meta.url)('../src/auto-start.cjs');
const info={appExe:'C:\\Program Files\\WindowsApps\\OpenAI.Codex_1_x64__2p2nqsd0c76g0\\app\\ChatGPT.exe'};
const target={pid:1234,ticks:'639000000000000000'};
const now=1800000000000;
const original={path:info.appExe,ticks:target.ticks,started:now-1000,created:'test-birth',session:1,currentSession:1,commandLine:'"ChatGPT.exe"'};
test('automatic attachment targets only a recent original in the current session',()=>{
  assert.equal(eligible(original,info,target,now),true);
  for(const patch of [{path:'C:\\other\\ChatGPT.exe'},{ticks:'639000000000000001'},{session:2},{started:now-30001},{started:now+1},{started:null},{commandLine:'ChatGPT.exe --user-data-dir="private"'}])assert.equal(eligible({...original,...patch},info,target,now),false);
  assert.equal(eligible(null,info,target,now),false);
});
test('automatic arguments are rejected before invoking Windows helpers',async()=>{
  let calls=0;
  for(const invalid of [{pid:'1234',ticks:target.ticks},{pid:-1,ticks:target.ticks},{pid:1,ticks:'$(anything)'},{pid:1,ticks:'123'}])await assert.rejects(inspect(async()=>{calls++;},invalid),/INVALID_AUTO_TARGET/);
  assert.equal(calls,0);
});

test('packaged startup uses its finite process helper without paying for a PowerShell query',async()=>{
  let shellCalls=0,processCalls=0;
  assert.equal(await inspect(async()=>{shellCalls++;},target,async pid=>{processCalls++;assert.equal(pid,target.pid);return original}),original);
  assert.equal(shellCalls,0);assert.equal(processCalls,1);
  await assert.rejects(inspect(async()=>{}, {pid:-1,ticks:target.ticks},async()=>{processCalls++;}),/INVALID_AUTO_TARGET/);
  assert.equal(processCalls,1);
});
test('a live managed older version is preserved, while stale and redirected markers are not trusted',()=>{
  const root=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'cam-auto-start-')),sessions=path.join(root,'RuntimeSessions'),stage=path.join(sessions,'session-test'),activeFile=path.join(sessions,'active.json'),planFile=path.join(stage,'runtime-plan.json');
  fs.mkdirSync(stage,{recursive:true});
  const plan={runtimeVersion:'0.6.0-preview.1',guiPid:target.pid,appExe:info.appExe,guiCreated:original.created};
  fs.writeFileSync(planFile,JSON.stringify(plan));fs.writeFileSync(activeFile,JSON.stringify({plan:planFile,guiCreated:original.created}));
  try{
    assert.equal(managed(activeFile,sessions,original,target),true);
    assert.equal(managed(activeFile,sessions,{...original,created:'reused-pid'},target),false);
    fs.writeFileSync(planFile,JSON.stringify({...plan,probe:true}));assert.equal(managed(activeFile,sessions,original,target),false);
    fs.writeFileSync(activeFile,JSON.stringify({plan:path.join(root,'runtime-plan.json'),guiCreated:original.created}));assert.equal(managed(activeFile,sessions,original,target),false);
  }finally{assert.equal(path.dirname(root),path.resolve(fs.realpathSync(os.tmpdir())));assert.ok(path.basename(root).startsWith('cam-auto-start-'));fs.rmSync(root,{recursive:true,force:true});}
});

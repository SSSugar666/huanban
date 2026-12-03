import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
const realRequire=createRequire(new URL('../src/runtime-launch.cjs',import.meta.url));
const source=fs.readFileSync(new URL('../src/runtime-launch.cjs',import.meta.url),'utf8');

test('connection readiness requires a responding account menu, not just an existing window',async()=>{
  for(const healthy of [true,false]){
    let elapsed=0,verified=0,closed=0;
    const module={exports:{}};
    const context={module,exports:module.exports,__dirname:path.resolve('src'),Buffer,URL,process:{env:{LOCALAPPDATA:os.tmpdir()}},
      Date:{now:()=>elapsed},setTimeout:callback=>{elapsed+=200;queueMicrotask(callback);},clearTimeout(){},AbortSignal,
      fetch:async()=>({json:async()=>[{type:'page',url:'app://-/index.html',webSocketDebuggerUrl:'ws://127.0.0.1:12345/devtools/page/main'}]}),
      require(name){return name==='./runtime-ui.cjs'?{verifyListener:async()=>{verified++;},CdpConnection:class{
        async call(){return {result:{value:healthy}};}
        close(){closed++;}
      }}:realRequire(name);}};
    vm.runInNewContext(source,context);
    const request=module.exports.confirmMenuReady({debugPort:12345,guiPid:123,appExe:'original',guiCreated:'birth'});
    if(healthy)assert.equal(await request,true);
    else await assert.rejects(request,e=>e.message==='RUNTIME_MENU_UNCONFIRMED'&&e.preserveSession);
    assert.ok(verified>0);assert.equal(verified,closed);
  }
});

test('the packaged Windows launcher returns connection success and failure without a second modal', {skip:process.platform!=='win32'},()=>{
  const root=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'huanban-connection-'));
  try{
    fs.mkdirSync(path.join(root,'runtime'));fs.mkdirSync(path.join(root,'src'));
    fs.copyFileSync(process.execPath,path.join(root,'runtime','node.exe'));
    const compiler=path.join(process.env.WINDIR,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
    const exe=path.join(root,'CodexAccountMenu.exe');
    const built=spawnSync(compiler,['/nologo','/define:LAUNCHER_FIXTURE','/target:winexe','/platform:x64','/reference:System.Web.Extensions.dll','/reference:System.Windows.Forms.dll','/out:'+exe,path.resolve('install/RuntimeLauncher.cs')],{windowsHide:true,encoding:'utf8',timeout:30000});
    assert.equal(built.status,0,built.stdout);
    for(const ok of [true,false]){
      const result=ok?{ok:true,mode:'existing-managed-original-opened'}:{ok:false,code:'NORMAL_RESTART_DECLINED'};
      fs.writeFileSync(path.join(root,'src','runtime-launch.cjs'),`process.stdout.write(JSON.stringify(${JSON.stringify(result)}));process.exitCode=${ok?0:1};`);
      const child=spawnSync(exe,['--ensure'],{windowsHide:true,encoding:'utf8',timeout:15000,env:{...process.env,LOCALAPPDATA:root}});
      assert.equal(child.status,ok?0:1,child.stderr);
      assert.deepEqual(JSON.parse(child.stdout),result);
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root,'test-data','runtime-launch-result.json'),'utf8')),result);
    }
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

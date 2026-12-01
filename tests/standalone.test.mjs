import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {LocalGate}=require('../src/local-gate.cjs');
const {NativeAccountSource,nativeId}=require('../src/native-account.cjs');
const {checkCompatibility}=require('../src/compatibility.cjs');
const {componentRoot,cleanupScript}=require('../src/uninstall.cjs');
const {identity}=require('../src/vault.cjs');
const claims={sub:'native-user',email:'native@example.invalid',exp:9999999999,'https://api.openai.com/auth':{chatgpt_user_id:'native-user',chatgpt_account_id:'native-workspace'}};
const token='e30.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.synthetic';
const profile=identity({tokens:{access_token:token,refresh_token:'not-used'}});
test('a fresh local installation enables without any uploaded or personal plugin',async()=>{
  const home=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'cam-standalone-'));const file=path.join(home,'integration.json');
  try{const gate=new LocalGate(file);await assert.rejects(gate.requireEnabled(),/FEATURE_DISABLED/);
    fs.writeFileSync(file,JSON.stringify({format:1,enabled:true}));await gate.requireEnabled();assert.equal(gate.enabled,true);
    fs.writeFileSync(file,JSON.stringify({format:1,enabled:false}));await assert.rejects(gate.requireEnabled(),/FEATURE_DISABLED/);
    fs.writeFileSync(file,'invalid');assert.equal(await gate.refresh(),false);
  }finally{assert.equal(path.dirname(home),path.resolve(fs.realpathSync(os.tmpdir())));assert.ok(path.basename(home).startsWith('cam-standalone-'));fs.rmSync(home,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
});
test('the original account is retained as a stable reference without copying its tokens',async()=>{
  let stored={accounts:[{id:'saved-b',profile:{...profile,userId:'other-user',accountId:'other-workspace'}}],activeId:'saved-b'},closed=0;const methods=[];
  const vault={identity,locked:cb=>cb(),read:async()=>structuredClone(stored),save:async v=>stored=structuredClone(v)};
  const source=new NativeAccountSource({vault,createRpc:()=>({initialize:async()=>{},request:async(method,p)=>{methods.push([method,p]);return{authToken:token}},close:async()=>closed++})});
  const id=await source.remember();assert.equal(id,nativeId(profile));assert.equal(stored.accounts.length,2);const original=stored.accounts.find(a=>a.kind==='native');assert.equal(stored.activeId,'saved-b');
  assert.ok(!JSON.stringify(stored).includes(token));assert.ok(!Object.hasOwn(original,'auth'));
  await source.remember();assert.equal(stored.accounts.length,2);
  const resolved=await source.resolve(original);assert.equal(resolved.auth.tokens.access_token,token);
  assert.ok(methods.some(([m,p])=>m==='getAuthStatus'&&p.refreshToken));assert.equal(closed,3);
  await assert.rejects(source.resolve({...original,profile:{...profile,accountId:'different'}}),/ORIGINAL_ACCOUNT_CHANGED/);
});
test('native-reference refresh resolves through the native provider without persisting its token',{skip:process.platform!=='win32'},async()=>{
  const vault=require('../src/vault.cjs');const previous=process.env.CAM_DATA_DIR;
  const home=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'cam-native-ref-'));process.env.CAM_DATA_DIR=home;
  const entry={id:nativeId(profile),kind:'native',profile};
  vault.setNativeAccountProvider(async value=>({...value,auth:{tokens:{access_token:token,refresh_token:'native-managed'}}}));
  try{await vault.save({version:1,activeId:entry.id,uncertain:false,accounts:[entry]});const result=await vault.refresh({previousAccountId:profile.accountId});assert.equal(result.accessToken,token);assert.ok(!Object.hasOwn((await vault.read()).accounts[0],'auth'));}
  finally{vault.setNativeAccountProvider(undefined);if(previous===undefined)delete process.env.CAM_DATA_DIR;else process.env.CAM_DATA_DIR=previous;assert.equal(path.dirname(home),path.resolve(fs.realpathSync(os.tmpdir())));assert.ok(path.basename(home).startsWith('cam-native-ref-'));fs.rmSync(home,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
});
test('uninstallation refuses neighboring and arbitrary paths',()=>{
  const root=path.resolve(fs.realpathSync(os.tmpdir()),'cam-uninstall-boundary');
  assert.equal(componentRoot(path.join(root,'Programs','CodexAccountMenuRuntime','0.6.0-preview.1'),root),path.join(root,'Programs','CodexAccountMenuRuntime'));
  for(const base of [root,path.join(root,'Programs','CodexAccountMenuRuntime-other','0.6.0'),path.join(root,'Programs','CodexAccountMenuRuntime','not-a-version')])assert.throws(()=>componentRoot(base,root),/UNINSTALL_BOUNDARY/);
  assert.ok(cleanupScript.includes('WaitForExit(20000)'));assert.ok(cleanupScript.includes('ReparsePoint'));assert.ok(!cleanupScript.includes('Remove-Item -LiteralPath $p.root'));
});
test('uninstall cleanup removes only isolated component files and preserves account data',{skip:process.platform!=='win32'},()=>{
  const home=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'cam-uninstall-test-'));
  const root=path.join(home,'Programs','CodexAccountMenuRuntime'),data=path.join(home,'CodexAccountMenu'),report=path.join(data,'uninstall-result.json');
  fs.mkdirSync(path.join(root,'0.6.0-preview.1'),{recursive:true});fs.writeFileSync(path.join(root,'0.6.0-preview.1','owned.txt'),'test');
  fs.mkdirSync(data);fs.writeFileSync(path.join(data,'accounts.dpapi'),'opaque-test-file');
  try{
    const result=spawnSync(path.join(process.env.WINDIR,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(cleanupScript,'utf16le').toString('base64')],{env:{...process.env,LOCALAPPDATA:home,CAM_UNINSTALL_TEST:'1'},input:JSON.stringify({root,launcherPid:2147483647,launcherExe:path.join(root,'0.6.0-preview.1','CodexAccountMenu.exe'),report,testMode:true}),encoding:'utf8',windowsHide:true,timeout:30000});
    assert.equal(result.status,0,result.stderr);assert.equal(fs.existsSync(root),false);assert.equal(fs.readFileSync(path.join(data,'accounts.dpapi'),'utf8'),'opaque-test-file');assert.equal(JSON.parse(fs.readFileSync(report,'utf8')).componentsRemoved,true);
  }finally{assert.equal(path.dirname(home),path.resolve(fs.realpathSync(os.tmpdir())));assert.ok(path.basename(home).startsWith('cam-uninstall-test-'));fs.rmSync(home,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
});
test('compatibility checks reject an unsupported native protocol before real app restart',async()=>{
  const home=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'cam-compat-test-'));
  try{await assert.rejects(checkCompatibility('unused',home,{createRpc:()=>({initialize:async()=>{},request:async()=>({}),close:async()=>{}})}),/CODEX_VERSION_INCOMPATIBLE/);}
  finally{assert.equal(path.dirname(home),path.resolve(fs.realpathSync(os.tmpdir())));assert.ok(path.basename(home).startsWith('cam-compat-test-'));fs.rmSync(home,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
});
test('installed native engine passes standalone compatibility checks with an empty Home',
  {skip:!process.env.CAM_NATIVE_TEST_ENGINE},async()=>{
    const home=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'cam-compat-test-'));
    try{assert.equal((await checkCompatibility(process.env.CAM_NATIVE_TEST_ENGINE,home)).ok,true);assert.equal(fs.readdirSync(home).length,0);}
    finally{assert.equal(path.dirname(home),path.resolve(fs.realpathSync(os.tmpdir())));assert.ok(path.basename(home).startsWith('cam-compat-test-'));fs.rmSync(home,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
  });

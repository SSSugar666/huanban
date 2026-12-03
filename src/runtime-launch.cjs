'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const {LocalGate}=require('./local-gate.cjs');
const {checkCompatibility}=require('./compatibility.cjs');
const { verifyListener, CdpConnection } = require('./runtime-ui.cjs');
const { atomic } = require('./vault.cjs');
const autoStart=require('./auto-start.cjs');
const {restoreResult,waitVisible}=require('./window-state.cjs');
const base = path.resolve(__dirname, '..');
const data = path.join(process.env.LOCALAPPDATA, 'CodexAccountMenu');
const sessions = path.join(data, 'RuntimeSessions');
const activeFile = path.join(sessions, 'active.json');
const settingsFile=path.join(data,'integration.json');
const runtimeVersion = '0.6.0-preview.23';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function nativeHost(action,input,fallback){
  const exe=path.join(base,'bin','RuntimeHost.exe');
  if(!fs.existsSync(exe))return fallback();
  if(!['inspect-process','inventory','grant-private','family','wait-family'].includes(action))return Promise.reject(Error('INVALID_HOST_ACTION'));
  return new Promise((resolve,reject)=>{
    const child=spawn(exe,[action],{windowsHide:true,stdio:['pipe','pipe','ignore']});
    let output='',bytes=0;
    const timer=setTimeout(()=>{child.kill();reject(Error('RUNTIME_HOST_TIMEOUT'));},action==='wait-family'?14000:8000);
    child.stdout.on('data',chunk=>{bytes+=chunk.length;if(bytes>1024*1024){child.kill();return;}output+=chunk;});
    child.stdin.on('error',()=>{});
    child.once('error',()=>{clearTimeout(timer);reject(Error('RUNTIME_HOST_UNAVAILABLE'));});
    child.once('close',code=>{clearTimeout(timer);if(code!==0||bytes>1024*1024)return reject(Error('RUNTIME_HOST_REJECTED'));try{resolve(JSON.parse(output));}catch{reject(Error('RUNTIME_HOST_UNREADABLE'));}});
    child.stdin.end(JSON.stringify(input));
  });
}
function inspectProcess(pid,appExe){
  return nativeHost('inspect-process',{pid,appExe},()=>powershell(
    `$p=[Console]::In.ReadToEnd()|ConvertFrom-Json;$w=Get-CimInstance Win32_Process -Filter ('ProcessId='+[int]$p.pid);if($w){$v=Get-Process -Id ([int]$p.pid);@{path=$w.ExecutablePath;commandLine=$w.CommandLine;ticks=$v.StartTime.ToUniversalTime().Ticks.ToString();started=([DateTimeOffset]$v.StartTime.ToUniversalTime()).ToUnixTimeMilliseconds();created=$w.CreationDate.ToUniversalTime().ToString('o');session=$v.SessionId;currentSession=(Get-Process -Id $PID).SessionId}|ConvertTo-Json -Compress}`,{pid}));
}
function grantPrivate(file,sid){return nativeHost('grant-private',{path:file},()=>powershell(
  `$p=[Console]::In.ReadToEnd()|ConvertFrom-Json;& icacls.exe $p.path /inheritance:r /grant:r ('*'+$p.sid+':(OI)(CI)F') '*S-1-5-18:(OI)(CI)F'|Out-Null;if($LASTEXITCODE){exit 1}`,{path:file,sid}));}
function powershell(source, input = {}) {
  return new Promise((resolve, reject) => {
    const modulePath = path.join(
      process.env.WINDIR,
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'Modules',
    );
    const p = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        Buffer.from(
          '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$ErrorActionPreference="Stop";$ProgressPreference="SilentlyContinue";' +
            source,
          'utf16le',
        ).toString('base64'),
      ],
      {
        env: { ...process.env, PSModulePath: modulePath },
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      },
    );
    let stdout = '',
      stderr = '';
    p.stdout.on('data', (b) => {
      stdout += b;
    });
    p.stderr.on('data', (b) => {
      stderr = (stderr + b).slice(-4096);
    });
    p.stdin.end(JSON.stringify(input));
    p.once('error', () => reject(Error('WINDOWS_HELPER_UNAVAILABLE')));
    p.stdin.on('error', () => {});
    p.once('close', (code) => {
      if (code !== 0) {
        const error = Error('WINDOWS_HELPER_REJECTED');
        error.diagnostic = stderr;
        return reject(error);
      }
      try {
        resolve(stdout.trim() ? JSON.parse(stdout) : null);
      } catch {
        reject(Error('WINDOWS_HELPER_UNREADABLE'));
      }
    });
  });
}
function noLinks(file) {
  let current = path.resolve(file);
  while (current !== path.dirname(current)) {
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink())
      throw Error('REDIRECTED_RUNTIME_PATH');
    current = path.dirname(current);
  }
}
async function packageInfo() {
  return powershell(
    `$p=Get-AppxPackage -Name OpenAI.Codex|Sort-Object Version -Descending|Select-Object -First 1;if(!$p){throw 'Missing original'};$r=Join-Path $p.InstallLocation 'app';$m=Get-AppxPackageManifest -Package $p.PackageFullName;$a=@($m.Package.Applications.Application|Where-Object {$_.Executable.Replace('\\','/') -eq 'app/ChatGPT.exe'})[0];$alias=@($a.Extensions.Extension|Where-Object {$_.Category -eq 'windows.appExecutionAlias'})[0].AppExecutionAlias.ExecutionAlias.Alias;if(!$alias -or [IO.Path]::GetFileName($alias) -ne $alias){throw 'Invalid alias'};$aliasPath=Join-Path $env:LOCALAPPDATA ('Microsoft/WindowsApps/'+$alias);if(-not(Test-Path -LiteralPath $aliasPath)){throw 'Official execution alias is disabled'};$exe=Join-Path $r 'ChatGPT.exe';if((Get-AuthenticodeSignature -LiteralPath $exe).Status -ne 'Valid'){throw 'Original signature is invalid'};@{root=$r;package=$p.PackageFullName;sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value;appExe=$exe;engine=(Join-Path $r 'resources/codex.exe');alias=$aliasPath;aumid=($p.PackageFamilyName+'!'+$a.Id)}|ConvertTo-Json -Compress`,
  );
}
async function normalOpen(info) {
  await powershell(
    `$p=[Console]::In.ReadToEnd()|ConvertFrom-Json;Start-Process -FilePath explorer.exe -ArgumentList ('shell:AppsFolder\\'+$p.aumid) -WindowStyle Hidden`,
    info,
  );
}
async function choosePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
async function existing(info,{allowOlder=false,autoTarget=null,verifyMenu=false}={}) {
  if (!fs.existsSync(activeFile)) return false;
  let matched=false, identity=null;
  try {
    noLinks(activeFile);
    const active = JSON.parse(fs.readFileSync(activeFile, 'utf8'));
    if (
      path.dirname(active.plan) === sessions ||
      path.dirname(path.dirname(active.plan)) !== sessions ||
      path.basename(active.plan) !== 'runtime-plan.json'
    )
      return false;
    matched=true;
    if (!path.basename(path.dirname(active.plan)).startsWith('session-')) return false;
    noLinks(active.plan);
    const plan = JSON.parse(fs.readFileSync(active.plan, 'utf8'));
    if (!allowOlder&&plan.runtimeVersion !== runtimeVersion) return false;
    identity={pid:plan.guiPid,created:active.guiCreated};
    const processInfo = await inspectProcess(plan.guiPid,info.appExe);
    if (
      !processInfo ||
      processInfo.path !== info.appExe ||
      processInfo.created !== active.guiCreated
    )
      return false;
    await verifyListener(plan.debugPort, plan.guiPid, info.appExe, active.guiCreated);
    const readyFile = path.join(path.dirname(active.plan), 'runtime-ready.json');
    const ready = fs.existsSync(readyFile) ? JSON.parse(fs.readFileSync(readyFile, 'utf8')) : null;
    const events = fs.existsSync(plan.events) ? fs.readFileSync(plan.events, 'utf8') : '';
    if (
      (!ready || ready.guiPid !== plan.guiPid || ready.guiCreated !== active.guiCreated) &&
      (!events.includes('"result":"renderer_attached"') ||
        !events.includes('"result":"native_ready"'))
    ) {
      const error = Error('RUNTIME_ATTACHMENT_UNCONFIRMED');
      error.preserveSession = true;
      throw error;
    }
    const windowCode=await new Promise((resolve,reject)=>{
      const helper=spawn(path.join(base,'bin','RuntimeWindow.exe'),[active.plan],{windowsHide:true,stdio:'ignore'});
      helper.once('error',reject);helper.once('exit',resolve);
    });
    restoreResult(windowCode);
    await confirmVisiblePage(plan);
    if(verifyMenu)await confirmMenuReady(plan);
    if(autoTarget&&autoTarget.pid!==plan.guiPid){
      // Once the real managed window is visibly restored, dismiss only the
      // fresh redundant launch (if it did not exit via single-instance IPC).
      // The running managed plan is not changed or used as a shutdown scope.
      const stage=path.join(sessions,'session-'+crypto.randomUUID());fs.mkdirSync(stage);
      const handoff=path.join(stage,'runtime-plan.json');atomic(handoff,JSON.stringify({...info,format:1,probe:false,autoTarget}));
      const code=await new Promise((resolve,reject)=>{const helper=spawn(path.join(base,'bin','RestartOriginal.exe'),['--close-auto-target',handoff],{windowsHide:true,stdio:'ignore'});helper.once('error',reject);helper.once('exit',resolve);});
      if(code!==0){const error=Error('NORMAL_RESTART_DECLINED');error.preserveSession=true;throw error;}
    }
    return true;
  } catch (error) {
    // The original can exit between inspection and port/window validation.
    // A dead session must not block the next launch indefinitely. An alive
    // session with an unavailable bridge remains protected from replacement.
    if(identity&&error.message!=='NORMAL_RESTART_DECLINED'){
      let current;
      try{current=await inspectProcess(identity.pid,info.appExe);}catch{}
      if(current===null||current&&
        (current.path!==info.appExe||current.created!==identity.created))return false;
    }
    if (error.preserveSession) throw error;
    if(matched){const preserve=Error('MANAGED_SESSION_UNCONFIRMED');preserve.preserveSession=true;throw preserve;}
    return false;
  }
}
async function launch({ probe = false, auto = null, reload = false, ensure = false } = {}) {
  const started=Date.now(),timings=[];let timingFile;
  const mark=phase=>{timings.push({phase,elapsedMs:Date.now()-started});if(timingFile)try{atomic(timingFile,JSON.stringify({version:runtimeVersion,probe,automatic:!!auto,timings}));}catch{}};
  const info = await packageInfo();
  mark('package_verified');
  const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  if (!probe && !(await new LocalGate(settingsFile).refresh())) {
    if(ensure)throw Error('FEATURE_DISABLED');
    if(!auto)await normalOpen(info);
    return { ok: true, mode: 'feature-disabled-original-opened' };
  }
  // Restoring an already verified managed window does not start a new engine.
  // Do this before cold-start compatibility probes and directory preparation.
  if (!probe && !auto && !reload){
    try{
      if(await existing(info,{allowOlder:true,verifyMenu:ensure})){
        return { ok: true, mode: 'existing-managed-original-opened' };
      }
    }catch(error){
      const recoverable=['MANAGED_SESSION_UNCONFIRMED','RUNTIME_ATTACHMENT_UNCONFIRMED','MANAGED_WINDOW_MISSING','MANAGED_WINDOW_UNRESPONSIVE','MANAGED_WINDOW_RESTORE_UNCONFIRMED','RUNTIME_MENU_UNCONFIRMED'];
      if(!ensure||!recoverable.includes(error.message))throw error;
      // An explicit connection request can recover an unconnected original
      // through its normal shutdown path. Automatic watching never does this
      // to an older working window, and shutdown vetoes remain respected.
      mark('existing_connection_requires_restart');
    }
  }
  if(auto){
    if(await existing(info,{allowOlder:true,autoTarget:auto}))return{ok:true,mode:'auto-existing-managed-original-opened'};
    mark('previous_session_checked');
    const snapshot=await autoStart.inspect(powershell,auto,pid=>inspectProcess(pid,info.appExe));
    mark('candidate_checked');
    if(!autoStart.eligible(snapshot,info,auto))return{ok:true,mode:'auto-original-preserved'};
    if(autoStart.managed(activeFile,sessions,snapshot,auto))return{ok:true,mode:'auto-managed-original-preserved'};
    // A second unmanaged original is never redirected to a different hidden
    // session. Leave it untouched rather than juggling two live GUI instances.
    const others=await originalRoots(info);
    if(others.some(root=>root.pid!==auto.pid))return{ok:true,mode:'auto-multiple-originals-preserved'};
    mark('other_originals_checked');
  }
  const engine=fs.statSync(info.engine);
  const compatibilityKey=JSON.stringify({runtimeVersion,package:info.package,size:engine.size,modified:engine.mtimeMs});
  const compatibilityFile=path.join(data,'compatibility.json');
  let cached=null;try{cached=JSON.parse(fs.readFileSync(compatibilityFile,'utf8'));}catch{}
  if(cached?.verified!==true||cached?.key!==compatibilityKey){await checkCompatibility(info.engine,path.join(data,'Compatibility'));atomic(compatibilityFile,JSON.stringify({key:compatibilityKey,verified:true}));}
  mark('compatibility_checked');
  fs.mkdirSync(sessions, { recursive: true });
  noLinks(sessions);
  await grantPrivate(sessions,info.sid);
  const stage = path.join(sessions, 'session-' + crypto.randomUUID());
  fs.mkdirSync(stage);
  const planFile = path.join(stage, 'runtime-plan.json');
  timingFile=path.join(stage,'startup-timing.json');mark('session_created');
  const plan = {
    format: 1,
    runtimeVersion,
    probe,
    ...info,
    node: process.execPath,
    entry: path.join(base, 'src', 'runtime-entry.cjs'),
    events: path.join(stage, 'events.jsonl'),
    runtimeEnabled: true,
    integrationMode:'local',
    settingsFile:probe?path.join(stage,'integration.json'):settingsFile,
    pluginHome: probe ? path.join(stage, 'home') : home,
    dataDir: probe ? path.join(stage, 'accounts') : path.join(data, 'Original'),
    debugPort: await choosePort(),
  };
  if(auto)plan.autoTarget=auto;
  if(probe)atomic(plan.settingsFile,JSON.stringify({format:1,enabled:true}));
  fs.mkdirSync(plan.dataDir, { recursive: true });
  noLinks(plan.dataDir);
  await grantPrivate(plan.dataDir,info.sid);
  mark('private_data_ready');
  fs.copyFileSync(path.join(base, 'bin', 'RuntimeShim.exe'), path.join(stage, 'RuntimeShim.exe'));
  atomic(planFile, JSON.stringify(plan));
  if (!probe) {
    // Recheck after compatibility and staging: never restart a different or
    // long-running process just because it reused the originally observed PID.
    if(auto){
      const snapshot=await autoStart.inspect(powershell,auto,pid=>inspectProcess(pid,info.appExe));
      if(!autoStart.eligible(snapshot,info,auto)){mark('target_preserved');return{ok:true,mode:'auto-original-preserved',observedAgeMs:snapshot?Date.now()-snapshot.started:null};}
    }
    mark('target_rechecked');
    const closingFamily=await nativeHost('family',{appExe:info.appExe},async()=>null);
    mark('shutdown_family_captured');
    const code = await new Promise((resolve, reject) => {
      const helper = spawn(
        path.join(base, 'bin', 'RestartOriginal.exe'),
        ['--close-runtime', planFile],
        { windowsHide: true, stdio: 'ignore' },
      );
      helper.once('error', reject);
      helper.once('exit', resolve);
    });
    if (code !== 0) throw Error('NORMAL_RESTART_DECLINED');
    mark('normal_shutdown_completed');
    // Waiting only for the root PID left room for a child still holding the
    // desktop profile. Do not start a competing GUI while that tree exits.
    const deadline=Date.now()+10000;
    while(await originalPresent(info)){
      if(Date.now()>=deadline)throw Error('ORIGINAL_EXIT_UNCONFIRMED');
      await sleep(250);
    }
    if(closingFamily){
      const stopped=await nativeHost('wait-family',{processes:closingFamily,timeoutMs:12000},async()=>({quiet:true}));
      if(!stopped.quiet)throw Error('ORIGINAL_HOST_EXIT_UNCONFIRMED');
    }
    mark('original_hosts_exited');
  }
  let launched;
  try {
    launched = await new Promise((resolve, reject) => {
      const alias = spawn(path.join(base, 'bin', 'RuntimeAlias.exe'), [planFile], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      let output = '';
      alias.stdout.on('data', (chunk) => {
        output += chunk;
      });
      alias.once('error', () => reject(Error('ALIAS_LAUNCH_FAILED')));
      alias.once('close', (code) => {
        try {
          if (code !== 0) throw Error();
          resolve(JSON.parse(output));
        } catch {
          reject(Error('ALIAS_LAUNCH_FAILED'));
        }
      });
    });
  } catch (error) {
    if (!probe) await normalOpen(info).catch(() => {});
    throw error;
  }
  const identity = await inspectProcess(launched.pid,info.appExe);
  if(!identity)throw Error('LAUNCHED_GUI_NOT_FOUND');
  launched.created = identity.created;
  plan.guiPid = launched.pid;
  plan.guiCreated = launched.created;
  mark('original_launched');
  delete plan.autoTarget;
  atomic(planFile, JSON.stringify(plan));
  if (!probe) atomic(activeFile, JSON.stringify({ plan: planFile, guiCreated: launched.created }));
  const deadline = Date.now() + 45000;
  let restored=false;
  while (Date.now() < deadline) {
    if (fs.existsSync(plan.events)) {
      const events = fs.readFileSync(plan.events, 'utf8');
      if (
        events.includes('"result":"renderer_attached"') &&
        events.includes('"result":"native_ready"')
      ) {
        if(!restored){
          const code=await new Promise((resolve,reject)=>{const helper=spawn(path.join(base,'bin','RuntimeWindow.exe'),[planFile],{windowsHide:true,stdio:'ignore'});helper.once('error',reject);helper.once('exit',resolve);});
          restoreResult(code);restored=true;
        }
        const windowCode=await new Promise((resolve,reject)=>{const helper=spawn(path.join(base,'bin','RuntimeWindow.exe'),['--inspect',planFile],{windowsHide:true,stdio:'ignore'});helper.once('error',reject);helper.once('exit',resolve);});
        if(windowCode!==0){await sleep(500);continue;}
        await confirmVisiblePage(plan);
        if(ensure)await confirmMenuReady(plan);
        mark('renderer_visible');
        atomic(
          path.join(stage, 'runtime-ready.json'),
          JSON.stringify({ guiPid: plan.guiPid, guiCreated: plan.guiCreated }),
        );
        return {
          ok: true,
          mode: probe ? 'isolated-original-verified' : 'original-runtime-loaded',
          plan: planFile,
        };
      }
    }
    await sleep(500);
  }
  throw Error('RUNTIME_ATTACHMENT_UNCONFIRMED');
}
async function originalRoots(info){const value=await nativeHost('inventory',{appExe:info.appExe},async()=>({roots:(await powershell(`$p=[Console]::In.ReadToEnd()|ConvertFrom-Json;$all=@(Get-CimInstance Win32_Process -Filter "Name='ChatGPT.exe'"|Where-Object{$_.ExecutablePath-eq$p.appExe-and$_.SessionId-eq(Get-Process -Id $PID).SessionId-and$_.CommandLine-notmatch'--user-data-dir'});$ids=@($all|ForEach-Object{$_.ProcessId});ConvertTo-Json -InputObject @($all|Where-Object{$_.ParentProcessId-notin$ids}|ForEach-Object{@{pid=[int]$_.ProcessId}}) -Compress`,info))||[]}));return value.roots;}
async function originalPresent(info){return (await nativeHost('inventory',{appExe:info.appExe},async()=>({present:await powershell(`$p=[Console]::In.ReadToEnd()|ConvertFrom-Json;[bool]@(Get-CimInstance Win32_Process -Filter "Name='ChatGPT.exe'"|Where-Object{$_.ExecutablePath-eq$p.appExe-and$_.SessionId-eq(Get-Process -Id $PID).SessionId-and$_.CommandLine-notmatch'--user-data-dir'}).Count|ConvertTo-Json`,info)}))).present;}
async function visiblePage(plan){
  const targets=await(await fetch(`http://127.0.0.1:${plan.debugPort}/json/list`,{signal:AbortSignal.timeout(3000)})).json();
  for(const target of targets.filter(t=>t.type==='page'&&t.url.startsWith('app://-/'))){
    if(new URL(target.webSocketDebuggerUrl).port!==String(plan.debugPort))continue;
    const c=new CdpConnection(target.webSocketDebuggerUrl);
    try{
      const r=await c.call('Runtime.evaluate',{expression:`new Promise(resolve=>{const timer=setTimeout(()=>resolve(false),1200);requestAnimationFrame(()=>{clearTimeout(timer);resolve(document.visibilityState==='visible'&&['interactive','complete'].includes(document.readyState));});})`,returnByValue:true,awaitPromise:true});
      if(!r.exceptionDetails&&r.result?.value===true)return true;
    }finally{c.close();}
  }
  return false;
}
async function confirmVisiblePage(plan){return waitVisible(()=>visiblePage(plan));}
async function confirmMenuReady(plan){
  const until=Date.now()+8000;
  do{
    try{
      await verifyListener(plan.debugPort,plan.guiPid,plan.appExe,plan.guiCreated);
      const response=await fetch(`http://127.0.0.1:${plan.debugPort}/json/list`,{signal:AbortSignal.timeout(2000)});
      for(const target of (await response.json()).filter(t=>t.type==='page'&&t.url.startsWith('app://-/'))){
        if(new URL(target.webSocketDebuggerUrl).port!==String(plan.debugPort))continue;
        const client=new CdpConnection(target.webSocketDebuggerUrl);
        try{
          const result=await client.call('Runtime.evaluate',{expression:`(async()=>{if(typeof localAccountMenu==='undefined')return false;const r=await Promise.race([localAccountMenu.request('list'),new Promise(resolve=>setTimeout(()=>resolve(null),1500))]);return r?.ok===true&&r.data?.connected===true;})()`,returnByValue:true,awaitPromise:true});
          if(!result.exceptionDetails&&result.result?.value===true)return true;
        }finally{client.close();}
      }
    }catch{}
    await sleep(200);
  }while(Date.now()<until);
  const error=Error('RUNTIME_MENU_UNCONFIRMED');error.preserveSession=true;throw error;
}
module.exports = { packageInfo, launch, powershell, confirmVisiblePage, confirmMenuReady };
if (require.main === module) {
  const args=process.argv.slice(2),automatic=args[0]==='--auto';
  const auto=automatic?{pid:Number(args[1]),ticks:args[2]}:null;
  (automatic&&(args.length!==3||!autoStart.validTarget(auto))?Promise.reject(Error('INVALID_AUTO_TARGET')):args.includes('--uninstall')?require('./uninstall.cjs').uninstall():launch({ probe: args.includes('--probe'),auto,reload:args.includes('--reload'),ensure:args.includes('--ensure') }))
    .then((result) => process.stdout.write(JSON.stringify(result) + '\n'))
    .catch((error) => {
      process.stdout.write(JSON.stringify({ ok: false, code: error.message }) + '\n');
      process.exitCode = 1;
    });
}

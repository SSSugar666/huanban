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
const runtimeVersion = '0.6.0-preview.11';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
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
async function existing(info,{allowOlder=false,autoTarget=null}={}) {
  if (!fs.existsSync(activeFile)) return false;
  let matched=false;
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
    const processInfo = await powershell(
      `$p=[Console]::In.ReadToEnd()|ConvertFrom-Json;$v=Get-CimInstance Win32_Process -Filter ('ProcessId='+[int]$p.pid);if($v){@{path=$v.ExecutablePath;created=$v.CreationDate.ToUniversalTime().ToString('o')}|ConvertTo-Json -Compress}`,
      { pid: plan.guiPid },
    );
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
    if (error.preserveSession) throw error;
    if(matched){const preserve=Error('MANAGED_SESSION_UNCONFIRMED');preserve.preserveSession=true;throw preserve;}
    return false;
  }
}
async function launch({ probe = false, auto = null } = {}) {
  const info = await packageInfo();
  const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  if (!probe && !(await new LocalGate(settingsFile).refresh())) {
    if(!auto)await normalOpen(info);
    return { ok: true, mode: 'feature-disabled-original-opened' };
  }
  if(auto){
    if(await existing(info,{allowOlder:true,autoTarget:auto}))return{ok:true,mode:'auto-existing-managed-original-opened'};
    const snapshot=await autoStart.inspect(powershell,auto);
    if(!autoStart.eligible(snapshot,info,auto))return{ok:true,mode:'auto-original-preserved'};
    if(autoStart.managed(activeFile,sessions,snapshot,auto))return{ok:true,mode:'auto-managed-original-preserved'};
    // A second unmanaged original is never redirected to a different hidden
    // session. Leave it untouched rather than juggling two live GUI instances.
    const others=await originalRoots(info);
    if(others.some(root=>root.pid!==auto.pid))return{ok:true,mode:'auto-multiple-originals-preserved'};
  }
  const engine=fs.statSync(info.engine);
  const compatibilityKey=JSON.stringify({runtimeVersion,package:info.package,size:engine.size,modified:engine.mtimeMs});
  const compatibilityFile=path.join(data,'compatibility.json');
  let cached=null;try{cached=JSON.parse(fs.readFileSync(compatibilityFile,'utf8'));}catch{}
  if(cached?.verified!==true||cached?.key!==compatibilityKey){await checkCompatibility(info.engine,path.join(data,'Compatibility'));atomic(compatibilityFile,JSON.stringify({key:compatibilityKey,verified:true}));}
  fs.mkdirSync(sessions, { recursive: true });
  noLinks(sessions);
  await powershell(
    `$p=[Console]::In.ReadToEnd()|ConvertFrom-Json;& icacls.exe $p.path /inheritance:r /grant:r ('*'+$p.sid+':(OI)(CI)F') '*S-1-5-18:(OI)(CI)F'|Out-Null;if($LASTEXITCODE){exit 1}`,
    { path: sessions, sid: info.sid },
  );
  if (!probe && !auto && (await existing(info,{allowOlder:true})))
    return { ok: true, mode: 'existing-managed-original-opened' };
  const stage = path.join(sessions, 'session-' + crypto.randomUUID());
  fs.mkdirSync(stage);
  const planFile = path.join(stage, 'runtime-plan.json');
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
  await powershell(
    `$p=[Console]::In.ReadToEnd()|ConvertFrom-Json;& icacls.exe $p.path /inheritance:r /grant:r ('*'+$p.sid+':(OI)(CI)F') '*S-1-5-18:(OI)(CI)F'|Out-Null;if($LASTEXITCODE){exit 1}`,
    { path: plan.dataDir, sid: info.sid },
  );
  fs.copyFileSync(path.join(base, 'bin', 'RuntimeShim.exe'), path.join(stage, 'RuntimeShim.exe'));
  atomic(planFile, JSON.stringify(plan));
  if (!probe) {
    // Recheck after compatibility and staging: never restart a different or
    // long-running process just because it reused the originally observed PID.
    if(auto&&!autoStart.eligible(await autoStart.inspect(powershell,auto),info,auto))return{ok:true,mode:'auto-original-preserved'};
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
    // Waiting only for the root PID left room for a child still holding the
    // desktop profile. Do not start a competing GUI while that tree exits.
    const deadline=Date.now()+10000;
    while(await originalPresent(info)){
      if(Date.now()>=deadline)throw Error('ORIGINAL_EXIT_UNCONFIRMED');
      await sleep(250);
    }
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
  const identity = await powershell(
    `$p=[Console]::In.ReadToEnd()|ConvertFrom-Json;@{created=(Get-CimInstance Win32_Process -Filter ('ProcessId='+[int]$p.pid)).CreationDate.ToUniversalTime().ToString('o')}|ConvertTo-Json -Compress`,
    { pid: launched.pid },
  );
  launched.created = identity.created;
  plan.guiPid = launched.pid;
  plan.guiCreated = launched.created;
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
async function originalRoots(info){return (await powershell(`$p=[Console]::In.ReadToEnd()|ConvertFrom-Json;$all=@(Get-CimInstance Win32_Process -Filter "Name='ChatGPT.exe'"|Where-Object{$_.ExecutablePath-eq$p.appExe-and$_.SessionId-eq(Get-Process -Id $PID).SessionId-and$_.CommandLine-notmatch'--user-data-dir'});$ids=@($all|ForEach-Object{$_.ProcessId});ConvertTo-Json -InputObject @($all|Where-Object{$_.ParentProcessId-notin$ids}|ForEach-Object{@{pid=[int]$_.ProcessId}}) -Compress`,info))||[];}
async function originalPresent(info){return await powershell(`$p=[Console]::In.ReadToEnd()|ConvertFrom-Json;[bool]@(Get-CimInstance Win32_Process -Filter "Name='ChatGPT.exe'"|Where-Object{$_.ExecutablePath-eq$p.appExe-and$_.SessionId-eq(Get-Process -Id $PID).SessionId-and$_.CommandLine-notmatch'--user-data-dir'}).Count|ConvertTo-Json`,info);}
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
module.exports = { packageInfo, launch, powershell, confirmVisiblePage };
if (require.main === module) {
  const args=process.argv.slice(2),automatic=args[0]==='--auto';
  const auto=automatic?{pid:Number(args[1]),ticks:args[2]}:null;
  (automatic&&(args.length!==3||!autoStart.validTarget(auto))?Promise.reject(Error('INVALID_AUTO_TARGET')):args.includes('--uninstall')?require('./uninstall.cjs').uninstall():launch({ probe: args.includes('--probe'),auto }))
    .then((result) => process.stdout.write(JSON.stringify(result) + '\n'))
    .catch((error) => {
      process.stdout.write(JSON.stringify({ ok: false, code: error.message }) + '\n');
      process.exitCode = 1;
    });
}

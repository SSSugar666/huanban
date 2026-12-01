'use strict';
const fs=require('node:fs'),path=require('node:path');
const {spawn}=require('node:child_process');
const {atomic}=require('./vault.cjs');
function componentRoot(base,localAppData=process.env.LOCALAPPDATA){
  const expected=path.resolve(localAppData,'Programs','CodexAccountMenuRuntime'),root=path.dirname(path.resolve(base));
  if(root.toLowerCase()!==expected.toLowerCase()||!/^0\.\d+\./.test(path.basename(path.resolve(base))))throw Error('UNINSTALL_BOUNDARY');
  for(let current=path.resolve(base);current!==path.dirname(current);current=path.dirname(current))if(fs.existsSync(current)&&fs.lstatSync(current).isSymbolicLink())throw Error('UNINSTALL_BOUNDARY');
  return root;
}
const cleanupScript=String.raw`
$ErrorActionPreference='Stop';$p=[Console]::In.ReadToEnd()|ConvertFrom-Json
$expected=[IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'Programs\CodexAccountMenuRuntime'))
if([IO.Path]::GetFullPath($p.root)-ne$expected){exit 2}
$testMode=$p.testMode-and$env:CAM_UNINSTALL_TEST-eq'1'-and([IO.Path]::GetFileName($env:LOCALAPPDATA)).StartsWith('cam-uninstall-test-')
if($p.testMode-and-not$testMode){exit 5}
$launcher=Get-CimInstance Win32_Process -Filter ('ProcessId='+[int]$p.launcherPid)
if($launcher-and($launcher.ExecutablePath-ne$p.launcherExe-or-not$launcher.ExecutablePath.StartsWith($expected+'\',[StringComparison]::OrdinalIgnoreCase))){exit 3}
if($launcher){$process=[Diagnostics.Process]::GetProcessById([int]$p.launcherPid);if(-not$process.WaitForExit(20000)){exit 4}}
try{
  # Removing only our owned Run value tells the watcher to exit on its next
  # one-second tick. Do this before waiting for component processes to exit.
  $run='HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
  if(-not$testMode-and(Test-Path -LiteralPath $run)){
    $command=(Get-ItemProperty -LiteralPath $run -Name CodexAccountMenu -ErrorAction SilentlyContinue).CodexAccountMenu
    if($command-and$command.StartsWith('"'+$expected+'\',[StringComparison]::OrdinalIgnoreCase)-and$command.EndsWith('\bin\RuntimeWatcher.exe"',[StringComparison]::OrdinalIgnoreCase)){Remove-ItemProperty -LiteralPath $run -Name CodexAccountMenu}
  }
  $deadline=(Get-Date).AddSeconds(10)
  do{$running=@(Get-CimInstance Win32_Process|Where-Object{$_.ExecutablePath-and$_.ExecutablePath.StartsWith($expected+'\',[StringComparison]::OrdinalIgnoreCase)});if(-not$running.Count){break};Start-Sleep -Milliseconds 200}while((Get-Date)-lt$deadline)
  if($running.Count){throw 'Runtime still running'}
  if(Test-Path -LiteralPath $expected){
    $items=@(Get-Item -LiteralPath $expected -Force)+@(Get-ChildItem -LiteralPath $expected -Recurse -Force)
    if(@($items|Where-Object{$_.Attributes-band[IO.FileAttributes]::ReparsePoint}).Count){throw 'Redirected component path'}
    Remove-Item -LiteralPath $expected -Recurse -Force
  }
  $desktop=if($testMode){Join-Path $env:LOCALAPPDATA 'Desktop'}else{[Environment]::GetFolderPath('DesktopDirectory')}
  foreach($name in @('换班.lnk','Codex（头像账号菜单）.lnk')){
    $shortcut=Join-Path $desktop $name
    if(Test-Path -LiteralPath $shortcut){$shell=New-Object -ComObject WScript.Shell;$link=$shell.CreateShortcut($shortcut);if($link.TargetPath.StartsWith($expected+'\',[StringComparison]::OrdinalIgnoreCase)){Remove-Item -LiteralPath $shortcut}}
  }
  $registry='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\CodexAccountMenu'
  if(-not$testMode-and(Test-Path -LiteralPath $registry)){$entry=Get-ItemProperty -LiteralPath $registry;if([IO.Path]::GetFullPath($entry.InstallLocation)-eq$expected){Remove-Item -LiteralPath $registry}}
  [IO.File]::WriteAllText($p.report,'{"ok":true,"componentsRemoved":true,"encryptedAccountsRetained":true}')
  if(-not$testMode-and$p.aumid){Start-Process -FilePath explorer.exe -ArgumentList ('shell:AppsFolder\'+$p.aumid) -WindowStyle Hidden}
}catch{[IO.File]::WriteAllText($p.report,'{"ok":false,"componentsRemoved":false,"encryptedAccountsRetained":true}');exit 1}
`;
async function uninstall(){
  const base=path.resolve(__dirname,'..'),root=componentRoot(base);
  const {packageInfo}=require('./runtime-launch.cjs');let info=null;try{info=await packageInfo();}catch{}
  const data=path.join(process.env.LOCALAPPDATA,'CodexAccountMenu');
  const activeFile=path.join(data,'RuntimeSessions','active.json');
  if(info&&fs.existsSync(activeFile)){
    const active=JSON.parse(fs.readFileSync(activeFile,'utf8'));
    const code=await new Promise((resolve,reject)=>{const child=spawn(path.join(base,'bin','RestartOriginal.exe'),['--close-runtime',active.plan],{windowsHide:true,stdio:'ignore'});child.once('error',reject);child.once('exit',resolve)});
    if(code!==0)throw Error('NORMAL_RESTART_DECLINED');
  }
  atomic(path.join(data,'integration.json'),JSON.stringify({format:1,enabled:false}));
  const helper=spawn(path.join(process.env.WINDIR,'System32','WindowsPowerShell','v1.0','powershell.exe'),
    ['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(cleanupScript,'utf16le').toString('base64')],
    {windowsHide:true,detached:true,stdio:['pipe','ignore','ignore']});
  await new Promise((resolve,reject)=>{helper.once('error',reject);helper.once('spawn',resolve)});
  helper.stdin.on('error',()=>{});
  helper.stdin.end(JSON.stringify({root,launcherPid:process.ppid,launcherExe:path.join(base,'CodexAccountMenu.exe'),report:path.join(data,'uninstall-result.json'),aumid:info?.aumid||null}));
  helper.unref();return{ok:true,mode:'uninstall-scheduled',encryptedAccountsRetained:true};
}
module.exports={uninstall,componentRoot,cleanupScript};

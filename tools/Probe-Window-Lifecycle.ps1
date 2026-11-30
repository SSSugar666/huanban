[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$Plan,[Parameter(Mandatory=$true)][string]$RuntimeRoot,[Parameter(Mandatory=$true)][string]$Report)
$ErrorActionPreference='Stop'
$Plan=[IO.Path]::GetFullPath($Plan);$RuntimeRoot=[IO.Path]::GetFullPath($RuntimeRoot)
$sessions=Join-Path $env:LOCALAPPDATA 'CodexAccountMenu\RuntimeSessions'
if([IO.Path]::GetDirectoryName([IO.Path]::GetDirectoryName($Plan))-ne$sessions-or[IO.Path]::GetFileName($Plan)-ne'runtime-plan.json'){throw 'Probe plan boundary'}
$p=Get-Content -LiteralPath $Plan -Raw|ConvertFrom-Json
if($p.probe-ne$true){throw 'Only anonymous isolated probes can be tested'}
foreach($file in @($Plan,$RuntimeRoot)){for($part=$file;$part;$part=[IO.Path]::GetDirectoryName($part)){if((Test-Path -LiteralPath $part)-and((Get-Item -LiteralPath $part -Force).Attributes-band[IO.FileAttributes]::ReparsePoint)){throw 'Redirected probe path'}}}
$stage=Split-Path -Parent $Plan;$ui=Join-Path $stage 'ui'
$original=Get-CimInstance Win32_Process -Filter ('ProcessId='+[int]$p.guiPid)
if($original.ExecutablePath-ne$p.appExe-or$original.CreationDate.ToUniversalTime().ToString('o')-ne$p.guiCreated-or-not$original.CommandLine.Contains('--user-data-dir="'+$ui+'"')){throw 'Probe identity mismatch'}
if(Test-Path -LiteralPath (Join-Path $stage 'home\auth.json')){throw 'Probe unexpectedly has a login'}
$guard=Get-Process -Id $p.guiPid
$window=$guard.MainWindowHandle
if($window-eq[IntPtr]::Zero){throw 'Probe has no main window'}
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class CamIsolatedWindowProbe {
 [DllImport("user32.dll")]public static extern bool ShowWindowAsync(IntPtr window,int command);
 [DllImport("user32.dll")]public static extern uint GetWindowThreadProcessId(IntPtr window,out uint process);
 [DllImport("user32.dll")]public static extern bool PostMessage(IntPtr window,uint message,IntPtr w,IntPtr l);
}
'@
$helper=Join-Path $RuntimeRoot 'bin\RuntimeWindow.exe'
function Invoke-WindowHelper([bool]$Inspect){
 $args=if($Inspect){@('--inspect',('"'+$Plan+'"'))}else{@(('"'+$Plan+'"'))}
 $child=Start-Process -FilePath $helper -ArgumentList $args -WindowStyle Hidden -Wait -PassThru
 return $child.ExitCode
}
function Check-Owner {
 [uint32]$owner=0;[void][CamIsolatedWindowProbe]::GetWindowThreadProcessId($window,[ref]$owner)
 if($owner-ne$p.guiPid-or(Get-Process -Id $p.guiPid).StartTime-ne$guard.StartTime){throw 'Probe window changed'}
}
$results=@()
if((Invoke-WindowHelper $true)-ne0){throw 'Cold-start window is not visible'}
$results+=@{case='cold-start-visible';passed=$true}
foreach($cycle in 1..3){
 foreach($item in @(@{name='minimize';code=6},@{name='hide';code=0})){
  Check-Owner
  [void][CamIsolatedWindowProbe]::ShowWindowAsync($window,$item.code);Start-Sleep -Milliseconds 150
  if((Invoke-WindowHelper $true)-ne6){throw ('Hidden/minimized state not detected: '+$item.name)}
  $restored=Invoke-WindowHelper $false
  if($restored-notin@(0,4)-or(Invoke-WindowHelper $true)-ne0){throw ('Window was not restored: '+$item.name)}
  $results+=@{case=($item.name+'-restore-'+$cycle);passed=$true}
 }
}
Check-Owner
[void][CamIsolatedWindowProbe]::PostMessage($window,0x10,[IntPtr]::Zero,[IntPtr]::Zero)
Start-Sleep -Milliseconds 600
$closed=Invoke-WindowHelper $true
if($closed-eq0){throw 'Closed window was still reported ready'}
$results+=@{case='closed-window-not-ready';passed=$true}
[IO.File]::WriteAllText([IO.Path]::GetFullPath($Report),(@{ok=$true;anonymousProbe=$true;cases=$results;closedWindowCode=$closed;productionWindowsTouched=$false}|ConvertTo-Json -Depth 5),[Text.UTF8Encoding]::new($false))
Get-Content -LiteralPath $Report

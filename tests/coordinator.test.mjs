import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const coordinator = fileURLToPath(new URL('../install/Apply-Original-Once.ps1', import.meta.url));
const bomWrite = (file, text) => fs.writeFileSync(file, '\ufeff' + text);

// Execute the real coordinator with an ordinary-user fixture worker and mocked
// package activation / shutdown. No real app, UAC prompt or program file is used.
for (const scenario of [
  'success',
  'preflight-failure',
  'access-denied',
  'authorization-cancelled',
  'startup-failure',
  'restore',
]) {
  test(`installer coordinator: ${scenario}`, { skip: process.platform !== 'win32' }, () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cam-coordinator-'));
    const appdata = path.join(root, 'Local');
    const stage = path.join(appdata, 'CodexAccountMenu', 'OriginalPatch', 'pending-fixture');
    const logRoot = path.join(appdata, 'CodexAccountMenu', 'Original');
    fs.mkdirSync(stage, { recursive: true });
    fs.mkdirSync(logRoot, { recursive: true });
    const appRoot = path.join(root, 'fixture-app');
    const plan = path.join(stage, 'plan.json');
    fs.writeFileSync(plan, JSON.stringify({ root: appRoot, package: 'fixture-package' }));
    fs.writeFileSync(path.join(stage, 'app-running'), '');
    const worker = path.join(root, 'fixture-worker.ps1');
    bomWrite(
      worker,
      `param($Stage,$Scenario)
$ErrorActionPreference='Stop'
function Save($name,$value){[IO.File]::WriteAllText((Join-Path $Stage $name),($value|ConvertTo-Json -Compress))}
if($Scenario -eq 'preflight-failure'){Save 'worker-result.json' @{phase='preflight-failed'};exit 1}
if($Scenario -eq 'access-denied'){Save 'worker-result.json' @{ok=$false;phase='probe-app.asar-write-handle';windowsError=5};exit 1}
Save 'worker-result.json' @{phase='ready-for-app-close'}
$deadline=[DateTime]::UtcNow.AddSeconds(10)
while(-not(Test-Path (Join-Path $Stage 'app-closed'))){
 if((Test-Path (Join-Path $Stage 'cancel')) -or [DateTime]::UtcNow -gt $deadline){exit 1}
 Start-Sleep -Milliseconds 10
}
if($Scenario -eq 'restore'){Save 'receipt.json' @{state='restored'};Save 'worker-result.json' @{phase='complete'};exit 0}
Save 'worker-result.json' @{phase='files-patched'}
while([DateTime]::UtcNow -lt $deadline){
 if(Test-Path (Join-Path $Stage 'startup-ok')){Save 'receipt.json' @{state='installed'};Save 'worker-result.json' @{phase='complete'};exit 0}
 if(Test-Path (Join-Path $Stage 'startup-failed')){Save 'receipt.json' @{state='restored'};Save 'worker-result.json' @{phase='restored-after-startup-failure'};exit 1}
 Start-Sleep -Milliseconds 10
}
exit 1
`,
    );
    const harness = path.join(root, 'harness.ps1');
    bomWrite(
      harness,
      `param($Coordinator,$Plan,$Worker,$Scenario)
$ErrorActionPreference='Stop'
$global:camFixtureState=@{Stage=(Split-Path -Parent $Plan);Scenario=$Scenario;Worker=$Worker;AppRoot=(Get-Content $Plan -Raw|ConvertFrom-Json).root}
function Get-CimInstance { param($ClassName,$Filter)
 if(Test-Path (Join-Path $global:camFixtureState.Stage 'app-running')){[pscustomobject]@{ExecutablePath=(Join-Path $global:camFixtureState.AppRoot 'ChatGPT.exe')}}
}
function Get-AppxPackage { param($Name) [pscustomobject]@{PackageFullName='fixture-package';PackageFamilyName='fixture-family'} }
function Get-AppxPackageManifest { param($Package)
 [pscustomobject]@{Package=@{Applications=@{Application=@([pscustomobject]@{Executable='app/ChatGPT.exe';Id='App'})}}}
}
function Start-Sleep { param($Milliseconds,$Seconds) Microsoft.PowerShell.Utility\\Start-Sleep -Milliseconds 10 }
function Start-Process {
 param($FilePath,$ArgumentList,$Verb,$WindowStyle,[switch]$PassThru,[switch]$Wait)
 if($Verb -eq 'RunAs'){
  Add-Content -LiteralPath (Join-Path $global:camFixtureState.Stage 'trace') 'authorize'
  if($global:camFixtureState.Scenario -eq 'authorization-cancelled'){throw 'Authorization cancelled by fixture'}
  $fixtureWorkerArgs=@('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',('"'+$global:camFixtureState.Worker+'"'),'-Stage',('"'+$global:camFixtureState.Stage+'"'),'-Scenario',$global:camFixtureState.Scenario)
  return Microsoft.PowerShell.Management\\Start-Process -FilePath powershell.exe -ArgumentList $fixtureWorkerArgs -WindowStyle Hidden -PassThru
 }
 if($FilePath -eq 'fixture-restart-helper'){
  Add-Content -LiteralPath (Join-Path $global:camFixtureState.Stage 'trace') 'close'
  Remove-Item -LiteralPath (Join-Path $global:camFixtureState.Stage 'app-running')
  [IO.File]::WriteAllText((Join-Path $global:camFixtureState.Stage 'app-closed'),'')
  return [pscustomobject]@{ExitCode=0}
 }
 if($FilePath -eq 'explorer.exe'){
  Add-Content -LiteralPath (Join-Path $global:camFixtureState.Stage 'trace') 'open'
  [IO.File]::WriteAllText((Join-Path $global:camFixtureState.Stage 'app-running'),'')
  if($global:camFixtureState.Scenario -eq 'success'){
   $log=Join-Path $env:LOCALAPPDATA 'CodexAccountMenu/Original/events.jsonl'
   foreach($pair in @(@('bootstrap','original-plugin-bound-v1'),@('ui','renderer_ready'),@('connection','attached'),@('plugin','enabled'))){
    Add-Content -LiteralPath $log -Value (@{at=[DateTime]::UtcNow.ToString('o');action=$pair[0];result=$pair[1]}|ConvertTo-Json -Compress)
   }
  }
  return
 }
 throw 'Unexpected process invocation'
}
if($Scenario -eq 'restore'){& $Coordinator -Plan $Plan -Worker $Worker -RestartHelper fixture-restart-helper -Restore}
else{& $Coordinator -Plan $Plan -Worker $Worker -RestartHelper fixture-restart-helper}
exit $LASTEXITCODE
`,
    );
    try {
      const r = spawnSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          harness,
          '-Coordinator',
          coordinator,
          '-Plan',
          plan,
          '-Worker',
          worker,
          '-Scenario',
          scenario,
        ],
        {
          encoding: 'utf8',
          windowsHide: true,
          timeout: 20000,
          env: { ...process.env, LOCALAPPDATA: appdata },
        },
      );
      const traceFile = path.join(stage, 'trace');
      const trace = fs.existsSync(traceFile)
        ? fs.readFileSync(traceFile, 'utf8').trim().split(/\r?\n/)
        : [];
      assert.equal(
        r.status,
        ['success', 'restore'].includes(scenario) ? 0 : 1,
        r.stdout + r.stderr,
      );
      if (['preflight-failure', 'authorization-cancelled', 'access-denied'].includes(scenario)) {
        assert.deepEqual(trace, ['authorize']);
        assert.ok(fs.existsSync(path.join(stage, 'app-running')));
      } else if (scenario === 'startup-failure') {
        assert.deepEqual(trace, ['authorize', 'close', 'open', 'close', 'open']);
        assert.equal(
          JSON.parse(fs.readFileSync(path.join(stage, 'receipt.json'), 'utf8')).state,
          'restored',
        );
      } else {
        assert.deepEqual(trace, ['authorize', 'close', 'open']);
        assert.ok(fs.existsSync(path.join(stage, 'app-running')));
      }
    } finally {
      assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
      assert.ok(path.basename(root).startsWith('cam-coordinator-'));
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}

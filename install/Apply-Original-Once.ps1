[CmdletBinding()]
param(
  [Parameter(Mandatory=$true)][string]$Plan,
  [Parameter(Mandatory=$true)][string]$Worker,
  [Parameter(Mandatory=$true)][string]$RestartHelper,
  [switch]$Restore
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$Plan = [IO.Path]::GetFullPath($Plan)
$stage = Split-Path -Parent $Plan
$stateRoot = [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'CodexAccountMenu\OriginalPatch'))
if ((Split-Path -Parent $stage) -ne $stateRoot -or -not (Split-Path -Leaf $stage).StartsWith('pending-') -or (Split-Path -Leaf $Plan) -ne 'plan.json') { throw 'Invalid original-patch plan boundary.' }
if ((Get-Item -LiteralPath $stage).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Redirected patch directories are not supported.' }
$planData = Get-Content -LiteralPath $Plan -Raw | ConvertFrom-Json
$statusFile = Join-Path $stage 'coordinator.json'
$resultFile = Join-Path $stage 'worker-result.json'
$elevated = $null
$closedByInstaller = $false
function Save-Phase([string]$Phase) {
  [IO.File]::WriteAllText($statusFile, (@{phase=$Phase;at=[DateTime]::UtcNow.ToString('o')} | ConvertTo-Json -Compress), [Text.UTF8Encoding]::new($false))
  Write-Output $Phase
}
function Original-Running {
  return [bool](Get-CimInstance Win32_Process -Filter "Name='ChatGPT.exe'" | Where-Object { $_.ExecutablePath -eq (Join-Path $planData.root 'ChatGPT.exe') })
}
function Open-Original {
  $package = Get-AppxPackage -Name OpenAI.Codex | Where-Object { $_.PackageFullName -eq $planData.package } | Select-Object -First 1
  if (-not $package) { throw 'The original app was updated; reopen the current app from Start.' }
  $manifest = Get-AppxPackageManifest -Package $package.PackageFullName
  $applicationId = @($manifest.Package.Applications.Application | Where-Object { $_.Executable.Replace('\','/') -eq 'app/ChatGPT.exe' })[0].Id
  if (-not $applicationId) { throw 'Original app launch identity is missing.' }
  Start-Process -FilePath explorer.exe -ArgumentList ('shell:AppsFolder\' + $package.PackageFamilyName + '!' + $applicationId) -WindowStyle Hidden
}
function Close-OriginalNormally {
  if (Original-Running) {
    $helper = Start-Process -FilePath $RestartHelper -ArgumentList @('--close', ('"' + $Plan + '"')) -WindowStyle Hidden -PassThru -Wait
    if ($helper.ExitCode -ne 0) { throw 'The app declined a normal restart. No process was forced to close.' }
    $deadline = [DateTime]::UtcNow.AddSeconds(20)
    while ((Original-Running) -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 250 }
    if (Original-Running) { throw 'The app is still running; no force was used.' }
    $script:closedByInstaller = $true
  }
}
function Worker-Result {
  if (Test-Path -LiteralPath $resultFile) {
    try { return Get-Content -LiteralPath $resultFile -Raw | ConvertFrom-Json } catch {}
  }
  return $null
}
try {
  if (Test-Path -LiteralPath (Join-Path $stage 'cancel')) { throw 'Installation was cancelled before authorization.' }
  foreach ($name in @('worker-result.json','startup-ok','startup-failed')) {
    $file = Join-Path $stage $name
    if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force }
  }
  Save-Phase 'awaiting-windows-authorization'
  $operation = if ($Restore) { '--restore' } else { '--apply-guarded' }
  $elevated = Start-Process -FilePath $Worker -Verb RunAs -ArgumentList @($operation, ('"' + $Plan + '"')) -WindowStyle Hidden -PassThru
  # Only close the app after authorization and worker preflight checks.
  $deadline = [DateTime]::UtcNow.AddSeconds(60)
  while (-not $elevated.HasExited) {
    $result = Worker-Result
    if ($result.phase -in @('ready-for-app-close','files-patched','complete')) { break }
    if ([DateTime]::UtcNow -gt $deadline) { throw 'Patch preflight timed out; the app has not been closed.' }
    Start-Sleep -Milliseconds 250
  }
  if ($elevated.HasExited -and $elevated.ExitCode -ne 0) { throw 'Patch preflight failed; see worker-result.json.' }
  if ($result.phase -eq 'ready-for-app-close') {
    Save-Phase 'requesting-normal-app-shutdown'
    Close-OriginalNormally
  }
  while (-not $elevated.HasExited) {
    $result = Worker-Result
    if ($result.phase -eq 'files-patched') { break }
    Start-Sleep -Milliseconds 250
  }
  if ($Restore) {
    $elevated.WaitForExit()
    if ($elevated.ExitCode -ne 0) { throw 'Restore did not finish; see worker-result.json.' }
    Open-Original
    Save-Phase 'restored-and-original-reopened'
    exit 0
  }
  if ($elevated.HasExited) { throw 'Patch installation did not reach startup verification.' }
  Save-Phase 'reopening-original-for-startup-check'
  $startedAt = [DateTime]::UtcNow
  Open-Original
  $logFile = Join-Path $env:LOCALAPPDATA 'CodexAccountMenu\Original\events.jsonl'
  $healthy = $false
  for ($attempt = 0; $attempt -lt 45; $attempt++) {
    if (Test-Path -LiteralPath $logFile) {
      $events = @(Get-Content -LiteralPath $logFile -Tail 60 | ForEach-Object { try { $_ | ConvertFrom-Json } catch {} } | Where-Object { [DateTime]$_.at -ge $startedAt })
      $boot = $events | Where-Object { $_.action -eq 'bootstrap' -and $_.result -eq 'original-plugin-bound-v1' }
      $renderer = $events | Where-Object { $_.action -eq 'ui' -and $_.result -eq 'renderer_ready' }
      $attached = $events | Where-Object { $_.action -eq 'connection' -and $_.result -eq 'attached' }
      $enabled = $events | Where-Object { $_.action -eq 'plugin' -and $_.result -eq 'enabled' }
      if ($boot -and $renderer -and $attached -and $enabled) { $healthy=$true;break }
    }
    if ($elevated.HasExited) { break }
    Start-Sleep -Seconds 1
  }
  if ($healthy) {
    [IO.File]::WriteAllText((Join-Path $stage 'startup-ok'), 'verified loader, renderer, connection and enabled plugin')
    $elevated.WaitForExit()
    if ($elevated.ExitCode -ne 0) { throw 'The worker did not confirm installation.' }
    Save-Phase 'loader-startup-verified-avatar-and-two-account-check-pending'
    exit 0
  }
  Save-Phase 'startup-check-failed-restoring'
  Close-OriginalNormally
  [IO.File]::WriteAllText((Join-Path $stage 'startup-failed'), 'startup not verified')
  $elevated.WaitForExit()
  $receiptFile = Join-Path $stage 'receipt.json'
  if (Test-Path -LiteralPath $receiptFile) {
    $receipt = Get-Content -LiteralPath $receiptFile -Raw | ConvertFrom-Json
    if ($receipt.state -eq 'restored') { Open-Original; Save-Phase 'startup-failed-backup-restored-original-reopened'; exit 1 }
  }
  throw 'Automatic restore has not been confirmed; retain the backup and installation record.'
} catch {
  [IO.File]::WriteAllText((Join-Path $stage 'cancel'), '')
  $result = Worker-Result
  if ($result.phase -eq 'files-patched') { [IO.File]::WriteAllText((Join-Path $stage 'startup-failed'), 'coordinator failed') }
  if ($elevated -and -not $elevated.HasExited) { $elevated.WaitForExit() }
  if ($closedByInstaller -and -not (Original-Running)) {
    $receiptFile = Join-Path $stage 'receipt.json'
    $receipt = if (Test-Path -LiteralPath $receiptFile) { Get-Content -LiteralPath $receiptFile -Raw | ConvertFrom-Json } else { $null }
    if (-not $receipt -or $receipt.state -in @('restored','rolled-back')) { Open-Original }
  }
  Save-Phase 'cancelled-or-failed-see-worker-result'
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}

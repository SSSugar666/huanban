$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $repo
try {
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Install Node.js 22.22+ first.' }
  & npm.cmd ci --ignore-scripts --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
  & (Join-Path $PSScriptRoot 'Build-Runtime-Package.ps1') -OutputDirectory (Join-Path $repo ('dist\source-build-' + [Guid]::NewGuid().ToString('N')))
  if (-not $?) { throw 'Runtime integration installer build failed.' }
  Write-Output 'Use the generated Runtime preview installer. No original application files were changed by this build step.'
} finally { Pop-Location }

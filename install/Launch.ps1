$ErrorActionPreference = 'Stop'
$data = Join-Path $env:LOCALAPPDATA 'CodexAccountMenu'
$app = Join-Path $env:LOCALAPPDATA 'Programs\CodexAccountMenu\ChatGPT.exe'
if (-not (Test-Path -LiteralPath $app)) { throw 'Please install Codex Account Menu first.' }
$env:CAM_DATA_DIR = $data
$env:CODEX_HOME = Join-Path $data 'home'
$env:CODEX_SQLITE_HOME = Join-Path $data 'home'
$env:CODEX_SPARKLE_ENABLED = 'false'
Remove-Item Env:OPENAI_API_KEY,Env:CODEX_API_KEY,Env:CODEX_ACCESS_TOKEN -ErrorAction SilentlyContinue
Start-Process -FilePath $app -ArgumentList @("--user-data-dir=`"$data\ui`"")

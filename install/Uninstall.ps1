[CmdletBinding(SupportsShouldProcess)]
param()
$ErrorActionPreference = 'Stop'
$programs = [IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'Programs'))
$target = [IO.Path]::GetFullPath((Join-Path $programs 'CodexAccountMenu'))
if ((Split-Path -Parent $target) -ne $programs -or (Split-Path -Leaf $target) -ne 'CodexAccountMenu') { throw 'Invalid uninstall boundary.' }
if (Test-Path -LiteralPath $target) {
  if ((Get-Item -LiteralPath $target).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Refusing a redirected install directory.' }
  $running = Get-CimInstance Win32_Process -Filter "Name='ChatGPT.exe'" | Where-Object { $_.ExecutablePath -eq (Join-Path $target 'ChatGPT.exe') }
  if ($running) { throw 'Close the Account Menu app first. Tasks will not be interrupted.' }
  if ($PSCmdlet.ShouldProcess($target, 'Remove Account Menu app copy; keep encrypted accounts')) {
    Remove-Item -LiteralPath $target -Recurse -Force
  }
}
$shell = New-Object -ComObject WScript.Shell
foreach ($folder in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
  $shortcut = Join-Path $folder 'Codex 账号菜单.lnk'
  if (Test-Path -LiteralPath $shortcut) {
    $link = $shell.CreateShortcut($shortcut)
    if ($link.Arguments -like '*CodexAccountMenu\Launch.ps1*' -and $PSCmdlet.ShouldProcess($shortcut, 'Remove managed shortcut')) {
      Remove-Item -LiteralPath $shortcut
    }
  }
}
Write-Output 'Application removed. Encrypted accounts are retained in %LOCALAPPDATA%\CodexAccountMenu.'

[CmdletBinding()]
param([string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
$repo = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
if (-not $OutputDirectory) { $OutputDirectory = Join-Path $repo 'dist' }
$OutputDirectory = [IO.Path]::GetFullPath($OutputDirectory)
$build = Join-Path $repo '.build'
$payload = Join-Path $build ('bundle-' + [Guid]::NewGuid().ToString('N'))
$node = (Get-Command node -ErrorAction Stop).Source
$version = (& $node -p 'process.versions.node').Trim()
if ([version]$version -lt [version]'22.22.0') { throw 'Node.js 22.22+ is required for building.' }
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw '.NET Framework C# compiler is missing.' }
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
function Write-PortableZip([string]$Source, [string]$Destination) {
  $sourceRoot = [IO.Path]::GetFullPath($Source).TrimEnd('\')
  $stream = [IO.File]::Open($Destination, [IO.FileMode]::CreateNew)
  try {
    $archive = [IO.Compression.ZipArchive]::new($stream, [IO.Compression.ZipArchiveMode]::Create, $true)
    try {
      foreach ($file in Get-ChildItem -LiteralPath $sourceRoot -Recurse -File -Force) {
        $relative = $file.FullName.Substring($sourceRoot.Length + 1).Replace('\', '/')
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file.FullName, $relative, [IO.Compression.CompressionLevel]::Optimal) | Out-Null
      }
    } finally { $archive.Dispose() }
  } finally { $stream.Dispose() }
}
New-Item -ItemType Directory -Path $payload, $OutputDirectory -Force | Out-Null
try {
  foreach ($name in @('src', 'tools', 'install', 'docs', 'node_modules', 'package.json', 'package-lock.json', 'README.md', 'LICENSE', 'SECURITY.md', 'THIRD_PARTY_NOTICES.md')) {
    Copy-Item -LiteralPath (Join-Path $repo $name) -Destination $payload -Recurse
  }
  $binLinks = Join-Path $payload 'node_modules\.bin'
  if (Test-Path -LiteralPath $binLinks) {
    $resolved = [IO.Path]::GetFullPath($binLinks)
    if (-not $resolved.StartsWith($payload + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid bundle boundary.' }
    Remove-Item -LiteralPath $resolved -Recurse -Force
  }
  $runtime = Join-Path $payload 'runtime'
  New-Item -ItemType Directory -Path $runtime | Out-Null
  Copy-Item -LiteralPath $node -Destination (Join-Path $runtime 'node.exe')
  Invoke-WebRequest -Uri ('https://raw.githubusercontent.com/nodejs/node/v' + $version + '/LICENSE') -UseBasicParsing -TimeoutSec 30 -OutFile (Join-Path $runtime 'LICENSE')
  $bin = Join-Path $payload 'bin'
  New-Item -ItemType Directory -Path $bin | Out-Null
  & $compiler /nologo /target:winexe /platform:x64 /optimize+ /utf8output /reference:System.Web.Extensions.dll ('/out:' + (Join-Path $bin 'PatchWorker.exe')) (Join-Path $PSScriptRoot 'PatchWorker.cs')
  if ($LASTEXITCODE -ne 0) { throw 'Patch worker compilation failed.' }
  & $compiler /nologo /target:winexe /platform:x64 /optimize+ /utf8output /reference:System.Management.dll /reference:System.Web.Extensions.dll /reference:System.Windows.Forms.dll /reference:System.Drawing.dll ('/out:' + (Join-Path $bin 'RestartOriginal.exe')) (Join-Path $PSScriptRoot 'RestartOriginal.cs')
  if ($LASTEXITCODE -ne 0) { throw 'Restart helper compilation failed.' }
  $restartReport = Join-Path $build 'restart-self-test-bundle.json'
  $restartTest = Start-Process -FilePath (Join-Path $bin 'RestartOriginal.exe') -ArgumentList @('--self-test', ('"' + $restartReport + '"')) -WindowStyle Hidden -Wait -PassThru
  if ($restartTest.ExitCode -ne 0) { throw 'Normal restart and refusal self-test failed.' }
  Get-Content -LiteralPath $restartReport
  $workerTestFile = Join-Path $build 'worker-self-test-bundle.bin'
  $workerTest = Start-Process -FilePath (Join-Path $bin 'PatchWorker.exe') -ArgumentList @('--self-test', ('"' + $workerTestFile + '"')) -WindowStyle Hidden -Wait -PassThru
  if ($workerTest.ExitCode -ne 0) { throw 'Patch worker file recovery self-test failed.' }
  & $node (Join-Path $repo 'tools\package-manifest.mjs') --create $payload
  if ($LASTEXITCODE -ne 0) { throw 'Manifest generation failed.' }
  & (Join-Path $runtime 'node.exe') (Join-Path $payload 'tools\package-manifest.mjs') --verify $payload
  if ($LASTEXITCODE -ne 0) { throw 'Bundle self-check failed.' }
  $zip = Join-Path $build ('payload-' + [Guid]::NewGuid().ToString('N') + '.zip')
  Write-PortableZip $payload $zip
  $hashFile = $zip + '.sha256'
  [IO.File]::WriteAllText($hashFile, (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash, [Text.Encoding]::ASCII)
  $setup = Join-Path $OutputDirectory 'CodexAccountMenu-OriginalPatch-preview.exe'
  & $compiler /nologo /target:winexe /platform:x64 /optimize+ /utf8output "/out:$setup" "/win32manifest:$PSScriptRoot\Setup.manifest" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll "/resource:$zip,Payload.zip" "/resource:$hashFile,Payload.sha256" (Join-Path $PSScriptRoot 'Setup.cs')
  if ($LASTEXITCODE -ne 0) { throw 'Installer compilation failed.' }
  $result = Join-Path $build 'setup-self-test.json'
  $check = Start-Process -FilePath $setup -ArgumentList @('--self-test', ('"' + $result + '"')) -WindowStyle Hidden -Wait -PassThru
  if ($check.ExitCode -ne 0) { throw 'Installer executable self-test failed.' }
  Get-Content -LiteralPath $result
  (Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash | Set-Content -LiteralPath ($setup + '.sha256') -Encoding ASCII
  $pluginRoot = Join-Path $payload 'upload-plugin'
  New-Item -ItemType Directory -Path $pluginRoot | Out-Null
  foreach ($item in Get-ChildItem -LiteralPath (Join-Path $repo 'plugin') -Force) {
    Copy-Item -LiteralPath $item.FullName -Destination $pluginRoot -Recurse
  }
  $pluginBin = Join-Path $pluginRoot 'bin'
  New-Item -ItemType Directory -Path $pluginBin | Out-Null
  Copy-Item -LiteralPath $setup -Destination $pluginBin
  Copy-Item -LiteralPath (Join-Path $repo 'LICENSE') -Destination $pluginRoot
  $pluginZip = Join-Path $OutputDirectory 'codex-account-menu-original-preview.zip'
  if (Test-Path -LiteralPath $pluginZip) { throw 'Output plugin archive already exists; choose a new output directory.' }
  Write-PortableZip $pluginRoot $pluginZip
  (Get-FileHash -LiteralPath $pluginZip -Algorithm SHA256).Hash | Set-Content -LiteralPath ($pluginZip + '.sha256') -Encoding ASCII
  Get-Item -LiteralPath $setup | Select-Object FullName, Length
  Get-Item -LiteralPath $pluginZip | Select-Object FullName, Length
} finally {
  foreach ($ownedFile in @($zip, $hashFile)) {
    if ($ownedFile -and (Test-Path -LiteralPath $ownedFile)) {
      $absolute = [IO.Path]::GetFullPath($ownedFile)
      if ((Split-Path -Parent $absolute) -ne $build -or -not (Split-Path -Leaf $absolute).StartsWith('payload-')) { throw 'Invalid temporary archive boundary.' }
      Remove-Item -LiteralPath $absolute -Force
    }
  }
  # Only the uniquely named build directory created by this invocation is removed.
  $resolved = [IO.Path]::GetFullPath($payload)
  if ((Split-Path -Parent $resolved) -eq $build -and (Split-Path -Leaf $resolved).StartsWith('bundle-') -and (Test-Path -LiteralPath $resolved)) {
    if ((Get-Item -LiteralPath $resolved).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Refusing redirected bundle directory.' }
    Remove-Item -LiteralPath $resolved -Recurse -Force
  }
}

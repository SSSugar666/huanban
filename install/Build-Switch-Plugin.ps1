[CmdletBinding()]
param([string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
$repo = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$build = Join-Path $repo '.build'
$stage = Join-Path $build ('switch-plugin-' + [Guid]::NewGuid().ToString('N'))
$outDir = if ($OutputDirectory) { [IO.Path]::GetFullPath($OutputDirectory) } else { Join-Path $repo 'dist\plugin-bound' }
New-Item -ItemType Directory -Path $stage,$outDir -Force | Out-Null
try {
  foreach ($item in Get-ChildItem -LiteralPath (Join-Path $repo 'plugin') -Force) { Copy-Item -LiteralPath $item.FullName -Destination $stage -Recurse }
  Copy-Item -LiteralPath (Join-Path $repo 'LICENSE') -Destination $stage
  Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
  $zip = Join-Path $outDir 'codex-account-menu-switch-preview.zip'
  $stream = [IO.File]::Open($zip, [IO.FileMode]::CreateNew)
  try {
    $archive = [IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Create,$true)
    try { foreach ($file in Get-ChildItem -LiteralPath $stage -Recurse -File -Force) {
      $name = $file.FullName.Substring($stage.Length + 1).Replace('\','/')
      [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$file.FullName,$name,[IO.Compression.CompressionLevel]::Optimal) | Out-Null
    } } finally { $archive.Dispose() }
  } finally { $stream.Dispose() }
  (Get-FileHash -LiteralPath $zip).Hash | Set-Content -LiteralPath ($zip + '.sha256') -Encoding ASCII
  Get-Item -LiteralPath $zip | Select-Object FullName,Length | ConvertTo-Json
} finally {
  $resolved=[IO.Path]::GetFullPath($stage)
  if ((Split-Path -Parent $resolved) -ne $build -or -not (Split-Path -Leaf $resolved).StartsWith('switch-plugin-')) { throw 'Invalid plugin staging boundary.' }
  if ((Get-Item -LiteralPath $resolved).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Redirected plugin staging is not supported.' }
  Remove-Item -LiteralPath $resolved -Recurse -Force
}

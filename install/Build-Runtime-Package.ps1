[CmdletBinding()]
param([string]$OutputDirectory)
$ErrorActionPreference='Stop'
$repo=[IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
if(-not $OutputDirectory){$OutputDirectory=Join-Path $repo 'dist\v0.6-standalone'}
$OutputDirectory=[IO.Path]::GetFullPath($OutputDirectory)
$build=Join-Path $repo '.build'
$stage=Join-Path $build ('runtime-bundle-'+[Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage,$OutputDirectory -Force|Out-Null
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$node=(Get-Command node).Source
$icon=Join-Path $repo 'assets\huanban.ico'
$brand=Join-Path $repo 'assets\huanban.png'
if(-not(Test-Path -LiteralPath $icon)){throw 'Brand icon missing'}
if([version]((& $node -p 'process.versions.node').Trim()) -lt [version]'22.22.0'){throw 'Node 22.22+ required'}
Add-Type -AssemblyName System.IO.Compression,System.IO.Compression.FileSystem
$src=Join-Path $stage 'src';$bin=Join-Path $stage 'bin';$runtime=Join-Path $stage 'runtime'
New-Item -ItemType Directory -Path $src,$bin,$runtime|Out-Null
foreach($name in @('platform.cjs','runtime-launch.cjs','auto-start.cjs','window-state.cjs','runtime-entry.cjs','runtime-relay.cjs','runtime-service.cjs','runtime-ui.cjs','login-browser.cjs','usage.cjs','controller.cjs','vault.cjs','rpc.cjs','plugin-gate.cjs','plugin-watch.cjs','local-gate.cjs','native-account.cjs','compatibility.cjs','uninstall.cjs','menu.js','dpapi.ps1')){Copy-Item -LiteralPath (Join-Path $repo ('src\'+$name)) -Destination $src}
Copy-Item -LiteralPath $node -Destination (Join-Path $runtime 'node.exe')
$version=(& $node -p 'process.versions.node').Trim()
Invoke-WebRequest -Uri ('https://raw.githubusercontent.com/nodejs/node/v'+$version+'/LICENSE') -UseBasicParsing -OutFile (Join-Path $runtime 'LICENSE') -TimeoutSec 30
Copy-Item -LiteralPath (Join-Path $repo 'LICENSE'),(Join-Path $repo 'THIRD_PARTY_NOTICES.md') -Destination $stage
& $compiler /nologo /target:exe /platform:x64 /optimize+ /reference:System.Security.dll /reference:System.Web.Extensions.dll ('/out:'+(Join-Path $bin 'VaultCrypt.exe')) (Join-Path $PSScriptRoot 'VaultCrypt.cs')
if($LASTEXITCODE){throw 'DPAPI helper build failed'}
& $compiler /nologo /target:exe /platform:x64 /optimize+ /reference:System.Web.Extensions.dll ('/out:'+(Join-Path $bin 'ListenerIdentity.exe')) (Join-Path $PSScriptRoot 'ListenerIdentity.cs')
if($LASTEXITCODE){throw 'Listener identity helper build failed'}
& $compiler /nologo /target:exe /platform:x64 /optimize+ /reference:System.Web.Extensions.dll /reference:System.Management.dll ('/out:'+(Join-Path $bin 'RuntimeHost.exe')) (Join-Path $PSScriptRoot 'RuntimeHost.cs')
if($LASTEXITCODE){throw 'Runtime preparation helper build failed'}
& $compiler /nologo /target:exe /platform:x64 /optimize+ /reference:System.Web.Extensions.dll /reference:System.Management.dll ('/out:'+(Join-Path $bin 'RuntimeShim.exe')) (Join-Path $PSScriptRoot 'RuntimeShim.cs')
if($LASTEXITCODE){throw 'Shim build failed'}
$ownerReport=Join-Path $build 'shim-owner-self-test.json'
$p=Start-Process -FilePath (Join-Path $bin 'RuntimeShim.exe') -ArgumentList @('--owner-self-test',('"'+$ownerReport+'"')) -WindowStyle Hidden -PassThru -Wait
if($p.ExitCode){throw 'Desktop menu ownership self-test failed'}
Get-Content -LiteralPath $ownerReport
& $compiler /nologo /target:exe /platform:x64 /optimize+ /reference:System.Web.Extensions.dll ('/out:'+(Join-Path $bin 'RuntimeAlias.exe')) (Join-Path $PSScriptRoot 'RuntimeAlias.cs')
if($LASTEXITCODE){throw 'Official alias helper build failed'}
& $compiler /nologo /target:winexe /platform:x64 /optimize+ ('/win32icon:'+$icon) /reference:System.Management.dll /reference:System.Web.Extensions.dll /reference:System.Windows.Forms.dll /reference:System.Drawing.dll ('/out:'+(Join-Path $bin 'RestartOriginal.exe')) (Join-Path $PSScriptRoot 'RestartOriginal.cs')
if($LASTEXITCODE){throw 'Normal shutdown helper build failed'}
& $compiler /nologo /target:winexe /platform:x64 /optimize+ ('/win32icon:'+$icon) /reference:System.Web.Extensions.dll /reference:System.Windows.Forms.dll ('/out:'+(Join-Path $stage 'CodexAccountMenu.exe')) (Join-Path $PSScriptRoot 'RuntimeLauncher.cs')
if($LASTEXITCODE){throw 'Launcher build failed'}
& $compiler /nologo /target:winexe /define:CONTROL /platform:x64 /optimize+ ('/win32icon:'+$icon) /reference:Microsoft.CSharp.dll /reference:System.Web.Extensions.dll /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll ('/win32manifest:'+(Join-Path $PSScriptRoot 'Setup.manifest')) ('/resource:'+$brand+',Brand.png') ('/out:'+(Join-Path $stage 'RuntimeControl.exe')) (Join-Path $PSScriptRoot 'RuntimeSetup.cs')
if($LASTEXITCODE){throw 'Status control build failed'}
$controlReport=Join-Path $build 'runtime-control-self-test.json'
$p=Start-Process -FilePath (Join-Path $stage 'RuntimeControl.exe') -ArgumentList @('--feedback-self-test',('"'+$controlReport+'"')) -WindowStyle Hidden -PassThru -Wait
if($p.ExitCode){throw 'Status control feedback self-test failed'}
Get-Content -LiteralPath $controlReport
$connectionReport=Join-Path $build 'runtime-connection-self-test.json'
$p=Start-Process -FilePath (Join-Path $stage 'RuntimeControl.exe') -ArgumentList @('--connection-self-test',('"'+$connectionReport+'"')) -WindowStyle Hidden -PassThru -Wait
if($p.ExitCode){throw 'Automatic connection feedback self-test failed'}
Get-Content -LiteralPath $connectionReport
& $compiler /nologo /target:winexe /platform:x64 /optimize+ ('/win32icon:'+$icon) /reference:System.Web.Extensions.dll /reference:System.Management.dll /reference:System.Windows.Forms.dll ('/out:'+(Join-Path $bin 'RuntimeWatcher.exe')) (Join-Path $PSScriptRoot 'RuntimeWatcher.cs')
if($LASTEXITCODE){throw 'Startup watcher build failed'}
& $compiler /nologo /target:winexe /platform:x64 /optimize+ ('/win32icon:'+$icon) /reference:System.Web.Extensions.dll /reference:System.Management.dll ('/out:'+(Join-Path $bin 'RuntimeWindow.exe')) (Join-Path $PSScriptRoot 'RuntimeWindow.cs')
if($LASTEXITCODE){throw 'Managed window activation helper build failed'}
$watchReport=Join-Path $build 'watcher-self-test.json'
$p=Start-Process -FilePath (Join-Path $bin 'RuntimeWatcher.exe') -ArgumentList @('--self-test',('"'+$watchReport+'"')) -WindowStyle Hidden -PassThru -Wait
if($p.ExitCode){throw 'Startup watcher self-test failed'}
Get-Content -LiteralPath $watchReport
$report=Join-Path $build 'restart-self-test-runtime.json'
$p=Start-Process -FilePath (Join-Path $bin 'RestartOriginal.exe') -ArgumentList @('--self-test',('"'+$report+'"')) -WindowStyle Hidden -PassThru -Wait
if($p.ExitCode){throw 'Normal shutdown self-test failed'}
Get-Content -LiteralPath $report
$zip=Join-Path $build ('runtime-payload-'+[Guid]::NewGuid().ToString('N')+'.zip')
$stream=[IO.File]::Open($zip,[IO.FileMode]::CreateNew)
try{$archive=[IO.Compression.ZipArchive]::new($stream,[IO.Compression.ZipArchiveMode]::Create,$true);try{foreach($f in Get-ChildItem -LiteralPath $stage -Recurse -File -Force){$name=$f.FullName.Substring($stage.Length+1).Replace('\','/');[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$f.FullName,$name,[IO.Compression.CompressionLevel]::Optimal)|Out-Null}}finally{$archive.Dispose()}}finally{$stream.Dispose()}
$hash=$zip+'.sha256';[IO.File]::WriteAllText($hash,(Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash,[Text.Encoding]::ASCII)
$setup=Join-Path $OutputDirectory 'CodexAccountMenu-Runtime-preview.exe'
& $compiler /nologo /target:winexe /platform:x64 /optimize+ ('/win32icon:'+$icon) /reference:Microsoft.CSharp.dll /reference:System.Web.Extensions.dll /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll ('/win32manifest:'+(Join-Path $PSScriptRoot 'Setup.manifest')) ('/resource:'+$brand+',Brand.png') ('/resource:'+$zip+',Payload.zip') ('/resource:'+$hash+',Payload.sha256') ('/out:'+$setup) (Join-Path $PSScriptRoot 'RuntimeSetup.cs')
if($LASTEXITCODE){throw 'Runtime installer build failed'}
$result=Join-Path $build 'runtime-setup-self-test.json';$p=Start-Process -FilePath $setup -ArgumentList @('--self-test',('"'+$result+'"')) -WindowStyle Hidden -PassThru -Wait
if($p.ExitCode){throw 'Runtime installer archive self-test failed'}
Get-Content -LiteralPath $result
$feedbackResult=Join-Path $build 'runtime-feedback-self-test.json';$p=Start-Process -FilePath $setup -ArgumentList @('--feedback-self-test',('"'+$feedbackResult+'"')) -WindowStyle Hidden -PassThru -Wait
if($p.ExitCode){throw 'Runtime installer completion feedback self-test failed'}
Get-Content -LiteralPath $feedbackResult
$installResult=Join-Path $build 'runtime-install-self-test.json';$p=Start-Process -FilePath $setup -ArgumentList @('--install-self-test-fresh',('"'+$installResult+'"')) -WindowStyle Hidden -PassThru -Wait
if($p.ExitCode){throw 'Runtime installer extraction/commit/repeat self-test failed'}
Get-Content -LiteralPath $installResult
(Get-FileHash -LiteralPath $setup -Algorithm SHA256).Hash|Set-Content -LiteralPath ($setup+'.sha256') -Encoding ASCII
[IO.File]::WriteAllText((Join-Path $build 'runtime-bundle-latest.txt'),$stage,[Text.UTF8Encoding]::new($false))
Get-Item -LiteralPath $setup|Select-Object FullName,Length|ConvertTo-Json

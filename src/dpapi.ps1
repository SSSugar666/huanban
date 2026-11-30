$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
try {
  $request = [Console]::In.ReadToEnd() | ConvertFrom-Json
  $entropy = [Text.Encoding]::UTF8.GetBytes('codex-account-menu:credentials:v1')
  $bytes = [Convert]::FromBase64String($request.data)
  if ($request.operation -eq 'protect') {
    $result = [Security.Cryptography.ProtectedData]::Protect($bytes, $entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
  } elseif ($request.operation -eq 'unprotect') {
    $result = [Security.Cryptography.ProtectedData]::Unprotect($bytes, $entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
  } else { throw 'Unknown operation' }
  [Console]::Out.Write([Convert]::ToBase64String($result))
  [Array]::Clear($bytes, 0, $bytes.Length)
} catch {
  [Console]::Error.Write('DPAPI operation failed.'); exit 1
}

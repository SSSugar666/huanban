'use strict';
const path = require('node:path');
const { spawn } = require('node:child_process');
function loginUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw Error('LOGIN_FAILED'); }
  if (typeof value !== 'string' || value.length > 8192 || url.protocol !== 'https:' ||
      url.hostname !== 'auth.openai.com' || (url.port && url.port !== '443') ||
      url.username || url.password || url.hash ||
      !['/oauth/authorize', '/authorize'].includes(url.pathname)) throw Error('LOGIN_FAILED');
  return url.href;
}
// Send the URL over stdin, never interpolate it into PowerShell or cmd text.
// Wait for ShellExecute to return; a successfully spawned helper is not enough.
function openLogin(value, { spawnProcess = spawn, timeout = 12000, platform = process.platform } = {}) {
  const url = loginUrl(value);
  const source = `$ErrorActionPreference='Stop';try{$u=[Uri][Console]::In.ReadToEnd();if($u.Scheme -ne 'https' -or $u.Host -ne 'auth.openai.com' -or $u.UserInfo -or $u.Fragment){exit 2};$p=New-Object Diagnostics.ProcessStartInfo;$p.FileName=$u.AbsoluteUri;$p.UseShellExecute=$true;$p.Verb='open';[Diagnostics.Process]::Start($p)|Out-Null;exit 0}catch{exit 1}`;
  return new Promise((resolve, reject) => {
    let child, settled = false;
    const done = (error) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(Error('BROWSER_OPEN_FAILED')) : resolve(); };
    const timer = setTimeout(() => { child?.kill(); done(true); }, timeout);
    try {
      if(platform==='darwin'){
        child=spawnProcess('/usr/bin/open',[url],{stdio:['ignore','ignore','ignore']});
        child.once('error',()=>done(true));child.once('close',code=>done(code!==0));return;
      }
      if(platform!=='win32')return done(true);
      child = spawnProcess(path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(source, 'utf16le').toString('base64')],
        { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
      child.once('error', () => done(true));
      child.once('close', code => done(code !== 0));
      child.stdin.on('error', () => done(true));
      child.stdin.end(url);
    } catch { done(true); }
  });
}
module.exports = { loginUrl, openLogin };

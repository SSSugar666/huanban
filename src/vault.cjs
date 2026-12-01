'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { NativeRpc } = require('./rpc.cjs');
const {platformPaths}=require('./platform.cjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let nativeAccountProvider;
function setNativeAccountProvider(provider){nativeAccountProvider=provider;}

function root() {
  if (!process.env.CAM_DATA_DIR) throw Error('PRIVATE_HOME_REQUIRED');
  return path.resolve(process.env.CAM_DATA_DIR);
}
function publicVersion() {
  try { const info=fs.statSync(path.join(root(),platformPaths().vault),{bigint:true});return info.ino+':'+info.mtimeNs+':'+info.size; }
  catch(error){if(error.code==='ENOENT')return 'empty';throw error;}
}
function atomic(file, data) {
  const tmp = file + '.' + crypto.randomUUID() + '.tmp';
  try {
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, data);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}
function crypt(operation, data) {
  if (!['win32','darwin'].includes(process.platform)) return Promise.reject(Error('PLATFORM_NOT_IMPLEMENTED'));
  return new Promise((resolve, reject) => {
    const helper = path.join(__dirname, '..', 'bin', platformPaths().vaultHelper);
    const nativeHelper = fs.existsSync(helper);
    if(process.platform==='darwin'&&!nativeHelper)return reject(Error('VAULT_UNAVAILABLE'));
    const proc = spawn(
      nativeHelper ? helper : 'powershell.exe',
      nativeHelper ? [] : [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-EncodedCommand',
        Buffer.from(fs.readFileSync(path.join(__dirname, 'dpapi.ps1'), 'utf8'), 'utf16le').toString(
          'base64',
        ),
      ],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] },
    );
    let output = '',
      size = 0;
    const timer = setTimeout(() => {
      proc.kill();
      reject(Error('VAULT_TIMEOUT'));
    }, 15000);
    proc.stdout.on('data', (chunk) => {
      size += chunk.length;
      if (size > 8 * 1024 * 1024) {
        proc.kill();
        return;
      }
      output += chunk;
    });
    proc.on('error', () => {
      clearTimeout(timer);
      reject(Error('VAULT_UNAVAILABLE'));
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      if (code !== 0 || size > 8 * 1024 * 1024) return reject(Error('VAULT_UNAVAILABLE'));
      try {
        resolve(Buffer.from(output.trim(), 'base64'));
      } catch {
        reject(Error('VAULT_CORRUPT'));
      }
    });
    proc.stdin.end(JSON.stringify({ operation, data: Buffer.from(data).toString('base64') }));
  });
}
async function read() {
  const file = path.join(root(), platformPaths().vault);
  if (!fs.existsSync(file)) return { version: 1, activeId: null, uncertain: false, accounts: [] };
  const raw = fs.readFileSync(file);
  if (raw.length > 8 * 1024 * 1024) throw Error('VAULT_TOO_LARGE');
  const decoded = await crypt('unprotect', raw);
  try {
    const v = JSON.parse(decoded.toString('utf8'));
    if (v.version !== 1 || !Array.isArray(v.accounts) || v.accounts.length > 30) throw Error();
    return v;
  } catch {
    throw Error('VAULT_CORRUPT');
  } finally {
    decoded.fill(0);
  }
}
async function save(value) {
  const raw = Buffer.from(JSON.stringify(value));
  try {
    atomic(path.join(root(), platformPaths().vault), await crypt('protect', raw));
  } finally {
    raw.fill(0);
  }
}
async function locked(callback) {
  const file = path.join(root(), 'vault.lock');
  const started = Date.now();
  let fd;
  while (fd === undefined) {
    try {
      fd = fs.openSync(file, 'wx', 0o600);
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, created: Date.now() }));
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let owner;
      try {
        owner = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch {}
      if (owner?.pid) {
        let alive = true;
        try {
          process.kill(owner.pid, 0);
        } catch (e) {
          if (e.code === 'ESRCH') alive = false;
        }
        if (!alive) {
          try {
            fs.unlinkSync(file);
          } catch {}
          continue;
        }
      }
      if (Date.now() - started > 45000) throw Error('VAULT_BUSY');
      await sleep(80);
    }
  }
  try {
    return await callback();
  } finally {
    fs.closeSync(fd);
    fs.unlinkSync(file);
  }
}
function identity(auth) {
  const token = auth?.tokens?.access_token;
  if (typeof token !== 'string' || token.length > 65536 || !auth.tokens.refresh_token)
    throw Error('SIGN_IN_REQUIRED');
  let claims;
  try {
    claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  } catch {
    throw Error('INVALID_CREDENTIAL');
  }
  const info = claims['https://api.openai.com/auth'] ?? {};
  const accountId = auth.tokens.account_id ?? info.chatgpt_account_id;
  const userId = info.chatgpt_user_id ?? claims.sub;
  const email = claims.email ?? claims['https://api.openai.com/profile']?.email;
  if (!accountId || !userId || !email) throw Error('IDENTITY_UNAVAILABLE');
  return {
    accountId,
    userId,
    email: String(email).slice(0, 320),
    name: String(claims.name ?? email.split('@')[0]).slice(0, 120),
    plan: String(info.chatgpt_plan_type ?? '').slice(0, 80),
    expires: Number(claims.exp ?? 0),
  };
}
function external(auth) {
  const who = identity(auth);
  return {
    type: 'chatgptAuthTokens',
    accessToken: auth.tokens.access_token,
    chatgptAccountId: who.accountId,
    chatgptPlanType: who.plan || null,
  };
}
async function temp(callback) {
  const parent = path.join(root(), 'temp');
  fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
  const dir = fs.mkdtempSync(path.join(parent, process.pid + '-'));
  try {
    return await callback(dir);
  } finally {
    const parentReal = fs.realpathSync(parent),
      dirReal = fs.realpathSync(dir);
    if (
      path.dirname(dirReal) !== parentReal ||
      !path.basename(dirReal).startsWith(process.pid + '-')
    )
      throw Error('TEMP_BOUNDARY');
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
async function freshEntry(value, id, { force = false } = {}) {
  const entry = value.accounts.find((a) => a.id === id);
  if (!entry) throw Error('ACCOUNT_NOT_FOUND');
  if(entry.kind==='native'){
    if(!nativeAccountProvider)throw Error('ORIGINAL_ACCOUNT_UNAVAILABLE');
    return nativeAccountProvider(entry);
  }
  const who = identity(entry.auth);
  if (!force && who.expires > Date.now() / 1000 + 120) return entry;
  return temp(async (home) => {
    fs.writeFileSync(path.join(home, 'auth.json'), JSON.stringify(entry.auth), {
      mode: 0o600,
      flag: 'wx',
    });
    const rpc = new NativeRpc(process.env.CAM_ENGINE_PATH, home);
    try {
      await rpc.initialize();
      await rpc.request('getAuthStatus', { includeToken: false, refreshToken: true });
      const auth = JSON.parse(fs.readFileSync(path.join(home, 'auth.json'), 'utf8'));
      const next = identity(auth);
      if (next.userId !== who.userId || next.accountId !== who.accountId)
        throw Error('IDENTITY_MISMATCH');
      entry.auth = auth;
      entry.profile = next;
      await save(value);
      return entry;
    } finally {
      await rpc.close();
    }
  });
}
async function refresh(params) {
  return locked(async () => {
    const value = await read();
    if (value.uncertain) throw Error('SWITCH_UNCONFIRMED');
    const entry = value.accounts.find((a) => a.id === value.activeId);
    if (!entry) throw Error('SIGN_IN_REQUIRED');
    const who = entry.kind==='native'?entry.profile:identity(entry.auth);
    if (params?.previousAccountId && params.previousAccountId !== who.accountId)
      throw Error('IDENTITY_MISMATCH');
    const fresh = await freshEntry(value, entry.id, { force: true });
    const v = external(fresh.auth);
    return {
      accessToken: v.accessToken,
      chatgptAccountId: v.chatgptAccountId,
      chatgptPlanType: v.chatgptPlanType,
    };
  });
}
module.exports = {
  root,
  setNativeAccountProvider,
  publicVersion,
  atomic,
  crypt,
  read,
  save,
  locked,
  identity,
  external,
  temp,
  freshEntry,
  refresh,
};

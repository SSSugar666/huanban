import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const vault = require('../src/vault.cjs');
test(
  'Windows DPAPI encrypts, authenticates and decrypts without plaintext storage',
  { skip: process.platform !== 'win32' },
  async () => {
    const plain = Buffer.from('synthetic-test-value-only');
    const cipher = await vault.crypt('protect', plain);
    assert.ok(!cipher.includes(plain));
    assert.deepEqual(await vault.crypt('unprotect', cipher), plain);
    const bad = Buffer.from(cipher);
    bad[bad.length - 1] ^= 1;
    await assert.rejects(vault.crypt('unprotect', bad));
  },
);

test('compiled DPAPI helper reads the existing vault format and its output remains backwards compatible',
  {skip:process.platform!=='win32'},async()=>{
    const home=fs.mkdtempSync(path.join(os.tmpdir(),'cam-dpapi-helper-'));
    const helper=path.join(home,'VaultCrypt.exe');
    try{
      const compiler=path.join(process.env.WINDIR,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
      const built=spawnSync(compiler,['/nologo','/target:exe','/platform:x64','/reference:System.Security.dll','/reference:System.Web.Extensions.dll','/out:'+helper,path.resolve('install/VaultCrypt.cs')],{windowsHide:true,encoding:'utf8',timeout:30000});
      assert.equal(built.status,0,built.stdout);
      const run=(operation,bytes)=>spawnSync(helper,[],{windowsHide:true,encoding:'utf8',timeout:5000,input:JSON.stringify({operation,data:bytes.toString('base64')})});
      const plain=Buffer.from('synthetic-existing-vault-format');
      const old=await vault.crypt('protect',plain);
      const decoded=run('unprotect',old);assert.equal(decoded.status,0);
      assert.deepEqual(Buffer.from(decoded.stdout,'base64'),plain);
      const encoded=run('protect',plain);assert.equal(encoded.status,0);
      assert.deepEqual(await vault.crypt('unprotect',Buffer.from(encoded.stdout,'base64')),plain);
      const corrupt=Buffer.from(old);corrupt[corrupt.length-1]^=1;
      const failed=run('unprotect',corrupt);assert.notEqual(failed.status,0);assert.equal(failed.stdout,'');
      assert.notEqual(run('unsupported',plain).status,0);
    }finally{
      assert.equal(path.dirname(home),path.resolve(os.tmpdir()));assert.ok(path.basename(home).startsWith('cam-dpapi-helper-'));
      fs.rmSync(home,{recursive:true,force:true});
    }
});
test('atomic write replaces complete content and leaves no temporary file', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cam-atomic-'));
  try {
    const file = path.join(root, 'value');
    vault.atomic(file, 'one');
    vault.atomic(file, 'two');
    assert.equal(fs.readFileSync(file, 'utf8'), 'two');
    assert.deepEqual(fs.readdirSync(root), ['value']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

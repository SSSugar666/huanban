import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {createRequire} from 'node:module';
const {platformPaths}=createRequire(import.meta.url)('../src/platform.cjs');
test('Windows keeps the existing DPAPI file and component conventions',()=>{
 const p=platformPaths({platform:'win32',env:{LOCALAPPDATA:'local'},home:'unused'});
 assert.equal(p.data,path.join('local','CodexAccountMenu'));assert.equal(p.vault,'accounts.dpapi');
 assert.throws(()=>platformPaths({platform:'win32',env:{}}),/LOCAL_APP_DATA_REQUIRED/);
});
test('macOS uses its own support directory and does not reinterpret a Windows vault',()=>{
 const p=platformPaths({platform:'darwin',env:{LOCALAPPDATA:'ignored'},home:'/Users/example'});
 assert.equal(p.data,path.join('/Users/example','Library','Application Support','Huanban'));
 assert.equal(p.vault,'accounts.sealed');assert.equal(p.vaultHelper,'VaultCrypt');
 assert.throws(()=>platformPaths({platform:'linux'}),/PLATFORM_NOT_IMPLEMENTED/);
});

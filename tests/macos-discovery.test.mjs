import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
const {discover}=createRequire(import.meta.url)('../src/macos-discovery.cjs');
test('Mac discovery distinguishes present files from verified usable integration',()=>{
 const app=fs.mkdtempSync(path.join(os.tmpdir(),'huanban-mac-bundle-'));
 fs.mkdirSync(path.join(app,'Contents','MacOS'),{recursive:true});fs.mkdirSync(path.join(app,'Contents','Resources','codex-cli','CodexCLI.app','Contents','MacOS'),{recursive:true});
 for(const file of ['Info.plist','MacOS/Codex','Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'])fs.writeFileSync(path.join(app,'Contents',file),'fixture');
 try{
  const run=(exe)=>{if(exe.endsWith('plutil'))return JSON.stringify({CFBundleExecutable:'Codex',CFBundleIdentifier:'fixture.invalid'});return ''};
  const [report]=discover({platform:'darwin',candidates:[app],run});
  assert.equal(report.enginePresent,true);assert.equal(report.signatureValid,true);
  assert.equal(report.vendorVerified,false);assert.equal(report.runtimeReady,false);
  assert.throws(()=>discover({platform:'darwin',candidates:[app],run:()=>JSON.stringify({CFBundleExecutable:'../../escape'})}),/INVALID_BUNDLE_EXECUTABLE/);
 }finally{fs.rmSync(app,{recursive:true,force:true})}
});

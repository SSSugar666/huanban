import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import {createRequire} from 'node:module';
const {host}=createRequire(import.meta.url)('../src/macos-process.cjs');
const native=process.platform==='darwin'&&process.env.HUANBAN_MAC_KEYCHAIN_TESTS==='1';
test('Mac native identity and listener checks bind the endpoint to PID, birth and loopback address',{skip:!native},async()=>{
  const identity=await host('inspect-process',{pid:process.pid});
  assert.equal(fs.realpathSync(identity.path),fs.realpathSync(process.execPath));
  assert.match(identity.created,/^\d+$/);
  for(const address of ['127.0.0.1','0.0.0.0']){
    const server=net.createServer();
    await new Promise(resolve=>server.listen(0,address,resolve));
    const input={pid:process.pid,created:identity.created,appExe:identity.path,port:server.address().port};
    try{
      if(address==='127.0.0.1')assert.equal((await host('verify-listener',input)).verified,true);
      else await assert.rejects(host('verify-listener',input));
      await assert.rejects(host('verify-listener',{...input,created:'1'}));
      await assert.rejects(host('verify-listener',{...input,appExe:'/not-the-running-app'}));
      await assert.rejects(host('quit',{...input,created:'1'}));
    }finally{await new Promise(resolve=>server.close(resolve))}
  }
});

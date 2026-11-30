import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {restoreResult,waitVisible}=createRequire(import.meta.url)('../src/window-state.cjs');
test('Windows foreground denial is not mistaken for a hidden or frozen window',()=>{
  assert.deepEqual(restoreResult(0),{visible:true,foreground:true});
  assert.deepEqual(restoreResult(4),{visible:true,foreground:false});
});

test('a restored renderer can become visible asynchronously without a false startup failure',async()=>{
  let elapsed=0,reads=0;
  const result=await waitVisible(async()=>++reads===4,{timeoutMs:1000,now:()=>elapsed,pause:async ms=>{elapsed+=ms}});
  assert.equal(result,true);assert.equal(reads,4);assert.equal(elapsed,600);
});

test('a persistently hidden renderer still fails readiness after bounded waiting',async()=>{
  let elapsed=0;
  await assert.rejects(waitVisible(async()=>false,{timeoutMs:500,now:()=>elapsed,pause:async ms=>{elapsed+=ms}}),error=>error.message==='MANAGED_WINDOW_UNRESPONSIVE'&&error.preserveSession);
  assert.equal(elapsed,500);
});
test('missing, hung and unconfirmed windows preserve the existing session instead of falling back to another GUI',()=>{
  for(const code of [1,2,3,5,6,null])assert.throws(()=>restoreResult(code),error=>error.preserveSession===true&&error.message.startsWith('MANAGED_WINDOW_'));
});

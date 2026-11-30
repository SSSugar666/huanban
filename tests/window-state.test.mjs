import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {restoreResult}=createRequire(import.meta.url)('../src/window-state.cjs');
test('Windows foreground denial is not mistaken for a hidden or frozen window',()=>{
  assert.deepEqual(restoreResult(0),{visible:true,foreground:true});
  assert.deepEqual(restoreResult(4),{visible:true,foreground:false});
});
test('missing, hung and unconfirmed windows preserve the existing session instead of falling back to another GUI',()=>{
  for(const code of [1,2,3,5,6,null])assert.throws(()=>restoreResult(code),error=>error.preserveSession===true&&error.message.startsWith('MANAGED_WINDOW_'));
});

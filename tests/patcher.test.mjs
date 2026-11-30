import test from 'node:test';
import assert from 'node:assert/strict';
import * as acorn from 'acorn';
import { attachPatch, refreshPatch } from '../tools/patcher.mjs';
test('attachment discovers connection from semantic property instead of minified names', () => {
  for (const name of ['x', '$abc', 'Connection_17']) {
    const source = `let a={workspaceSwitching:this.workspaceSwitchingEnabled?new Foo(${name},x=>x):void 0};`;
    const result = attachPatch(source);
    assert.ok(result.includes(`?.(${name})`));
    acorn.parse(result, { ecmaVersion: 'latest' });
  }
});
test('missing and ambiguous attachment contracts fail closed', () => {
  assert.throws(() => attachPatch('let x=1;'));
  const s = 'let x={workspaceSwitching:this.workspaceSwitchingEnabled?new Foo(a):void 0};';
  assert.throws(() => attachPatch(s + s));
});
test('refresh response preserves original response sender and request correlation', () => {
  const source =
    'switch(method){case"currentTime/read":reply(kind,{id:requestId,result:{currentTimeAt:1}},params.threadId);break;case"account/chatgptAuthTokens/refresh":case"attestation/generate":break;}';
  const result = refreshPatch(source);
  assert.ok(result.includes('id:requestId,result:tokens'));
  assert.ok(result.includes('cam.refresh') && result.includes('(params)'));
  acorn.parse(result, { ecmaVersion: 'latest' });
});
test('unknown refresh contract fails closed', () => {
  assert.throws(() => refreshPatch('switch(x){case"account/chatgptAuthTokens/refresh":break;}'));
});

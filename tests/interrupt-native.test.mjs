import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { NativeRpc } = require('../src/rpc.cjs');
const { AccountController } = require('../src/controller.cjs');

test('manual interruption stops a real native turn against a loopback-only mock provider',
  { skip: !process.env.CAM_NATIVE_TEST_ENGINE, timeout: 20000 }, async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cam-interrupt-test-'));
    const sockets = new Set();
    const server = http.createServer((req, res) => {
      req.resume();
      if (!req.url?.includes('responses')) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"models":[]}'); return; }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('event: response.created\ndata: {"type":"response.created","response":{"id":"test-response","status":"in_progress","output":[]}}\n\n');
    });
    server.on('connection', socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    fs.writeFileSync(path.join(home, 'config.toml'), `model="gpt-5.1-codex"\nmodel_provider="mock"\nchatgpt_base_url="http://127.0.0.1:9"\nthread_unload_delay_secs=0\n[model_providers.mock]\nname="Local test"\nbase_url="http://127.0.0.1:${server.address().port}/v1"\nwire_api="responses"\nrequires_openai_auth=false\nrequest_max_retries=0\nstream_max_retries=0\n`);
    const rpc = new NativeRpc(process.env.CAM_NATIVE_TEST_ENGINE, home);
    const turns=new Map();
    rpc.listeners.add(event=>{
      const thread=event.params?.threadId,turn=event.params?.turn?.id;
      if(event.method==='turn/started'&&typeof thread==='string'&&typeof turn==='string'){
        if(!turns.has(thread))turns.set(thread,new Set());turns.get(thread).add(turn);
      }
      if(event.method==='turn/completed')turns.get(thread)?.delete(turn);
    });
    const request = rpc.request.bind(rpc);
    rpc.request = async (...args) => {
      try { return await request(...args); }
      catch (error) { error.message = args[0] + ':' + error.code + ':' + error.nativeCode; throw error; }
    };
    try {
      await rpc.initialize();
      const created = await rpc.request('thread/start', { cwd: home, model: 'gpt-5.1-codex', modelProvider: 'mock', approvalPolicy: 'never' });
      const threadId = created.thread.id;
      const turn = await rpc.request('turn/start', { threadId, input: [{ type: 'text', text: 'Local interruption fixture.', text_elements: [] }] });
      for(let i=0;i<50&&!turns.get(threadId)?.has(turn.turn.id);i++)await new Promise(resolve=>setTimeout(resolve,20));
      assert.ok(turns.get(threadId)?.has(turn.turn.id),'native turn-start notification is required');
      const controller = new AccountController({ vault: {}, rpc: (method, params, timeout) => rpc.request(method, params, timeout),runningTurns:id=>turns.has(id)?[...turns.get(id)]:null });
      assert.ok((await controller.activeTurns(threadId)).includes(turn.turn.id));
      await controller.interruptThread(threadId);
      assert.equal((await controller.activeTurns(threadId)).length, 0);
      await rpc.request('thread/unsubscribe', { threadId });
      await controller.waitForUnload();
      assert.equal((await rpc.request('thread/loaded/list', {})).data.length, 0);
    } finally {
      await rpc.close();
      for (const socket of sockets) socket.destroy();
      await new Promise(resolve => server.close(resolve));
      assert.equal(path.dirname(home), path.resolve(os.tmpdir()));
      assert.ok(path.basename(home).startsWith('cam-interrupt-test-'));
      fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

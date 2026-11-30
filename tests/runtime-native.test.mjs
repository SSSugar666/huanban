import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const { RuntimeRelay } = createRequire(import.meta.url)('../src/runtime-relay.cjs');
const { AccountController } = createRequire(import.meta.url)('../src/controller.cjs');
test(
  'runtime relay hot-switches synthetic identities on one installed backend without exposing private replies',
  { skip: !process.env.CAM_NATIVE_TEST_ENGINE },
  async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cam-runtime-native-'));
    fs.writeFileSync(path.join(home, 'config.toml'), 'chatgpt_base_url="http://127.0.0.1:9"\n');
    const child = spawn(
      process.env.CAM_NATIVE_TEST_ENGINE,
      [
        'app-server',
        '--listen',
        'stdio://',
        '-c',
        'analytics.enabled=false',
        '-c',
        'features.apps=false',
        '-c',
        'features.plugins=false',
        '-c',
        'thread_unload_delay_secs=0',
      ],
      {
        env: { ...process.env, CODEX_HOME: home, CODEX_SQLITE_HOME: home },
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore'],
      },
    );
    const input = new PassThrough(),
      output = new PassThrough();
    let visible = '';
    output.on('data', (b) => {
      visible += b;
    });
    const relay = new RuntimeRelay({
      child,
      input,
      output,
      refresh: async () => {
        throw Error('No real credentials');
      },
    });
    const ready = new Promise((resolve, reject) => {
      relay.once('ready', resolve);
      child.once('error', reject);
    });
    const pid = child.pid;
    try {
      input.write(
        JSON.stringify({
          id: 1,
          method: 'initialize',
          params: {
            clientInfo: { name: 'account-menu-runtime-test', version: '0.0.0' },
            capabilities: { experimentalApi: true },
          },
        }) + '\n',
      );
      await ready;
      input.write('{"method":"initialized"}\n');
      let checkedUnload = false;
      for (const name of ['a', 'b', 'a']) {
        const token =
          'e30.' +
          Buffer.from(
            JSON.stringify({
              sub: 'test-' + name,
              email: name + '@example.invalid',
              exp: 9999999999,
              'https://api.openai.com/auth': {
                chatgpt_user_id: 'test-' + name,
                chatgpt_account_id: 'test-workspace-' + name,
              },
            }),
          ).toString('base64url') +
          '.synthetic-invalid-signature';
        const login = await relay.request('account/login/start', {
          type: 'chatgptAuthTokens',
          accessToken: token,
          chatgptAccountId: 'test-workspace-' + name,
          chatgptPlanType: 'plus',
        });
        assert.equal(login.type, 'chatgptAuthTokens');
        const observed = await relay.request('getAuthStatus', {
          includeToken: true,
          refreshToken: false,
        });
        assert.equal(observed.authToken, token);
        assert.equal(child.pid, pid);
        assert.equal(child.exitCode, null);
        assert.ok(!visible.includes(token));
        assert.ok(!visible.includes(relay.prefix));
        if (!checkedUnload) {
          const created = await relay.request('thread/start', {cwd:home,ephemeral:true,model:'gpt-5.1-codex'});
          await relay.request('thread/unsubscribe', {threadId:created.thread.id});
          const controller = new AccountController({vault:{},rpc:(method,params)=>relay.request(method,params)});
          await controller.waitForUnload();
          assert.equal((await relay.request('thread/loaded/list',{})).data.length,0);
          checkedUnload = true;
        }
      }
      assert.equal(fs.existsSync(path.join(home, 'auth.json')), false);
    } finally {
      input.end();
      if (child.exitCode === null)
        await new Promise((resolve) => {
          const timer = setTimeout(() => {
            child.kill();
            resolve();
          }, 3000);
          child.once('close', () => {
            clearTimeout(timer);
            resolve();
          });
        });
      assert.equal(path.dirname(home), path.resolve(os.tmpdir()));
      assert.ok(path.basename(home).startsWith('cam-runtime-native-'));
      fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  },
);

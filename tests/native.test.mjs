import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { NativeRpc } = require('../src/rpc.cjs');
test(
  'installed native engine switches A to B to A without restarting in an isolated offline home',
  { skip: !process.env.CAM_NATIVE_TEST_ENGINE },
  async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cam-native-'));
    fs.writeFileSync(path.join(dir, 'config.toml'), 'chatgpt_base_url="http://127.0.0.1:9"\n');
    const rpc = new NativeRpc(process.env.CAM_NATIVE_TEST_ENGINE, dir);
    const claims = {
      sub: 'test-user',
      email: 'test@example.invalid',
      exp: 9999999999,
      'https://api.openai.com/auth': {
        chatgpt_user_id: 'test-user',
        chatgpt_account_id: 'test-account',
        chatgpt_plan_type: 'plus',
      },
    };
    const token =
      'e30.' +
      Buffer.from(JSON.stringify(claims)).toString('base64url') +
      '.invalid-synthetic-signature';
    try {
      await rpc.initialize();
      const login = await rpc.request('account/login/start', {
        type: 'chatgptAuthTokens',
        accessToken: token,
        chatgptAccountId: 'test-account',
        chatgptPlanType: 'plus',
      });
      assert.equal(login.type, 'chatgptAuthTokens');
      const state = await rpc.request('getAuthStatus', { includeToken: true, refreshToken: false });
      assert.equal(state.authToken, token);
      const pid = rpc.child.pid;
      const otherClaims = {
        ...claims,
        sub: 'test-user-b',
        email: 'b@example.invalid',
        'https://api.openai.com/auth': {
          ...claims['https://api.openai.com/auth'],
          chatgpt_user_id: 'test-user-b',
          chatgpt_account_id: 'test-account-b',
        },
      };
      const otherToken =
        'e30.' +
        Buffer.from(JSON.stringify(otherClaims)).toString('base64url') +
        '.invalid-synthetic-signature';
      for (const [accessToken, chatgptAccountId] of [
        [otherToken, 'test-account-b'],
        [token, 'test-account'],
      ]) {
        const switched = await rpc.request('account/login/start', {
          type: 'chatgptAuthTokens',
          accessToken,
          chatgptAccountId,
          chatgptPlanType: 'plus',
        });
        assert.equal(switched.type, 'chatgptAuthTokens');
        const actual = await rpc.request('getAuthStatus', {
          includeToken: true,
          refreshToken: false,
        });
        assert.equal(actual.authToken, accessToken);
        assert.equal(rpc.child.pid, pid);
        assert.equal(rpc.child.exitCode, null);
      }
      const loaded = await rpc.request('thread/loaded/list', {});
      assert.deepEqual(loaded.data, []);
      assert.equal(
        fs.existsSync(path.join(dir, 'auth.json')),
        false,
        'external credentials must remain in engine memory',
      );
    } finally {
      await rpc.close();
      if (!path.resolve(dir).startsWith(path.resolve(os.tmpdir()) + path.sep))
        throw Error('Invalid temporary boundary');
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
);

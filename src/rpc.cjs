'use strict';
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');

class RpcError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
class NativeRpc {
  constructor(engine, home, { pluginMetadataOnly = false, nativeAuthSourceOnly = false } = {}) {
    this.pending = new Map();
    this.listeners = new Set();
    this.sequence = 0;
    this.closed = false;
    const env = { ...process.env, CODEX_HOME: home, CODEX_SQLITE_HOME: home };
    for (const key of ['OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN', 'CODEX_CLI_PATH'])
      delete env[key];
    const credentialConfig = pluginMetadataOnly || nativeAuthSourceOnly ? [] : ['-c', 'cli_auth_credentials_store="file"'];
    this.child = spawn(
      engine,
      [
        'app-server',
        '--listen',
        'stdio://',
        ...credentialConfig,
        '-c',
        'analytics.enabled=false',
        '-c',
        `features.plugins=${pluginMetadataOnly}`,
        '-c',
        `features.remote_plugin=${pluginMetadataOnly}`,
        '-c',
        'features.apps=false',
      ],
      {
        env,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore'],
      },
    );
    this.lines = createInterface({ input: this.child.stdout });
    this.lines.on('line', (line) => {
      if (line.length > 4 * 1024 * 1024) return;
      let value;
      try {
        value = JSON.parse(line);
      } catch {
        return;
      }
      if (value.method) {
        for (const listener of this.listeners) listener(value);
        return;
      }
      const pending = this.pending.get(value.id);
      if (!pending) return;
      this.pending.delete(value.id);
      clearTimeout(pending.timer);
      if (value.error) {
        const error=new RpcError('RPC_REJECTED', 'Codex 拒绝了账号操作，请重新登录或检查兼容性。');
        error.nativeCode=value.error.code;
        pending.reject(error);
      }
      else pending.resolve(value.result);
    });
    this.child.on('error', () => this.fail());
    this.child.on('exit', () => this.fail());
  }
  fail() {
    this.closed = true;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new RpcError('RPC_CLOSED', '账号登录进程已结束。'));
    }
    this.pending.clear();
  }
  async initialize() {
    await this.request('initialize', {
      clientInfo: { name: 'local_account_menu', version: '0.1.0' },
      capabilities: { experimentalApi: true },
    });
    this.child.stdin.write(JSON.stringify({ method: 'initialized' }) + '\n');
  }
  request(method, params, timeout = 30000) {
    if (this.closed) return Promise.reject(new RpcError('RPC_CLOSED', '账号进程不可用。'));
    return new Promise((resolve, reject) => {
      const id = ++this.sequence;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new RpcError('RPC_TIMEOUT', '操作结果暂时无法确认，请先检查当前账号。'));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(JSON.stringify({ id, method, params }) + '\n', (error) => {
        if (error) {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(new RpcError('RPC_WRITE', '无法连接账号进程。'));
        }
      });
    });
  }
  async close() {
    this.lines.close();
    this.child.stdin.end();
    if (this.child.exitCode === null)
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          this.child.kill();
          resolve();
        }, 2000);
        this.child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    // A descendant can retain an inherited output handle after the native
    // helper exits. This private RPC client is finished; release its pipes so
    // the account operation and its hosting process can actually terminate.
    this.child.stdin.destroy();
    this.child.stdout.destroy();
    this.child.stderr?.destroy();
    this.fail();
  }
}
module.exports = { NativeRpc, RpcError };

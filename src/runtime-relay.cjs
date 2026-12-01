'use strict';
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');

function lines(stream, consume, limit = 32 * 1024 * 1024) {
  let pending = Buffer.alloc(0);
  stream.on('data', (chunk) => {
    pending = Buffer.concat([pending, chunk]);
    if (pending.length > limit) return stream.destroy(Error('FRAME_TOO_LARGE'));
    let index;
    while ((index = pending.indexOf(10)) !== -1) {
      const raw = pending.subarray(0, index + 1);
      pending = pending.subarray(index + 1);
      let message;
      try {
        message = JSON.parse(raw.toString('utf8'));
      } catch {}
      consume(raw, message);
    }
  });
  stream.on('end', () => {
    if (pending.length) consume(pending, undefined);
  });
}
class RuntimeRelay extends EventEmitter {
  constructor({ child, input, output, refresh, admit = async () => {} }) {
    super();
    this.child = child;
    this.output = output;
    this.refresh = refresh;
    this.admit = admit;
    this.pending = new Map();
    this.turns = new Map();
    this.prefix = 'cam-' + crypto.randomBytes(16).toString('hex') + '-';
    this.next = 0;
    this.owned = false;
    this.ready = false;
    this.inputLane = Promise.resolve();
    let initializeId;
    lines(input, (raw, message) => {
      if (message?.method === 'initialize') initializeId = message.id;
      this.inputLane = this.inputLane
        .then(async () => {
          if (
            message?.method &&
            /^(turn\/(start|steer)|thread\/(start|resume|fork|realtime\/start)|account\/(login\/start|logout))$/.test(
              message.method,
            )
          )
            await this.admit();
          if (message?.method === 'turn/start' && typeof message.params?.threadId === 'string')
            this.turns.delete(message.params.threadId);
          await this.write(raw);
        })
        .catch(() => this.emit('fault', 'INPUT_UNAVAILABLE'));
    });
    lines(child.stdout, (raw, message) => {
      const threadId = message?.params?.threadId, turnId = message?.params?.turn?.id;
      if (message?.method === 'turn/started' && typeof threadId === 'string' && typeof turnId === 'string') {
        if (!this.turns.has(threadId)) this.turns.set(threadId, new Set());
        this.turns.get(threadId).add(turnId);
        if (this.turns.size > 1000) this.turns.delete(this.turns.keys().next().value);
      }
      if (message?.method === 'turn/completed' && typeof threadId === 'string' && typeof turnId === 'string')
        this.turns.get(threadId)?.delete(turnId);
      if (message?.method === 'thread/closed' && typeof threadId === 'string') this.turns.delete(threadId);
      if (message && message.id === initializeId && !message.method && message.result) {
        this.ready = true;
        setImmediate(() => this.emit('ready'));
      }
      if (
        typeof message?.id === 'string' &&
        message.id.startsWith(this.prefix) &&
        !message.method
      ) {
        const request = this.pending.get(message.id);
        if (request) {
          this.pending.delete(message.id);
          clearTimeout(request.timer);
          message.error ? request.reject(Error('RPC_REJECTED')) : request.resolve(message.result);
        }
        return;
      }
      if (
        this.owned &&
        message?.method === 'account/chatgptAuthTokens/refresh' &&
        message.id != null
      ) {
        Promise.resolve()
          .then(() => this.refresh(message.params))
          .then(
            (result) => this.writeJson({ id: message.id, result }),
            () =>
              this.writeJson({
                id: message.id,
                error: { code: -32001, message: 'Account authorization needs a new sign-in.' },
              }),
          )
          .catch(() => this.emit('fault', 'REFRESH_REPLY_UNAVAILABLE'));
        return;
      }
      if (
        message?.method === 'account/updated' &&
        message.params &&
        Object.hasOwn(message.params, 'authMode') &&
        message.params.authMode !== 'chatgptAuthTokens'
      )
        this.owned = false;
      if (
        message?.method === 'account/updated' &&
        message.params &&
        Object.hasOwn(message.params, 'authMode')
      )
        this.emit('native-account-change', message.params.authMode);
      if (!output.write(raw)) {
        child.stdout.pause();
        output.once('drain', () => child.stdout.resume());
      }
    });
    input.on('end', () => {
      void this.inputLane.finally(() => child.stdin.end());
    });
    input.on('error', () => this.emit('fault', 'INPUT_UNAVAILABLE'));
    child.stdout.on('error', () => this.emit('fault', 'OUTPUT_UNAVAILABLE'));
    const end=() => {
      if(this.closed)return;
      this.closed = true;
      this.ready = false;
      for (const request of this.pending.values()) {
        clearTimeout(request.timer);
        request.reject(Error('RPC_CLOSED'));
      }
      this.pending.clear();
      this.turns.clear();
      this.emit('closed');
    };
    child.once('exit',end);
    child.once('close',end);
  }
  write(bytes) {
    return new Promise((resolve, reject) =>
      this.child.stdin.write(bytes, (error) => (error ? reject(Error('RPC_WRITE')) : resolve())),
    );
  }
  writeJson(value) {
    return this.write(Buffer.from(JSON.stringify(value) + '\n'));
  }
  request(method, params, timeout = 30000) {
    if (!this.ready || this.closed) return Promise.reject(Error('NO_CONNECTION'));
    return new Promise((resolve, reject) => {
      const id = this.prefix + ++this.next;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(Error('RPC_TIMEOUT'));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      // Set ownership before login can emit a refresh request; keep it for an
      // uncertain result until the actual engine identity is reconciled.
      if (method === 'account/login/start' && params?.type === 'chatgptAuthTokens')
        this.owned = true;
      this.writeJson({ id, method, params }).catch((error) => {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      });
    });
  }
}
module.exports = { RuntimeRelay, lines };

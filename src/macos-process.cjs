'use strict';
const path = require('node:path');
const { spawn } = require('node:child_process');
function host(action, input, { root = path.resolve(__dirname, '..'), spawnProcess = spawn } = {}) {
  if (!['inspect-process', 'inventory', 'verify-listener', 'activate', 'quit'].includes(action))
    return Promise.reject(Error('INVALID_MAC_HOST_ACTION'));
  return new Promise((resolve, reject) => {
    const child = spawnProcess(path.join(root, 'bin', 'RuntimeHost'), [action], {
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    let output = '',
      bytes = 0,
      done = false;
    const finish = (error, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      error ? reject(error) : resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(Error('MAC_HOST_TIMEOUT'));
    }, 5000);
    child.stdout.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > 65536) {
        child.kill();
        finish(Error('MAC_HOST_OUTPUT_LIMIT'));
        return;
      }
      output += chunk;
    });
    child.stdin.on('error', () => {});
    child.once('error', () => finish(Error('MAC_HOST_UNAVAILABLE')));
    child.once('close', (code) => {
      if (code !== 0) return finish(Error('MAC_HOST_REJECTED'));
      try {
        finish(null, JSON.parse(output));
      } catch {
        finish(Error('MAC_HOST_UNREADABLE'));
      }
    });
    child.stdin.end(JSON.stringify(input));
  });
}
function acquireLock(file, { root = path.resolve(__dirname, '..') } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(path.join(root, 'bin', 'RuntimeLock'), [file], {
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    let settled = false,
      output = '';
    const fail = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.stdin.end();
      reject(Error('RUNTIME_LAUNCH_BUSY'));
    };
    const timer = setTimeout(() => {
      child.kill();
      fail();
    }, 5000);
    child.stdin.on('error', () => {});
    child.once('error', fail);
    child.once('exit', fail);
    child.stdout.on('data', (bytes) => {
      if (settled) return;
      output += bytes.toString();
      if (output === 'READY\n') {
        settled = true;
        clearTimeout(timer);
        resolve({
          release: () =>
            new Promise((done) => {
              if (child.exitCode !== null) return done();
              child.once('exit', done);
              child.stdin.end();
            }),
        });
      } else if (output.length > 64) {
        child.kill();
        fail();
      }
    });
  });
}
module.exports = { host, acquireLock };

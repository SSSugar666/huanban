'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function configFingerprint(home) {
  const hash = crypto.createHash('sha256');
  try {
    let relevant = false;
    for (const line of fs.readFileSync(path.join(home, 'config.toml'), 'utf8').split(/\r?\n/)) {
      if (/^\s*\[/.test(line)) relevant = /^\s*\[plugins\./.test(line) && line.includes('codex-account-menu');
      if (relevant) hash.update(line.trim() + '\n');
    }
  } catch { hash.update('state-unreadable'); }
  return hash.digest('hex');
}
function pluginFingerprint(home) {
  const hash=crypto.createHash('sha256');
  hash.update(configFingerprint(home));
  try {
    const cache = path.join(home, 'plugins', 'cache', 'created-by-me-remote', 'codex-account-menu');
    if (fs.existsSync(cache)) for (const version of fs.readdirSync(cache).sort()) {
      const manifest = path.join(cache, version, '.codex-plugin', 'plugin.json');
      if (fs.existsSync(manifest)) hash.update(version).update(fs.readFileSync(manifest));
    }
    else hash.update('no-plugin-cache');
  } catch { hash.update('state-unreadable'); }
  return hash.digest('hex');
}

// Watch directories rather than config.toml itself: editors and the native
// client replace that file atomically, which detaches a file-only watcher.
function watchPluginState(home, { invalidate, refresh, delay = 150 }) {
  const watchers = [];
  let timer,
    closed = false;
  let fingerprint = pluginFingerprint(home);
  let config = configFingerprint(home);
  const changed = () => {
    if (closed) return;
    const next = pluginFingerprint(home);
    if (next === fingerprint) return;
    fingerprint = next;
    const nextConfig=configFingerprint(home);
    // A checkout is not the installation record. Native clients can prune and
    // recreate it while the plugin stays installed. Only an explicit config
    // change invalidates immediately; cache changes trigger an inventory check.
    if(nextConfig!==config){config=nextConfig;invalidate();}
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (!closed) refresh();
    }, delay);
    timer.unref();
  };
  const watch = (dir, options, accept) => {
    try {
      const watcher = fs.watch(dir, options, (_event, file) => {
        if (file == null || accept(String(file))) changed();
      });
      watcher.on('error', changed);
      watchers.push(watcher);
    } catch {
      /* Actions still verify state with the native inventory. */
    }
  };
  watch(home, {}, (name) => name === 'config.toml' || name === 'plugins');
  // The parent watch also survives removal/recreation of cache itself.
  watch(path.join(home, 'plugins'), { recursive: true }, (name) => {
    const parts = name.split(/[\\/]/);
    return parts.includes('codex-account-menu') || name === 'cache';
  });
  // FSEvents can coalesce atomic renames without a usable child filename.
  // Keep a bounded, unreferenced fallback for the installation fingerprint.
  const poll=setInterval(changed,1000);poll.unref();
  return {
    close() {
      closed = true;
      clearTimeout(timer);
      clearInterval(poll);
      for (const watcher of watchers) watcher.close();
    },
  };
}
module.exports = { watchPluginState, pluginFingerprint, configFingerprint };

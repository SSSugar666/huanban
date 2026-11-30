import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const { watchPluginState } = createRequire(import.meta.url)('../src/plugin-watch.cjs');
const until = async (predicate) => {
  const deadline = Date.now() + 4000;
  while (!predicate()) {
    if (Date.now() >= deadline) throw Error('Watch notification not delivered');
    await new Promise((r) => setTimeout(r, 20));
  }
};
test('atomic config replacements keep disabling immediately and then refreshing', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cam-watch-'));
  let invalidations = 0,
    refreshes = 0;
  fs.mkdirSync(path.join(home, 'plugins'));
  const config = path.join(home, 'config.toml');
  fs.writeFileSync(config, '[plugins."codex-account-menu@created-by-me-remote"]\nenabled=true');
  const watcher = watchPluginState(home, {
    invalidate: () => invalidations++,
    refresh: () => refreshes++,
    delay: 25,
  });
  try {
    for (let i = 0; i < 2; i++) {
      const before = refreshes;
      const next = path.join(home, 'next.toml');
      fs.writeFileSync(next, `[plugins."codex-account-menu@created-by-me-remote"]\nenabled=${i === 0 ? 'false' : 'true'}`);
      fs.renameSync(next, config);
      await until(() => refreshes > before);
    }
    assert.ok(invalidations >= 2);
    const before = refreshes;
    watcher.close();
    fs.writeFileSync(config, '[plugins."codex-account-menu@created-by-me-remote"]\nenabled=false');
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(refreshes, before);
  } finally {
    watcher.close();
    assert.equal(path.dirname(home), path.resolve(os.tmpdir()));
    assert.ok(path.basename(home).startsWith('cam-watch-'));
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('unrelated config and identical plugin cache writes do not disable the account menu', async () => {
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'cam-watch-'));
  const config=path.join(home,'config.toml');
  const manifest=path.join(home,'plugins','cache','created-by-me-remote','codex-account-menu','1.0','.codex-plugin','plugin.json');
  fs.mkdirSync(path.dirname(manifest),{recursive:true});fs.writeFileSync(manifest,'{"name":"codex-account-menu"}');
  fs.writeFileSync(config,'model="a"\n[plugins."codex-account-menu@created-by-me-remote"]\nenabled=true\n');
  let invalidations=0,refreshes=0;const watcher=watchPluginState(home,{invalidate:()=>invalidations++,refresh:()=>refreshes++,delay:10});
  try{
    fs.writeFileSync(config,'model="b"\n[plugins."codex-account-menu@created-by-me-remote"]\nenabled=true\n');
    fs.writeFileSync(manifest,'{"name":"codex-account-menu"}');
    await new Promise(r=>setTimeout(r,100));assert.equal(invalidations,0);
    fs.writeFileSync(manifest,'{"name":"codex-account-menu","version":"2"}');await until(()=>refreshes===1);assert.equal(invalidations,0);
    fs.unlinkSync(manifest);await until(()=>refreshes===2);assert.equal(invalidations,0);
    fs.writeFileSync(manifest,'{"name":"codex-account-menu","version":"2"}');await until(()=>refreshes===3);assert.equal(invalidations,0);
  }finally{watcher.close();assert.equal(path.dirname(home),path.resolve(os.tmpdir()));assert.ok(path.basename(home).startsWith('cam-watch-'));fs.rmSync(home,{recursive:true,force:true,maxRetries:10,retryDelay:100});}
});

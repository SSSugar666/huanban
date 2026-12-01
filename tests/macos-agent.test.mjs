import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { registerAgent } = createRequire(import.meta.url)('../src/macos-agent.cjs');
test('launchd handoff waits through transient EIO while preserving other startup failures', async () => {
  let calls = 0,
    waits = 0;
  const run = () => {
    if (++calls < 4) throw Object.assign(Error('handoff'), { exitStatus: 5 });
    return 'registered';
  };
  assert.equal(
    await registerAgent(run, {
      handoff: true,
      delay: async () => {
        waits++;
      },
    }),
    'registered',
  );
  assert.equal(calls, 4);
  assert.equal(waits, 3);
  for (const [handoff, status] of [
    [false, 5],
    [true, 1],
  ]) {
    let attempts = 0;
    await assert.rejects(
      registerAgent(
        () => {
          attempts++;
          throw Object.assign(Error('rejected'), { exitStatus: status });
        },
        { handoff, delay: async () => {} },
      ),
    );
    assert.equal(attempts, 1);
  }
  let attempts = 0;
  await assert.rejects(
    registerAgent(
      () => {
        attempts++;
        throw Object.assign(Error('stuck'), { exitStatus: 5 });
      },
      { handoff: true, delay: async () => {} },
    ),
  );
  assert.equal(attempts, 21);
});

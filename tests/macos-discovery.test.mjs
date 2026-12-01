import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const { discover } = createRequire(import.meta.url)('../src/macos-discovery.cjs');
test('Mac discovery distinguishes present files from verified usable integration', () => {
  const app = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'huanban-mac-bundle-'));
  fs.mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true });
  fs.mkdirSync(
    path.join(app, 'Contents', 'Resources', 'codex-cli', 'CodexCLI.app', 'Contents', 'MacOS'),
    { recursive: true },
  );
  for (const file of [
    'Info.plist',
    'MacOS/Codex',
    'Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex',
  ])
    fs.writeFileSync(path.join(app, 'Contents', file), 'fixture');
  try {
    const run = (exe) => {
      if (exe.endsWith('plutil'))
        return JSON.stringify({
          CFBundleExecutable: 'Codex',
          CFBundleIdentifier: 'fixture.invalid',
        });
      return '';
    };
    const [report] = discover({ platform: 'darwin', candidates: [app], run });
    assert.equal(report.enginePresent, true);
    assert.equal(report.signatureValid, true);
    assert.equal(report.vendorVerified, false);
    assert.equal(report.runtimeReady, false);
    const signed = (exe, args) => {
      if (exe.endsWith('plutil'))
        return JSON.stringify({
          CFBundleExecutable: 'Codex',
          CFBundleIdentifier: 'com.openai.codex',
        });
      if (exe.endsWith('lipo')) return 'arm64';
      if (args.includes('-R'))
        assert.match(args[args.indexOf('-R') + 1], /anchor apple generic.*2DC432GLL2/);
      return '';
    };
    const valid = discover({
      platform: 'darwin',
      arch: 'arm64',
      candidates: [app],
      run: signed,
    })[0];
    assert.equal(valid.vendorVerified, true);
    assert.equal(valid.supportedArchitecture, true);
    assert.equal(valid.runtimeReady, false);
    const intel = discover({ platform: 'darwin', arch: 'x64', candidates: [app], run: signed })[0];
    assert.equal(intel.supportedArchitecture, false);
    const wrongVendor = discover({
      platform: 'darwin',
      arch: 'arm64',
      candidates: [app],
      run: (exe, args) => {
        if (args.includes('-R')) throw Error('wrong team');
        return signed(exe, args);
      },
    })[0];
    assert.equal(wrongVendor.vendorVerified, false);
    assert.throws(
      () =>
        discover({
          platform: 'darwin',
          candidates: [app],
          run: () => JSON.stringify({ CFBundleExecutable: '../../escape' }),
        }),
      /INVALID_BUNDLE_EXECUTABLE/,
    );
  } finally {
    fs.rmSync(app, { recursive: true, force: true });
  }
});

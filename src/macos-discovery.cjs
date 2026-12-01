'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { execFileSync } = require('node:child_process');
function discover({
  platform = process.platform,
  arch = process.arch,
  home = os.homedir(),
  candidates,
  run = execFileSync,
} = {}) {
  if (platform !== 'darwin') throw Error('MACOS_REQUIRED');
  const apps =
    candidates ||
    ['/Applications', path.join(home, 'Applications')].flatMap((base) =>
      ['Codex.app', 'ChatGPT.app'].map((name) => path.join(base, name)),
    );
  return apps
    .filter((app) => fs.existsSync(path.join(app, 'Contents', 'Info.plist')))
    .map((app) => {
      const base = path.resolve(app),
        plist = path.join(base, 'Contents', 'Info.plist');
      const info = JSON.parse(
        run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', plist], {
          encoding: 'utf8',
          timeout: 3000,
          maxBuffer: 1024 * 1024,
        }),
      );
      const name = info.CFBundleExecutable;
      if (typeof name !== 'string' || !name || name === '.' || name === '..' || /[\\/]/.test(name))
        throw Error('INVALID_BUNDLE_EXECUTABLE');
      const appExe = path.join(base, 'Contents', 'MacOS', name),
        engine = path.join(
          base,
          'Contents',
          'Resources',
          'codex-cli',
          'CodexCLI.app',
          'Contents',
          'MacOS',
          'codex',
        );
      const regular = (file) => {
        try {
          return fs.lstatSync(file).isFile() && !fs.lstatSync(file).isSymbolicLink();
        } catch {
          return false;
        }
      };
      let signatureValid = false,
        verificationStage = 'bundle-signature';
      try {
        run('/usr/bin/codesign', ['--verify', '--deep', '--strict', base], {
          stdio: 'ignore',
          timeout: 30000,
        });
        signatureValid = true;
      } catch {}
      let vendorVerified = false,
        supportedArchitecture = false;
      if (
        signatureValid &&
        info.CFBundleIdentifier === 'com.openai.codex' &&
        regular(appExe) &&
        regular(engine)
      ) {
        try {
          verificationStage = 'bundle-path';
          for (
            let current = base;
            current !== path.dirname(current);
            current = path.dirname(current)
          )
            if (fs.lstatSync(current).isSymbolicLink()) throw Error('REDIRECTED_BUNDLE');
          const requirement =
            '=anchor apple generic and certificate leaf[subject.OU] = "2DC432GLL2"';
          verificationStage = 'publisher';
          run(
            '/usr/bin/codesign',
            [
              '--verify',
              '--strict',
              '-R',
              requirement + ' and identifier "com.openai.codex"',
              base,
            ],
            { stdio: 'ignore', timeout: 30000 },
          );
          verificationStage = 'engine-publisher';
          run('/usr/bin/codesign', ['--verify', '--strict', '-R', requirement, engine], {
            stdio: 'ignore',
            timeout: 10000,
          });
          vendorVerified = true;
          const expected = arch === 'arm64' ? 'arm64' : arch === 'x64' ? 'x86_64' : null;
          supportedArchitecture =
            !!expected &&
            [appExe, engine].every((file) =>
              String(run('/usr/bin/lipo', ['-archs', file], { encoding: 'utf8', timeout: 3000 }))
                .trim()
                .split(/\s+/)
                .includes(expected),
            );
        } catch {}
      }
      return {
        bundle: base,
        bundleId: info.CFBundleIdentifier || null,
        version: info.CFBundleShortVersionString || null,
        appExe,
        engine,
        supportedArchitecture,
        verificationStage,
        appExecutablePresent: regular(appExe),
        enginePresent: regular(engine),
        signatureValid,
        vendorVerified,
        runtimeReady: false,
        reason: !vendorVerified
          ? 'ORIGINAL_VENDOR_UNVERIFIED'
          : !supportedArchitecture
            ? 'ORIGINAL_ARCHITECTURE_UNAVAILABLE'
            : 'DESKTOP_ATTACHMENT_VALIDATION_REQUIRED',
      };
    });
}
module.exports = { discover };

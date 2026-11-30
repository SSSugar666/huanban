import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export function files(root) {
  const result = [];
  function visit(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) throw Error('Package cannot contain symlinks');
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile()) {
        const name = path.relative(root, full).split(path.sep).join('/');
        if (name === 'bundle-manifest.json') continue;
        result.push({
          name,
          sha256: crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex'),
        });
      }
    }
  }
  visit(root);
  return result.sort((a, b) => a.name.localeCompare(b.name));
}
export function verify(root) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'bundle-manifest.json'), 'utf8'));
  if (manifest.format !== 1 || !Array.isArray(manifest.files))
    throw Error('Invalid bundle manifest');
  const actual = files(root);
  if (JSON.stringify(actual) !== JSON.stringify(manifest.files))
    throw Error('Bundle files do not match their recorded hashes');
  return { verified: true, version: manifest.version, files: actual.length };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(
    process.argv[3] ?? path.dirname(path.dirname(fileURLToPath(import.meta.url))),
  );
  if (process.argv[2] === '--create') {
    const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
    fs.writeFileSync(
      path.join(root, 'bundle-manifest.json'),
      JSON.stringify({ format: 1, version, files: files(root) }, null, 2),
    );
  } else if (process.argv[2] === '--verify') {
    // Also exercise the dependencies used by the installer without installing anything.
    await import('@electron/asar');
    await import('./patcher.mjs');
    await import('./integrity.mjs');
    console.log(JSON.stringify(verify(root)));
  } else throw Error('Use --create or --verify');
}

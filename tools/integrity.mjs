// PE resource validation follows the narrowly scoped, fixed-length update
// described by ugarchance/codex-plus-plus (MIT). No integrity fuse is disabled.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { getRawHeader } from '@electron/asar';
import { NtExecutable, NtExecutableResource } from 'resedit';
export const headerHash = (file) =>
  crypto.createHash('sha256').update(getRawHeader(file).headerString).digest('hex');
export function updateIntegrity(bytes, from, to) {
  if (!/^[a-f0-9]{64}$/.test(to)) throw Error('Invalid integrity hash');
  const resources = NtExecutableResource.from(
    NtExecutable.from(bytes, { ignoreCert: true }),
  ).entries.filter(
    (e) =>
      String(e.type).toUpperCase() === 'INTEGRITY' && String(e.id).toUpperCase() === 'ELECTRONASAR',
  );
  if (resources.length !== 1) throw Error('Unsupported executable integrity resource');
  const blob = Buffer.from(resources[0].bin),
    metadata = JSON.parse(blob.toString('utf8'));
  const entries = metadata.filter((e) => e.file?.replaceAll('\\', '/') === 'resources/app.asar');
  if (
    entries.length !== 1 ||
    entries[0].alg?.toLowerCase() !== 'sha256' ||
    entries[0].value !== from
  )
    throw Error('Source integrity mismatch');
  const offset = bytes.indexOf(blob),
    inner = blob.indexOf(Buffer.from(from));
  if (
    offset < 0 ||
    bytes.indexOf(blob, offset + 1) !== -1 ||
    inner < 0 ||
    blob.indexOf(Buffer.from(from), inner + 1) !== -1
  )
    throw Error('Ambiguous integrity bytes');
  const result = Buffer.from(bytes);
  result.write(to, offset + inner, 'ascii');
  return result;
}
export function updateFile(exe, source, target) {
  fs.writeFileSync(
    exe,
    updateIntegrity(fs.readFileSync(exe), headerHash(source), headerHash(target)),
  );
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyTarget } from '../tools/prepare-release.mjs';

function header(machine = 0x8664, format = 0x20b) {
  const bytes = Buffer.alloc(160);
  bytes.write('MZ'); bytes.writeUInt32LE(80, 0x3c); bytes.write('PE\0\0', 80);
  bytes.writeUInt16LE(machine, 84); bytes.writeUInt16LE(format, 104); return bytes;
}
test('release packaging rejects unavailable platforms rather than relabeling a Windows binary', () => {
  for (const target of ['macos-arm64', 'macos-x64', 'windows-arm64', 'linux-x64', 'unknown'])
    assert.throws(() => verifyTarget(header(), target), /PLATFORM_NOT_RELEASED/);
});
test('the Windows x64 target refuses ARM, 32-bit and malformed executable headers', () => {
  assert.equal(verifyTarget(header(), 'windows-x64').extension, '.exe');
  for (const bytes of [header(0xaa64), header(0x14c, 0x10b), Buffer.from('not an executable')])
    assert.throws(() => verifyTarget(bytes, 'windows-x64'));
  const corrupt = header(); corrupt.writeUInt32LE(0xffffffff, 0x3c);
  assert.throws(() => verifyTarget(corrupt, 'windows-x64'), /INVALID_PE/);
});

// The library index's backup and the files a scan skips (src/store/indexFile.ts): node --test scripts/library.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { backupPath, damagedPath, indexPath, openIndex, REMOVED, stillSkipped, unreadable } from '../src/store/indexFile.ts';

const enc = (x) => new TextEncoder().encode(typeof x === 'string' ? x : JSON.stringify(x));
const disk = (files) => ({
  files,
  read: async (p) => files[p] ?? null,
  write: async (p, b) => { files[p] = b; },
  unpack: async (b) => new TextDecoder().decode(b),
});
const good = { v: 1, matches: [{ key: 'a' }], skipped: {} };

test('a good index is read and backed up', async () => {
  const io = disk({ [indexPath('mine')]: enc(good) });
  assert.equal((await openIndex(io, 'mine')).matches.length, 1);
  assert.deepEqual(io.files[backupPath('mine')], enc(good));
});

test('no index yet is an empty library, and an empty one does not replace the backup', async () => {
  assert.deepEqual((await openIndex(disk({}), 'mine')).matches, []);
  const io = disk({ [indexPath('mine')]: enc({ v: 1, matches: [], skipped: {} }), [backupPath('mine')]: enc(good) });
  await openIndex(io, 'mine');
  assert.deepEqual(io.files[backupPath('mine')], enc(good));
});

for (const [name, bad] of [['damaged', '{"v":1,"mat'], ['of another version', { v: 2, matches: [] }]]) {
  test(`an index that is ${name} is set aside and the backup used`, async (t) => {
    t.mock.method(console, 'error', () => {});
    const io = disk({ [indexPath('mine')]: enc(bad), [backupPath('mine')]: enc(good) });
    assert.equal((await openIndex(io, 'mine', 7)).matches.length, 1);
    assert.deepEqual(io.files[damagedPath('mine', 7)], enc(bad));
  });
}

test('an index that cannot be set aside is not replaced by an empty one', async (t) => {
  t.mock.method(console, 'error', () => {});
  const io = { ...disk({ [indexPath('mine')]: enc('x') }), write: async () => { throw new Error('disk full'); } };
  await assert.rejects(openIndex(io, 'mine'), /disk full/);
});

test('an unreadable file is tried again once the file or the parser changes; a removed one only when the file does', () => {
  const s = { size: 5, error: 'panic', parser: 'p1' };
  assert.equal(stillSkipped(undefined, 5, 'p1'), false);
  assert.equal(stillSkipped(s, 5, 'p1'), true);
  assert.equal(stillSkipped(s, 5, ''), true);
  assert.equal(stillSkipped(s, 6, 'p1'), false);
  assert.equal(stillSkipped(s, 5, 'p2'), false);
  assert.equal(stillSkipped({ size: 5, error: 'panic' }, 5, 'p1'), false);
  assert.equal(stillSkipped({ size: 5, error: REMOVED }, 5, 'p2'), true);
  assert.deepEqual(unreadable({ v: 1, matches: [], skipped: { a: s, b: { size: 1, error: REMOVED } } }).map(([p]) => p), ['a']);
});

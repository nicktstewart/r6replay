// The library index's backup and the files a scan skips (src/store/indexFile.ts, safeFile.ts): npm test
import assert from 'node:assert/strict';
import test from 'node:test';
import { backupPath, damagedPath, indexPath, needs, openIndex, stillSkipped, unreadable } from '../src/store/indexFile.ts';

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
  const s = { why: 'unreadable', size: 5, error: 'panic', parser: 'p1' };
  assert.equal(stillSkipped(undefined, 5, 'p1'), false);
  assert.equal(stillSkipped(s, 5, 'p1'), true);
  assert.equal(stillSkipped(s, 5, ''), true);
  assert.equal(stillSkipped(s, 6, 'p1'), false);
  assert.equal(stillSkipped(s, 5, 'p2'), false);
  assert.equal(stillSkipped({ why: 'unreadable', size: 5, error: 'panic' }, 5, 'p1'), false);
  assert.equal(stillSkipped({ why: 'removed', size: 5 }, 5, 'p2'), true);
  assert.deepEqual(unreadable({ v: 1, matches: [], skipped: { a: s, b: { why: 'removed', size: 1 } } }), [{ path: 'a', error: 'panic' }]);
});

test('an index that cannot be opened now is neither replaced nor taken for an empty one', async () => {
  const io = { ...disk({ [backupPath('mine')]: enc(good) }), read: async () => { throw new Error('in use'); } };
  await assert.rejects(openIndex(io, 'mine'), /in use/);
  assert.deepEqual(Object.keys(io.files), [backupPath('mine')]);
});

test('skipped files of older versions are read as removed or unreadable', async () => {
  const io = disk({ [indexPath('mine')]: enc({ ...good, skipped: { a: { size: 1, error: 'removed from the library' }, b: { size: 2, error: 'panic' } } }) });
  const { skipped } = await openIndex(io, 'mine');
  assert.deepEqual([skipped.a.why, skipped.b.why, skipped.b.error], ['removed', 'unreadable', 'panic']);
});

test('what a stored round needs', () => {
  const r = { rec: {}, file: 'f', parser: 'p1', facts: { v: 3 } };
  assert.equal(needs(r, 'p1', 3), null);
  assert.equal(needs(r, 'p2', 3), 'parse');
  assert.equal(needs({ ...r, missed: 'p2' }, 'p2', 3), null);
  assert.equal(needs({ ...r, missed: 'p2' }, 'p3', 3), 'parse');
  assert.equal(needs({ ...r, missed: 'p2' }, 'p2', 4), 'facts');
  assert.equal(needs({ ...r, rec: null }, 'p2', 4), 'facts');
  assert.equal(needs({ ...r, rec: null, file: null }, 'p2', 4), null);
});

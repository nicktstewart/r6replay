// The app's state machines (src/states.ts): node --test scripts/states.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { Machine } from '../src/machine.ts';
import { ALL, drag, POINTER, press, rigOf } from '../src/states.ts';

for (const [name, { first, moves, ends = [] }] of Object.entries(ALL)) {
  test(`${name}: every state can be reached, and only the last ones have no way out`, () => {
    const seen = new Set([first]);
    for (const k of seen) for (const n of moves[k]) { assert.ok(moves[n], `${k} goes to ${n}, which does not exist`); seen.add(n); }
    assert.deepEqual([...seen].sort(), Object.keys(moves).sort());
    assert.deepEqual(Object.keys(moves).filter((k) => !moves[k].length).sort(), [...ends].sort());
  });
}

test('a move that is not in the table changes nothing and tells nobody', (t) => {
  const said = t.mock.method(console, 'error', () => {});
  const m = new Machine('light', { off: ['on'], on: ['off'] }, { kind: 'off' });
  let told = 0;
  m.subscribe(() => told++);
  const before = m.state;
  assert.equal(m.to({ kind: 'off' }), false);
  assert.equal(m.state, before);
  assert.equal(told, 0);
  assert.equal(said.mock.callCount(), 1);
  assert.equal(m.to({ kind: 'on' }), true);
  assert.equal(told, 1);
});

test('a press is a click until it has moved over 4 px, and stays a drag when it comes back', () => {
  const m = new Machine('pointer', POINTER, { kind: 'up' });
  m.to(press(10, 10));
  m.to(drag(m.state, 13, 10));
  assert.equal(m.state.kind, 'pressed');
  m.to(drag(m.state, 20, 10));
  m.to(drag(m.state, 10, 10));
  assert.equal(m.state.kind, 'dragging');
  assert.ok(m.to({ kind: 'up' }));
});

test('what the 3D camera does', () => {
  assert.equal(rigOf('eyes', 'over', null, true), 'eyes');
  assert.equal(rigOf('eyes', 'over', 'drone', true), 'their lens');
  assert.equal(rigOf('follow', 'pov', 'drone', false), 'over their drone');
  assert.equal(rigOf('follow', 'over', 'camera', true), 'their camera');
  assert.equal(rigOf('drone', 'over', 'camera', true), 'over drone');
  assert.equal(rigOf('drone', 'pov', null, true), 'drone lens');
  assert.equal(rigOf('drone', 'pov', null, false), 'no drone');
});

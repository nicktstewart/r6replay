// The numbers everything else is built on: a round's facts, the scoreboard and the stats export, from a made-up round
// (round.fixture.mjs), and the coaching areas' texts.   npm test
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FACTS_VERSION, isRound, matchOver, roundFacts } from '../src/store/facts.ts';
import { AREAS } from '../src/store/focus.ts';
import { LESSONS } from '../src/store/lessons.ts';
import { isOver, QUIET_S } from '../src/store/life.ts';
import { scoreboard } from '../src/store/match.ts';
import { ADVANCED, buildTables, CORE, STATS_VERSION } from '../src/store/stats.ts';
import { buildExport } from '../src/store/export.ts';
import { aiText, LIMIT } from '../src/store/aiExport.ts';
import { evaluate } from '../src/store/focus.ts';
import { readRound } from '../src/store/roundCheck.ts';
import { peekHits, peekRates, spots } from '../src/store/peeks.ts';
import { exported, round } from './round.fixture.mjs';

const f = roundFacts(round()), who = Object.fromEntries(f.players.map((p) => [p.u, p]));
const match = (...facts) => ({
  key: 'match-1', matchID: 'match-1', time: facts[0].time, map: 'Bank', type: 'Ranked', mode: 'Bomb', rec: 'id-Ann', recName: 'Ann',
  folders: [], over: true, tags: [], added: 0, rounds: facts.map((x, i) => ({ n: i + 1, file: null, rec: null, parser: '', facts: x })),
});

test('the round: map, winner, length and plant', () => {
  assert.equal(isRound(round()), true);
  assert.equal(isRound({ error: 'x' }), false);
  assert.deepEqual([f.v, f.n, f.map, f.win, f.how, f.len, f.plant, f.plantLeft], [FACTS_VERSION, 1, 'Bank', 0, 'KilledOpponents', 41, 20, 160]);
});

test('kills, deaths, headshots and the opening duel', () => {
  assert.deepEqual(f.players.map((p) => [p.u, p.k, p.d, p.hs, p.ek, p.ed]), [
    ['Ann', 1, 1, 1, true, false], ['Bob', 1, 0, 0, false, false], ['Cat', 0, 1, 0, false, true], ['Dan', 1, 1, 0, false, false]]);
  assert.deepEqual([who.Ann.dt, who.Ann.fk, who.Bob.dt], [13, 10, null]);
});

test('a trade counts within 5 seconds, not after', () => {
  assert.equal(who.Cat.tr, true); // Dan, 3 s later
  assert.equal(who.Dan.tw, 1);
  assert.equal(who.Ann.tr, false); // Bob, 27 s later
});

test('clutches, KOST and the plant', () => {
  assert.deepEqual([who.Bob.cv, who.Bob.cw, who.Dan.cv, who.Dan.cw], [1, true, 2, false]);
  assert.deepEqual(f.players.map((p) => p.kost), [true, true, true, true]);
  assert.deepEqual([who.Bob.pl, who.Ann.pl], [true, false]);
});

test('a downed player who is revived did not die; one finished by another is the kill of who downed them', () => {
  const health = [{ username: 'Dan', downs: [{ end: 'finished', tick: 1000 + 3800, weaponName: 'R4-C' }] }, { username: 'Bob', downs: [{ end: 'revived', tick: 1500 }] }];
  const g = roundFacts(round({ health }));
  const p = Object.fromEntries(g.players.map((x) => [x.u, x]));
  assert.equal(p.Bob.d, 0);
  assert.equal(p.Dan.dt, 38);
});

test('a player who left and was replaced is not counted', () => {
  const r = round();
  r.players.push({ ...r.players[2], username: 'Eve', profileID: 'id-Eve', replacedBy: 'Cat' });
  assert.equal(roundFacts(r).players.length, 4);
});

test('a match is over at the winning score, after a quiet time, or when it was not played here', () => {
  const at = (a, b) => ({ ...f, teams: f.teams.map((t, i) => ({ ...t, score: i ? b : a })) });
  assert.deepEqual([[3, 0], [4, 2], [4, 3], [3, 3], [5, 3], [5, 4]].map(([a, b]) => matchOver(at(a, b))), [false, true, false, false, true, true]);
  assert.equal(isOver(at(1, 0), 60, true), false);
  assert.equal(isOver(at(1, 0), QUIET_S + 1, true), true);
  assert.equal(isOver(at(4, 0), 0, true), true);
  assert.equal(isOver(undefined, 0, false), true);
});

test('the scoreboard and the export add up rounds the same way', () => {
  const m = match(f, roundFacts(round({ roundNumber: 1 })));
  const ann = scoreboard(m).teams.flat().find((l) => l.u === 'Ann');
  assert.deepEqual([ann.rounds, ann.k, ann.d, ann.hs, ann.entryK, ann.kost], [2, 2, 2, 2, 2, 1]);
  const { core, rounds } = buildTables([{ space: 'mine', matches: [m] }], new Set(['id-Ann']), true);
  const cell = (k) => core.rows.find((r) => r.includes('Ann'))[core.columns.findIndex((c) => c.key === k)];
  assert.deepEqual(['rounds', 'kills', 'deaths', 'kd', 'opening_kills', 'kost', 'own_account'].map(cell), [2, 2, 2, 1, 2, 1, 1]);
  assert.equal(rounds.rows.length, 8);
});

test('both export files are written', async () => {
  for (const format of ['xlsx', 'csv']) {
    const x = await buildExport([{ space: 'mine', matches: [match(f)] }], { own: new Set(), rounds: true, format, version: 'test', what: 'test', name: 'test' });
    assert.ok(x.blob.size > 1000, `${format}: ${x.blob.size} bytes`);
  }
});

test('the export columns only change with STATS_VERSION', () => {
  for (const s of [CORE, ADVANCED]) assert.equal(new Set(s.map((c) => c.key)).size, s.length, 'two columns with one name');
  const now = createHash('sha256').update([...CORE, ...ADVANCED].map((c) => `${c.group}.${c.key}`).join()).digest('hex').slice(0, 12);
  // columns changed on purpose? raise STATS_VERSION in store/stats.ts, describe them in docs/STATS.md, and put both here
  assert.deepEqual({ version: STATS_VERSION, columns: now }, { version: 2, columns: '930ed6b4f08a' });
});

test('every coaching area has a lesson whose steps point at measures it has', () => {
  assert.equal(new Set(AREAS.map((a) => a.id)).size, AREAS.length);
  assert.deepEqual(Object.keys(LESSONS).sort(), AREAS.map((a) => a.id).sort());
  for (const a of AREAS) for (const s of LESSONS[a.id].steps) if (s.see) assert.ok(a.measures.some((m) => m.id === s.see), `${a.id}: no measure ${s.see}`);
});

test('Japanese texts keep the placeholders of the English ones', () => {
  const ja = JSON.parse(readFileSync(new URL('../src/i18n-ja.json', import.meta.url), 'utf8')), names = (s) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort().join();
  const wrong = Object.entries(ja).filter(([en, x]) => names(x).split(',').some((n) => n && !names(en).includes(n)));
  assert.deepEqual(wrong.map(([en]) => en), []);
});

test('the parser output is checked where it comes in', () => {
  const read = (r) => readRound(JSON.stringify(r));
  assert.deepEqual(read(exported()).gaps, []);
  assert.deepEqual(read(exported({ health: null, shots: [] })).gaps, ['health', 'shots']);
  // left in prep: there is nothing to miss
  assert.deepEqual(read(exported({ matchFeedback: null, movement: null, timeline: null })).gaps, []);
  assert.throws(() => read({ error: 'x' }), /not a round/);
  assert.throws(() => read(exported({ roundNumber: '1' })), /roundNumber is string, not number/);
  assert.throws(() => read(exported({ deaths: [{ username: 'Ann', tick: 1 }, { user: 'Cat', tick: 2 }] })), /deaths\[1\]\.username is missing/);
  const moved = exported();
  delete moved.movement[0].samples[1].x;
  assert.throws(() => read(moved), /movement\[0\]\.samples\[1\]\.x is missing/);
});

test('the text for an AI chat is short, says whose numbers it has, and names no one', () => {
  const many = Array.from({ length: 40 }, (_, k) => match(...[0, 1, 2, 3, 4, 5].map((n) => roundFacts(round({ roundNumber: n })))));
  many.forEach((m, k) => { m.key = `m${k}`; });
  const rows = (mine) => many.flatMap((m) => m.rounds.flatMap((r) => r.facts.players.filter((p) => (p.u === 'Ann') === mine).map((pf) => ({ pf, rf: r.facts, m, r, space: 'mine', party: 'solo' }))));
  const subject = rows(true), lobby = rows(false);
  const text = aiText({ sel: { subject, lobby, matches: many, mates: new Map() }, areas: evaluate(subject, lobby, []), pros: [], what: 'ranked matches', language: 'Japanese' });
  assert.ok(text.length < LIMIT, `${text.length} characters`);
  assert.match(text, /from 40 ranked matches \(240 rounds/);
  assert.match(text, /Answer in Japanese/);
  assert.match(text, /\| Kills per round \| 1\.00 \| 0\.67 \|/);
  assert.doesNotMatch(text, /Ann|Bob|Cat|Dan|id-|undefined|NaN|\{\w+\}/);
});

test('spawn peeks: kills both ways, and fights in which the defender fired', () => {
  const at = (s) => 1000 + s * 100;
  const move = (username, x) => ({ username, samples: [{ tick: at(0), time: 0, x, y: 0, z: 0 }, { tick: at(40), time: 40, x, y: 0, z: 0 }] });
  const duel = (s, defender, shots, attacker, hits = 0) => ({ start: { tick: at(s), time: s }, end: { tick: at(s), time: s }, distance: 1, sides: [{ username: defender, shots, weapon: 'UMP45' }, { username: attacker, shots: 1, hits }] });
  const g = roundFacts(round({
    movement: [move('Ann', 0), move('Bob', 10), move('Cat', 30), move('Dan', 50)],
    // Cat shoots at a wall; Dan trades shots with Bob; Cat only gets shot at; at 16 s it is no spawn peek any more
    duels: [duel(2, 'Cat', 1, 'Bob'), duel(4, 'Dan', 3, 'Bob', 1), duel(5, 'Cat', 0, 'Bob'), duel(16, 'Cat', 5, 'Bob')],
  }));
  const u = (i) => g.players[i].u;
  assert.deepEqual(g.pk.map((p) => [p.t, u(p.d), u(p.a), p.r, p.m, p.w]), [[2, 'Cat', 'Bob', 'o', 20, 'UMP45'], [4, 'Dan', 'Bob', 'o', 40, 'UMP45'], [10, 'Cat', 'Ann', 'd', 30, ''], [13, 'Dan', 'Ann', 'k', 50, '']]);
  const m = [{ m: match(g), space: 'mine' }], me = new Set(['id-Ann']);
  const list = spots(peekHits(m, 'Bank', me));
  // Dan's two fights are one try at one spot; Cat's shot hit nobody and no 3D map says Cat saw Bob, so it is none
  assert.deepEqual(list.map((s) => [s.at[0], s.tries, s.kills, s.deaths, s.caught, s.mine, s.pros]), [[50, 1, 1, 0, 1, 1, 0], [30, 1, 0, 1, 0, 1, 0]]);
  const rates = peekRates([match(g)], 'Bank', me);
  assert.deepEqual([rates.me, rates.others, rates.own], [{ n: 1, died: 1 }, { n: 1, died: 0 }, { tries: 0, kills: 0, deaths: 0 }]);
  assert.equal(roundFacts(round({ matchType: { name: 'TeamDeathmatch' } })).pk, undefined);
});

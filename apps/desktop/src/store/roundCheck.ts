// The one place where r6-dissect's output comes in: every field the numbers are worked out from is looked at once, so a
// parser that changed or misread a round is an error that says where, not numbers that are quietly wrong. No imports:
// scripts/build-tier1-pack.mjs and scripts/round-check.mjs run it directly.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Kind = 'string' | 'number' | 'boolean' | 'object' | 'array';
/** field: its type; "?" at the end when a round can do without it */
type Shape = Record<string, Kind | `${Kind}?`>;

const TOP: Shape = {
  matchID: 'string', timestamp: 'string', recordingProfileID: 'string?', roundNumber: 'number', overtimeRoundNumber: 'number?',
  roundsPerMatch: 'number', roundsPerMatchOvertime: 'number?', map: 'object', matchType: 'object', gamemode: 'object', site: 'string?',
};
const LISTS: Record<string, Shape> = {
  players: { username: 'string', profileID: 'string?', teamIndex: 'number', role: 'string?', operator: 'object?', loadout: 'object?' },
  teams: { name: 'string?', role: 'string?', score: 'number', startingScore: 'number?', won: 'boolean' },
  matchFeedback: { type: 'object', username: 'string?', target: 'string?', tick: 'number?', headshot: 'boolean?' },
  movement: { username: 'string', samples: 'array?' },
  timeline: { type: 'string', tick: 'number', time: 'number' },
  scoreboard: { username: 'string', start: 'object?', end: 'object?' },
  health: { username: 'string', spawn: 'number', damageTaken: 'number', timeline: 'array?', downs: 'array?' },
  deaths: { username: 'string', tick: 'number' },
  shots: { username: 'string', tick: 'number' },
  duels: { sides: 'array', start: 'object' },
  actions: { username: 'string', action: 'string', source: 'string?', start: 'object', end: 'object?' },
  reloads: { username: 'string', slot: 'string', before: 'number?', start: 'object', end: 'object?' },
};
const SAMPLE: Shape = { tick: 'number', time: 'number', x: 'number', y: 'number', z: 'number', yaw: 'number', aimYaw: 'number' };
/** What a round that was played always has: without it the round still counts, but some of its numbers are missing. */
const EXPECTED = ['movement', 'timeline', 'health', 'shots', 'scoreboard', 'actions'] as const;

const kindOf = (v: unknown) => (v === undefined || v === null ? 'missing' : Array.isArray(v) ? 'array' : typeof v);
function check(x: Any, shape: Shape, where: string) {
  for (const [field, want] of Object.entries(shape)) {
    const is = kindOf(x?.[field]), kind = want.replace('?', '');
    if (is !== kind && !(is === 'missing' && want.endsWith('?'))) throw new Error(`unexpected replay data: ${where}${field} is ${is}, not ${kind}`);
  }
}

/** Reads one round export. Throws when it is not a round or a field has another type than the app counts on; `gaps`
 * names the parts a played round should have and this one does not. */
export function readRound(json: string): { round: Any; gaps: string[] } {
  const r = JSON.parse(json) as Any;
  if (!Array.isArray(r?.players) || !Array.isArray(r.teams) || !r.players.length) throw new Error('not a round of a match');
  check(r, TOP, '');
  for (const [name, shape] of Object.entries(LISTS)) {
    const list = r[name];
    if (list === undefined || list === null) continue;
    if (!Array.isArray(list)) throw new Error(`unexpected replay data: ${name} is ${kindOf(list)}, not array`);
    list.forEach((x, i) => check(x, shape, `${name}[${i}].`));
  }
  // the first and last position of each player: thousands in between are written the same way
  for (const [i, m] of ((r.movement ?? []) as Any[]).entries()) {
    const s = m.samples ?? [];
    for (const k of new Set([0, s.length - 1])) if (s[k]) check(s[k], SAMPLE, `movement[${i}].samples[${k}].`);
  }
  const has = (name: string) => (r[name]?.length ?? 0) > 0;
  // a round left in the preparation phase has little in it, and nothing is wrong with that
  const played = has('matchFeedback') || ((r.movement ?? []) as Any[]).some((m) => (m.samples?.at(-1)?.time ?? -1) > 0);
  return { round: r, gaps: played ? EXPECTED.filter((x) => !has(x)) : [] };
}

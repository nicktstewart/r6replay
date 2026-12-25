// A made-up round in the shape r6-dissect exports it (2 v 2, 100 ticks a second), small enough to check by hand. Never
// a real one: exports hold other players' names and account IDs (AGENTS.md).
//   0 s action phase, 10 s Ann kills Cat (headshot), 13 s Dan kills Ann, 20 s Bob plants, 40 s Bob kills Dan, attack wins
const at = (s) => 1000 + s * 100;
const player = (username, teamIndex, role, op) => ({ username, profileID: `id-${username}`, teamIndex, role, operator: { name: op } });
const kill = (s, username, target, more = {}) => ({ type: { name: 'Kill' }, username, target, tick: at(s), ...more });
export const round = (over = {}) => ({
  matchID: 'match-1', timestamp: '2026-01-02T20:00:00Z', recordingProfileID: 'id-Ann', roundNumber: 0,
  roundsPerMatch: 6, roundsPerMatchOvertime: 3, map: { name: 'Bank' }, site: '2F CEO Office', gamemode: { name: 'Bomb' }, matchType: { name: 'Ranked' },
  teams: [{ name: 'YOUR TEAM', role: 'Attack', startingScore: 0, score: 1, won: true, winCondition: 'KilledOpponents' }, { name: 'ENEMY TEAM', role: 'Defense', startingScore: 0, score: 0, won: false }],
  players: [player('Ann', 0, 'Attack', 'Ash'), player('Bob', 0, 'Attack', 'Thermite'), player('Cat', 1, 'Defense', 'Smoke'), player('Dan', 1, 'Defense', 'Mute')],
  timeline: [{ type: 'phase', phase: 'action', tick: at(0), time: 0 }, { type: 'end', tick: at(41), time: 41 }],
  matchFeedback: [kill(10, 'Ann', 'Cat', { headshot: true }), kill(13, 'Dan', 'Ann'), { type: { name: 'DefuserPlantComplete' }, username: 'Bob' }, kill(40, 'Bob', 'Dan')],
  defuserActions: [{ kind: 'plant', completed: true, start: { tick: at(13), phase: 'action', clock: 160 }, end: { tick: at(20) } }],
  ...over,
});

/** The same round with every part a real export has, for the check of the parser's output (src/store/roundCheck.ts). */
export const exported = (over = {}) => {
  const names = ['Ann', 'Bob', 'Cat', 'Dan'], pos = (s) => ({ tick: at(s), time: s, x: 1, y: 2, z: 0, yaw: 0, aimYaw: 0 });
  return round({
    movement: names.map((username) => ({ username, samples: [pos(0), pos(40)] })),
    scoreboard: names.map((username) => ({ username, start: {}, end: {} })),
    health: names.map((username) => ({ username, spawn: 100, damageTaken: 0, timeline: [] })),
    deaths: [{ username: 'Cat', tick: at(10) }], shots: [{ username: 'Ann', tick: at(10) }],
    actions: [{ username: 'Ann', action: 'throw', start: { tick: at(5), time: 5 } }],
    ...over,
  });
};

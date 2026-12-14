// Player rating: one number per player over a set of rounds, about 1.0 for an average player. It weighs kills,
// survival, KOST, untraded opening duels, objective play, multi-kills and clutches, and how the player's kills and
// deaths were traded. Counts are over the same rounds; `rounds` must be the number of rounds played.

export type RatingInputs = {
  rounds: number;
  kills: number;
  deaths: number;
  /** rounds the player was alive at the end */
  survivalRounds: number;
  /** rounds with a kill, objective, survival or trade */
  kostRounds: number;
  /** rounds the player got the opening kill and was not traded back */
  untradedEntryKillRounds: number;
  /** rounds the player died first and was not traded */
  untradedEntryDeathRounds: number;
  /** rounds with a plant or defuse by the player */
  objectiveRounds: number;
  teamKills: number;
  /** pairs of kills within one round: k kills give k(k-1)/2 */
  multiKillPairs: number;
  /** clutches won */
  clutchRounds: number;
  /** sum over clutches won of the number of opponents, squared */
  clutchOpponentsSq: number;
  /** the player's deaths that a teammate traded */
  tradedDeaths: number;
  /** the player's kills that the enemy traded back */
  tradedKills: number;
};

export function playerRating(p: RatingInputs): number {
  if (!p.rounds) return 0;
  // share of deaths traded minus share of kills traded; no kills counts as all kills traded
  const trade = (p.deaths ? p.tradedDeaths / p.deaths : 0) - (p.kills ? p.tradedKills / p.kills : 1);
  return (
    0.08 +
    (0.57 * p.kills +
      0.42 * p.survivalRounds +
      0.51 * p.kostRounds +
      0.18 * p.untradedEntryKillRounds -
      0.17 * p.untradedEntryDeathRounds +
      0.43 * p.objectiveRounds -
      0.3 * p.teamKills +
      0.07 * p.multiKillPairs +
      0.16 * p.clutchRounds +
      0.14 * p.clutchOpponentsSq) /
      p.rounds +
    0.09 * trade
  );
}

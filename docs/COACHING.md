# Coaching: choose a focus, then improve it

How the desktop app turns a player's own replays into coaching. Code: `apps/desktop/src/store/focus.ts`
(areas, ranking, progress), `store/deaths.ts` (the death review), `store/session.ts` (the break reminder),
`store/gunfights.ts` (duels), `store/coach.ts` (metrics, see [PLAYSTYLE.md](PLAYSTYLE.md)), `store/facts.ts`
(what each round stores) and `apps/desktop/sight` (line of sight, space and habits).

There is **one coaching system**: My focus, "What to work on" in Stats and "What stood out" on a match all read the
areas and measures of `focus.ts`. What the measures cover comes from 116 coaching videos by 20 coaches (2026-12-22).

## The idea

- Aim is one part of winning fights. Coaches spend as much time on **positioning, holding crosses and controlling
  space**, and the replay records enough to measure those.
- The player works on **one focus at a time**, chosen by them from a list the app ranks. The app then follows it
  match by match and says whether it is improving.
- Every number is compared with the **lobby** (the other players in the same rounds, about the same level) and,
  when the pro pack is installed, with **pros**.

## The focus loop

1. **Choose.** My focus lists twelve areas: crosshair and aim, peeking and holding angles, right after a fight, player
   count and the clock, crossfires and trading, information, using your gadgets, roaming and the site, the plant,
   kills and damage, being unpredictable, clutches. Each has a plain explanation, one thing to do, a practice note
   and a few words to read before queuing.
2. **Ranking.** Each measure's z against the lobby (positive is better). An area's score is its worst measure's
   gap plus 0.3 of the next, times the area's weight. Up to three areas with a measure at z ≤ −1.5 are
   **Recommended**; an area with a measure at z ≥ 2 and none at z ≤ −1.5 is a **Strength**. Ranked and solo/duo
   matches are used by default when the player has any. A gap under a tenth of the lobby's value, or under 3 points for
   a share, never counts as behind or ahead, however sure it is. The player can say their rank in three steps (Gold
   and lower, Platinum and Emerald, Diamond and up): it weights the areas, and the measures stay the same, because
   coaches give much the same advice at every rank.
3. **After each match.** The match's number for the focus against the player's baseline (their numbers when they
   chose it), every moment it went wrong (each opens the viewer 3 s before the moment), and a trend line with its
   uncertainty.
4. **Verdict.** Rates use the binomial spread at the baseline rate; means use the spread of one match's value
   across the matches before the focus. A measure needs about 60 % of its minimum count before it is judged. The
   area's verdict sums the measures' z over √k: improving at ≥ 1.5, getting worse at ≤ −1.5, and never against the
   direction of the headline number. A measure added after the focus was chosen starts from the rounds before it.

A focus is stored per player in `profiles.json` (`focus` and `focusHistory`), so merging or splitting accounts
keeps each history.

## The death review

For each death to an enemy (`PlayerFacts.dth`, and `dth.sg` with the 3D maps) `store/deaths.ts` lists what a coach
would pause on, each with a weight: sprinting, not facing footsteps, seen by two or more, pushing an enemy who had to
come, killed on the spot of an own kill, looking the wrong way, the same peek twice, reloading, chasing, dying while well
ahead, a low crosshair, standing still in the open, no one in position to trade, gadgets left. Deaths are ranked by the
sum. The weights are a judgement, informed by the win rates below. Each death opens from the player's side or through
the killer's eyes. Stats shows the share of deaths with each reason against the lobby.

Also shown: early shots that hit (a pre-fire or a shot through a wall that found someone, kill or not) as plays worth
repeating.

## Habits

`PlayerFacts.hb` (from the export) and `PlayerFacts.hs3` (r6-sight, `habits.rs`). How the less obvious ones are found:

- **Drones destroyed:** a destroyed drone leaves the world about 3 s after the hit, so the shot is looked for in the
  4.5 s before. 83 % of removed drones have an enemy shot within 0.45 m, against 0.5 % half a minute earlier.
- **Footsteps:** the export's sounds, by the three step sounds r6-rec-reverse identified. They count as heard within
  12 m on foot (walking or running), 18 m (sprinting) or 4 m (crouched), or 5 m straight through a wall or floor, with
  at least three steps in 6 s. **These distances are our estimate, not the game's**, and other noise is not considered.
- **In position to trade:** a teammate saw the killer, was within 10 m on foot, or had a line to them blocked only by
  soft walls (reinforced ones count as hard). Deaths where a teammate saw the killer were traded 25 % of the time,
  within 10 m on foot 9 %, otherwise 4 %.
- **Corner:** the distance from each player to what hid them from each other just before first sight.
- **No cover:** moving inside with an enemy within 20 m and nothing solid within 1.5 m at waist height.
- **Back at the site:** within 15 m on foot of it, 15 s after a minute is left or the plant begins. Left out when an
  attacker is on the player elsewhere.
- **Cameras at round start:** rounds in a stack in which a teammate looked are left out, and shown as a note.
- **Break reminder:** two or more matches in a row half a spread under the player's usual rating, and together 0.8 of a
  spread (at least 0.15) under it, in the session in progress. Wins and losses do not count, nor do custom games.

What it predicted, on 6,932 decided ranked fights with line of sight (2026-12-22; both sides of each fight count):

| | Fights won |
| --- | --- |
| Crosshair within 2° of head height at first sight | 61 % |
| 5 to 10° too low | 51 % |
| 10 to 20° too low | 45 % |
| Sprinting in the half second before | 23 % (52 % otherwise) |
| Within 1 m of the corner, enemy more than twice as far | 46 % (53 % the other way round) |
| Heard them for 1.5 s and faced them / did not | 56 % / 24 % |

Not shown to win more by themselves: a gadget thrown in the 6 s before an attack fight, a camera at round start, a
drone near the entry, and standing still in full view. They stay because every coach teaches them and they are habits,
but their numbers should not be sold as proof.

## Gunfights

Duel numbers from the export's `duels` (r6-dissect): accuracy, first bullet, head hits, crosshair before the first
shot, shooting and hitting first, caught looking away, aiming down sights, one fight at a time, fights taken hurt.
Numbers are pooled over duels, not averaged per round. The lobby is compared by weapon class and pros by gun, both
weighted by the player's own weapon mix, so an SMG player is not measured against rifles.

## Line of sight and space (desktop only)

Computed by `r6-sight` from the 3D level that [r6-maps](https://github.com/nicktstewart/r6-maps) builds from the
player's own Siege install. Levels never leave the computer; only numbers are stored. The web viewer has none of
this.

- **Level:** structure, ground, plates and furniture block sight; glass, railings and decor do not. Soft-wall and
  hatch panels open where the round's holes, charges, shotgun and melee cuts reach them by that time. A barricade
  blocks until it has three cuts.
- **Seeing:** eye at 1.6, 1.1 or 0.35 m by stance, ±0.15 m to the sides, 0.4 m to the lean's side when leaning
  (lean +1 is right of the view). Of fights with a hit, about 80 % have the shooter seeing the target at the first
  shot; most of the rest are shots through walls and floors.
- **Walkable grid:** 1 m cells with 1.45 m headroom, joined where no wall stands and the step is under 0.55 m. Holes
  a body fits through join it from the moment they open; opened hatches are one-way drops.
- **Per fight:** seconds in sight before the fight, view to the enemy at first sight, held still or not, enemies
  seeing the player, teammates covering, and whether that cover is a crossfire (40° or more apart).
- **Per player-round:** enemy-seconds spent on the player (a roamer's value: attackers held away from the site),
  seconds out of the fight, and teammates who died meanwhile.
- **Cost:** about 0.4 s a round. The app fills these in between matches, 150 rounds at a time, newest matches first.

## What replays cannot measure

Comms, mental habits, the quality of a gadget's placement, and map knowledge. Idea for later: with the player's
consent, transcribe their microphone locally and review the callouts.

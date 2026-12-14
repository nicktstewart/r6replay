# Coaching: choose a focus, then improve it

How the desktop app turns a player's own replays into coaching. Code: `apps/desktop/src/store/focus.ts`
(areas, ranking, progress), `store/gunfights.ts` (duels), `store/coach.ts` and `store/rules.ts` (metrics and rules,
see [PLAYSTYLE.md](PLAYSTYLE.md)), `apps/desktop/sight` (line of sight and space).

## The idea

- Aim is one part of winning fights. Coaches spend as much time on **positioning, holding crosses and controlling
  space**, and the replay records enough to measure those.
- The player works on **one focus at a time**, chosen by them from a list the app ranks. The app then follows it
  match by match and says whether it is improving.
- Every number is compared with the **lobby** (the other players in the same rounds, about the same level) and,
  when the pro pack is installed, with **pros**.

## The focus loop

1. **Choose.** The Improve screen lists the focus areas: holding and checking angles, crossfires and trading, which
   fights you take, aim and gunfights, droning and information, using your utility, positioning and space on
   defence, attack plans and the plant, clutches. Each has two to four measures, a plain explanation, one thing to
   do, and a practice note.
2. **Ranking.** Each measure's z against the lobby (positive is better). An area's score is its worst measure's
   gap plus 0.3 of the next, times the area's weight. Up to three areas with a measure at z ≤ −1.5 are
   **Recommended**; an area with a measure at z ≥ 2 and none at z ≤ −1.5 is a **Strength**. Ranked and solo/duo
   matches are used by default when the player has any.
3. **After each match.** The match's number for the focus against the player's baseline (their numbers when they
   chose it), every moment it went wrong (each opens the viewer 3 s before the moment), and a trend line with its
   uncertainty.
4. **Verdict.** Rates use the binomial spread at the baseline rate; means use the spread of one match's value
   across the matches before the focus. A measure needs about 60 % of its minimum count before it is judged. The
   area's verdict sums the measures' z over √k: improving at ≥ 1.5, getting worse at ≤ −1.5.

A focus is stored per player in `profiles.json` (`focus` and `focusHistory`), so merging or splitting accounts
keeps each history.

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
- **Cost:** about 0.4 s a round. The app fills these in between matches, 40 rounds at a time.

## What replays cannot measure

Crosshair placement before the enemy is in sight, comms, mental habits, the quality of a gadget's placement, and
map knowledge.

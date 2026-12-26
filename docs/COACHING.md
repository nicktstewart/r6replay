# Coaching: choose a focus, then improve it

How the desktop app turns a player's own replays into coaching. Code: `apps/desktop/src/store/focus.ts`
(areas, ranking, progress), `store/lessons.ts` (what coaches teach in each area), `store/notes.ts` (round notes and
a match's lesson), `store/deaths.ts` (the death review), `store/session.ts` (the break reminder),
`store/gunfights.ts` (duels), `store/coach.ts` (metrics, see [PLAYSTYLE.md](PLAYSTYLE.md)), `store/facts.ts`
(what each round stores) and `apps/desktop/sight` (line of sight, space and habits).

There is **one coaching system**: My focus, "What to work on" in Stats and "What stood out" on a match all read the
areas and measures of `focus.ts`. What the measures cover and what the lessons teach come from
130 coaching videos by 26 coaches (2026-12-22).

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
2. **Ranking.** Each measure's z against the lobby (positive is better), held back by how steady it is (below). An area's score is its worst proven measure's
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
   area's verdict sums the proven measures' z over √k: improving at ≥ 2, getting worse at ≤ −2, and never against the
   direction of the headline number. A measure added after the focus was chosen starts from the rounds before it.

5. **Context.** A measure marked `context` is shown but never ranked, never in a verdict and lists no moments. Cameras at
   round start is one: a note, not a fault.

**Nobody has to choose.** While the player has not, the app picks the first recommended area (`store/autofocus.ts`, `auto`)
and Home opens with it: one line to hold on to, the number behind it, a moment that shows it, and up to three other areas
that are behind ("Also worth an eye"). The player can switch at any time. A focus the app picked moves on by itself after 8
matches when it has improved, or after 20 when another area is clearly behind; one the player chose never does.
"Let the app choose" gives it back. The notification after a match says how the focus went and what to hold on to next.

## Advice that holds up

A gap to the lobby is advice only when it is the player's own and not luck (`store/steady.ts`, 2026-12-23). Every player's
matches were split in two and the halves compared (421 pros), and the rounds of single matches likewise (1,031 player-matches
of ranked and unranked). That gives each measure the count at which half of the difference between players is real: 10 deaths
for dying with gadgets left, 40 fights for crosshair height, 450 rounds for early deaths for nothing.
Between the two samples the middle is taken: pros are too alike, and one match is too much the same situation.

- **Ranking and "better / worse than the lobby":** z times √(n / (n + that count)).
- **A focus's progress:** the player is measured against what their old number says about them (pulled towards the lobby by
  the same share, with its own uncertainty), not against the number itself. An area is picked when it looks worst, and part of that goes
  away by itself: over 194 pros who chose nothing, the old way called 14 % "improving", this one 4 %.
- **Not the headline:** habits that do not go with winning in ranked rounds never put an area first. They are still shown and
  taught. In 2,901 attack rounds with a fight, those with a drone look before it were won 39 % of the time, the others 49 %;
  drones near the entry 42 % and 47 %; deaths with and without a gadget left 31 % and 31 %. (Rounds in which a
  drone comes first are also slower ones, so this does not say droning is bad.)
- **Raw aim** (the founder's call, 2026-12-23): whether the first shot is on the body is mouse control, which an aim trainer teaches better
  than matches do. It is shown under the steps of Crosshair placement with a link to one Aimlabs task (`AIM_DRILL`: Siege Six
  Shot 1.5x, which Aimlabs recommends for one-taps in Siege), and it is never the reason for a focus, a finding or a weak site
  (`rawAim` in `store/steady.ts`). Where the crosshair was before the shot is game sense and is coached. First shots count only
  when the enemy was in sight; a fight without sight data (no 3D level) is left out, as it could be a pre-fire. Siege does not
  punish shooting on the move the way Counter-Strike does, so no advice tells the player to stop before shooting.
- **Your own recording** (`store/ownview.ts`, 2026-12-23): a replay is recorded by one player's game, which logs that player's shots
  when they fire and what the shots did when the server answers, 20 to 160 ms later. Everyone else's arrive together. So hits by the
  recorder went to a later bullet of the burst, and "first bullet on target" read 12 points low for whoever recorded.
  Checked on 548 rounds that two or three of their players recorded (61 matches, Y10S3 to Y11S1): the same player, the same fights,
  from both recordings, for every measure of the areas, Stats and Gunfights. Off, and corrected:

  | | own recording | another's | corrected |
  | --- | --- | --- | --- |
  | First bullet hit (removed) | 20.3 % | 32.3 % | |
  | First shot on the body (its replacement) | 51 % | 45.0 % | 44.9 % |
  | Shot first | 50.6 % | 46.4 % | 46.5 % |
  | Accuracy in fights | 21.6 % | 23.4 % | 23.1 % |
  | Rounds fired per fight won | 5.70 | 5.07 | 5.09 |
  | Caught looking away | 18.9 % | 20.4 % | 20.3 % |
  | Enemy drones destroyed, a round | 0.70 | 0.66 | 0.66 |

  Shooting first and rounds fired depend on the delay, so each match's is estimated from its own hits (`lg`, `delayOf`; half
  within 13 ms of what the second recording says). With the corrections fitted on half of the matches, the other half came out within 0.5
  points. Everything else was the same both ways or off by less than could matter. Not checked: gadgets, reinforcements, downs and drones
  launched, which those seasons' exports do not have (five people seen both ways in newer ones show no clear difference), and delays over 100 ms.
- **After death and the quiet side** (2026-12-23; 5,946 rounds of organised play, nearly all Y10S3 to Y11S4, and 598 ranked), each against rounds in the
  same state (players left on both sides, planted or not, 30 s of the clock), in points of rounds won:

  | | organised | ranked |
  | --- | --- | --- |
  | Dead defender, all the time on cameras and drones against none | +10.7 ± 1.3 | +15.6 ± 3.5 |
  | Dead attacker, the same | +10.6 ± 1.3 | +2.4 ± 3.6 |
  | Defender who left the quiet side within 12 s against one who stayed | −5.3 ± 1.6 | +5.0 ± 5.6 |
  | of those, towards the push | −6.6 ± 1.7 | +4.0 ± 6.2 |
  | of those, back to the site | −0.6 ± 2.1 | +9.9 ± 6.7 |

  Cameras after death hold up in both on defence, and it is a steady habit (half and half r 0.6 at 14 rounds), so the measure can lead. A part of
  it may be that a team with cameras left is doing better, and players who do it more in their other matches do not win more.
  Going towards the push goes with losing in organised play, going back to the site makes no difference there, and in ranked neither is sure, so it is taught as "back to
  the site" and never leads.
- **What it does not fix:** split in half, 47 % of pros get the same first area from both halves (24 % by chance), and 81 % share one.
  A new focus is a good guess, not a diagnosis.

One match is told in counts ("1 of 3"), not percentages.

## How rounds are lost

`store/losses.ts` puts every lost round into one story, the first that fits: two or more players up at some point
(`thrown`), lost after the own plant, lost after theirs, out of time, behind from the first kill to the end, the first kill given back,
or level late and then lost. Stats shows each share next to that of the opponents' lost rounds in the same matches, which
is what "usual" means here. From 15 lost rounds on. A difference is pointed out only when it is larger than chance.

## Weak sites

`store/sites.ts`: a player has a handful of rounds on a site, and four teammates share every result, so rounds won never count.
A site's score is half the rating of those rounds and half all the measures of the focus areas, against the player's own
usual on that side, pulled towards zero by n / (n + 60).

That pull is strong on purpose. With the matches of 302 pros split in two (2026-12-23), a site's score in one half says nothing about
the other at 3 rounds each (r −0.02, 2,909 sites) and little at 4 to 5 (r 0.07, 274 sites). So a site is called weak only
after many rounds or a very large gap, and the list shows the measure furthest under the usual with a moment to watch,
which is worth more than the order.

## The session

Matches with under two hours between their starts are one session (`sessionReport` in `store/session.ts`). From two matches on, Home
shows the results, the rating against the 30 matches before, up to three measures that were clearly different, and the
lesson that came back in the most rounds.

## Lessons

A number alone teaches nothing, so every area has a lesson (`LESSONS`): why it matters, the steps in the order coaches
teach them, and how many of the 26 coaches do. Each step shows the player's number for the measure that checks it; a
step a replay cannot check says so. Every measure has its own advice and practice routine (`TEACH`, or its entry in
`gunfights.ts`), shown wherever that number is the problem. Texts are our own words, and leave out sound, callouts, map
knowledge and site setups.

## The lesson of a match

The match page and Home open with one thing to take into the next match (`matchLesson`). The reasons of the deaths and the
round notes that are the same habit count together, once a round. Each habit scores its weights, times 1 + 0.25 for every
round after the first, less for the ones nearly every match has (nobody to trade, gadgets or a drone left), and 1.3
times when it belongs to the player's focus. Under a score of 2 there is no lesson. Over 1,024
player-matches with 3D facts for three quarters of the rounds, 87 % had one, and no habit made up more than 22 % of them.

## Only advice that was possible

A reason or a note needs the time it takes to react and act; otherwise it is left out (2026-12-23). Of the 175 ranked deaths
within 5 s of an own kill and 2 m of the spot, 100 came within 1.5 s: those no longer count as staying. Also left out: no one in
position to trade when the death was traded or both died at once; dying while ahead when both died at once; being marked
under 5 s before; gadgets left in the first 15 s and drones in the first 30 s; a flash or trap with under 2 s left, a
missed trade with under 1.5 s, a drone look with under 20 s, and being passive with under 15 s.

## Round notes

Besides the deaths, each round lists up to two things to do differently and two worth repeating, each at its own time
(`roundNotes`). Good ones: trades, kills behind a drone, a flash or a trap, killing the planter, early shots that hit.
Fights that were won in sight of two enemies or out of a sprint are shown as a gamble: coaches judge the decision, not the
result.

## Coaching events

`PlayerFacts.ev` keeps the moments themselves, so that a measure opens at the right second and not at the player's
death. The kinds below were checked by hand on random moments against the export
(2026-12-23). Trades, flashes, traps and the passive note reuse the rules of the older counts and only add the time.

- **Spotted (`sp`):** the enemy's spotted marker on the player (10 of 10 right), outside a fight and 20 s apart. Moved: 3 m
  or more from there after 8 s.
- **Drone looks (`dl`):** off an own drone that moved during the look and is 8 m or more away. Went there: 3 m or more
  closer within 20 s (10 of 10). A drone left to watch a flank can count as "did not go".
- **Standing still (`id`):** attack, before the plant, 10 s within 1.5 m, off cameras and gadgets (8 of 8 plausible after the fix). The first version also
  caught players holding an angle on an enemy next to them, so an enemy within 12 m now rules it out. Holding a flank
  or a long line still looks the same: the app says so.
- **Drones unused:** two minus the drones that were out, plus the ones picked up again (16 of 16 plausible), from 30 s in.
  Twitch is left out.
- **Defuser:** the export's carrier, dead with it, and the metres to the nearest living teammate (10 of 10).
- **Quiet side (`qs`):** defence, a teammate dies 15 m or more away, no attacker is within 15 m of the player, they are not in a
  fight and not at the site. Went: 5 m closer to the killer, or within 12 m of the site, in the next 12 s. Left out when
  attackers reach them first or the round ends, as neither is a choice.
- **After death (`hb.ad`):** from 3 s after the death, while a teammate lives, 8 s or more: the share of the time the HUD shows a
  camera or drone and not a teammate's view.
- **Entry time (`et`):** the first second on a floor the 3D map calls indoors. Roofs near a spawn count as indoors too: only 4 of
  161 entries before 10 s were near ground that defenders had walked in prep, against 85 % of those after 30 s. Entries before
  10 s are therefore unknown, for the drone at the entry and the repeated way in as well. Some between 10 and 20 s may
  still be a roof outside.
- **Plant attempts (`pa`):** within 15 m of the planter, in a fight, or throwing something. Attempts under 2 s are left out as
  fakes. A plant that stops is not credited to anyone, as planters often break off by themselves; only killing the
  planter is (6 checked after the fix; one was near, but busy with another fight).

What they went with, on 611 ranked rounds. These are not proof of cause:

| | |
| --- | --- |
| Defender dead in the first minute, no kill, not traded | team won 35 %, against 60 % when they lived longer |
| Went where the drone had looked | a kill in the next 25 s 14 % of the time, against 10 % |
| Stayed after being spotted | dead within 30 s 30 % of the time, against 23 % (close to the edge of chance) |
| Inside within 30 s on attack (235 rounds with 3D data) | round won 46 %, against 38 % |
| Carrier dead 15 m or more from the team | round won 17 %, against 25 % nearer |
| Fight in sight of two or more | won 43 %, against 51 % |
| Stood still 40 s or more on attack | round won 35 % (26 rounds, too few to be sure), against 43 % with none |
| Drone unused at death | no difference |
| Near the enemy's plant attempt | no difference, so it is a note and not a measure |
| Early plant (organised play): begun with 30 s or more left | round won 77 %, against 62 % with 10 to 20 s and 42 % with under 10 s |
| First kill (organised play) | attack wins 63 %, defence 76 % |
| Death traded within 5 s (organised play) | 16 to 18 points more than the same position untraded, on both sides |
| Moving in the 3 s after a kill | no difference in dying soon after, so only deaths on the spot are counted |

A focus is stored per player in `profiles.json` (`focus` and `focusHistory`), so merging or splitting accounts
keeps each history.

## The death review

For each death to an enemy (`PlayerFacts.dth`, and `dth.sg` with the 3D maps) `store/deaths.ts` lists what a coach
would pause on, each with a weight: sprinting, seen by two or more, pushing an enemy who had to
come, killed on the spot of an own kill, looking the wrong way, the same peek twice, reloading, chasing, dying while well
ahead, staying where they had been spotted, losing the defuser far from the team, a low crosshair, standing still in the open, no one in position to trade, gadgets
or a drone left. Deaths are ranked by the
sum. The weights are a judgement, informed by the win rates below. Each death opens from the player's side or through
the killer's eyes. Stats shows the share of deaths with each reason against the lobby.

Also shown: early shots that hit (a pre-fire or a shot through a wall that found someone, kill or not) as plays worth
repeating.

## Habits

`PlayerFacts.hb` (from the export) and `PlayerFacts.hs3` (r6-sight, `habits.rs`). How the less obvious ones are found:

- **Drones destroyed:** a destroyed drone leaves the world about 3 s after the hit, so the shot is looked for in the
  4.5 s before. 83 % of removed drones have an enemy shot within 0.45 m, against 0.5 % half a minute earlier.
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

Not shown to win more by themselves: a gadget thrown in the 6 s before an attack fight, a camera at round start, a
drone near the entry, and standing still in full view. They stay because every coach teaches them and they are habits,
but their numbers should not be sold as proof.

## Gunfights

**Downs decide.** A death counts from the down the player never got up from, not from the finishing shot: the time of death,
opening kills, trades, clutches, players up, isolation and the death review, in `facts.ts` (`lastDowns`, `scoredKills`) and in
r6-sight. A down that ended in a revive is no death. Kills go to whoever the scoreboard credits, the one who did the down, even
if they have died since; the kill feed keeps showing who finished. On 132 local rounds this gives every one of 1,273 player
rounds the scoreboard's kills (crediting the finisher: 1,241). `bl` marks a death by bleeding out.

Duel numbers from the export's `duels` (r6-dissect): accuracy, first shot, head hits, crosshair before the first
shot, shooting and hitting first, caught looking away, aiming down sights, one fight at a time, fights taken hurt.
Numbers are pooled over duels, not averaged per round. The lobby is compared by weapon class and pros by gun, both
weighted by the player's own weapon mix, so an SMG player is not measured against rifles.

## Spawn peeks

Stats → **Spawn peeks** (`store/peeks.ts`, `src/SpawnPeeks.tsx`): on one map, where defenders fight attackers who have just
left the spawn, in the player's own matches and in the pro pack together.

- **A peek (`pk`, facts 16):** a fight between a defender and an attacker in the first 15 s of the action phase (`PEEK_S`),
  with both places. Hardly any attacker is inside by then. Every player of the round counts, not only the user.
- **What counts as a try:** a kill either way, a hit, or a shot at an attacker the 3D map says the defender saw. The rest is
  left out: more than half of the early shots without a hit were at a wall with an attacker far behind it (2026-12-26: 30
  of 47 in own matches, 53 of 56 in pro rounds), a defender opening a rotation. Rounds without line of sight count only kills and
  hits, so they have fewer tries for the same kills: compare kills with deaths, not kills with tries, across sources.
- **A spot:** defenders within 3 m and on the same floor. Most kills first. One defender in one round is one try.
- **Not known:** whether the defender ran outside or shot from a window.
- **Watch** opens rounds that are stored; pro rounds are not in the pack, only their numbers.

## Line of sight and space (desktop only)

Computed by `r6-sight` from the 3D level that [r6-maps](https://github.com/nicktstewart/r6-maps) builds from the
player's own Siege install. Levels never leave the computer; only numbers are stored. The web viewer has none of
this.

- **Players who stand still** send no position, only where they look. They count as standing where they last moved to
  (up to half a minute), and their view comes from r6-dissect's `look`. Facts before version 12 lost a player after
  2.7 s of holding an angle: distance to teammates, dying alone and trades in reach left them out, and 8 % of the hits
  in fights had no shot. Rounds without `look` keep the last view sent with a position.
- **Level:** structure, ground, plates and furniture block sight; glass, railings and decor do not. Soft-wall and
  hatch panels open where the round's holes, charges, shotgun and melee cuts reach them by that time. A barricade
  blocks except within 25 cm of a plank that is gone.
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

## Hearing

Replays record every footstep with its place and pace. How far steps carry was measured by lining live recordings up
with their replays: sprinting about 15 m, walking about 10 m, crouch-walking nothing measurable (one ranked match).

- **Audible:** at least three steps in the 6 s before a fight, on the same floor (within 2.2 m of height), within reach
  in a straight line, with no gunshot over them, and the listener not on a camera or drone. Walls are not counted, so
  it can say "audible" for a step a wall swallowed.
- **Turning to footsteps** (`heardFace`): audible for 1.5 s or more, and within 45° of the enemy when the fight began.
  In 682 stored rounds, facing them won 57% (1,438 fights), not facing them 15% (183). Facing matters just as much when
  nothing was audible; the difference is that here the player had a warning. Also a death reason (`heard`).
- **Sprinting within earshot** (`loudRun`): the enemy could hear three or more of the player's sprinting steps. Won
  42% (576 fights) against 51% for the rest.
- "Standing still on attack" is shown but never recommended: it hardly goes with the result, and holding a flank looks
  the same.

## What replays cannot measure

What the player really heard (only what was within reach, see Hearing), comms,
mental habits, the quality of a gadget's placement, and map knowledge. Idea for later: with the player's
consent, transcribe their microphone locally and review the callouts.

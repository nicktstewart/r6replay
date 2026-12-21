# Matches and Stats (desktop app)

The desktop app keeps every match it reads, so opening one never parses the replay again. It watches the game's
replay folders while it is open, and it turns the user's own replays into individual coaching. Code:
`apps/desktop/src/store/`, screens `Home.tsx`, `Match.tsx`, `Matches.tsx` and `Coach.tsx` (the Stats screen), backend `src-tauri/src/replays.rs`.

## The store

- `<app data>/matches/<space>/index.json.gz` lists the matches of a space, with every round's **facts**: the compact
  per-player numbers the analytics use (`store/facts.ts`, about 5 KB per round).
- `<app data>/matches/<space>/<match key>/R<nn>.json.gz` holds one full round export (`r6-dissect -m`), about 1.4 MB
  per round for 10 players.
- The match key is the replay's match ID: a reconnect that splits a match over several `Match-…` folders still
  files it as one match.
- Spaces are kept apart:
  - `mine`: the user's replays, found in the watched folders or imported.
  - `tier1`: the pro matches of the Tier 1 pack.
  - Analytics read the spaces the user picks; pro numbers appear only as their own comparison column.
- Each round records its parser: the first 12 hex digits of the SHA-256 of `r6-dissect/r6-dissect.wasm`.
  - A round from an older parser is parsed again from its `.rec`, if that file is still there: at once when opened,
    and otherwise in the background between matches.
  - Rounds whose facts are older than `FACTS_VERSION` get new facts from their stored export.
  - Facts before version 7 (`PLANT_FACTS`) have the plant's time wrong. Until a round is brought up to date, the
    numbers that need it leave the round out.
- Parsing runs in the app window, with r6-dissect's WebAssembly build in two workers (`store/parser.ts`). A
  10-player round takes about 1 s natively, a few seconds in WebAssembly.

## The round line

A round is drawn as who had the numbers: the man advantage over time, from every player's time of death in the facts
(`roundTape` in `store/match.ts`, `RoundTape.tsx`). The player's kills are matched to the enemies' deaths through
their won duels, so a kill without a duel has no mark. Home and the match page show it per round, match lists show
one mark per round (`RoundPips`), and the viewer draws the same shape behind its timeline.

## Watching the replay folders

- **Folders watched:** `MatchReplay` next to each install found (Ubisoft Connect registry, Steam libraries), Ubisoft's
  default install folders, and folders the user adds. Only folder listings and `.rec` files are read, never the
  running game.
- **Schedule:** a scan on start, then every 15 min.
  - A round file that is not in the library yet means a match is being played: the watcher then scans every minute
    until that match is over.
  - A round is added once its file has not changed for 20 s and is the same size as at the last scan.
- **When a match is over:**
  - a team reached `roundsPerMatch / 2 + 1`;
  - in overtime from half–half, a team won more than half of `roundsPerMatchOvertime`;
  - deathmatch modes are one round;
  - otherwise, no new round came for 25 min.
- **Import a folder** adds any folder of replays once, without watching it (downloads, a friend's replays, pro zips
  extracted).

## Players and accounts

- A replay names the account that recorded it (`recordingProfileID`), not the person.
- Every account that recorded a match in the game's own folders on this computer becomes a player. The first one is
  marked as "you", and the user can change that.
- Accounts of one person are merged into one player; one person playing on several accounts is common.
- Any other account, such as a duo partner, can be found by name in the library and analysed from the replays it
  appears in. It does not need to be the recording player.
- An account merged by mistake can be split out again: Stats shows **Accounts (n)** for a player with several
  accounts, and **Split out** makes one of them a player of its own. A focus (Improve) is stored per
  player, so splitting keeps each one's history.
- Profiles live in `<app data>/profiles.json`.

## Solo queue or stack

- The replay does not say who queued together.
- **Regular mates:** a teammate seen in two or more of the player's matches is a regular mate.
- **Classification:** a match with one regular mate is a duo, with two or more a stack (3–5); otherwise solo queue.
- Advice is ordered for the context the player mostly plays in. Rules marked solo or stack are weighted down
  outside it.

## Metrics and rules

`store/coach.ts`:

- **Metrics:** 30 metrics, each compared with the **lobby**, meaning the other players in the same rounds, who are
  about the same level. The z-score uses the lobby's spread and the player's number of rounds.
- **Pro column:** shown when the Tier 1 pack is installed.

`store/rules.ts`:

- **Rules:** coaching lessons turned into numbers with thresholds.
- **When a rule fires:** the player is past its absolute threshold, or clearly worse than the lobby, with enough rounds.
- **Examples:** each finding lists rounds where it happened, and they open in the viewer.

Implemented rules and their sources:

| Rule | Measure | Fires at |
| --- | --- | --- |
| Untraded first deaths | first death of the round, not traded within 5 s | > 12% attack or > 10% defence, or 1.5× lobby |
| Losing the opening duels | (opening kills − opening deaths) per round | < −0.05 |
| Dying alone | deaths with no living teammate within 12 m | > 45%, or lobby + 15 points |
| Few deaths traded | traded deaths ÷ deaths | < 25%, or < 0.75× lobby |
| Not trading teammates | teammates killed within 15 m that the player traded | < 30% and below lobby |
| Last alive without joining the fight | last alive against 2+ on attack, with fewer opening duels than the lobby | > 35% |
| Kills without round impact | K/D ≥ 1.1× lobby with KOST 5 points below it | |
| Dying when your team is well ahead | deaths while 2+ players up against 2 or fewer | > 15% |
| Riskier after a bad start | early-death rate when the running K−D is −3 or worse, against otherwise | ratio > 1.5 |
| Early deaths on defence | died in the first 25 s on defence | > 15%, or 1.4× lobby |
| Fighting without droning first | attack rounds with a fight but no drone or camera use before it | > 50% |
| Attack rounds lost on time | attack rounds lost on time with no plant | > 15% |
| Late plants | plants begun with < 20 s left | > 40% |
| Pushing after the plant | attacker deaths after the plant, before a disable began, in lost rounds | > 30% |
| Quick deaths as the last defender | died within 10 s of becoming the last defender | > 50% |
| Roams that end early with nothing | roam rounds (> 15 m from the team's centre) lost in the first 60 s with no kill and no trade | > 35% |
| Peeking again from the same spot | died within 10 s of an own kill, within 2 m of it | > 35% of deaths after a kill |
| Too close to teammates when you die | nearest teammate under 2 m at death | > 25% |
| Rarely alive at the end of a round | survival, with KOST below the lobby | < 20% |
| Rounds with no contribution | KOST | < 60%, or lobby − 8 points |
| Dying while reloading | deaths during a reload | > 12%, or 1.5× lobby |

Sources:

- **Fett** (former pro coach), YouTube:
  - F1 [0.9 to 1.4 KD in one season](https://www.youtube.com/watch?v=GBIn4-8bUVk)
  - F2 [Reacts to a player on the wrong roles](https://www.youtube.com/watch?v=0qxqMbqn0OA)
  - F3 [Pros using comp strats in ranked](https://www.youtube.com/watch?v=xgSnUE8k0Z4)
  - F4 [Pro strats in solo queue ranked](https://www.youtube.com/watch?v=BTmEsRxeSL0)
  - F5 [24 hours in a pro player's stack](https://www.youtube.com/watch?v=-yMKxtPvfk8)
  - F6 [Coaching noobs, day 1](https://www.youtube.com/watch?v=jOlUnf94wHg)
  - F7 [Coaching noobs, day 3](https://www.youtube.com/watch?v=ej300PQhP1g)
  - F8 [Dropped players to world champions](https://www.youtube.com/watch?v=hZP8Dt4tRnU)
  - F9 [Coaching a baiter](https://www.youtube.com/watch?v=CI8SGwrnLTA)
- **Written sources:**
  - S1, S2: published write-ups on player rating models (KOST, survival, opening duels, trades)
  - S3 [R6SiegeCenter, pacing on offense](https://r6siegecenter.com/guides/attack/pacing-on-offense/)
  - S4 [Boostroom attacker guide](https://boostroom.com/blog/r6s-attacker-guide-how-to-push-sites-and-win-rounds)
  - S5 [Guild Order, roles and site setup](https://guildorder.com/games/r6/wiki/team-roles-and-site-setup)
  - S6 [Red Bull, pro tips for ranked](https://www.redbull.com/za-en/rainbow-six-siege-ranked-tips)
  - S7 [A pro on taking and holding areas](https://mein-mmo.de/en/rainbow-six-german-pro-explains-how-to-actually-win-every-round,524745)
- **Still to read:** these transcripts could not be fetched on 2026-12-07 (YouTube block):
  - Fett's [gameday POV critique](https://www.youtube.com/watch?v=kqgylfkWiJs)
  - Fett's [timeouts breakdown](https://www.youtube.com/watch?v=DNeoPWPZz9s)
  - Fett's [setup for every site](https://www.youtube.com/watch?v=70FzPm1x0jk)
  - a solo queue guide ([EqYshvv11Ag](https://www.youtube.com/watch?v=EqYshvv11Ag))
  - entry and support explainers ([RvOiLXUvlgo](https://www.youtube.com/watch?v=RvOiLXUvlgo), [R06Dlzc394s](https://www.youtube.com/watch?v=R06Dlzc394s))

**Still to build:**

- **Needs a site position per map and site:**
  - anchor rules: roaming before contact, being alive at the plant, time off site;
  - late rotation;
  - flank deaths.
- **Needs room or building outlines:**
  - deaths outside in the first seconds;
  - ground lost.
- **Needs fight grouping:**
  - coordinated swings (3-2-1);
  - post-plant spacing;
  - double-kill exposure.
- **Needs gadget and breach timing:**
  - early use of plant-denial utility;
  - setup still going after prep;
  - breach success.
- **Needs comparing rounds:** role stability and repeated looks.

**Gunfights** (`store/gunfights.ts`; [COACHING.md](COACHING.md)): duel numbers from the
export's `duels`, shown once the rounds have them. Accuracy, first bullet, head hits, crosshair before the first
shot, shooting and hitting first, caught looking away, ADS, one fight at a time, fights taken hurt; the lobby
compared by weapon class and pros by gun, in the player's own weapon mix.

**Not measurable from replays:**

- crosshair placement before the enemy is in sight, and reaction time (needs line of sight; see [COACHING.md](COACHING.md));
- comms;
- mental habits;
- gadget placement quality;
- map knowledge.

## The Tier 1 pack

- **Build it:** `corepack pnpm --dir apps/desktop tier1-pack -- --esports <folder of pro match replays>` parses them
  with r6-dissect, using 3 workers at below-normal priority.
- **Speed:** about 2.8 rounds/s natively, so the whole pool takes about half an hour.
- **What goes in by default:** facts only, about 3 MB for 5,400 rounds. That is small enough to ship with the app.
- **`--full`:** also stores the round exports, several GB.
- **Viewing a pro round:** without the exports, it opens from its `.rec` when that file is on this computer.
- **Not done yet:** shipping the pack in the installer, and downloading round exports on demand.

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
  - `sample`: the one match that comes with the app ([HOSTING.md](HOSTING.md)). It is only read and counts in no numbers.
  - Analytics read the spaces the user picks; pro numbers appear only as their own comparison column.
- Each round records its parser: the first 12 hex digits of the SHA-256 of `r6-dissect/r6-dissect.wasm`.
  - A round from an older parser is parsed again from its `.rec`, if that file is still there: at once when opened,
    and otherwise in the background between matches.
  - Rounds whose facts are older than `FACTS_VERSION` get new facts from their stored export.
  - Facts before version 7 (`PLANT_FACTS`) have the plant's time wrong. Until a round is brought up to date, the
    numbers that need it leave the round out.
- Parsing runs in the app window, with r6-dissect's WebAssembly build in two workers (`store/parser.ts`). A
  10-player round takes about 1 s natively, a few seconds in WebAssembly.

- A replay that cannot be read is listed with its error on Home, in Setup and in My matches (`Unreadable.tsx`). It is tried
  again when the file or the parser changes, or with **Try again**.
- r6-dissect's output is checked where it comes in (`store/roundCheck.ts`). A field of another type than the app counts on makes
  the round unreadable, with the field's name. A played round without its health, shots, movement, timeline, scoreboard or actions
  is kept and listed as having data missing (`gaps`), but never replaces a more complete one from an older parser.
  `node apps/desktop/scripts/round-check.mjs` runs the check over every stored round: do so after changing it or the parser.
- A file that cannot be opened at that moment is not marked: the next scan tries it again.
- A stored round a new parser cannot read keeps what the older one read (`missed` names that parser).
- Each start copies a good index to `index-backup.json.gz`. An index that cannot be read, or that another version of the
  app wrote, is kept as `index-unreadable-<time>.json.gz` and the backup is used (`store/safeFile.ts`). The players
  and their focus (`profiles.json`) are kept the same way: nothing else could bring them back.
- The app's files are written beside the old one, put on the disk and then renamed over it (`replace_file` in `lib.rs`).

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
- The party changes one measure: cameras at round start (COACHING.md).

## Metrics

`store/coach.ts`:

- **Metrics:** 30 metrics, each compared with the **lobby**, meaning the other players in the same rounds, who are
  about the same level. The z-score uses the lobby's spread and the player's number of rounds.
- **Pro column:** shown when the Tier 1 pack is installed.

The match page (`Match.tsx`) reads top to bottom as a coach would go through it: the round line, one lesson for the next
match, the deaths, the notes of each round, then what differed from the player's usual.

Advice comes from the focus areas ([COACHING.md](COACHING.md)), which replaced a second set of threshold rules in
December 2026: the two could disagree about the same player.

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

**Spawn peeks** (`store/peeks.ts`; [COACHING.md](COACHING.md)): where defenders peek the spawns on a map, from the
player's matches and the pros, and which spots catch the player.

**Gunfights** (`store/gunfights.ts`; [COACHING.md](COACHING.md)): duel numbers from the
export's `duels`, shown once the rounds have them. Accuracy, first shot, head hits, crosshair before the first
shot, shooting and hitting first, caught looking away, ADS, one fight at a time, fights taken hurt; the lobby
compared by weapon class and pros by gun, in the player's own weapon mix.

**Not measurable from replays:**

- comms;
- mental habits;
- gadget placement quality;
- map knowledge.

## The Tier 1 pack

- **Build it:** `npm --prefix apps/desktop run tier1-pack -- --esports <folder of pro match replays>` parses them
  with r6-dissect, using 3 workers at below-normal priority.
- **Speed:** about 2.8 rounds/s natively, so the whole pool takes about half an hour.
- **What goes in by default:** facts only, about 3 MB for 5,400 rounds. That is small enough to ship with the app.
- **`--full`:** also stores the round exports, several GB.
- **Viewing a pro round:** without the exports, it opens from its `.rec` when that file is on this computer.
- **Not done yet:** shipping the pack in the installer, and downloading round exports on demand.

# Stats export

The app writes the numbers of any set of matches as an Excel workbook (`.xlsx`) or as CSV files, in the desktop app
and in the web app. The files are made on the user's computer; nothing is uploaded.

- **My matches** → **Export stats** (next to the match count): the matches the list shows, with its filters (type,
  map, group, player search) and library (mine or pros). In the web app, these are the matches of the folders the
  user opened.
- **A match page** → **Export stats**: that match.

The desktop app asks where to save the file (the webview's own save dialog); the web app downloads it.

Code: `apps/desktop/src/store/stats.ts` (the columns and their definitions), `store/export.ts` (the workbook and
the CSV files), `store/sheets.ts` (the `.xlsx`, `.zip` and CSV writers, no library), `src/ExportStats.tsx` (the
dialog).

## A text for an AI chat

**My focus** → **Ask your AI** makes one text to paste into ChatGPT, Claude or Gemini (`store/aiExport.ts`, `src/AskAi.tsx`):
the habits by area with a verdict, how the player dies, the basics, maps, operators and the last matches, each against the
lobby and the pros, with how to read them and what the chat should do.

- **Length:** under 20,000 characters (`LIMIT`), so that it fits the free ChatGPT: about 12 pages of input in a window of
  27,000 tokens ([pricing](https://chatgpt.com/pricing), 2026-12). When it is too long, older matches and deaths go first, then
  the meaning of habits that are level with the lobby.
- **Privacy:** no names or account IDs, not even the player's. The app sends nothing; the player pastes it.
- **Language:** always English, which takes fewer tokens; the chat is asked to answer in the app's language.

## Files

| Excel sheet | CSV file | One row per | What |
| --- | --- | --- | --- |
| Overview | (none) | player | Formulas over Core: each player's totals and ratios over the whole export |
| Core | `…-core.csv` | player per match | The stats SiegeGG shows |
| Advanced | `…-advanced.csv` | player per match | Everything else |
| Rounds | `…-rounds.csv` | player per round | Core counts per round (optional) |
| Rounds advanced | `…-rounds-advanced.csv` | player per round | Advanced counts per round (optional) |
| About | `…-about.csv`, `…-README.txt` | column | The app version, export time (JST), and every column's meaning |

The CSV files come in one `.zip` (one download, one file to keep; Windows and macOS open it without other tools).
They are UTF-8 with a byte order mark, so Excel reads Japanese names correctly, comma-separated with CRLF line ends
and RFC 4180 quoting. Ratios are fractions (`0.6543`, not `65.43%`), times are `YYYY-MM-DD HH:MM` in JST, and a
missing value is an empty field. A text value that begins with `=`, `+`, `-` or `@` gets a leading `'`, so a
spreadsheet does not run it as a formula.

In the workbook every table has a frozen header row, filters, number formats (percentages, two decimals, dates) and
the first three columns (time, map, player) frozen.

## Rules every table follows

- **Core and advanced never share a sheet or a file.** Core stats are the ones SiegeGG shows in its player stats
  table; every other stat is advanced.
- **Counts next to every ratio.** `kost` sits after `kost_rounds`, `kpr` after `kills` and `rounds`. To combine
  matches, add the counts and divide again; never average the ratios. The rating, which is not a ratio of two
  counts, comes with `rating_x_rounds` (rating × rounds) for the same reason.
- **Stable columns.** Column names are English `snake_case` in every language of the app, and their order only
  changes when the columns version (About sheet, `STATS_VERSION` in `stats.ts`) goes up. So exports made at different
  times or by different people stack under one another.
- **Booleans are 0 and 1**, so they add up.
- **Players by `profile_id`**, the Ubisoft account: names change, profile IDs do not. Rows of a match have its
  `match_id`, so a match exported twice is easy to find.

## Identifying columns (every table, first)

| Column | Meaning |
| --- | --- |
| `played_at_jst` | when the match began, in Japan time (JST) |
| `map` | the map |
| `player` | the player's name in this match |
| `result` | for the player's team: `win`, `loss`, `draw`, `unfinished` (ended before a team won) or `live` |
| `team_score`, `opponent_score` | rounds each team won in the match |
| `team_no`, `team_name` | the player's team: 1 or 2, and its name in the replay |
| `match_type` | Ranked, Ranked solo/duo, Unranked, Quick match, Custom games, Team deathmatch, Pro matches… |
| `game_mode` | the mode in the replay (Bomb, …) |
| `match_rounds` | rounds in the match, as stored |
| `source` | `mine` (the user's replays) or `pro` (the pro matches that come with the app) |
| `event` | the event of a pro match |
| `own_account` | 1 when the account is one of the user's own accounts in the app |
| `profile_id` | the Ubisoft profile ID |
| `match_id` | the match ID |

The round tables add `round_no`, `overtime`, `side` (`ATK` / `DEF`), `operator`, `site` and `win_condition`.

The game writes the local time of the computer that recorded the match; the app reads it as the time on the
computer that exports it and writes it in JST. On a computer set to Japan time, that is the time shown in the game.

## Core stats

SiegeGG's player stats table (competition pages, e.g. a Six Invitational qualifier) shows: Rating, KD (+/-),
Entry (+/-), Maps, KOST, KPR, SRV, 1vX, Plants, Disable, HS%, and the operators played on Atk and Def. Its team
pages add attack and defence round win rates by map and site. Each of those is here:

| Column | SiegeGG | Definition |
| --- | --- | --- |
| `maps` | Maps | 1 per match: sums to matches played |
| `rounds`, `atk_rounds`, `def_rounds` | (the base of every rate) | rounds played, on attack, on defence |
| `rounds_won`, `atk_rounds_won`, `def_rounds_won` | round, attack and defense win rates (team pages) | rounds the player's team won |
| `rating` | Rating, **a different formula** | r6replay's own rating (`store/rating.ts`, about 1.00 is average) |
| `rating_x_rounds` | | rating × rounds, to combine ratings |
| `kills`, `deaths`, `kd_diff`, `kd` | KD (+/-) | kills of enemies; deaths (a revived down is not a death); kills − deaths; kills ÷ deaths |
| `opening_kills`, `opening_deaths`, `entry_diff` | Entry (+/-) | rounds with the round's first kill; first death; the difference |
| `kost_rounds`, `kost` | KOST | rounds with a kill, assist, survival, traded death or plant; ÷ rounds |
| `kpr` | KPR | kills ÷ rounds |
| `survived_rounds`, `srv` | SRV | rounds alive at the end; ÷ rounds |
| `clutches_won` | 1vX | rounds won after becoming the team's last one alive with enemies alive |
| `plants`, `disables` | Plants, Disable | defuser plants and disables completed |
| `headshots`, `hs_pct` | HS% | headshot kills; ÷ kills |
| `atk_operators`, `def_operators` | Atk, Def | operators played (match tables only) |

Ratios with nothing to divide by (`kd` with no deaths, `hs_pct` with no kills) are empty.

### What differs from SiegeGG, and what cannot be computed

- **Rating.** SiegeGG's rating is its own model (normalised by operator, weighted); it is not published in a form
  that could be reproduced, and the app does not try. `rating` is r6replay's rating, the one the app shows
  everywhere. Compare it only with other r6replay ratings.
- **KOST.** The app's KOST (on its scoreboard, and `kost` here) counts assists too. SiegeGG's letters are Kill,
  Objective, Survived, Traded; that version is `kost_strict` on the Advanced sheet.
- **Map picks and bans, operator bans.** SiegeGG's map and site pick tables come from the veto, which is not in a
  replay. Win rates per site can be built from the Rounds sheet (`site`, `side`, `rounds_won`).
- **Who did the most damage.** The replay has the damage a player took for every round, but the damage they dealt
  only inside duels (`duel_damage`, Advanced).

## Advanced stats

All counts, unless named as a ratio. Trades use a 5 s window (`TRADE_S` in `store/facts.ts`).

| Columns | Definition |
| --- | --- |
| `rounds` | rounds played (repeated so the sheet adds up on its own) |
| `assists`, `team_kills` | assists; kills of teammates |
| `kost_strict_rounds`, `kost_strict` | rounds with a kill, objective (plant or disable), survival or traded death: SiegeGG's KOST; ÷ rounds |
| `traded_deaths`, `traded_death_pct` | deaths a teammate traded; ÷ deaths |
| `trade_kills` | kills of an enemy who had killed a teammate within 5 s |
| `untraded_opening_deaths` | first deaths that were not traded |
| `opening_kills_killed_back` | opening kills after which the player died within 5 s |
| `rounds_2k` … `rounds_5k` | rounds with exactly 2, 3, 4 kills, and 5 or more |
| `clutch_attempts`, `clutch_win_pct` | rounds the player became the last one alive with enemies alive; `clutches_won` ÷ attempts |
| `clutch_1v1_attempts`, `clutch_1v1_wins` … `clutch_1v5_…` | the same by the number of enemies (1v5: 5 or more) |
| `clutch_quick_deaths` | deaths within 10 s of becoming the last one alive |
| `advantage_rounds`, `advantage_deaths` | rounds alive while 2+ players up against 2 or fewer; of those, died in that state |
| `early_deaths`, `late_kills` | deaths in the first 25 s; kills in the last 45 s or after the plant |
| `post_plant_deaths` | attack rounds died after the plant, before any disable began |
| `repeek_deaths` | deaths within 10 s of an own kill, within 2 m of where it was made |
| `isolated_deaths` | deaths with no living teammate within 15 m |
| `teammate_deaths_nearby`, `nearby_trade_attempts`, `nearby_trades` | teammates killed within 15 m while the player was alive; of those, the killer fought within 5 s; traded |
| `downs`, `revives`, `damage_taken` | times downed; revives given; damage taken |
| `kill_distance_m`, `avg_kill_distance_m` | metres to the victim summed over kills; ÷ kills |
| `info_rounds`, `contact_rounds` | rounds with a drone or camera before the first fight; rounds with a fight |
| `drones`, `gadgets`, `reinforcements` | drones launched; gadgets thrown or deployed; walls and hatches reinforced |
| `observe_s`, `observe_prep_s` | seconds on cameras or a drone, in the action phase and in preparation |
| `alive_s`, `moved_m` | seconds alive and metres moved in the action phase |
| `shots`, `reloads`, `reloads_half_mag`, `deaths_reloading` | shots fired; reloads; those begun with half the magazine or more; deaths while reloading |
| `duel_rounds` | rounds with duel data (older parses have none; the duel columns count only these) |
| `duels`, `duels_won`, `duels_lost`, `duels_traded`, `duel_win_pct` | one-on-one fights (docs/COACHING.md, "The duel"); won ÷ (won + lost) |
| `duels_shot_first`, `duels_hit_first`, `duels_first_shot_on_body`, `duel_headshot_wins` | duels the player shot first, hit first, had their first shot in line with the enemy's body, won by a headshot. The player who recorded the match reads 3 to 8 points high on shooting first and 6 on the first shot, and about half a round a duel high on `duel_shots` (docs/COACHING.md, "Your own recording"); the export has the counts as they are, the app's screens correct them |
| `duel_shots`, `duel_hits`, `duel_accuracy`, `duel_damage` | rounds fired at the enemy, hits, hits ÷ shots, damage dealt, in duels |

The round tables add `clutch_vs` (Rounds: the X of 1vX, else 0) and `round_length_s`, `plant_time_s`,
`death_time_s`, `first_kill_time_s` (Rounds advanced: seconds into the action phase).

The definitions are those of the app's facts (`store/facts.ts`, [PLAYSTYLE.md](PLAYSTYLE.md),
[COACHING.md](COACHING.md)); a change there that changes a column raises the columns version.

## Combining exports in Excel or Google Sheets

### One workbook, one Overview

The Overview sheet adds up the **whole** Core sheet with `SUMIFS` by `profile_id` (whole columns, so new rows count
too), takes ratios from those sums, and the rating as `SUMIFS(rating_x_rounds) ÷ rounds`. Its first row, "All your
accounts", adds up every row with `own_account` = 1. The formulas are plain (`SUMIFS`, `IFERROR`), so they work in
Excel 2010 and later, Excel for the web, Google Sheets and LibreOffice.

To add another export to it:

1. Open the second export, select its Core rows below the header, copy.
2. Paste them under the last row of the first workbook's Core sheet. Overview updates.
3. A player who is new in the second export has no Overview row yet: copy a row of Overview and type their
   `profile_id` in column B.
4. A match in both exports would count twice: select Core and use **Data → Remove duplicates** (Excel) or **Data →
   Data cleanup → Remove duplicates** (Google Sheets) on `match_id` and `profile_id`.

Do the same with Advanced and the round sheets if you use them.

### Each export on its own sheet

Keep every export's Core as its own sheet (`Core_A`, `Core_B`…; in Excel, **Move or copy** a sheet into another
workbook; in Google Sheets, **Copy to → Existing spreadsheet**, or **File → Import → Insert new sheets**), then stack
them on one sheet:

- Google Sheets: `={Core_A!A1:AR; FILTER(Core_B!A2:AR, Core_B!A2:A<>"")}`
- Excel 365: `=VSTACK(Core_A!A1:AR500, Core_B!A2:AR500)`; in older Excel, **Data → Get Data → Combine
  queries → Append** (Power Query).

Point Overview at the stacked sheet by replacing `Core!` with its name in the formulas (**Find and replace**, search
in formulas).

### Pivot tables

Every count column adds up, so a pivot table on Core (or on the stacked sheet) gives totals per player, map, match
type, side or month: rows `player` (or `profile_id`), values **SUM** of `rounds`, `kills`, `deaths`,
`kost_rounds`…. For a ratio, add a calculated field from the sums, e.g. KPR `= kills / rounds`, KOST
`= kost_rounds / rounds`, rating `= rating_x_rounds / rounds` (Excel: **PivotTable Analyze → Fields, Items & Sets →
Calculated Field**; Google Sheets: **Values → Add → Calculated field**, `=SUM(kills)/SUM(rounds)`). Never put a ratio
column in a pivot's values as an average.

Team deathmatch and other non-Bomb modes count rounds and kills differently: filter My matches by type before
exporting, or filter `match_type` on the sheet.

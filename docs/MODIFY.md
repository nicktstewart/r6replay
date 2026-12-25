# Make your own version

For an AI coding tool (Claude Code, Codex or another) helping someone who does not write code, on a Windows PC that may
have no developer tools. The page for people is [r6replay.com/modify](https://r6replay.com/modify).

## How to help

- Say in plain words what you are about to do, and ask before installing anything. Windows may ask the person to allow
  an install.
- Use the web version below unless the change needs 3D, line of sight, the tray, notifications or automatic reading of
  new matches. It shows the same screens and needs one tool instead of four.
- Do the change, run the checks, then tell the person where to look and what should be different. Commit each working
  change to their local Git repository, so "undo that" is one step (`git revert`). Never push anywhere unless asked.
- Never upload, commit or paste replays or exports: they hold other players' names and account IDs.
- Read only the files a recipe names. `store/facts.ts`, `store/focus.ts`, `viewer/model.ts`, `viewer/draw2d.ts` and
  `i18n-ja.json` are large: search in them instead of reading them whole.

## First setup: the web version

Needs Node.js 22 or newer. Git is recommended (undo, updates); without it, download
`https://github.com/nicktstewart/r6replay/archive/refs/heads/main.zip`.

```powershell
winget install --id OpenJS.NodeJS.LTS -e
winget install --id Git.Git -e
```

A terminal that was open during an install does not find the new program. Open a new one, or refresh the path in it:

```powershell
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
```

Then, in the repository's folder (use `npm.cmd` if PowerShell refuses to run `npm`):

```powershell
npm run setup
npm run web
```

`npm run web` keeps running. Open <http://127.0.0.1:1433/app/>; changes to the code show up in the page as they are
saved. The first start downloads the replay parser r6replay.com uses (about 12 MB).

To load replays: turn on Match Replay in Siege (Options → General) and play a match, then press **Open folder** and
choose the `MatchReplay` folder in the game's install folder:

- Ubisoft Connect: `C:\Program Files (x86)\Ubisoft\Ubisoft Game Launcher\games\Tom Clancy's Rainbow Six Siege X\MatchReplay`
- Steam: `C:\Program Files (x86)\Steam\steamapps\common\Tom Clancy's Rainbow Six Siege\MatchReplay`

The browser reads the folder once per visit, so choose it again to add new matches. Matches already read stay in that
browser. The browser may call this an "upload"; the files stay on the computer.

## The desktop version

Only when the change needs it. It takes several GB of tools and the first build takes a while.

```powershell
winget install --id OpenJS.NodeJS.LTS -e
winget install --id Git.Git -e
winget install --id GoLang.Go -e
winget install --id Rustlang.Rustup -e
winget install --id Microsoft.VisualStudio.2022.BuildTools -e --override "--passive --wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
rustup default stable-msvc
```

r6-dissect, the parser, must be next to this repository's folder, not inside it:

```powershell
git clone https://github.com/nicktstewart/r6-dissect ../r6-dissect
npm run setup
npm run desktop         # run it while changing it
npm run desktop:build   # an installer, in apps/desktop/src-tauri/target/release/bundle/nsis
```

Both make **R6 Replay (my version)** (`src-tauri/tauri.mine.conf.json`): its own name, data folder and installer, and no
official updates. It runs beside the installed R6 Replay and cannot change its matches. Do not use `tauri dev` or
`tauri build` without that file: the copy would share the official app's data and be replaced by its updates.

## Checks

```powershell
npm run typecheck
npm test
```

`npm test` works out a small made-up round (`scripts/round.fixture.mjs`) and compares every number with one checked by
hand. When a number changes on purpose, change the test with it; when it changes by accident, the test has found a mistake.
For a new number, add a line there first.

For a change in `apps/desktop/src-tauri` or `apps/desktop/sight`, also `cargo test --lib` in `apps/desktop/src-tauri`.

## Recipes

Paths are in `apps/desktop/src`. The web version uses the same files. English text goes through `t('…')`; a text without
Japanese in `i18n-ja.json` shows in English, which is fine in a personal copy (pull requests need both).

| To change | Where |
| --- | --- |
| A column on the match scoreboard | `scoreboard` in `store/match.ts` (the value, and the `Line` type), then the header and the row in `screens/Match.tsx` |
| A stat in the Excel and CSV export | Add a line to `ADVANCED` in `store/stats.ts`, raise `STATS_VERSION` there and in `scripts/stats.test.mjs`, describe it in `docs/STATS.md` |
| The text for ChatGPT and other AI chats | `store/aiExport.ts`: `intro` is what the chat is told to do, each other function is one part |
| A coaching measure or area | `AREAS` in `store/focus.ts` (a new area also needs its ID in `AreaId` and a lesson in `store/lessons.ts`). How measures are judged: [COACHING.md](COACHING.md) |
| The wording of advice | `cue`, `todo` and `practice` in `store/focus.ts`; steps in `store/lessons.ts`; change the same key in `i18n-ja.json` |
| A new number from the replay | `store/facts.ts`: add a field to `PlayerFacts` or `RoundFacts`, fill it in `roundFacts`, raise `FACTS_VERSION` so stored rounds get it |
| Colours of the app | The variables at the top of `app.css`, once for light and once for dark |
| Colours and drawing of the 2D map | `viewer/draw2d.ts`: `VEC` for floor plans, `drawMap` for the order of layers, `drawPlayers`, `drawGadgets` |
| A new screen | `screens/`, then `Screen` and the list of screens in `App.tsx`, and `SCREENS` in `Palette.tsx` (menu and shortcuts) |

What a player's numbers are called: `PlayerFacts` in `store/facts.ts` lists every field with a comment (`k` kills, `d`
deaths, `op` operator, `side` `A` or `D`, `won` round won). `store/library.ts` holds the matches and their rounds;
`select` in `store/coach.ts` picks the rows of a player with the filters.

## Getting a newer R6 Replay into your version

Commit your changes, then:

```powershell
git pull --no-rebase origin main
npm run setup
```

Where both sides changed the same lines, keep the person's change and explain the choice.

## Sharing it

R6 Replay is under the [AGPL-3.0](../LICENSE). For yourself, do what you like. If you give your version to others or put
it on a website, keep the licence and credits, say that you changed it, and offer its source code under the same licence.
Give it a name of its own, so nobody takes it for the official app.

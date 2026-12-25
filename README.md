# R6 Replay

Free, open-source tools for Rainbow Six Siege match replays (`.rec`). Website: [r6replay.com](https://r6replay.com).

- **Desktop app** (Windows): runs in the background, reads every match you play from the game's replay folder,
  and coaches you on one thing at a time: holding angles, trading, droning, positioning, gunfights and more,
  compared with the players in your lobbies and with pros. Opens any round in 2D, and in 3D from your own game
  install.
- **Web app** at [r6replay.com/app](https://r6replay.com/app/): the same app in the browser, built from the same
  screens (`apps/web`). You choose your replay folder yourself, again for new matches (browsers do not let a site
  keep a folder under Program Files), and rounds open in 2D only: 3D needs the levels the desktop app builds from your own install. Nothing is uploaded;
  matches stay in the browser.
- **Stats export** in both apps: the stats of any set of matches as an Excel workbook or CSV files, core stats (the
  ones SiegeGG shows) and advanced stats apart, ready to combine in Excel or Google Sheets ([STATS.md](docs/STATS.md)).
- **Ask your AI**: your habits as one short text to paste into ChatGPT (the free version is enough), Claude or Gemini.

Replays are read on your computer and never sent anywhere. The parser is
[r6-dissect](https://github.com/nicktstewart/r6-dissect) (MIT); 3D levels come from
[r6-maps](https://github.com/nicktstewart/r6-maps).

## Repository

| Path | What |
| --- | --- |
| `apps/desktop/` | Tauri 2 + React desktop app |
| `apps/desktop/src/store/` | the match store, replay watcher, players, metrics, coaching rules, focus areas, gunfights, rating |
| `apps/desktop/src/viewer/` | the round viewer: rounds from r6-dissect's JSON drawn in 2D and (desktop) 3D, with three.js ([VIEWER.md](docs/VIEWER.md)) |
| `apps/desktop/sight/` | `r6-sight`: line of sight and walkable space on a 3D level |
| `apps/desktop/src-tauri/` | the Rust backend: replay folders, the store on disk, 3D level builds, r6-dissect's parser program as a sidecar |
| `apps/web/` | r6replay.com: the landing page and the web app (`/app/`), which is `apps/desktop/src` with a browser backend (`src/backend`) in place of Tauri. Hosting: [docs/HOSTING.md](docs/HOSTING.md) |
| `docs/` | [PLAYSTYLE.md](docs/PLAYSTYLE.md) (store, watcher, metrics, rules), [COACHING.md](docs/COACHING.md) (focus loop, gunfights, line of sight), [STATS.md](docs/STATS.md) (the stats export: columns, core and advanced, combining exports), [VIEWER.md](docs/VIEWER.md) (the round viewer), [MODIFY.md](docs/MODIFY.md) (setting up and changing your own version) |

## Make your own version

You do not need to write code: an AI coding tool such as Claude Code or Codex can set this up and change it for you.
[r6replay.com/modify](https://r6replay.com/modify) has the steps and a prompt to paste. The tool follows
[docs/MODIFY.md](docs/MODIFY.md).

## Build

**The web version** needs Node.js 22 or newer and nothing else. It shows the same screens as the desktop app, without 3D:

```sh
npm run setup
npm run web       # http://127.0.0.1:1433 (landing page) and /app/ (web app)
```

**The desktop app** also needs Git, Go 1.23+, Rust (stable, MSVC) and, on Windows, the Microsoft C++ Build Tools
("Desktop development with C++"), with [r6-dissect](https://github.com/nicktstewart/r6-dissect) checked out next to this
repository (or `R6_DISSECT_DIR` set). Windows 10 and 11 already have the WebView2 runtime.

```sh
npm run setup
npm run desktop         # R6 Replay (my version): its own data, beside the installed app
npm run desktop:build   # its installer
```

`apps/desktop/scripts/build-parser.mjs` builds r6-dissect's command-line program as the desktop app's sidecar (about six
times faster than WebAssembly) before `tauri dev` and `tauri build`; run it once before `cargo check`.
`scripts/copy-parser.mjs` copies the WebAssembly parser from the r6-dissect checkout when it is built there
(`scripts/build-wasm.sh`), and otherwise downloads the one r6replay.com uses.

`R6REPLAY_DATA_DIR` keeps development data out of the real app data folder.

### The pro comparison pack

The "Pros" column comes from a pack of numbers built from pro match replays. Build one from any folder of pro
replays (one subfolder per match):

```sh
npm --prefix apps/desktop run tier1-pack -- --esports <folder>
```

It stores numbers only (about 3 MB for 5,400 rounds), never replays or map geometry.

## Contributing

Issues and pull requests are welcome. Keep replays and game files out of the repository. Every new screen ships with
its Japanese text (`apps/desktop/src/i18n-ja.json`).

## Licence

[GNU AGPL v3 or later](LICENSE). Third-party credits: [NOTICE.md](NOTICE.md). Rainbow Six Siege is a trademark of
Ubisoft; this project is not affiliated with Ubisoft.

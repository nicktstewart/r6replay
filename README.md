# R6 Replay

Free, open-source tools for Rainbow Six Siege match replays (`.rec`). Website: [r6replay.com](https://r6replay.com).

- **Desktop app** (Windows): runs in the background, reads every match you play from the game's replay folder,
  and coaches you on one thing at a time: holding angles, trading, droning, positioning, gunfights and more,
  compared with the players in your lobbies and with pros. Opens any round in 2D, and in 3D from your own game
  install.
- **Web app** at [r6replay.com/app](https://r6replay.com/app/): the same app in the browser, built from the same
  screens (`apps/web`). You add your replay folder yourself (Chrome and Edge keep reading it while the tab is open),
  and rounds open in 2D only: 3D needs the levels the desktop app builds from your own install. Nothing is uploaded;
  matches stay in the browser.
- **Stats export** in both apps: the stats of any set of matches as an Excel workbook or CSV files, core stats (the
  ones SiegeGG shows) and advanced stats apart, ready to combine in Excel or Google Sheets ([STATS.md](docs/STATS.md)).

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
| `docs/` | [PLAYSTYLE.md](docs/PLAYSTYLE.md) (store, watcher, metrics, rules), [COACHING.md](docs/COACHING.md) (focus loop, gunfights, line of sight), [STATS.md](docs/STATS.md) (the stats export: columns, core and advanced, combining exports), [VIEWER.md](docs/VIEWER.md) (the round viewer) |

## Build

You need Node.js 22, pnpm (through `corepack`), Rust (stable), Go 1.23+ and, on Windows, the WebView2 runtime.

1. Check out [r6-dissect](https://github.com/nicktstewart/r6-dissect) next to this repository (or set
   `R6_DISSECT_DIR`) and build its WebAssembly parser there (`scripts/build-wasm.sh`). Only the parser is used:
   `apps/desktop/scripts/copy-parser.mjs` copies the WebAssembly build in, and `scripts/build-parser.mjs` builds its
   command-line program as the desktop app's sidecar (about six times faster; run before `tauri dev` and
   `tauri build`, and once before `cargo check`).
2. Install and run:

   ```sh
   corepack pnpm install
   corepack pnpm desktop   # the desktop app
   corepack pnpm web       # r6replay.com locally: http://127.0.0.1:1433 (landing) and /app/ (web app)
   ```

`R6REPLAY_DATA_DIR` keeps development data out of the real app data folder.

### The pro comparison pack

The "Pros" column comes from a pack of numbers built from pro match replays. Build one from any folder of pro
replays (one subfolder per match):

```sh
corepack pnpm --dir apps/desktop tier1-pack -- --esports <folder>
```

It stores numbers only (about 3 MB for 5,400 rounds), never replays or map geometry.

## Contributing

Issues and pull requests are welcome. Keep replays and game files out of the repository. Every new screen ships with
its Japanese text (`apps/desktop/src/i18n-ja.json`).

## Licence

[GNU AGPL v3 or later](LICENSE). Third-party credits: [NOTICE.md](NOTICE.md). Rainbow Six Siege is a trademark of
Ubisoft; this project is not affiliated with Ubisoft.

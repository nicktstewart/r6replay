# r6replay

Free, open-source tools for Rainbow Six Siege match replays (`.rec`).

- **Desktop app** (Windows): runs in the background, reads every match you play from the game's replay folder,
  and coaches you on one thing at a time: holding angles, trading, droning, positioning, gunfights and more,
  compared with the players in your lobbies and with pros. Opens any round in 2D, and in 3D from your own game
  install.
- **Web viewer** at [r6replay.com](https://www.r6replay.com) (coming to this repository): open a match folder in
  the browser and watch it in 2D. Nothing is uploaded.

Replays are read on your computer and never sent anywhere. The parser is
[r6-dissect](https://github.com/nicktstewart/r6-dissect) (MIT); 3D levels come from
[r6-maps](https://github.com/nicktstewart/r6-maps).

## Repository

| Path | What |
| --- | --- |
| `apps/desktop/` | Tauri 2 + React desktop app |
| `apps/desktop/src/store/` | the match store, replay watcher, players, metrics, coaching rules, focus areas, gunfights, rating |
| `apps/desktop/sight/` | `r6-sight`: line of sight and walkable space on a 3D level |
| `apps/desktop/src-tauri/` | the Rust backend: replay folders, the store on disk, 3D level builds |
| `docs/` | [PLAYSTYLE.md](docs/PLAYSTYLE.md) (store, watcher, metrics, rules), [COACHING.md](docs/COACHING.md) (focus loop, gunfights, line of sight) |

## Build

You need Node.js 22, pnpm (through `corepack`), Rust (stable), Go 1.22+ and, on Windows, the WebView2 runtime.

1. Check out [r6-dissect](https://github.com/nicktstewart/r6-dissect) next to this repository and build its
   WebAssembly parser there (`scripts/build-wasm.sh`). The desktop app copies its viewer in at build time
   (`apps/desktop/scripts/copy-viewer.mjs`; or set `R6_DISSECT_DIR`).
2. Install and run:

   ```sh
   corepack pnpm install
   corepack pnpm desktop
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

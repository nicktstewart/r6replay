# Working in this repository

- Helping someone make their own version, or setting this up on a new computer: follow [MODIFY.md](docs/MODIFY.md). It has
  the setup, and the files to change for common requests.
- This repository is public. Never commit replays (`.rec`), round exports of other people's matches, built 3D levels,
  anything extracted from the game's files, tokens, or personal data. Floor-plan images stay out too: the viewer
  loads them from siegemaps.
- The sample match is one of those exports: it goes out with the builds, never into Git ([HOSTING.md](docs/HOSTING.md)).
- r6-dissect's output comes in through `readRound` (`store/roundCheck.ts`) only. A new field the numbers need is added there too.
- 3D levels and anything computed from them stay on the user's computer; only numbers may be stored or shipped.
- Replays are read locally and never uploaded. Do not add telemetry or network calls without an explicit decision.
- Every screen ships with its Japanese text in `apps/desktop/src/i18n-ja.json` (keys are the English text).
- Parsing is r6-dissect's job: format work goes there, not here.
- Anything that goes through stages is a state machine in `apps/desktop/src/states.ts` ([STATES.md](docs/STATES.md)),
  not a set of flags.
- A file the app cannot rebuild is opened with `openSafely` (`store/safeFile.ts`) and written with `replace_file` (`lib.rs`):
  never start empty over a file that could not be read.
- A number shown or exported has a test in `scripts/stats.test.mjs`, from the made-up round there.
- Check before committing: `npm run typecheck`, `npm test`, `npm --prefix apps/web run build`, and `cargo test --lib` in
  `apps/desktop/src-tauri` when Rust changed. The `checks` workflow runs them on every push and pull request.
- Keep `docs/` in step with the code: [PLAYSTYLE.md](docs/PLAYSTYLE.md) and [COACHING.md](docs/COACHING.md).

# Hosting and releases

Everything here is free to host: r6replay.com is a static site on Cloudflare, and desktop installers are
GitHub Releases. Nothing runs on a server; replays are read on the user's computer or in their browser.

## r6replay.com (Cloudflare Workers, static files)

`apps/web` builds to static files: the landing page at `/` and the web app at `/app/`. The web app parses replays
with r6-dissect's WebAssembly build (about 10 MB, under Cloudflare's 25 MiB file limit) and keeps matches in the
browser (IndexedDB). Cloudflare serves them as a Worker with static assets only (`wrangler.jsonc` at the root): no
Worker script runs, and static file requests are free.

Cloudflare dashboard → Workers & Pages → Create application → Continue with GitHub → `nicktstewart/r6replay`:

| Field | Value |
| --- | --- |
| Project name | `r6replay` (must match `name` in `wrangler.jsonc`) |
| Build command | `bash apps/web/scripts/cf-build.sh` |
| Deploy command | `npx wrangler deploy` (the default) |
| Preview command | the default; or turn off "Enable Preview builds" |
| Advanced settings → Build variables | `SKIP_DEPENDENCY_INSTALL` = `1`, `NODE_VERSION` = `22` |

`cf-build.sh` clones r6-dissect (`R6_DISSECT_REF`, default `main`), builds its WebAssembly parser with the build
image's Go, installs this repository with the pnpm version in `package.json`, and builds the site; then the deploy
command uploads `apps/web/dist`. Later: the Worker's Settings → Domains & Routes → Add → Custom domain →
`r6replay.com`, and again for `www.r6replay.com` (the DNS is already on Cloudflare). `apps/web/public/_headers` sets
caching and a few security headers.

To build it locally the same way: `bash apps/web/scripts/cf-build.sh`, then `npx wrangler deploy --dry-run`.

## The sample match

New users can open one pro match before they have played (`store/sample.ts`). Its files are not in Git. Every build takes
them from `apps/desktop/public/sample` when they were made on this computer, else from the GitHub release `sample-match`;
without either, the app shows no sample button. It adds about 9 MB to the installer.

```bash
npm --prefix apps/desktop run tier1-pack -- --esports <folder with the match> --full --out <pack>
node apps/desktop/scripts/build-sample.mjs --pack <pack> --player "<name in the match>"
```

The match is Team Falcons vs G2 Esports, Chalet, 2026-10-12, seen as Shaiiko. Ubisoft links its replays on the public
[match page](https://www.ubisoft.com/en-us/esports/rainbow-six/siege/match/8371); use only matches with such a link. Every
account and match ID is replaced by a made-up one (the script stops when one is left); player names stay. Make it again when
`FACTS_VERSION` goes up, or its page misses the new numbers.

To publish it, before the website and the app are built: open the
[new release form](https://github.com/nicktstewart/r6replay/releases/new?tag=sample-match&title=Sample+match&prerelease=1), attach
every file of `apps/desktop/public/sample`, keep "Set as a pre-release" on and publish. As a prerelease the updater never takes
it for the latest version of the app.

## Desktop releases (GitHub Releases)

The app's updater reads `https://github.com/nicktstewart/r6replay/releases/latest/download/latest.json`, so a
release needs the installer, its `.sig` and `latest.json`, signed with the updater key whose public half is in
`apps/desktop/src-tauri/tauri.conf.json`. `.github/workflows/release.yml` builds all of it on GitHub's Windows
runners when a tag `v*` is pushed, into a draft release to check and publish. The release page and the update banner in
the app show `apps/desktop/RELEASE_NOTES.md`, so keep it short. It needs two repository secrets:
`TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

## Microsoft Store

The Store copy is the main download: Store installs never show SmartScreen, and the Store signs the package, so
no certificate is needed. The GitHub Releases installer stays as the second download.

The Store build is the same app packaged as MSIX (`apps/desktop/packaging/msix`). Running from its package, the app
leaves updates to the Store and starts with Windows through the package's startup task (`src-tauri/src/store.rs`).

Once, in Partner Center (storedeveloper.microsoft.com, free for individuals):

1. Create the app and reserve the name "R6 Replay".
2. From Product identity, copy `Package/Identity/Name`, `Package/Identity/Publisher` and
   `Package/Properties/PublisherDisplayName` into `apps/desktop/packaging/msix/store.json`.
3. Privacy policy URL: `https://r6replay.com/privacy`.
4. Fill in the listing (description, screenshots, age rating). The app declares the `runFullTrust` capability;
   explain it as "a desktop app that reads the replay files Rainbow Six Siege saves".

Each release:

```powershell
winget install Microsoft.winappcli --source winget   # once
cd apps/desktop
corepack pnpm msix
```

Upload `src-tauri/target/msix/R6Replay_<version>_x64.msix` in a new submission. The listing text is in
`packaging/msix/listing.md`; screenshots never show real player names. Certification takes up to three
business days. Once the app is live, remove `hidden` from the Store button in `apps/web/index.html` (search `STORE_URL`).
The Store page: https://apps.microsoft.com/detail/9MXQCHQ8KRNG

## Windows SmartScreen

An unsigned installer from the web shows "Windows protected your PC" until it has a reputation. The ways around
it, cheapest first:

- **Microsoft Store**: installs from the Store never show SmartScreen. Registration is free for individual
  developers. The Store signs MSIX packages itself; EXE or MSI installers must already be signed by a trusted
  authority, so the Store path means packaging the app as MSIX. Store builds update through the Store, not the
  app's own updater.
- **SignPath Foundation**: free code signing for open-source projects (OSI licence, public source, releases built
  by CI from that source: the release workflow above). The certificate is in the Foundation's name, and each
  release is approved by hand. Reputation still builds over the first downloads.
- **winget**: a manifest in `microsoft/winget-pkgs` lets people run `winget install`, which downloads the installer
  without the browser's mark of the web.
- **A paid certificate**: an OV code signing certificate costs roughly USD 150 to 300 a year. Microsoft's Artifact
  Signing (about USD 10 a month) is open to individuals only in the United States and Canada.

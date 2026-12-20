# Hosting and releases

Everything here is free to host: r6replay.com is a static site on Cloudflare Pages, and desktop installers are
GitHub Releases. Nothing runs on a server; replays are read on the user's computer or in their browser.

## r6replay.com (Cloudflare Pages)

`apps/web` builds to static files: the landing page at `/` and the web app at `/app/`. The web app parses replays
with r6-dissect's WebAssembly build (about 10 MB, under Pages' 25 MiB file limit) and keeps matches in the browser
(IndexedDB).

Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git → `nicktstewart/r6replay`:

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Build command | `bash apps/web/scripts/cf-build.sh` |
| Build output directory | `apps/web/dist` |
| Environment variables | `NODE_VERSION` = `22`, `GO_VERSION` = `1.23.4`, `PNPM_VERSION` = `10.20.0` |

`cf-build.sh` clones r6-dissect (`R6_DISSECT_REF`, default `main`), builds its WebAssembly parser, installs this
repository and builds the site. Then Custom domains → add `r6replay.com` and `www.r6replay.com` (the domain's DNS is
already on Cloudflare, so the records are made for you). `public/_headers` sets caching and a few security headers.

To build it locally the same way: `bash apps/web/scripts/cf-build.sh` (or `corepack pnpm --dir apps/web build` with
r6-dissect checked out next to this repository).

## Desktop releases (GitHub Releases)

The app's updater reads `https://github.com/nicktstewart/r6replay/releases/latest/download/latest.json`, so a
release needs the installer, its `.sig` and `latest.json`, signed with the updater key whose public half is in
`apps/desktop/src-tauri/tauri.conf.json`. `.github/workflows/release.yml` builds all of it on GitHub's Windows
runners when a tag `v*` is pushed, into a draft release to check and publish. It needs two repository secrets:
`TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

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

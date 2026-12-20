#!/usr/bin/env bash
# Builds r6replay.com on Cloudflare Pages (or anywhere with Node 22, Go 1.23+ and git): fetches r6-dissect, builds
# its WebAssembly parser, installs this repository and builds the static site into apps/web/dist.
#   Cloudflare Workers Builds: build command `bash apps/web/scripts/cf-build.sh`, deploy command `npx wrangler deploy`.
# R6_DISSECT_REF picks the r6-dissect branch or tag (default main); R6_DISSECT_DIR uses a checkout you already have.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
if [ -z "${R6_DISSECT_DIR:-}" ]; then
  R6_DISSECT_DIR="$ROOT/.r6-dissect"
  rm -rf "$R6_DISSECT_DIR"
  git clone --depth 1 --branch "${R6_DISSECT_REF:-main}" https://github.com/nicktstewart/r6-dissect "$R6_DISSECT_DIR"
fi
export R6_DISSECT_DIR
(cd "$R6_DISSECT_DIR" && sh scripts/build-wasm.sh "$(git rev-parse --short HEAD 2>/dev/null || echo dev)")
cd "$ROOT"
corepack enable >/dev/null 2>&1 || true
corepack pnpm install --frozen-lockfile
corepack pnpm --dir apps/web build

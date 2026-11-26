#!/usr/bin/env bash
# Reproducible build of the D2.js node package atlas renders with — our own vendored copy of
# @terrastruct/d2, built from d2lang/d2 source instead of the stale npm release.
#
# Why vendor (see README.md): npm's @terrastruct/d2 stopped at 0.1.33 (embeds d2 v0.7.0, 2025-08)
# while upstream shipped d2 v0.9.0 + D2.js 0.1.34 (2026-09) with native-Go dagre/ELK (peak RSS
# 954 → 436 MB, 276 MB with --liftoff-only), bundled open-source TALA, dispose(), and the
# concurrent-call fix. Neither is on npm.
#
# The wasm is bit-for-bit reproducible from (commit, Go toolchain, ldflags): this script pins all
# three and checks the result against SHA256SUMS, so anyone can re-derive the artifact.
#
#   vendor/d2js/build.sh            build → vendor/d2js/dist/, verify against SHA256SUMS
#   vendor/d2js/build.sh --update   build and rewrite SHA256SUMS (only when bumping the pins)
#
# Needs: git, go (any; GOTOOLCHAIN fetches the pinned one), node (for `npm pack`). ~820 MB RAM
# for a cold build — run it on snowman, not on the box.
set -euo pipefail

D2_REPO=https://github.com/d2lang/d2.git
D2_TAG=v0.9.0
D2_COMMIT=d5a51743b6d5c00f1ec6f8340003f5d5a6ba4eda
GO_TOOLCHAIN=go1.27.0
JS_VERSION=0.1.34
PKG_VERSION="${JS_VERSION}-d2.${D2_TAG#v}"

HERE="$(cd -- "$(dirname -- "$0")" && pwd)"
OUT="$HERE/dist"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "→ d2 ${D2_TAG} (${D2_COMMIT:0:12}), ${GO_TOOLCHAIN}, D2.js ${JS_VERSION}"
git clone -q --depth 1 --branch "$D2_TAG" "$D2_REPO" "$WORK/d2"
got="$(git -C "$WORK/d2" rev-parse HEAD)"
[[ "$got" == "$D2_COMMIT" ]] || { echo "✗ tag ${D2_TAG} is ${got}, expected ${D2_COMMIT}"; exit 1; }

export GOTOOLCHAIN="$GO_TOOLCHAIN" GOFLAGS=-mod=mod CGO_ENABLED=0
(cd "$WORK/d2" && GOOS=js GOARCH=wasm go build -trimpath \
  -ldflags="-s -w -X github.com/d2lang/d2/lib/version.Version=${D2_TAG} -X github.com/d2lang/d2/d2js/d2wasm.jsVersion=${JS_VERSION}" \
  -o "$WORK/d2.wasm" ./d2js)

# Assemble the node-esm build exactly as upstream's bun build.js does for node (it only bundles
# the browser variant): platform.js re-exports the node platform with the module-dir banner, and
# worker.js is worker.node.js. wasm_exec.js MUST come from the same toolchain as the wasm.
JS="$WORK/d2/d2js/js"
PKG="$WORK/pkg"
mkdir -p "$PKG/dist/node-esm"
cp "$JS/src/index.js" "$PKG/dist/node-esm/index.js"
cp "$JS/src/worker.node.js" "$PKG/dist/node-esm/worker.js"
{
  echo 'import { dirname as __d2Dirname } from "node:path";'
  echo 'import { fileURLToPath as __d2FileURLToPath } from "node:url";'
  echo 'const __D2_NODE_MODULE_DIR__ = __d2Dirname(__d2FileURLToPath(import.meta.url));'
  cat "$JS/src/platform.node.js"
} > "$PKG/dist/node-esm/platform.js"
cp "$WORK/d2.wasm" "$PKG/dist/node-esm/d2.wasm"
cp "$(go env GOROOT)/lib/wasm/wasm_exec.js" "$PKG/dist/node-esm/wasm_exec.js"
cp "$JS/index.d.ts" "$PKG/index.d.ts"
cp "$WORK/d2/LICENSE.txt" "$PKG/LICENSE.txt"
[[ -f "$JS/THIRD_PARTY_NOTICES.txt" ]] && cp "$JS/THIRD_PARTY_NOTICES.txt" "$PKG/"
cat > "$PKG/package.json" <<JSON
{
  "name": "@terrastruct/d2",
  "version": "${PKG_VERSION}",
  "description": "D2.js ${JS_VERSION} + d2 ${D2_TAG} (node ESM only) — atlas vendored build of d2lang/d2@${D2_COMMIT:0:12}",
  "license": "MPL-2.0",
  "type": "module",
  "types": "./index.d.ts",
  "exports": { ".": { "types": "./index.d.ts", "default": "./dist/node-esm/index.js" } },
  "files": ["dist", "index.d.ts", "LICENSE.txt", "THIRD_PARTY_NOTICES.txt"]
}
JSON

rm -rf "$OUT" && mkdir -p "$OUT"
(cd "$PKG" && find . -type f -print0 | sort -z | xargs -0 sha256sum) > "$OUT/files.sha256"
# Deterministic tarball: fixed mtimes/owners/order, no gzip timestamp.
tar --sort=name --mtime='2026-09-07 00:00Z' --owner=0 --group=0 --numeric-owner \
  -C "$WORK" -cf - pkg | gzip -n -9 > "$OUT/d2js-${PKG_VERSION}.tgz"

SUMS="$HERE/SHA256SUMS"
(cd "$OUT" && sha256sum "d2js-${PKG_VERSION}.tgz") > "$WORK/tgz.sha256"
if [[ "${1:-}" == "--update" ]]; then
  { cat "$WORK/tgz.sha256"; sed 's#  \./#  pkg/#' "$OUT/files.sha256"; } > "$SUMS"
  echo "✓ wrote $SUMS"
else
  [[ -f "$SUMS" ]] || { echo "✗ no SHA256SUMS — run with --update once, review, commit"; exit 1; }
  diff <(cat "$WORK/tgz.sha256"; sed 's#  \./#  pkg/#' "$OUT/files.sha256") "$SUMS" >/dev/null \
    || { echo "✗ build differs from SHA256SUMS (toolchain/source drift?)"; diff <(sed 's#  \./#  pkg/#' "$OUT/files.sha256") <(tail -n +2 "$SUMS") | head; exit 1; }
  echo "✓ reproduced: matches SHA256SUMS"
fi
ls -la "$OUT"

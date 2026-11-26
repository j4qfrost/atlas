# Vendored D2.js (`@terrastruct/d2`, built from source)

atlas renders D2 with **D2.js 0.1.34 + d2 v0.9.0**, built here from
[`d2lang/d2`](https://github.com/d2lang/d2) @ `d5a51743` with go1.27.0. `build.sh` is the
whole recipe, and the output is **bit-for-bit reproducible**: `SHA256SUMS` pins the tarball and
every file in it.

## Why not npm

| | npm `@terrastruct/d2` 0.1.33 | vendored 0.1.34 + d2 v0.9.0 |
|---|---|---|
| d2 engine | v0.7.0 (2025-08) | v0.9.0 (2026-09) |
| peak RSS, 56 atlas diagrams + 30 big renders | 954 MB | 436 MB, **276 MB with `node --liftoff-only`** |
| RSS after `dispose()` | no `dispose()` | 81 MB (`--liftoff-only`) |
| render time (median, atlas corpus) | 71 ms | 31 ms (44 ms liftoff-only) |
| concurrent calls on one instance | deadlock | fixed |
| layouts | dagre, elk | dagre, elk, **TALA** (open source since v0.9.0) |
| fleet edge crossings | 124 (CLI v0.7.2) | dagre 158 · elk 88 · **tala 53** · harness pick 52 |

d2 v0.8.2 replaced the JavaScript runtimes embedded in the wasm (dagre.js, ELK.js, MathJax) with
native Go ports. That's where the memory went. Upstream moved to `github.com/d2lang/d2`, and
`oss.terrastruct.com/d2` stops at v0.7.2.

Reproducibility note: the embedded font subset is deflate-compressed, so its bytes depend on the Go
toolchain. The committed SVGs came from a go1.27.1-built v0.7.2 CLI, the box's CLI is the v0.7.1
release, and npm's wasm is go1.24.6/v0.7.0. Today those three produce different SVG bytes for the
same source. One pinned artifact for every renderer ends that.

## Build / verify

```sh
vendor/d2js/build.sh            # → vendor/d2js/dist/d2js-0.1.34-d2.0.9.0.tgz, checked against SHA256SUMS
vendor/d2js/build.sh --update   # only when bumping D2_TAG / D2_COMMIT / GO_TOOLCHAIN / JS_VERSION
```

A cold build needs ~820 MB RAM. Build on snowman, not on the box.

## Publish + consume (migration phase 1)

Publish once per bump to the Forgejo generic package registry:

```sh
V=0.1.34-d2.0.9.0
curl --fail --user "j4qfrost:$(rbw get 'Forgejo Token')" \
  --upload-file vendor/d2js/dist/d2js-$V.tgz \
  https://git.legionofweird.dev/api/packages/j4qfrost/generic/d2js/$V/d2js-$V.tgz
```

Consume it as a **direct dependency**. No `pnpm.overrides` entry is needed because nothing
depends on `@terrastruct/d2` transitively; add one only if that changes. pnpm records the
tarball's sha512 in the lockfile and verifies it on every install:

```json
"dependencies": {
  "@terrastruct/d2": "https://git.legionofweird.dev/api/packages/j4qfrost/generic/d2js/0.1.34-d2.0.9.0/d2js-0.1.34-d2.0.9.0.tgz"
}
```

On the box, the image build must reach Forgejo without the Cloudflare hairpin. Build on the CI
network (`build: { network: ci_default }` in `deploy/hetzner-compose.yml`) and point pnpm at
`http://forgejo:3000/...`, or fetch the tarball with `curl` + `sha256sum -c` the same way the
Dockerfile already fetches the d2 CLI.

Run node with `--liftoff-only` (`CMD ["node", "--liftoff-only", "build"]`). Liftoff is V8's
baseline wasm compiler, and skipping TurboFan cuts the D2 worker's peak from ~436 to ~276 MB at
~40% slower renders. Output is unchanged.

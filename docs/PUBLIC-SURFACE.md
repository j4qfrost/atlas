# Public surface: what anonymous visitors can reach

_2026-11-26. The showcase goal is to show as much of atlas as possible without giving the
internet a new way into the box or the home network. Update this table whenever a route changes
who can reach it._

## Rules every public feature follows

1. **Built from scrubbed data only.** Anything public is derived from `loadProjects()` /
   `publicProjects()` (per-viewer, cross-references to unreadable projects removed) or from a
   diagram that passes `publicLeaks`. Nothing reads the raw snapshot for an anonymous viewer.
2. **Fail closed.** When a derived artefact might leak (e.g. a diagram source whose stripped text
   still names an internal project), the route 404s. The rendered SVG stays up either way.
3. **No new outbound path for strangers.** Anonymous requests never cause new work on snowman
   beyond what existed (one cached, capped Ollama embed per search). Explanations are served
   from cache, or queued; never generated on demand for the public view.
4. **Bounded cost.** Every anonymous endpoint that costs something downstream is rate-limited
   per client (`src/lib/server/rateLimit.ts`) and input-capped.
5. **No server-side rendering of visitor input.** `d2` never runs on text a visitor supplied (D2
   imports can read files, and layout is CPU-heavy). The studio stays behind Forgejo write.

## Route inventory (anonymous viewer)

| Route | Public? | Downstream cost | Guard |
|---|---|---|---|
| `/`, `/project/:name`, `/groups` | yes | none (snapshot) | scrubbed records |
| `/map` *(new)* | yes | none (snapshot + embeddings file) | built from `loadProjects()`; vectors compared only among visible names |
| `/api`, `/openapi.json` | yes | none (static text) | studio endpoints listed only for editors |
| `/diagrams`, `/diagrams/:p/:n` | public owners | none | `findDiagram` view gate |
| `/diagrams/:p/:n.svg` | public owners | none | own CSP `default-src 'none'`, CORP cross-origin (embeddable) |
| `/diagrams/:p/:n.d2` *(new)* | public owners | none | comments stripped, leak gate re-run, 404 on any hit; `text/plain` + `sandbox` CSP |
| `/diagrams/:p/:n/explain` | public owners | GET: may queue a job; POST: disk write | cache/queue only for public; 60/min each |
| `/playground` *(new)* | yes | none — renders in the visitor's browser | see *D2 playground* below |
| `/playground/frame` | yes | none | renderer document: own CSP, `sandbox allow-scripts`, framable only by atlas |
| `/playground/d2.wasm` | yes | none (static) | bytes re-verified against `vendor/d2js/SHA256SUMS`; 404 on mismatch |
| `/resume`, `/resume.pdf` *(new)* | yes | none (static) | curated PDF, checksum-verified; see *Public resume* below |
| `/api/search` | yes | Ollama embed on snowman | 30/min, 4 KB body, 200-char query, LRU cache, ≤2 concurrent embeds (falls back to text) |
| `/api/status/:name` | public projects | 2 Forgejo API calls per miss | 60 s cache, 120/min |
| `/reports`, `/reports/:slug` | `public: true` reports only | none | `publicReports()` |
| `/s/:id`, `og.png` | public-project sessions | ledger read | `publicProjectForRoot` |
| `/login`, `/auth/login/:p` | yes | state cookie | 20/min |
| `/studio`, `/api/studio/*`, `…/source` | **no** | — | Forgejo write + editor enabled |
| `/workspace/*`, `/resumes`, private reports | **no** | — | owner only |
| `portfolio` / `ideas` diagrams | **no** | — | namespace repo grant; every current map names internal projects |

## Caching

Diagrams (`.svg`, `.d2`) and social cards are sent `private, no-cache` with an ETag
(`src/lib/server/revalidated.ts`): Cloudflare never stores them and browsers re-check each time, so
hiding a project takes effect at once, with nothing to purge.

The playground wasm is the opposite: public, large and content-addressed, so it is `immutable` at its
own `?v=<hash>` and `no-store` at any other. Cloudflare needs a Cache Rule to store `.wasm`.

## Headers (every response)

Page CSP from `svelte.config.js` (`kit.csp`, nonce mode): `default-src 'self'`, scripts only
`'self'` + nonce, `frame-ancestors 'none'`, `object-src 'none'`, `form-action 'self'`,
`img-src` also `https:` (signed-in avatars). Plus `securityHeaders.ts`: HSTS (TLS only), nosniff,
`X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, a deny-all
`Permissions-Policy`, COOP `same-origin`, CORP `same-origin` except embeddable images.
Verified with headless Chromium: no CSP violations on `/`, `/map`, a diagram viewer, a project
page, `/groups`, `/reports`.

## D2 playground

Visitors' D2 never reaches the server. The page posts the source to a sandboxed iframe
(`/playground/frame`, opaque origin: no atlas cookies, storage or APIs), which runs the pinned
D2.js wasm in a `blob:` worker and displays the SVG itself, so a hostile diagram from a share
link can't script the atlas page. The frame's CSP: `default-src 'none'`, one nonced script,
`'wasm-unsafe-eval'` (no `'unsafe-eval'`), and `connect-src` limited to the single wasm URL.
Share links carry the diagram in the URL fragment (never sent to the server); decoding is capped
at 64 KB to refuse decompression bombs. The wasm comes from `vendor/d2js/build.sh`
(reproducible), is prepared by `scripts/playground-assets.mjs` on snowman, synced to
`ATLAS_PUBLIC_DIR/d2`, and re-verified byte-for-byte against the committed pins before serving.
Verified in headless Chromium: renders, no CSP violations, parent gets `SecurityError` reaching
into the frame, hostile labels / `javascript:` links stay inert.

## Public resume

`scripts/public-resume.mjs` (run by forge's `atlas-sync-private` on snowman) renders tsuzuki's
master resume with the contact header cut by `resume.public.json`: location widened to a region,
only GitHub/LinkedIn kept, phone and email dropped. It then fails closed on the extracted PDF
text: any phone number, email address, the original city, tailnet detail, or an internal project
name outside `allowInternalNames` means nothing is written. The box serves only a PDF whose
sha256 matches its verified metadata. Visitors never cause a call to tsuzuki or snowman.

## Deliberately not public (and what it would take)

| Feature | Why not | Safe path if wanted |
|---|---|---|
| Read-only studio | the studio's endpoints are the only write surface; splitting read from write there is the riskiest refactor in the app | a separate read-only route reusing `CodeEditor` + the `.d2` endpoint above |
| Portfolio / ideas maps | each names 3–35 internal projects | `/map` is the generated public equivalent |
| Role-tailored resumes | reveal which roles are being targeted | stay on the owner-only `/resumes` proxy |
| Session-cost ledger stats | spend and activity timing are opsec-relevant | coarse, monthly, public-project-only aggregates computed at sync time |

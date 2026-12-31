# Agent guide: atlas

A SvelteKit portfolio site that shows different people different things. One Node process serves anonymous visitors, signed-in
collaborators and the owner **from the same routes**, so most serious mistakes here are access mistakes, not crashes.

**This repository is public.** `main` is mirrored to GitHub, and merging deploys https://atlas.legionofweird.dev.

## The design you must not break

| Idea | Where | Rule |
|---|---|---|
| Forgejo decides access | `src/lib/server/access.ts`, `docs/ACCESS.md` | No second permission table, no name-based exceptions |
| One place filters data | `src/lib/server/data.ts` | Pages use its per-viewer results; never import `data/*.json` in a route |
| Fail closed | `computeVisibility`, `publicLeaks` | Unknown means hidden. Hidden is a **404**, never a 403 that confirms a name |
| Integrations are optional | `src/lib/server/integrations/` | Return "offline". A dead service must not break or slow a page |
| Strangers cause bounded work | `rateLimit.ts`, `embedGuard.ts` | Cap input, rate and concurrency; never run `d2` on visitor input |
| Code here, data elsewhere | `scripts/data-root.mjs` | This repo has samples only. Real data and deploy config are in the private `atlas-data` |

Changing who can reach a route means updating `docs/PUBLIC-SURFACE.md` in the same pull request. Adding an endpoint also means
updating `src/lib/apiSpec.ts`; a test checks that.

## Production facts that affect your code

- **One instance, restarted on every deploy.** Memory caches vanish and there is a short gap. Do not rely on in-process state.
- **Memory is capped** (768 MB), and the image is built on the same small server. Avoid heavy dependencies and large data loaded per request.
- **Only the mounted volume persists:** studio worktrees, cached explanations and the release-checklist SQLite. Everything else is
  replaced. Changes to that SQLite schema must work with the existing file, and with the previous code after a rollback.
- **Search, cost and explain back ends may be offline for weeks.** Test that state, not just the happy path.
- **A CDN sits in front.** Signed-in responses stay `private, no-store`. Diagrams and social cards revalidate every time, so hiding a
  project takes effect at once. Only content-addressed files may be `immutable`.
- **Configuration is environment variables**, added in three places: `.env.example` here, the Compose file and the Actions secrets in
  `atlas-data`. Missing configuration must turn a feature off, not crash the server.

## Before you push

```bash
export ATLAS_ROOT=$PWD      # otherwise a sibling atlas-data checkout is used and can hide failures
pnpm install --frozen-lockfile && pnpm exec svelte-kit sync
pnpm check && pnpm lint && pnpm test && pnpm build
gitleaks detect --no-banner # one known false positive: vendor/d2js/README.md
```

For anything touching visibility, sessions, headers or caching, also try it as **signed out, read-only collaborator and owner**, and
include a test for the person who must *not* see it. Check the diff and commit messages for private project names, real data,
addresses and credentials: branches are public as soon as they are pushed, before CI can object.

## Release

1. Open a pull request on Forgejo. `main` requires `ci / app (pull_request)`. Push to the `forgejo` remote only, never to GitHub.
2. If the change needs a new setting or data, **merge the `atlas-data` side first**, in a form the current code ignores.
3. Merge when the owner has asked for it to ship. CI here passes on sample data, then asks `atlas-data` to build with real data and
   replace the container. **That second run can fail after the first passed**; the old version then keeps serving.
4. Verify signed out: the home page, one public project, one diagram, the page you changed, and that `/workspace` is a 404. Then check
   signed in. Confirm the second run deployed your commit.
5. Roll back by reverting in a new pull request. If private data showed, revert first and investigate after; if a secret leaked,
   revoke it before anything else. Git history and mirrors keep what was pushed.

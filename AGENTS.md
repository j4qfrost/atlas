# Agent guide: atlas

**This repo is public.** `main` is copied to GitHub automatically, and merging also deploys the live site.
Real project data and the deploy config live in the private `atlas-data` repo, never here.

## Before you push

Work in a branch, in your own worktree if the checkout has someone else's edits. Then run what CI runs, against the
sample data (a sibling `atlas-data` checkout is used otherwise, which can hide failures):

```bash
export ATLAS_ROOT=$PWD
pnpm install --frozen-lockfile && pnpm exec svelte-kit sync
pnpm check && pnpm lint && pnpm test && pnpm build
gitleaks detect --no-banner      # one known false positive: vendor/d2js/README.md
```

Leak check, for the diff **and** the commit messages: no private project names, real project data, server addresses,
private hostnames or credentials. CI looks for private names, but only after the branch is pushed, and Forgejo branches
are public too. If you are not sure something is public, stop and ask.

## Push and merge

- `forgejo` is the only remote to push to. Never push to GitHub: it is a mirror of `main`, and a commit made there would
  be overwritten or break the mirror.
- `main` is protected. Open a pull request on Forgejo and wait for `ci / app (pull_request)`.
- Merging publishes and deploys, so do it only when the owner asked for the change to land.
- If something private was pushed, tell the owner at once. Deleting the commit is not enough; rotate any secret.

## Deploy

Merging to `main` is the deploy: CI here asks `atlas-data` to combine the code with the real data, test it, build the
image and replace the container. Do not deploy by hand.

1. Wait for **both** runs: `ci` here, then `ci` in `atlas-data`. The second can fail when the first passed, because it
   uses the real data; the old version then keeps running.
2. Check https://atlas.legionofweird.dev and a page you changed, signed out.
3. To redeploy without a change, run the `ci` workflow of `atlas-data` from its Actions page.
4. To roll back, revert the merge in a new pull request.

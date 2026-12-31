# Access control: Forgejo is the source of truth

_2026-11-26. Replaces the `ATLAS_AUTH_ALLOW` all-or-nothing allowlist (M1)._

Who can see or edit what on atlas comes from **Forgejo repository permissions**. To share a
project, add someone on Forgejo; atlas picks it up within a minute. atlas keeps no grants table
of its own, so there is nothing to keep in sync.

## The model

Every atlas resource maps to one Forgejo repository:

| atlas resource | governed by |
|---|---|
| project `<p>` (card, page, status, search hit) | the repo in `<p>`'s `repo.forgejo` URL, e.g. `j4qfrost/moot` |
| diagrams owned by `<p>` | the same repo |
| `portfolio` / `ideas` diagrams (cross-project maps, planning) | the **namespace repo**: `ATLAS_NAMESPACE_REPO`, default `j4qfrost/atlas-data` |
| owner surfaces: workspace notes, resumes, private reports, migration tracker | **admin** on the namespace repo |

The viewer's level on that repo decides what they get:

| Forgejo permission | atlas level | what it unlocks |
|---|---|---|
| none (and the project isn't public) | `none` | hidden: 404, never listed, name scrubbed everywhere |
| Read | `read` | listed; project page, CI status, diagrams, search hit |
| Write | `write` | plus editing that owner's diagrams in `/studio` |
| Admin | `admin` | write; on the namespace repo, also the owner surfaces |

**Public projects** (their Forgejo repo was anonymously readable at the last `pnpm sync`, and still is:
with `ATLAS_LIVE_VISIBILITY=1` atlas re-checks every 30 s and hides a repo that went private;
showing a newly public one takes a sync. GitHub visibility never counts) are `read` for everyone,
signed in or not. A grant can raise that level but never lower it.

### Granting access, individually or by organization

All grants are made in Forgejo, the usual way:

- **One person:** Repo → Settings → Collaborators → add them with Read or Write.
- **An organization:** move or create the repo under an org, then give a team access
  (Org → Teams → *team* → Repositories) with Read, Write or Admin. Every team member gets that
  level on atlas. Members of an org also see its public repos.
- **Revoking:** remove the collaborator, team membership or repo. atlas drops the grant once
  its cache expires (`ATLAS_ACCESS_TTL`, default 60 s). Revoking the "atlas" app under the
  user's Settings → Applications signs them out on their next request.

Anything Forgejo itself returns from `GET /user/repos` counts: owned repos, collaborations,
org-team repos, and public repos of orgs the user belongs to. atlas never computes inheritance
on its own.

## How it works

```
sign in (Forgejo OAuth, scope "openid profile read:user read:repository")
  └─ callback: signed session cookie (profile) + atlas_fgt cookie (token set, AES-256-GCM)
every request (hooks.server.ts → viewer.ts)
  ├─ unseal session → decrypt token (refresh it ≤60 s before expiry)
  ├─ cachedRepoLevels(user)  ── miss → GET /api/v1/user/repos (paged) with the USER's token
  │     TTL 60 s · concurrent misses share one call · outage: last good grants ≤15 min,
  │     then none · 15 s back-off after a failure · 401 → refresh once → else sign out
  └─ Access {repo → level} in the request context
        data.ts      loadProjects() = readable projects, cross-refs scrubbed to readable names
        diagrams.ts  ownerVisible / canEdit per owner; studio tree + owner picker filtered
        studioGit.ts commits only the changed files of owners the viewer can write
        explain.ts   explanations scrubbed to readable names
```

- **Least privilege:** atlas resolves permissions with the viewer's own token. It holds no
  admin or service token for this, so it can never show someone more than Forgejo would.
- **Stateless:** the token lives encrypted in the viewer's cookie. There is no session table,
  and a redeploy logs nobody out.
- **Caching:** responses for signed-in viewers are `private, no-store` + `Vary: cookie`.

### Break-glass and other providers

`ATLAS_AUTH_ALLOW` still exists, but it is now **optional** and means "site admin, sees and
edits everything". It exists for GitHub/Discord sign-ins, whose identities don't map to Forgejo
permissions, and as a fallback if Forgejo is down. A GitHub or Discord account that isn't on the
list is signed in but sees only the public portfolio.

Outside OAuth mode (`pnpm dev`, or no `ATLAS_AUTH_SECRET`), `ATLAS_VIEW=internal|public` behaves
as before: site admin or anonymous.

## The studio with many editors

One shared working tree doesn't work for several people: they would see each other's unsaved
edits, and one person's commit would sweep in another's work. In push mode (the box) each
editor now gets their **own git worktree**:

```
/srv/studio/atlas                 base clone (object store only — not edited any more)
/srv/studio/worktrees/<login>-<id>  one per account, branch studio-<login>
  save   → renders into the editor's worktree (scripts/diagrams.mjs follows the request's root)
  commit → only changed files under owners the editor can WRITE (+ data/diagrams.json)
         → push studio-<login> → open/reuse "studio edits by <name>" PR into main
```

- A worktree is created on the editor's first studio action, from `origin/studio-<login>` if it
  exists, otherwise from `origin/main`.
- Editors see their own unmerged saves; everyone else sees the published copy (`/app`) until the
  PR merges and the image redeploys.
- Commits are authored as the signed-in account; the committer stays "atlas studio".
- The branch is `studio-<login>`, not `studio/<login>`: the legacy `studio` branch already exists,
  and git can't hold both `studio` and `studio/…`.

## MCP servers

An MCP server hands a project to an agent, so one tied to a project needs more than read access. The
viewer comes from Forgejo, the project's rules from the ABAC policy (`data/abac.json`, refreshed by
`pnpm sync`), and `src/lib/server/abac.ts` decides, in this order:

| Check | Otherwise |
|---|---|
| the viewer can read the repo on Forgejo | not offered |
| the project has attributes, and `agent_access` is not `none` | not offered |
| `secrets` is `none` | not offered |
| `criticality` is not `high`, or the viewer has elevated clearance | not offered |
| for write tools: `agent_access: read-write`, a `mutation` policy and elevated clearance | read-only setup, or not offered if there is none |

**Elevated clearance** is admin on that repo with an account that isn't **restricted**. To change it in
Forgejo: a repo's Settings → Collaborators, or Site Administration → User Accounts → Restricted. atlas
re-reads both within `ATLAS_ACCESS_TTL`. The owner sees what was withheld and why on `/api`.

This controls what atlas offers. A running server is limited by its own mode and by the token it is
given, so give agents a token of their own. The policy's egress and audit rules need the sandbox that
runs the agent, so atlas doesn't evaluate them.

## Deploying this change (ops checklist)

1. **Check that Forgejo honours granular OAuth scopes.** atlas asks for
   `openid profile read:user read:repository`. The `/user` group requires `read:user` and the
   `/repos` route requires `read:repository`. Existing users may need to revoke only their Atlas
   grant in Forgejo Settings → Applications, then sign in again. Do not delete the OAuth app.
   Some Gitea-lineage versions ignore granular scopes on OAuth
   grants and issue a token with full access unless the instance opts in. Make sure the box's
   Forgejo issues read-only tokens. Look for an `[oauth2]` additional-grant-scopes setting in
   `app.ini` for this version, or test a token against a write endpoint, which should return
   403. Until you've confirmed this, atlas holds a stronger token than it needs (encrypted, never
   logged, never sent anywhere but Forgejo).
2. **Everyone signs in again once.** Sessions from before this change carry no Forgejo token.
   They keep working but have no grants, apart from `ATLAS_AUTH_ALLOW` admins.
3. **Optional:** set `ATLAS_NAMESPACE_REPO` if the portfolio/ideas namespaces should be governed
   by a repo other than `j4qfrost/atlas`, for example an org repo whose team decides who sees
   the cross-project maps.
4. **Legacy studio branch:** uncommitted edits in the base clone's `studio` checkout are not
   carried into the new per-user worktrees. Commit or merge them first. The open `studio` → `main`
   PR, if there is one, can be merged as usual.

## Known limits (phase 2)

- **Diagrams live in the atlas repo**, so a collaborator's edit to project X's diagram is a PR
  into atlas, merged by the atlas owner, not by X's maintainers. The next step is to move each
  project's diagrams into its own repo (e.g. `.atlas/diagrams/*.d2`). Studio commits would then
  go to that repo under the editor's own token, and "write on X" would mean exactly "can merge
  X's diagrams".
- **The project catalogue is still the `~/Projects` snapshot** (`pnpm sync`). Forgejo decides who
  can see a project, but only projects in the snapshot exist. Letting every Forgejo user bring
  their own repos means discovering projects from Forgejo (the repos a viewer can read that carry
  an atlas manifest) instead of from `project-tags.json`.
- **Owner surfaces stay single-owner.** Workspace notes, resumes and private reports are one
  person's files synced from snowman. Per-user equivalents would need per-user storage.
- **Diagram contents follow their owner.** Someone who can read a private project's diagram
  sees every name in it, including projects they can't read. The same goes for
  portfolio/ideas maps. The public-leak gate still applies to public owners.
- **The manifest is shared.** `data/diagrams.json` is one file, so two editors' PRs can conflict
  on it. Per-diagram sidecar metadata would remove that conflict.

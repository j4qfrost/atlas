import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { error } from '@sveltejs/kit';
import { requireOwner } from './data';
import { requestContext } from './requestView';

export type TaskStatus = 'todo' | 'blocked' | 'done';
type Task = { id: string; phase: string; title: string; detail: string; command?: string };
type Plan = { name: string; tasks: Task[] };

// Keep project-specific release details out of public snapshots and client bundles.
const plans = new Map<string, Plan>([
  [
    'playtest',
    {
      name: 'Playtest',
      tasks: [
        {
          id: 'local',
          phase: 'Rehearse',
          title: 'Run the release checks',
          detail:
            'From Playtest with Node 26. Test the shared Rust module, two local Workers, D1 and concurrent decisions.',
          command: 'scripts/cloud-local.sh test'
        },
        {
          id: 'review',
          phase: 'Rehearse',
          title: 'Review Friday and Monday',
          detail:
            'Play each desk, review every required beat and inspect public notes. Keep review.json private.',
          command: 'python3 -m storyarc.cli scan && python3 -m storyarc.cli review'
        },
        {
          id: 'proof',
          phase: 'Rehearse',
          title: 'Prepare the reviewed release',
          detail:
            'Include release.json with the matching source and preview in a reviewed commit. Never sign off on behalf of the author.',
          command: 'python3 -m storyarc.release prepare && python3 -m storyarc.release verify'
        },
        {
          id: 'atlas-forgejo',
          phase: 'Protect',
          title: 'Verify the private Atlas playtest entry',
          detail:
            'Sign in with Forgejo as a Playtest reader. Check /project/playtest shows the repo and a disabled Play button. Signed-out, other-provider and non-reader sessions must get 404. Keep the repo private.'
        },
        {
          id: 'bootstrap-plan',
          phase: 'Protect',
          title: 'Review the Playtest infrastructure plan',
          detail:
            'Offline illustration only. In Playtest follow docs/CLOUDFLARE.md for the live read-only plan. Confirm the account, recipients and both hosts before authorizing any writes. Never paste credentials here.',
          command: 'scripts/playtest-infra plan'
        },
        {
          id: 'access',
          phase: 'Protect',
          title: 'Separate Player and Arbiter access',
          detail:
            'Two whole-host Access apps, distinct audiences, deny by default. Playtest group on Player, only you on Arbiter. No bypass rules.'
        },
        {
          id: 'd1',
          phase: 'Protect',
          title: 'Provision production D1',
          detail:
            'Create playtest in the intended account. Keep staging separate. Confirm recovery and retention before inviting players.'
        },
        {
          id: 'bootstrap-handoff',
          phase: 'Protect',
          title: 'Check the private Atlas handoff',
          detail:
            'After bootstrap, export to a new private file. Merge only the playtest target into ATLAS_CF_TARGETS, without confirmedPlayerHost. Leave Play disabled until both hosts are verified.',
          command:
            'scripts/playtest-infra status --live --rbw --config cloud/infra.local.json --export build/infra.local.json'
        },
        {
          id: 'secrets',
          phase: 'Protect',
          title: 'Protect main and configure Forgejo',
          detail:
            'Restrict workflow dispatch. Configure the scoped release token, account, D1, issuer and both host/audience pairs as Actions secrets per docs/CLOUDFLARE.md. Never paste secrets here.'
        },
        {
          id: 'arbiter',
          phase: 'Promote',
          title: 'Dispatch playtest-arbiter',
          detail:
            'In Forgejo run ci on protected main with target playtest-arbiter and confirm_sha equal to the full reviewed HEAD. Check migrations and candidate digest.'
        },
        {
          id: 'activate',
          phase: 'Promote',
          title: 'Activate the reviewed pack',
          detail:
            'Inspect the candidate in the owner dashboard. Activate it explicitly before opening the Player.'
        },
        {
          id: 'player',
          phase: 'Promote',
          title: 'Dispatch playtest-player',
          detail:
            'Use the same protected main and exact SHA. Verify WASM loads and no DRAFT badge appears.'
        },
        {
          id: 'isolation',
          phase: 'Verify',
          title: 'Check signed-out and player access',
          detail:
            'Both hosts must reject signed-out requests, including assets and APIs. A player must not enter Arbiter.'
        },
        {
          id: 'atlas-launch',
          phase: 'Verify',
          title: 'Review the Player link before enabling Play',
          detail:
            'After deployment verify direct Player host, asset and API access independently of Atlas. Require approved Forgejo identities via Access. Never link the Arbiter or an unprotected preview. Enabling the link is a separate reviewed change.'
        },
        {
          id: 'save',
          phase: 'Verify',
          title: 'Resume a career and rehearse rollback',
          detail:
            'Resume on another device, test a stale tab, confirm aggregate counts, and verify pack pinning and rollback before inviting testers.'
        }
      ]
    }
  ]
]);

export function ownerKey() {
  requireOwner();
  const context = requestContext.getStore();
  return context?.access?.signedIn ? context.userKey : undefined;
}

export function boards() {
  requireOwner();
  return Array.from(plans, ([slug, plan]) => ({ slug, name: plan.name }));
}

export function planFor(slug: string) {
  requireOwner();
  const plan = plans.get(slug);
  if (!plan) error(404, 'Not found');
  return plan;
}

function withDb<T>(fn: (db: DatabaseSync) => T) {
  const dir = process.env.ATLAS_DEPLOY_DIR || join(homedir(), '.local/state/atlas/deployments');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, 'tasks.sqlite'), { timeout: 1500 });
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS tasks (project TEXT, task TEXT, status TEXT NOT NULL,
      updated TEXT NOT NULL, PRIMARY KEY(project,task))`);
    return fn(db);
  } finally {
    db.close();
  }
}

export function taskBoard(slug: string) {
  const plan = planFor(slug);
  const rows = withDb((db) =>
    db.prepare('SELECT task, status, updated FROM tasks WHERE project = ?').all(slug)
  );
  return {
    slug,
    name: plan.name,
    tasks: plan.tasks.map((task) => {
      const row = rows.find((r) => r.task === task.id);
      return {
        ...task,
        status: (row?.status ?? 'todo') as TaskStatus,
        updated: row ? String(row.updated) : null
      };
    })
  };
}

export function updateTask(slug: string, id: string, status: string) {
  const plan = planFor(slug);
  if (!plan.tasks.some((t) => t.id === id) || !['todo', 'blocked', 'done'].includes(status))
    error(400, 'Invalid task');
  withDb((db) =>
    db
      .prepare(`INSERT INTO tasks VALUES (?, ?, ?, ?) ON CONFLICT(project,task)
    DO UPDATE SET status=excluded.status, updated=excluded.updated`)
      .run(slug, id, status, new Date().toISOString())
  );
}

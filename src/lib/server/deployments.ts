import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { error } from '@sveltejs/kit';
import { requireOwner } from './data';
import { instance } from './instance';
import { requestContext } from './requestView';

export type TaskStatus = 'todo' | 'blocked' | 'done';
type Task = { id: string; phase: string; title: string; detail: string; command?: string };
type Plan = { name: string; tasks: Task[] };

// Release details are private: they come from the instance config, never from this repo, and stay
// out of public snapshots and client bundles.
const plans = new Map<string, Plan>(Object.entries(instance.releasePlans));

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

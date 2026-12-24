import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { Access } from './access';
import { boards, ownerKey, taskBoard, updateTask } from './deployments';
import { requestContext } from './requestView';

const dirs: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it('does not expose the board to anonymous or project-only administrators', () => {
  for (const access of [
    Access.anonymous(),
    new Access('none', new Map([['j4qfrost/playtest', 'admin']]), true)
  ]) {
    requestContext.run({ view: 'public', access }, () => {
      for (const fn of [
        boards,
        () => taskBoard('playtest'),
        () => updateTask('playtest', 'local', 'done')
      ]) {
        expect(fn).toThrow(expect.objectContaining({ status: 404 }));
      }
    });
  }
});

it('persists individual task changes across database opens and validates server-side IDs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-tasks-'));
  dirs.push(dir);
  vi.stubEnv('ATLAS_DEPLOY_DIR', dir);
  requestContext.run({ view: 'internal', access: Access.siteAdmin(false) }, () => {
    expect(ownerKey()).toBeUndefined();
    expect(boards()[0].slug).toBe('playtest');
    updateTask('playtest', 'local', 'done');
    updateTask('playtest', 'review', 'blocked');
    expect(
      taskBoard('playtest')
        .tasks.slice(0, 2)
        .map((t) => t.status)
    ).toEqual(['done', 'blocked']);
    expect(() => updateTask('playtest', 'local', 'published')).toThrow();
    expect(() => updateTask('playtest', 'bogus', 'done')).toThrow();
    expect(() => taskBoard('../private')).toThrow();
  });
});

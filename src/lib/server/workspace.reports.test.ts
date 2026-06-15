// Reports area: list/read + traversal-guard. Uses a temp dir set on ATLAS_REPORTS_DIR before the
// module is imported (the dir constant is read at module init), so we reset+reimport per suite.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

let ws: typeof import('./workspace');
let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'atlas-reports-'));
  writeFileSync(join(dir, 'alpha.md'), '# Alpha Report\n\nbody');
  writeFileSync(join(dir, 'no-heading.md'), 'just text, no h1');
  writeFileSync(join(dir, 'README.md'), '# readme (ignored)');
  writeFileSync(join(dir, 'Bad Name.md'), '# bad'); // non-slug filename → skipped
  vi.stubEnv('ATLAS_REPORTS_DIR', dir);
  vi.resetModules();
  ws = await import('./workspace');
});

afterAll(() => vi.unstubAllEnvs());

describe('listReports', () => {
  it('lists slug-valid .md files, skips README + non-slug names', async () => {
    const slugs = (await ws.listReports()).map((r) => r.slug).sort();
    expect(slugs).toEqual(['alpha', 'no-heading']);
  });

  it('derives the title from the first heading, falling back to the slug', async () => {
    const byslug = Object.fromEntries((await ws.listReports()).map((r) => [r.slug, r.title]));
    expect(byslug.alpha).toBe('Alpha Report');
    expect(byslug['no-heading']).toBe('no-heading');
  });
});

describe('readReport', () => {
  it('renders markdown to html', async () => {
    const r = await ws.readReport('alpha');
    expect(r).not.toBeNull();
    expect(r?.html).toContain('<h1>Alpha Report</h1>');
  });

  it('returns null for a missing report', async () => {
    expect(await ws.readReport('nope')).toBeNull();
  });

  it('returns null (never throws) on traversal attempts', async () => {
    expect(await ws.readReport('../secret')).toBeNull();
    expect(await ws.readReport('..%2Fsecret')).toBeNull();
    expect(await ws.readReport('a/b')).toBeNull();
  });
});

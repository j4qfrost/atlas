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
  writeFileSync(join(dir, 'alpha.md'), '# Alpha Report\n\nbody'); // no frontmatter → private
  writeFileSync(join(dir, 'no-heading.md'), 'just text, no h1');
  writeFileSync(join(dir, 'pub.md'), '---\npublic: true\n---\n# Public Report\n\nbody'); // → public
  writeFileSync(join(dir, 'priv.md'), '---\npublic: false\n---\n# Private Report\n'); // explicit private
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
    expect(slugs).toEqual(['alpha', 'no-heading', 'priv', 'pub']);
  });

  it('derives the title from the first heading (after frontmatter), else the slug', async () => {
    const byslug = Object.fromEntries((await ws.listReports()).map((r) => [r.slug, r.title]));
    expect(byslug.alpha).toBe('Alpha Report');
    expect(byslug['no-heading']).toBe('no-heading');
    expect(byslug.pub).toBe('Public Report'); // frontmatter stripped before title detection
  });
});

describe('report visibility', () => {
  it('marks reports private by default, public only with `public: true` frontmatter', async () => {
    const byslug = Object.fromEntries((await ws.listReports()).map((r) => [r.slug, r.public]));
    expect(byslug.pub).toBe(true);
    expect(byslug.alpha).toBe(false); // no frontmatter
    expect(byslug.priv).toBe(false); // explicit public: false
  });

  it('publicReports() returns only the public ones', async () => {
    expect((await ws.publicReports()).map((r) => r.slug)).toEqual(['pub']);
  });

  it('readPublicReport() gates private/missing reports to null, returns public ones', async () => {
    expect(await ws.readPublicReport('alpha')).toBeNull(); // private
    expect(await ws.readPublicReport('priv')).toBeNull(); // explicit private
    expect(await ws.readPublicReport('nope')).toBeNull(); // missing
    expect((await ws.readPublicReport('pub'))?.title).toBe('Public Report');
  });

  it('strips the frontmatter from rendered html (never leaks the flag)', async () => {
    const r = await ws.readReport('pub');
    expect(r?.html).toContain('<h1>Public Report</h1>');
    expect(r?.html).not.toContain('public: true');
    expect(r?.html).not.toContain('---');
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

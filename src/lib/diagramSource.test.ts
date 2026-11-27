import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { publicLeaks, projectVisibility } from '../../scripts/diagrams.mjs';
import { publicSource, strayComments, stripTrailingComment } from './diagramSource';

describe('stripTrailingComment', () => {
  it('cuts a trailing comment but not a # inside quotes', () => {
    expect(stripTrailingComment('a -> b  # via marjoram')).toBe('a -> b');
    expect(stripTrailingComment('x.style.fill: "#10141f"')).toBe('x.style.fill: "#10141f"');
    expect(stripTrailingComment("y: 'C# bridge' # note")).toBe("y: 'C# bridge'");
  });
});

describe('publicSource', () => {
  it('keeps the displayed header, drops every other comment', () => {
    const src = [
      '# title: moot architecture',
      '# caption: the council',
      '',
      '# @src marjoram:README.md  (internal project)',
      'a: A',
      '  # @src forge:ledger/LOCKING.md',
      'a -> b # via oregano',
      ''
    ].join('\n');
    const out = publicSource(src);
    expect(out).toContain('# title: moot architecture');
    expect(out).toContain('# caption: the council');
    expect(out).not.toMatch(/marjoram|forge|oregano|@src/);
    expect(out).toContain('a -> b\n');
    expect(strayComments(out)).toEqual([]);
  });

  it('drops block comments, single- and multi-line', () => {
    const out = publicSource('a\n"""\nsecret plan\n"""\n""" one-liner """\nb\n');
    expect(out).toBe('a\nb\n');
  });

  it('keeps block strings verbatim — a markdown # is content', () => {
    const src = 'doc: |md\n  # Heading\n  text\n|\n# private\nz\n';
    const out = publicSource(src);
    expect(out).toContain('  # Heading');
    expect(out).not.toContain('private');
  });

  it('does not treat a bare a|b label as a block string', () => {
    const out = publicSource('x: a|b\n# hidden\ny\n');
    expect(out).not.toContain('hidden');
  });

  it('collapses the blank runs left by removed comment blocks', () => {
    expect(publicSource('a\n\n# c1\n# c2\n\n\nb')).toBe('a\n\nb\n');
  });

  it('every committed public diagram strips clean and still passes the leak gate', () => {
    const vis = projectVisibility();
    const root = join(process.cwd(), 'diagrams');
    let checked = 0;
    for (const owner of readdirSync(root)) {
      if (vis.get(owner) !== 'public') continue;
      for (const f of readdirSync(join(root, owner)).filter((x) => x.endsWith('.d2'))) {
        const out = publicSource(readFileSync(join(root, owner, f), 'utf8'));
        expect(strayComments(out), `${owner}/${f}`).toEqual([]);
        expect(publicLeaks(owner, out, vis), `${owner}/${f}`).toEqual([]);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});

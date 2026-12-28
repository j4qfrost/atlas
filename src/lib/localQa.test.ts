import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { graphCommand, localQaCommands, qaCheckoutPath } from './localQa';

describe('Local QA command handoff', () => {
  it('only accepts repo paths relative to the workspace', () => {
    expect(qaCheckoutPath('benchmarks/demo-bench')).toBe('benchmarks/demo-bench');
    for (const path of ['', '../forge', '/forge', 'benchmarks//forge', 'a/../forge', '$(id)']) {
      expect(localQaCommands(path)).toBeNull();
      expect(graphCommand(path, 'impact', 'main', '', '')).toBeNull();
    }
  });

  it('does not emit a blank or multiline query', () => {
    expect(graphCommand('forge', 'context', ' ', '', '')).toBeNull();
    expect(graphCommand('forge', 'context', 'main', '\nfile', '')).toBeNull();
  });

  it('passes metacharacters and dash-prefixed symbols as literal argv', () => {
    const home = mkdtempSync(join(tmpdir(), 'atlas local qa '));
    try {
      const repo = join(home, 'Projects/benchmarks/valerian');
      mkdirSync(repo, { recursive: true });
      writeFileSync(join(repo, '.git'), 'worktree marker');
      const command = graphCommand(
        'benchmarks/valerian',
        'impact',
        "--x'$(printf wrong)",
        'folder/a b.py',
        'HEAD^'
      );
      const result = execFileSync(
        '/bin/sh',
        ['-c', `forge() { printf '%s\\n' "$PWD" "$@"; }; ${command}`],
        { env: { ...process.env, HOME: home }, encoding: 'utf8' }
      ).trimEnd();
      expect(result.split('\n')).toEqual([
        repo,
        'graph',
        '--ref=HEAD^',
        'impact',
        '--file=folder/a b.py',
        '--',
        "--x'$(printf wrong)"
      ]);
    } finally {
      rmSync(home, { force: true, recursive: true });
    }
  });
});

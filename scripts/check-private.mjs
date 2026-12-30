#!/usr/bin/env node
// Fail when a private project is named in a tracked file, a path or any commit message. The names come from
// ATLAS_PRIVATE_NAMES (comma or newline separated; a CI secret), so the list itself never leaks:
// output says where, not which. Without the variable it does nothing (forks, fresh clones).

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { ROOT } from './cli.mjs';

const names = (process.env.ATLAS_PRIVATE_NAMES ?? '').split(/[\s,]+/).filter(Boolean);
if (!names.length) {
  console.log('private-name check skipped: ATLAS_PRIVATE_NAMES is not set');
  process.exit(0);
}
const re = new RegExp(`(?<![A-Za-z0-9])(?:${names.map(RegExp.escape).join('|')})(?![a-z0-9])`, 'i');
const git = (...args) =>
  execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });

const hits = [];
for (const f of git('ls-files', '-z').split('\0').filter(Boolean)) {
  if (re.test(f)) hits.push('a file path');
  if (f === 'pnpm-lock.yaml') continue;
  readFileSync(`${ROOT}/${f}`, 'utf8')
    .split('\n')
    .forEach((line, i) => re.test(line) && hits.push(`${f}:${i + 1}`));
}
for (const c of git('log', '--format=%H%x01%B%x00').split('\0')) {
  const [sha, message = ''] = c.trim().split('\x01');
  if (re.test(message)) hits.push(`commit message ${sha.slice(0, 9)}`);
}
if (hits.length) {
  console.error(`private project named in:\n  ${hits.join('\n  ')}`);
  process.exit(1);
}
console.log(`private-name check passed (${names.length} names)`);

#!/usr/bin/env node
// Build the PUBLIC resume: tsuzuki's master resume with the contact header cut down by the
// committed policy (resume.public.json), rendered by tsuzuki's own headless exporter, then
// verified on the extracted PDF text. Fails closed: any phone number, email address, the original
// city, tailnet detail, or unapproved internal project name in the output → nothing is written.
//
//   node scripts/public-resume.mjs [--tsuzuki ../tsuzuki] [--out public/resume]
//
// Runs on snowman (needs dart + pdftotext); forge's atlas-sync-private then copies public/resume/
// to the box, where /resume serves it as a static file. The box never calls tsuzuki for it.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Header contact lines sit between the `# Name` H1 and the first `## ` H2. */
function headerBounds(lines) {
  const h1 = lines.findIndex((l) => /^# /.test(l));
  const h2 = lines.findIndex((l, i) => i > h1 && /^## /.test(l));
  if (h1 < 0 || h2 < 0) throw new Error('resume has no "# Name" … "## Section" header');
  return [h1, h2];
}

const LOCATION = /^[A-Z][A-Za-z.' -]+,\s*[A-Z]{2}$/;

/**
 * Rewrite the contact header: keep segments matching `policy.keep`, replace the location with
 * `policy.region`, drop everything else. Returns the new markdown and the dropped location (so
 * the verifier can prove the exact city didn't leak elsewhere).
 */
export function redactHeader(md, policy) {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const [h1, h2] = headerBounds(lines);
  const keep = policy.keep.map((k) => new RegExp(k, 'i'));
  const segments = lines
    .slice(h1 + 1, h2)
    .filter((l) => l.trim() && l.trim() !== '---')
    .flatMap((l) => l.split(/\s*[·|]\s*/))
    .map((s) => s.trim())
    .filter(Boolean);
  let location = null;
  const kept = [];
  for (const s of segments) {
    if (!location && LOCATION.test(s)) location = s;
    else if (keep.some((k) => k.test(s))) kept.push(s);
  }
  const contact = [policy.region, ...kept].filter(Boolean).join(' · ');
  const out = [...lines.slice(0, h1 + 1), '', contact, '', '---', '', ...lines.slice(h2)];
  return { md: out.join('\n'), location };
}

/** Problems in the rendered text (empty = publishable). */
export function verifyText(text, policy, { internalNames = [], location = null } = {}) {
  const flat = text.replace(/\s+/g, ' ');
  const problems = [];
  for (const d of policy.deny) {
    const m = flat.match(new RegExp(d, 'i'));
    if (m) problems.push(`denied pattern /${d}/ matched "${m[0]}"`);
  }
  if (location && location !== policy.region && flat.toLowerCase().includes(location.toLowerCase()))
    problems.push(`original location "${location}" still present`);
  const allowed = new Set(policy.allowInternalNames.map((n) => n.toLowerCase()));
  for (const n of internalNames) {
    if (allowed.has(n.toLowerCase())) continue;
    const re = new RegExp(`(^|[^a-z0-9_-])${n.replace(/-/g, '\\-')}($|[^a-z0-9_-])`, 'i');
    if (re.test(flat))
      problems.push(`internal project "${n}" named — add it to allowInternalNames to publish`);
  }
  return problems;
}

/** Internal (non-public) project names from the atlas snapshot; generic words excluded. */
export function internalProjectNames() {
  const all = JSON.parse(readFileSync(join(ROOT, 'data', 'projects.json'), 'utf8'));
  return all
    .filter((p) => p.visibility !== 'public')
    .map((p) => p.name)
    .filter((n) => !['notes', 'forge'].includes(n));
}

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
}

function main() {
  const tsuzuki = resolve(arg('tsuzuki', join(ROOT, '..', 'tsuzuki')));
  const out = resolve(arg('out', join(ROOT, 'public', 'resume')));
  const policy = JSON.parse(readFileSync(join(ROOT, 'resume.public.json'), 'utf8'));
  const source = readFileSync(join(tsuzuki, 'assets', 'resumes', 'resume-master.md'), 'utf8');

  const { md, location } = redactHeader(source, policy);
  const tmp = mkdtempSync(join(tmpdir(), 'atlas-resume-'));
  try {
    writeFileSync(join(tmp, 'master.md'), md);
    execFileSync(
      'dart',
      [
        'run',
        'tool/export_resumes.dart',
        '--master',
        join(tmp, 'master.md'),
        '--role',
        policy.variant,
        '--out',
        join(tmp, 'out')
      ],
      { cwd: tsuzuki, stdio: ['ignore', 'ignore', 'inherit'] }
    );
    const manifest = JSON.parse(readFileSync(join(tmp, 'out', 'resumes-manifest.json'), 'utf8'));
    const entry = manifest.resumes[0];
    const pdfPath = join(tmp, 'out', entry.pdf);
    const text = execFileSync('pdftotext', ['-q', pdfPath, '-'], { encoding: 'utf8' });

    const problems = verifyText(text, policy, { internalNames: internalProjectNames(), location });
    if (problems.length) {
      console.error(`public resume NOT written:\n  ${problems.join('\n  ')}`);
      process.exit(1);
    }

    const pdf = readFileSync(pdfPath);
    mkdirSync(out, { recursive: true });
    // write-then-rename so the box never syncs a half-written file
    writeFileSync(join(out, 'resume.pdf.tmp'), pdf);
    renameSync(join(out, 'resume.pdf.tmp'), join(out, 'resume.pdf'));
    const meta = {
      name: md.match(/^# (.+)$/m)?.[1] ?? 'Resume',
      generatedAt: manifest.generated_at,
      bytes: pdf.length,
      sha256: createHash('sha256').update(pdf).digest('hex'),
      pages: Number(
        execFileSync('pdfinfo', [join(out, 'resume.pdf')], { encoding: 'utf8' }).match(
          /Pages:\s+(\d+)/
        )?.[1] ?? 0
      )
    };
    writeFileSync(join(out, 'resume.json'), `${JSON.stringify(meta, null, 2)}\n`);
    console.log(`public resume → ${out}/resume.pdf (${meta.bytes} B, ${meta.pages} pages)`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

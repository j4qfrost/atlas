import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { publicResumeMeta, publicResumePdf } from './publicResume';

const pdf = Buffer.from('%PDF-1.7 fake');
const sha = createHash('sha256').update(pdf).digest('hex');
let dir: string;

function publish(meta: object, body: Buffer = pdf) {
  writeFileSync(join(dir, 'resume', 'resume.json'), JSON.stringify(meta));
  writeFileSync(join(dir, 'resume', 'resume.pdf'), body);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'atlas-pub-'));
  mkdirSync(join(dir, 'resume'));
  process.env.ATLAS_PUBLIC_DIR = dir;
});

const meta = { name: 'Ada', generatedAt: '2026-11-26', bytes: pdf.length, sha256: sha, pages: 1 };

describe('public resume reader', () => {
  it('serves a published, checksum-matching PDF', async () => {
    publish(meta);
    expect(await publicResumeMeta()).toEqual(meta);
    expect((await publicResumePdf())?.pdf.equals(pdf)).toBe(true);
  });

  it('is absent when nothing is published', async () => {
    expect(await publicResumeMeta()).toBeNull();
    expect(await publicResumePdf()).toBeNull();
  });

  it('refuses a PDF that does not match the verified build (swapped / half-synced)', async () => {
    publish(meta, Buffer.from('%PDF-1.7 something else'));
    expect(await publicResumePdf()).toBeNull();
  });

  it('refuses malformed metadata', async () => {
    publish({ ...meta, sha256: 'nope' });
    expect(await publicResumeMeta()).toBeNull();
  });
});

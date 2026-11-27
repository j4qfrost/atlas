// The PUBLIC resume: a static, pre-verified PDF built on snowman by scripts/public-resume.mjs
// (contact header cut down by resume.public.json, fail-closed text checks) and synced to the box
// by forge's atlas-sync-private. atlas only reads the file — a visitor never causes a call to
// tsuzuki or snowman. The full role-tailored set stays on the owner-only /resumes proxy.

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface PublicResumeMeta {
  name: string;
  generatedAt: string;
  bytes: number;
  sha256: string;
  pages: number;
}

const dir = () => join(process.env.ATLAS_PUBLIC_DIR ?? join(process.cwd(), 'public'), 'resume');

function valid(m: unknown): m is PublicResumeMeta {
  const x = m as PublicResumeMeta;
  return (
    !!x &&
    typeof x.name === 'string' &&
    typeof x.generatedAt === 'string' &&
    typeof x.bytes === 'number' &&
    typeof x.pages === 'number' &&
    typeof x.sha256 === 'string' &&
    /^[0-9a-f]{64}$/.test(x.sha256)
  );
}

/** The published resume's metadata, or null when none is published (or it's malformed). */
export async function publicResumeMeta(): Promise<PublicResumeMeta | null> {
  try {
    const m = JSON.parse(await readFile(join(dir(), 'resume.json'), 'utf8'));
    return valid(m) ? m : null;
  } catch {
    return null;
  }
}

/**
 * The PDF bytes, only when they match the verified build's checksum — a file swapped or half
 * synced on the box is never served.
 */
export async function publicResumePdf(): Promise<{ meta: PublicResumeMeta; pdf: Buffer } | null> {
  const meta = await publicResumeMeta();
  if (!meta) return null;
  try {
    const pdf = await readFile(join(dir(), 'resume.pdf'));
    const sha = createHash('sha256').update(pdf).digest('hex');
    return sha === meta.sha256 ? { meta, pdf } : null;
  } catch {
    return null;
  }
}

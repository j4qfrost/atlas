// Tsuzuki integration — role-tailored resume bundle from the tsuzuki HTTP server
// (tsuzuki/tool/serve_resumes.dart, see tsuzuki/ATLAS-INTEGRATION.md). atlas PROXIES
// the bundle: it fetches the manifest + PDFs over HTTP and streams them into the
// internal /resumes view; it never reads tsuzuki's filesystem. Server-only.
// Degrades gracefully: every function resolves to an IntegrationResult and never throws.
// When TSUZUKI_URL is unset the integration is a no-op ('stub') — atlas renders an
// "offline" state and CI stays green without a live server.

import { type IntegrationResult, fail, ok, safeFetch } from './types.js';

/** One produced resume, mirroring tsuzuki's resumes-manifest.json entries. */
export interface ResumeEntry {
  variant: string; // VariantKey name, e.g. "mlPlatform"
  role: string | null; // registry role key; null for the master variant
  title: string;
  pdf: string; // filename, e.g. "mlPlatform-resume.pdf"
  bytes: number;
  sha256: string;
  included_bullet_count: number;
  kept_slugs: string[];
  dropped_slugs: string[];
}

/** The resumes-manifest.json contract (schema_version 1). */
export interface ResumesManifest {
  schema_version: number;
  generated_at: string;
  source_signals_generated_at: string;
  resumes: ResumeEntry[];
}

// PDF names tsuzuki emits are "<variant>-resume.pdf"; refuse anything else before
// composing a proxy URL (no path traversal, no arbitrary file fetch).
const PDF_RE = /^[A-Za-z0-9_-]+-resume\.pdf$/;

/** Resume bundle manifest; fails (never throws) when unset / unreachable / bad. */
export async function resumeManifest(): Promise<IntegrationResult<ResumesManifest>> {
  const base = process.env.TSUZUKI_URL;
  if (!base) return fail('stub');

  const res = await safeFetch(`${base}/resumes-manifest.json`);
  if (!res) return fail('unreachable', true);
  if (!res.ok) return fail(`http ${res.status}`);
  try {
    const data = (await res.json()) as ResumesManifest;
    if (!Array.isArray(data.resumes)) return fail('invalid manifest');
    return ok(data);
  } catch {
    return fail('invalid json');
  }
}

/** Raw PDF bytes for one resume by filename; fails (never throws) on any miss.
 *  Returns an ArrayBuffer — a valid `BodyInit` the proxy route streams straight back. */
export async function resumePdf(pdf: string): Promise<IntegrationResult<ArrayBuffer>> {
  if (!PDF_RE.test(pdf)) return fail('invalid name');
  const base = process.env.TSUZUKI_URL;
  if (!base) return fail('stub');

  const res = await safeFetch(`${base}/resumes/${pdf}`);
  if (!res) return fail('unreachable', true);
  if (!res.ok) return fail(`http ${res.status}`);
  try {
    return ok(await res.arrayBuffer());
  } catch {
    return fail('read failed');
  }
}

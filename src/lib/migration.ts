// Pure parsing for the GoDaddy → Cloudflare migration tracker. Reads ~/Projects/_ops-tracker/
// inventory.csv (the master per-domain status) into a typed, progress-aware model the workspace
// renders. No node/SvelteKit imports — unit-testable in isolation.

/** The four per-domain transfer milestones tracked as yes/no columns in inventory.csv. */
export const TRANSFER_STEPS = [
  { key: 'epp_code_received', label: 'EPP code' },
  { key: 'cf_zone_active', label: 'CF zone active' },
  { key: 'registrar_transferred', label: 'Transferred' },
  { key: 'godaddy_addons_cancelled', label: 'Add-ons cancelled' }
] as const;

export interface DomainStatus {
  domain: string;
  tld: string;
  expiry: string;
  bucket: string;
  cfSupported: string;
  within60dLock: string;
  steps: { key: string; label: string; done: boolean }[];
  doneSteps: number;
  progress: number; // 0..1 across the four transfer milestones
  notes: string;
}

export interface MigrationSummary {
  total: number;
  byBucket: Record<string, number>;
  doneSteps: number;
  totalSteps: number;
  progress: number; // 0..1 overall
  complete: number; // domains with all 4 steps done
  blocked: number; // within the 60-day post-renewal transfer lock
}

/** Minimal RFC4180-ish CSV parser: handles quoted fields, escaped quotes, and CRLF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += c;
    }
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const isYes = (v: string | undefined): boolean => (v ?? '').trim().toLowerCase() === 'yes';

/** Parse inventory.csv into per-domain status with transfer progress. */
export function parseInventory(csv: string): DomainStatus[] {
  const rows = parseCsv(csv);
  if (rows.length < 2) return [];
  const header = rows[0].map((h) => h.trim());
  const idx = (name: string) => header.indexOf(name);

  return rows.slice(1).map((cells) => {
    const get = (name: string) => (cells[idx(name)] ?? '').trim();
    const steps = TRANSFER_STEPS.map((s) => ({
      key: s.key,
      label: s.label,
      done: isYes(cells[idx(s.key)])
    }));
    const doneSteps = steps.filter((s) => s.done).length;
    return {
      domain: get('domain'),
      tld: get('tld'),
      expiry: get('expiry'),
      bucket: get('bucket'),
      cfSupported: get('cf_tld_supported'),
      within60dLock: get('within_60d_lock'),
      steps,
      doneSteps,
      progress: steps.length ? doneSteps / steps.length : 0,
      notes: get('notes')
    };
  });
}

/** Roll a domain list up into a dashboard summary. */
export function migrationSummary(domains: DomainStatus[]): MigrationSummary {
  const byBucket: Record<string, number> = {};
  let doneSteps = 0;
  let complete = 0;
  let blocked = 0;
  for (const d of domains) {
    byBucket[d.bucket || '—'] = (byBucket[d.bucket || '—'] ?? 0) + 1;
    doneSteps += d.doneSteps;
    if (d.doneSteps === TRANSFER_STEPS.length) complete++;
    const lock = d.within60dLock.toLowerCase();
    if (lock === 'yes' || lock === 'likely') blocked++;
  }
  const totalSteps = domains.length * TRANSFER_STEPS.length;
  return {
    total: domains.length,
    byBucket,
    doneSteps,
    totalSteps,
    progress: totalSteps ? doneSteps / totalSteps : 0,
    complete,
    blocked
  };
}

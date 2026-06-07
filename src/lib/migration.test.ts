import { describe, expect, it } from 'vitest';
import { TRANSFER_STEPS, migrationSummary, parseCsv, parseInventory } from './migration.js';

const HEADER =
  'domain,tld,expiry,bucket,cf_tld_supported,within_60d_lock,epp_code_received,cf_zone_active,registrar_transferred,godaddy_addons_cancelled,notes';

const csv = [
  HEADER,
  'done.dev,dev,2027-01-01,PARKED,yes,no,yes,yes,yes,yes,all set',
  'partial.us,us,2028-04-02,PARKED,verify,LIKELY,yes,no,no,no,"notes, with, commas"',
  'fresh.io,io,2026-09-09,LIVE,yes,yes,no,no,no,no,not started'
].join('\n');

describe('parseCsv', () => {
  it('handles quoted fields with embedded commas', () => {
    const rows = parseCsv('a,b\n1,"x, y, z"\n');
    expect(rows[1]).toEqual(['1', 'x, y, z']);
  });

  it('drops blank lines', () => {
    expect(parseCsv('a\n\n\nb\n')).toEqual([['a'], ['b']]);
  });
});

describe('parseInventory', () => {
  const domains = parseInventory(csv);

  it('parses every domain row', () => {
    expect(domains.map((d) => d.domain)).toEqual(['done.dev', 'partial.us', 'fresh.io']);
  });

  it('computes per-domain transfer progress over the four steps', () => {
    expect(domains[0].doneSteps).toBe(4);
    expect(domains[0].progress).toBe(1);
    expect(domains[1].doneSteps).toBe(1);
    expect(domains[2].doneSteps).toBe(0);
    expect(domains[0].steps).toHaveLength(TRANSFER_STEPS.length);
  });

  it('keeps quoted notes intact', () => {
    expect(domains[1].notes).toBe('notes, with, commas');
  });

  it('returns [] for an empty / header-only csv', () => {
    expect(parseInventory('')).toEqual([]);
    expect(parseInventory(HEADER)).toEqual([]);
  });
});

describe('migrationSummary', () => {
  const s = migrationSummary(parseInventory(csv));

  it('rolls up totals, completion, and lock-blocked count', () => {
    expect(s.total).toBe(3);
    expect(s.complete).toBe(1); // done.dev
    expect(s.blocked).toBe(2); // partial.us (LIKELY) + fresh.io (yes)
    expect(s.byBucket).toEqual({ PARKED: 2, LIVE: 1 });
  });

  it('computes overall step progress', () => {
    // 5 of 12 steps done
    expect(s.doneSteps).toBe(5);
    expect(s.totalSteps).toBe(12);
    expect(s.progress).toBeCloseTo(5 / 12, 5);
  });
});

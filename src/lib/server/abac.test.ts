import { describe, expect, it } from 'vitest';
import { type Resource, type Subject, decide, resourceFor } from './abac';

const open: Resource = {
  secrets: 'none',
  agent_access: 'read',
  mutation: 'none',
  criticality: 'low'
};
const reader: Subject = { level: 'read', restricted: false };
const admin: Subject = { level: 'admin', restricted: false };
const reads = { writes: false, readOnlySetup: false };
const writes = { writes: true, readOnlySetup: true };
const full = { permit: true, mode: 'full' };
const readOnly = { permit: true, mode: 'read-only' };

describe('decide', () => {
  it('needs read access on Forgejo first', () => {
    expect(decide({ level: 'none', restricted: false }, open, reads).permit).toBe(false);
    expect(decide(reader, open, reads)).toEqual(full);
  });

  it('fails closed on missing attributes and unknown values', () => {
    expect(decide(admin, undefined, reads).permit).toBe(false);
    expect(resourceFor('no-such-project')).toBeUndefined();
    expect(resourceFor('constructor')).toBeUndefined();
    for (const bad of [{ agent_access: 'all' }, { secrets: '' }])
      expect(decide(admin, { ...open, ...bad }, reads).permit).toBe(false);
    expect(decide(reader, { ...open, criticality: '?' }, reads).permit).toBe(false);
  });

  it('holds the hard floor and the secrets rule even for an admin', () => {
    expect(decide(admin, { ...open, agent_access: 'none' }, reads).permit).toBe(false);
    for (const secrets of ['env', 'privileged'])
      expect(decide(admin, { ...open, secrets }, reads).permit).toBe(false);
  });

  it('asks for elevated clearance on high criticality; a restricted admin has none', () => {
    const high = { ...open, criticality: 'high' };
    expect(decide({ level: 'write', restricted: false }, high, reads).permit).toBe(false);
    expect(decide({ level: 'admin', restricted: true }, high, reads).permit).toBe(false);
    expect(decide(admin, high, reads)).toEqual(full);
  });

  it('gives write tools only to elevated viewers of a read-write project', () => {
    const rw = { ...open, agent_access: 'read-write', mutation: 'pr-only' };
    expect(decide(admin, rw, writes)).toEqual(full);
    expect(decide(admin, open, writes)).toEqual(readOnly);
    expect(decide(admin, { ...rw, mutation: 'none' }, writes)).toEqual(readOnly);
    expect(decide({ level: 'write', restricted: false }, rw, writes)).toEqual(readOnly);
    expect(decide({ level: 'admin', restricted: true }, rw, writes)).toEqual(readOnly);
    expect(decide(admin, open, { writes: true, readOnlySetup: false }).permit).toBe(false);
  });
});

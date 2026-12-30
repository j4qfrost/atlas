import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { redactHeader, verifyText } from '../../scripts/public-resume.mjs';

const policy = {
  ...JSON.parse(readFileSync('resume.public.json', 'utf8')),
  allowInternalNames: ['comfrey']
};

// synthetic identity — never the real header
const MD = [
  '# Ada Example',
  '',
  'Springfield, IL · 555-123-4567 · ada@example.com',
  'github.com/ada-example · linkedin.com/in/ada-example-123',
  '',
  '---',
  '',
  '## Summary',
  'Built the thing.',
  ''
].join('\n');

describe('redactHeader', () => {
  it('keeps profile links, replaces the city with the region, drops phone + email', () => {
    const { md, location } = redactHeader(MD, policy);
    expect(location).toBe('Springfield, IL');
    const header = md.split('## Summary')[0];
    expect(header).toContain(policy.region);
    expect(header).toContain('github.com/ada-example');
    expect(header).toContain('linkedin.com/in/ada-example-123');
    expect(header).not.toMatch(/555|@|Springfield/);
    expect(md).toContain('## Summary\nBuilt the thing.');
  });

  it('drops a segment that only looks like a profile link', () => {
    const md = MD.replace('github.com/ada-example', 'github.com/ada-example?ref=phone-555');
    expect(redactHeader(md, policy).md).not.toContain('github.com');
  });

  it('refuses a resume without the expected header shape', () => {
    expect(() => redactHeader('no header here', policy)).toThrow();
  });
});

describe('verifyText', () => {
  it('passes clean text', () => {
    expect(verifyText(`Ada Example\n${policy.region} | github.com/ada`, policy)).toEqual([]);
  });

  it('fails closed on phone, email, tailnet detail and the original city', () => {
    const text = 'call (555) 123-4567 or ada@example.com, host 100.64.0.1, from Springfield, IL';
    const p = verifyText(text, policy, { location: 'Springfield, IL' });
    expect(p.join('\n')).toMatch(/555/);
    expect(p.join('\n')).toMatch(/ada@example\.com/);
    expect(p.join('\n')).toMatch(/100\.64/);
    expect(p.join('\n')).toMatch(/original location/);
  });

  it('allows only the approved internal project names', () => {
    const p = verifyText('author of comfrey and catmint', policy, {
      internalNames: ['comfrey', 'catmint']
    });
    expect(p).toEqual([expect.stringMatching(/"catmint"/)]);
  });
});

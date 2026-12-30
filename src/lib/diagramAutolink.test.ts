import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { svgPath } from '../../scripts/diagrams.mjs';
import { autolinkSvg } from './diagramAutolink';
import { encodeId } from './studio/srcmap';

const g = (id: string, label = id.split('.').at(-1)?.replace(/"/g, '') ?? id) =>
  `<g class="${encodeId(id)}"><g class="shape"><rect/></g><text>${label}</text></g>`;
const SLUGS = new Set(['forge', 'wild-thyme', 'tsuzuki']);

describe('autolinkSvg', () => {
  it('wraps a node whose key is a project slug, nested <g> and all', () => {
    const svg = `<svg>${g('forge')}${g('ledger')}</svg>`;
    const r = autolinkSvg(svg, SLUGS);
    expect(r.linked).toEqual(['forge']);
    expect(r.svg).toBe(
      `<svg><a href="/project/forge" xlink:href="/project/forge" class="auto-link">${g('forge')}</a>${g('ledger')}</svg>`
    );
  });

  it('matches the last path segment, quoted keys and _/space spellings', () => {
    const svg = g('infra.forge') + g('"wild_thyme"') + g('box."Tsuzuki"');
    expect(autolinkSvg(svg, SLUGS).linked).toEqual(['forge', 'tsuzuki', 'wild-thyme']);
  });

  it('needs the label to start with the project name as a word', () => {
    const svg =
      g('lavender', 'synthesize.py') + g('notes', 'Obsidian vault') + g('forge', 'forge-cli');
    expect(autolinkSvg(svg, new Set(['lavender', 'notes', 'forge'])).linked).toEqual([]);
    const ok = g('tsuzuki', '<tspan>tsuzuki</tspan><tspan>resume server</tspan>');
    expect(autolinkSvg(ok, SLUGS).linked).toEqual(['tsuzuki']);
  });

  it('leaves explicit links, edges and non-visible projects alone', () => {
    const linked = `<a href="https://x" xlink:href="https://x">${g('forge')}</a>`;
    const svg = linked + g('(forge -> tsuzuki)[0]') + g('catmint');
    const r = autolinkSvg(svg, SLUGS);
    expect(r.svg).toBe(svg);
    expect(r.linked).toEqual([]);
  });

  it('keeps a committed d2 SVG well-formed', () => {
    const svg = readFileSync(svgPath('atlas', 'architecture'), 'utf8');
    const r = autolinkSvg(svg, new Set(['atlas', 'forge', 'tsuzuki']));
    const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;
    expect(count(r.svg, /<a\b/g)).toBe(count(r.svg, /<\/a>/g));
    expect(count(r.svg, /<g[\s>]/g)).toBe(count(svg, /<g[\s>]/g));
  });
});

// Auto-link diagram nodes named after a project. A node with no explicit `link:` whose own key
// (the last segment of its d2 id) is a project slug — `forge`, `wild_thyme`, `"tsuzuki"` — AND
// whose label starts with that name as a word ("tsuzuki resume server") gets wrapped in a link to
// the project's atlas page, so the viewer makes it clickable without every diagram spelling out
// `link: project:<p>`. Requiring both keeps a `lavender: "synthesize.py"` or
// `notes: "Obsidian vault"` node from being mistaken for the lavender / notes projects.
//
// Works on the rendered SVG: d2 tags each shape group `<g class="<base64 id>">` (see srcmap.ts)
// and wraps linked shapes in `<a href>`. The caller passes only the slugs visible in the
// current view, so a public page never gains a link to a project it can't open.

import { decodeId, parseEdgeId, splitPath } from '$lib/studio/srcmap';

const GROUP_RE = /<g class="([A-Za-z0-9+/]+={0,2})">/g;

/** `wild_thyme` / `Wild-thyme` → `wild-thyme`. */
const slugOf = (key: string) =>
  key
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-');

/** First word of the group's label: the text of its first <text>, tags stripped. */
function labelHead(group: string): string {
  const m = /<text\b[^>]*>([\s\S]*?)<\/text>/.exec(group);
  const text = (m?.[1] ?? '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&');
  return text.trim().split(/\s+/)[0] ?? '';
}

/** Index just past the `</g>` that closes the `<g` opening at `start`, or -1. */
function groupEnd(svg: string, start: number): number {
  const tag = /<g[\s>]|<\/g>/g;
  tag.lastIndex = start;
  let depth = 0;
  for (let m = tag.exec(svg); m; m = tag.exec(svg)) {
    depth += m[0] === '</g>' ? -1 : 1;
    if (depth === 0) return m.index + 4;
  }
  return -1;
}

export function autolinkSvg(
  svg: string,
  slugs: ReadonlySet<string>
): { svg: string; linked: string[] } {
  const linked = new Set<string>();
  let out = '';
  let cursor = 0;
  for (const m of svg.matchAll(GROUP_RE)) {
    const start = m.index;
    if (start < cursor) continue; // inside a group we already wrapped
    const id = decodeId(m[1]);
    if (!id || parseEdgeId(id)) continue;
    const key = splitPath(id).at(-1);
    const slug = key ? slugOf(key) : '';
    if (!slugs.has(slug)) continue;
    if (/<a\b[^>]*>\s*$/.test(svg.slice(Math.max(0, start - 400), start))) continue; // has link:
    const end = groupEnd(svg, start);
    if (end < 0) continue;
    if (slugOf(labelHead(svg.slice(start, end))) !== slug) continue;
    const href = `/project/${slug}`;
    out += `${svg.slice(cursor, start)}<a href="${href}" xlink:href="${href}" class="auto-link">${svg.slice(start, end)}</a>`;
    cursor = end;
    linked.add(slug);
  }
  return { svg: out + svg.slice(cursor), linked: [...linked].sort() };
}

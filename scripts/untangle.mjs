// Untangle — the post-render readability harness for D2 diagrams.
//
// d2 lays a diagram out once and we commit the SVG; nothing checks that the result is readable.
// This module scores a rendered SVG (edge crossings, edge length, bends) straight from d2's
// markup — every edge is a `<g class="base64('(a -> b)[0]')">` holding one `<path d>` — and
// `pickLayout` renders the candidate layout engines and keeps the least tangled one.
//
// Policy (see untangleRender): an author's explicit `layout-engine` in the source always wins;
// otherwise the alternative engine must cut crossings by ≥ MIN_GAIN (relative) AND ≥ 2 absolute
// before it replaces dagre — a marginal gain isn't worth the visual churn of a re-layout.
//
// Pure ESM + no deps, like diagrams.mjs, so the CLI, vitest and the render pipeline share it.

export const ENGINES = ['dagre', 'elk'];
export const MIN_GAIN = 0.25;
/** An alternative layout may not grow the canvas past this. */
export const MAX_AREA_GROWTH = 1.35;
/** …nor produce a wide strip: the viewer fits WIDTH (and scrolls vertically), so a 3.7:1 layout
 *  renders its text unreadably small while a tall one stays legible. Measured on
 *  portfolio/integrations: elk cut crossings 6→1 but came out 3.7:1 — rejected. */
export const MAX_ASPECT = 2.2;

const B64_CLASS_RE = /<g class="([A-Za-z0-9+/=]{4,})">/g;
// Top-level edges are "(a -> b)[0]"; edges between siblings are scoped to their container:
// "ws.(agent -> llm)[0]" (ends then resolve to ws.agent / ws.llm).
const EDGE_ID_RE = /^(?:(.+)\.)?\((.+?) (?:->|<-|<->|--) (.+?)\)\[\d+\]$/;

/** Decode d2's base64 element ids; returns null for classes that aren't ids. */
export function decodeId(cls) {
  try {
    const s = Buffer.from(cls, 'base64').toString('utf8');
    // Real ids round-trip and are printable; random-looking class names (fill-B1 …) don't.
    if (Buffer.from(s, 'utf8').toString('base64') !== cls || /[^\x20-\x7e]/.test(s)) return null;
    // d2 base64-encodes the HTML-escaped id: "(a -&gt; b)[0]".
    return s
      .replace(/&gt;/g, '>')
      .replace(/&lt;/g, '<')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');
  } catch {
    return null;
  }
}

/** Flatten an SVG path (M/L/C absolute — what d2 emits) into a polyline. */
export function flattenPath(d, samples = 8) {
  const nums = d.match(/[MLC]|-?\d+(?:\.\d+)?(?:e-?\d+)?/gi) ?? [];
  const pts = [];
  let cmd = '';
  let i = 0;
  let cur = [0, 0];
  const n = () => Number(nums[i++]);
  while (i < nums.length) {
    if (/^[MLC]$/i.test(nums[i])) cmd = nums[i++].toUpperCase();
    if (cmd === 'M' || cmd === 'L') {
      cur = [n(), n()];
      pts.push(cur);
    } else if (cmd === 'C') {
      const p0 = cur;
      const p1 = [n(), n()];
      const p2 = [n(), n()];
      const p3 = [n(), n()];
      for (let s = 1; s <= samples; s++) {
        const t = s / samples;
        const u = 1 - t;
        pts.push([
          u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
          u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]
        ]);
      }
      cur = p3;
    } else i++; // unknown token — skip rather than loop forever
  }
  return pts;
}

/** Edges of a rendered d2 SVG: [{ id, src, dst, pts }]. */
export function extractEdges(svg) {
  const edges = [];
  for (const m of svg.matchAll(B64_CLASS_RE)) {
    const id = decodeId(m[1]);
    const e = id?.match(EDGE_ID_RE);
    if (!e) continue;
    // The edge's own stroke path is the first path with a `connection` class after the group.
    const tail = svg.slice(m.index, m.index + 20_000);
    const p = tail.match(/<path d="([^"]+)"[^>]*class="connection/);
    const scope = e[1] ? `${e[1]}.` : '';
    if (p) edges.push({ id, src: scope + e[2], dst: scope + e[3], pts: flattenPath(p[1]) });
  }
  return edges;
}

function segX(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a);
  const d2 = o(c, d, b);
  const d3 = o(a, b, c);
  const d4 = o(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0; // proper crossings only; touching endpoints don't count
}

/** Two edges touching the same node (or a container of one another's ends) legitimately meet. */
function related(e, f) {
  const ends = [e.src, e.dst];
  return [f.src, f.dst].some((x) =>
    ends.some((y) => x === y || x.startsWith(`${y}.`) || y.startsWith(`${x}.`))
  );
}

function countCrossings(e, f) {
  let n = 0;
  for (let i = 1; i < e.pts.length; i++) {
    for (let j = 1; j < f.pts.length; j++) {
      if (segX(e.pts[i - 1], e.pts[i], f.pts[j - 1], f.pts[j])) n++;
    }
  }
  return n;
}

/** [edgeIdA, edgeIdB] for every crossing between unrelated edges (repeated per crossing). */
export function crossingPairs(edges) {
  const out = [];
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      if (related(edges[i], edges[j])) continue;
      for (let k = countCrossings(edges[i], edges[j]); k > 0; k--)
        out.push([edges[i].id, edges[j].id]);
    }
  }
  return out;
}

/**
 * Readability score for a rendered SVG. Lower is better.
 *   crossings — proper intersections between unrelated edges
 *   length    — total edge length / viewBox diagonal (long detours)
 *   score     — crossings dominate; length breaks ties
 */
export function scoreSvg(svg) {
  const edges = extractEdges(svg);
  let crossings = 0;
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      if (!related(edges[i], edges[j])) crossings += countCrossings(edges[i], edges[j]);
    }
  }
  const vb = svg.match(/viewBox="[\d.-]+ [\d.-]+ ([\d.]+) ([\d.]+)"/);
  const diag = vb ? Math.hypot(Number(vb[1]), Number(vb[2])) : 1;
  let len = 0;
  for (const e of edges) {
    for (let i = 1; i < e.pts.length; i++) {
      len += Math.hypot(e.pts[i][0] - e.pts[i - 1][0], e.pts[i][1] - e.pts[i - 1][1]);
    }
  }
  const length = Number((len / diag).toFixed(2));
  const area = vb ? Math.round(Number(vb[1]) * Number(vb[2])) : 0;
  const aspect = vb ? Number((Number(vb[1]) / Number(vb[2])).toFixed(2)) : 1;
  return { edges: edges.length, crossings, length, area, aspect, score: crossings * 10 + length };
}

/** The engine the author pinned in the source (`vars: { d2-config: { layout-engine: elk } }`). */
export function pinnedEngine(source) {
  return source.match(/layout-engine\s*:\s*["']?([a-z]+)/)?.[1] ?? null;
}

/**
 * Decide between candidate renders. `renders` = { engine: svg }. Keeps `base` unless another
 * engine clears the MIN_GAIN bar. Returns { engine, scores, reason }.
 */
export function pickLayout(renders, base = 'dagre') {
  const scores = Object.fromEntries(Object.entries(renders).map(([k, v]) => [k, scoreSvg(v)]));
  let engine = base;
  let reason = 'default';
  for (const [k, s] of Object.entries(scores)) {
    const b = scores[engine];
    if (k === engine || !b) continue;
    const gain = b.crossings ? (b.crossings - s.crossings) / b.crossings : 0;
    const fits =
      s.area <= b.area * MAX_AREA_GROWTH && (s.aspect <= MAX_ASPECT || s.aspect <= b.aspect);
    if (b.crossings - s.crossings >= 2 && gain >= MIN_GAIN && fits) {
      engine = k;
      reason = `${k}: ${b.crossings}→${s.crossings} crossings`;
    }
  }
  return { engine, scores, reason };
}

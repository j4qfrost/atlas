// d2nodes — a small, dependency-free reader of the D2 subset atlas diagrams use, producing the
// per-node "descriptor" the explainer works from. Plain ESM so the box (SvelteKit server), the
// snowman explain service and the MCP server share one implementation.
//
// Enrichment standard (docs/DIAGRAM-ENRICHMENT.md): comment lines directly above a node, or
// inside its block, are author notes for the explainer and never render:
//
//   # Owns the arbiter loop; Smith decides when the council stops.
//   # @src crates/moot-conductor
//   # @doc docs/phase2d-operational.md#multi-vm
//   conductor: "moot-conductor\narbiter loop" {
//     tooltip: Runs one council session turn by turn
//   }
//
// `tooltip:` is the short static hover text d2 renders; `@src`/`@doc` anchor the node to code and
// docs (repo-relative; `@src other-project:path` for a sibling project); the rest is free notes.

const RESERVED = new Set([
  'direction',
  'vars',
  'classes',
  'class',
  'style',
  'shape',
  'label',
  'link',
  'icon',
  'near',
  'width',
  'height',
  'tooltip',
  'grid-rows',
  'grid-columns',
  'grid-gap',
  'constraint',
  'source-arrowhead',
  'target-arrowhead',
  'top',
  'left',
  'd2-config',
  'layout-engine',
  'theme-id'
]);
const EDGE_OP = /\s*(?:<->|->|<-|--)\s*/;

/** Strip a trailing `# comment` that isn't inside quotes. */
function code(line) {
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '\\') i++;
      else if (c === q) q = null;
    } else if (c === '"' || c === "'") q = c;
    else if (c === '#') return line.slice(0, i);
  }
  return line;
}

const unquote = (s) =>
  s
    .trim()
    .replace(/^(["'])(.*)\1$/, '$2')
    .replace(/\\n/g, '\n')
    .trim();

/**
 * Split `head {inline map}` at the first `{` outside quotes. `opens` is true when the line leaves
 * a block open (`atlas: atlas {link: repo:atlas` …); `attrs` are the `k: v` pairs on the line.
 */
function splitInline(c) {
  let q = null;
  for (let i = 0; i < c.length; i++) {
    const ch = c[i];
    if (q) {
      if (ch === '\\') i++;
      else if (ch === q) q = null;
    } else if (ch === '"' || ch === "'") q = ch;
    else if (ch === '{') {
      const rest = c.slice(i + 1);
      let depth = 1;
      for (const x of rest.replace(/"[^"]*"/g, '')) depth += x === '{' ? 1 : x === '}' ? -1 : 0;
      const inner = rest.replace(/\}\s*$/, '');
      const attrs = {};
      for (const kv of inner.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/)) {
        const m = kv.match(/^\s*([a-z0-9_.-]+)\s*:\s*(.*?)\s*$/i);
        if (m) attrs[m[1].toLowerCase()] = unquote(m[2]);
      }
      return { head: c.slice(0, i).trim(), attrs, opens: depth > 0 };
    }
  }
  return { head: c.trim(), attrs: {}, opens: false };
}

const splitPath = (k) =>
  k
    .split(/\.(?=(?:[^"]*"[^"]*")*[^"]*$)/)
    .map((s) => unquote(s))
    .filter(Boolean);

/**
 * Parse a D2 source into { nodes: Map<lowercased id, node>, edges: [] }.
 * node = { id, key, label, tooltip, link, notes[], src[], doc[], line }
 * edge = { src, dst, label, line }
 */
export function parseD2(source) {
  const lines = source.split('\n');
  const nodes = new Map();
  const edges = [];
  const stack = []; // { path: string[] | null }  — null = a non-node map (style, vars …)
  let pending = []; // comment lines waiting for the next declaration
  const scope = () => stack.filter((s) => s.path).at(-1)?.path ?? [];
  const current = () => {
    const s = stack.at(-1);
    return s?.path ? nodes.get(s.path.join('.').toLowerCase()) : undefined;
  };

  const declare = (path, rest, line) => {
    const id = path.join('.');
    const k = id.toLowerCase();
    let n = nodes.get(k);
    if (!n) {
      n = {
        id,
        key: path.at(-1),
        label: path.at(-1),
        tooltip: '',
        link: '',
        notes: [],
        src: [],
        doc: [],
        line
      };
      nodes.set(k, n);
    }
    const label = rest.trim();
    if (label && !label.startsWith('|')) n.label = unquote(label) || n.label;
    absorb(n, pending);
    pending = [];
    return n;
  };

  function absorb(n, comments) {
    for (const c of comments) {
      const m = c.match(/^@(src|doc)\s+(.+)$/);
      if (m) n[m[1]].push(...m[2].split(/[,\s]+/).filter(Boolean));
      else if (!/^(title|caption)\s*:/i.test(c)) n.notes.push(c);
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const t = raw.trim();
    if (t.startsWith('#')) {
      pending.push(t.replace(/^#\s?/, '').trim());
      continue;
    }
    if (!t) {
      // a blank line detaches a comment block from what follows — except inside a node block,
      // where notes still belong to the enclosing node
      const n = current();
      if (n && pending.length) absorb(n, pending);
      pending = [];
      continue;
    }
    const c = code(raw).trim();
    if (c === '}') {
      const n = current();
      if (n && pending.length) absorb(n, pending);
      pending = [];
      stack.pop();
      continue;
    }
    const { head, attrs, opens } = splitInline(c);
    // edges: `a -> b: label` (possibly chained, possibly opening a style map)
    if (EDGE_OP.test(head.replace(/"[^"]*"/g, '""'))) {
      const [chain, ...lab] = head.split(/:(?=(?:[^"]*"[^"]*")*[^"]*$)/);
      const parts = chain.split(EDGE_OP).map((p) => p.trim());
      for (let j = 0; j + 1 < parts.length; j++) {
        const a = [...scope(), ...splitPath(parts[j])];
        const b = [...scope(), ...splitPath(parts[j + 1])];
        for (const p of [a, b]) if (!nodes.has(p.join('.').toLowerCase())) declare(p, '', i + 1);
        edges.push({
          src: a.join('.'),
          dst: b.join('.'),
          label: unquote(lab.join(':')),
          line: i + 1
        });
      }
      pending = [];
      if (opens) stack.push({ path: null });
      continue;
    }
    const m = head.match(/^([^:]+?)\s*(?::\s*(.*?))?\s*$/);
    if (!m) {
      pending = [];
      continue;
    }
    const keyPath = splitPath(m[1]);
    const head0 = keyPath[0]?.toLowerCase();
    const val = (m[2] ?? '').trim();
    if (
      RESERVED.has(head0) ||
      RESERVED.has(keyPath.at(-1)?.toLowerCase()) ||
      stack.at(-1)?.path === null
    ) {
      const n = current();
      if (n && head0 === 'tooltip') n.tooltip = unquote(val);
      if (n && head0 === 'link') n.link = unquote(val);
      if (n && head0 === 'label') n.label = unquote(val) || n.label;
      if (opens) stack.push({ path: null });
      pending = [];
      continue;
    }
    const path = [...scope(), ...keyPath];
    const n = declare(path, val, i + 1);
    if (attrs.tooltip) n.tooltip = attrs.tooltip;
    if (attrs.link) n.link = attrs.link;
    if (attrs.label) n.label = attrs.label;
    if (opens) stack.push({ path });
  }
  return { nodes, edges };
}

const within = (id, node) => id === node || id.startsWith(`${node}.`);

/** A repo shorthand on the node (`link: repo:moot`) names the project to retrieve from. */
function linkedProject(link) {
  return link.match(/^(?:repo|forgejo|github|project):(_?[a-z0-9][a-z0-9-]*)$/)?.[1] ?? null;
}

/**
 * The explainer's input for one node: everything the diagram says about it, and nothing else.
 * `id` is the d2 absolute id from the SVG (`ws.conductor`). Returns null for unknown ids.
 */
export function describeNode(source, id, { project, diagram, title = '', caption = '' } = {}) {
  const { nodes, edges } = parseD2(source);
  const n = nodes.get(id.toLowerCase());
  if (!n) return null;
  const lid = n.id.toLowerCase();
  const labelOf = (x) => nodes.get(x.toLowerCase())?.label.split('\n')[0] ?? x;
  const neighbors = [];
  for (const e of edges) {
    const s = e.src.toLowerCase();
    const d = e.dst.toLowerCase();
    if (within(s, lid) && !within(d, lid))
      neighbors.push({ dir: 'out', node: labelOf(e.dst), label: e.label });
    else if (within(d, lid) && !within(s, lid))
      neighbors.push({ dir: 'in', node: labelOf(e.src), label: e.label });
  }
  const parts = n.id.split('.');
  const parents = parts.slice(0, -1).map((_, i) => labelOf(parts.slice(0, i + 1).join('.')));
  const children = [...nodes.values()]
    .filter(
      (c) => c.id.toLowerCase().startsWith(`${lid}.`) && c.id.split('.').length === parts.length + 1
    )
    .map((c) => c.label.split('\n')[0]);
  // a node inside a container linked to a repo inherits that repo
  let repo = linkedProject(n.link);
  for (let i = parts.length - 1; !repo && i > 0; i--) {
    repo = linkedProject(nodes.get(parts.slice(0, i).join('.').toLowerCase())?.link ?? '');
  }
  return {
    project,
    diagram,
    title,
    caption,
    id: n.id,
    key: n.key,
    label: n.label,
    tooltip: n.tooltip,
    notes: n.notes,
    anchors: { src: n.src, doc: n.doc },
    repo: repo ?? project,
    parents,
    children: children.slice(0, 20),
    neighbors: neighbors.slice(0, 20),
    line: n.line
  };
}

/** Coverage of the enrichment standard for a source: how many nodes carry each layer. */
export function enrichmentCoverage(source) {
  const { nodes } = parseD2(source);
  const all = [...nodes.values()];
  return {
    nodes: all.length,
    tooltip: all.filter((n) => n.tooltip).length,
    anchored: all.filter((n) => n.src.length || n.doc.length).length,
    notes: all.filter((n) => n.notes.length).length
  };
}

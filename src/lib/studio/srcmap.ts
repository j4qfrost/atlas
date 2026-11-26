// Map between a rendered d2 SVG and its source, without a d2 parser in the browser.
//
// d2 tags every shape/edge group with `class="<base64 of its absolute id>"`, e.g.
//   grp.inner        → <g class="Z3JwLmlubmVy">
//   (x -> grp.inner)[0] → <g class="KHggLSZndDsgZ3JwLmlubmVyKVswXQ==">  (id HTML-escaped first)
// so a click resolves to an id; findDeclaration() then walks the source's brace nesting to the
// line that declares it. Heuristic but deterministic — good enough to jump the cursor.

const ENTITIES: Record<string, string> = {
  '&gt;': '>',
  '&lt;': '<',
  '&amp;': '&',
  '&quot;': '"',
  '&#39;': "'"
};

/** Decode a d2 SVG class token to its element id, or null if it isn't one. */
export function decodeId(cls: string): string | null {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cls) || cls.length < 2) return null;
  try {
    const bin = atob(cls);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const s = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (!/^[\x20-\x7e -￿]+$/.test(s)) return null;
    return s.replace(/&(gt|lt|amp|quot|#39);/g, (m) => ENTITIES[m] ?? m);
  } catch {
    return null;
  }
}

export interface Edge {
  src: string;
  dst: string;
  index: number;
}

/** "(a -> b.c)[0]" → { src: "a", dst: "b.c", index: 0 }; null for shapes. */
export function parseEdgeId(id: string): Edge | null {
  const m = /^(?:(.*)\.)?\((.+?)\s*(?:<->|->|<-|--)\s*(.+?)\)\[(\d+)\]$/.exec(id);
  if (!m) return null;
  const scope = m[1] ? `${m[1]}.` : '';
  return { src: scope + m[2], dst: scope + m[3], index: Number(m[4]) };
}

/** Split a d2 key path on dots outside quotes: `a."b.c".d` → [a, b.c, d]. */
export function splitPath(id: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q: string | null = null;
  for (const ch of id) {
    if (q) {
      if (ch === q) q = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") q = ch;
    else if (ch === '.') {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out.filter(Boolean);
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A key token at the start of a (trimmed) line, bare or quoted. */
const keyRe = (k: string) =>
  new RegExp(`^(?:${esc(k)}|"${esc(k)}"|'${esc(k)}')(?=\\s*(?:[:{.]|$))`, 'i');

/** Strip `# comments` and string contents so braces inside them don't count. */
function codeOf(line: string): string {
  let out = '';
  let q: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '\\') i++;
      else if (ch === q) {
        q = null;
        out += ch;
      }
      continue;
    }
    if (ch === '#') break;
    if (ch === '"' || ch === "'") q = ch;
    out += ch;
  }
  return out;
}

export interface Scope {
  /** key path of the enclosing map at each line, e.g. ["grp"] */
  path: string[];
}

/** Enclosing map path for every line (0-based index), from brace nesting of `key: ... {` lines. */
export function scopes(source: string): string[][] {
  const lines = source.split('\n');
  const stack: string[][] = [];
  let path: string[] = [];
  const out: string[][] = [];
  for (const raw of lines) {
    out.push(path);
    const code = codeOf(raw).trim();
    const opens = (code.match(/\{/g) ?? []).length;
    const closes = (code.match(/\}/g) ?? []).length;
    if (opens > closes) {
      // `a.b: label {` / `a {` opens a map named by the line's key (edges open style maps — skip)
      const key = /^([^:{]+?)\s*(?::|\{)/.exec(code)?.[1] ?? '';
      const isEdge = /<->|->|<-|--/.test(key);
      stack.push(path);
      path = isEdge || !key ? [...path, '\0'] : [...path, ...splitPath(key)];
      for (let i = 1; i < opens - closes; i++) stack.push(path);
    } else if (closes > opens) {
      for (let i = 0; i < closes - opens; i++) path = stack.pop() ?? [];
    }
  }
  return out;
}

const same = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x, i) => x.toLowerCase() === b[i].toLowerCase());

/**
 * 1-based line declaring a shape id or edge id, or null. For shapes: first line whose scope +
 * leading key path equals the id. For edges: the `index`-th line in the right scope that connects
 * the two endpoints.
 */
export function findDeclaration(source: string, id: string): number | null {
  const lines = source.split('\n');
  const sc = scopes(source);
  const edge = parseEdgeId(id);
  if (edge) {
    const src = splitPath(edge.src);
    const dst = splitPath(edge.dst);
    let seen = 0;
    for (let i = 0; i < lines.length; i++) {
      const code = codeOf(lines[i]).trim();
      const parts = code.split(/\s*(?:<->|->|<-|--)\s*/);
      if (parts.length < 2) continue;
      const prefix = sc[i];
      // a chain `a -> b -> c` declares several edges; match any adjacent pair
      for (let j = 0; j + 1 < parts.length; j++) {
        const a = [...prefix, ...splitPath(parts[j].replace(/[:{].*$/, '').trim())];
        const b = [...prefix, ...splitPath(parts[j + 1].replace(/[:{].*$/, '').trim())];
        if (same(a, src) && same(b, dst)) {
          if (seen === edge.index) return i + 1;
          seen++;
        }
      }
    }
    return null;
  }
  const target = splitPath(id);
  for (let i = 0; i < lines.length; i++) {
    const code = codeOf(lines[i]).trim();
    if (!code || /<->|->|<-|--/.test(code)) continue;
    const key = /^([^:{]+?)\s*(?::|\{|$)/.exec(code)?.[1];
    if (!key) continue;
    if (same([...sc[i], ...splitPath(key)], target)) return i + 1;
  }
  // fall back: the last segment as a key anywhere (ids created implicitly by an edge)
  const last = target.at(-1);
  if (last) {
    const re = keyRe(last);
    for (let i = 0; i < lines.length; i++) if (re.test(codeOf(lines[i]).trim())) return i + 1;
    for (let i = 0; i < lines.length; i++) if (codeOf(lines[i]).includes(last)) return i + 1;
  }
  return null;
}

/** The shape/edge id declared on a 1-based line, for highlighting the preview from the cursor. */
export function idAtLine(source: string, line: number): string | null {
  const lines = source.split('\n');
  const i = line - 1;
  if (i < 0 || i >= lines.length) return null;
  const code = codeOf(lines[i]).trim();
  if (!code || code === '}') return null;
  const prefix = scopes(source)[i].filter((p) => p !== '\0');
  if (/<->|->|<-|--/.test(code)) return null; // edges: index is ambiguous; shapes only
  const key = /^([^:{]+?)\s*(?::|\{|$)/.exec(code)?.[1];
  if (
    !key ||
    /^(direction|vars|classes|style|shape|label|link|icon|near|width|height|tooltip)\b/.test(key)
  )
    return null;
  return [...prefix, ...splitPath(key)].join('.');
}

/** Encode an id the way d2 names its SVG groups (HTML-escape, then base64). */
export function encodeId(id: string): string {
  const html = id.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const bytes = new TextEncoder().encode(html);
  return btoa(String.fromCharCode(...bytes));
}

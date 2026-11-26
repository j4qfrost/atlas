import { describe, expect, it } from 'vitest';
import { parseDiagnostics } from './diagnostics';
import { decodeId, encodeId, findDeclaration, idAtLine, parseEdgeId, splitPath } from './srcmap';

// Fixtures are real d2 v0.7 SVG class tokens (`d2 - -` on the source below).
const SRC = `# title: t
x: hi
grp: {
  inner: yo {
    shape: cylinder
  }
  # a { brace in a comment
  label: "a { brace in a string"
}
x -> grp.inner: label
grp: {
  inner -> other
}
`;

describe('decodeId / encodeId', () => {
  it('decodes shape and edge classes (edge ids are HTML-escaped before base64)', () => {
    expect(decodeId('eA==')).toBe('x');
    expect(decodeId('Z3JwLmlubmVy')).toBe('grp.inner');
    expect(decodeId('KHggLSZndDsgZ3JwLmlubmVyKVswXQ==')).toBe('(x -> grp.inner)[0]');
  });
  it('rejects d2 structural classes', () => {
    for (const c of ['shape', 'connection', 'text-bold', 'fill-N1', 'stroke-B1'])
      expect(decodeId(c)).toBeNull();
  });
  it('round-trips', () => {
    for (const id of ['x', 'grp.inner', '(x -> grp.inner)[0]'])
      expect(decodeId(encodeId(id))).toBe(id);
    expect(encodeId('(x -> grp.inner)[0]')).toBe('KHggLSZndDsgZ3JwLmlubmVyKVswXQ==');
  });
});

describe('ids', () => {
  it('splits paths, honoring quotes', () => {
    expect(splitPath('a."b.c".d')).toEqual(['a', 'b.c', 'd']);
  });
  it('parses edge ids incl. scoped ones', () => {
    expect(parseEdgeId('(x -> grp.inner)[0]')).toEqual({ src: 'x', dst: 'grp.inner', index: 0 });
    expect(parseEdgeId('grp.(inner -> other)[0]')).toEqual({
      src: 'grp.inner',
      dst: 'grp.other',
      index: 0
    });
    expect(parseEdgeId('grp.inner')).toBeNull();
  });
});

describe('findDeclaration', () => {
  it('finds top-level and nested shapes', () => {
    expect(findDeclaration(SRC, 'x')).toBe(2);
    expect(findDeclaration(SRC, 'grp')).toBe(3);
    expect(findDeclaration(SRC, 'grp.inner')).toBe(4);
  });
  it('ignores braces in comments and strings', () => {
    // the map closes on line 9 — the edge on 10 is back at top level
    expect(findDeclaration(SRC, '(x -> grp.inner)[0]')).toBe(10);
  });
  it('finds scoped edges inside a re-opened map', () => {
    expect(findDeclaration(SRC, 'grp.(inner -> other)[0]')).toBe(12);
  });
  it('falls back to an implicit shape created by an edge', () => {
    expect(findDeclaration(SRC, 'grp.other')).toBe(12);
  });
  it('picks the nth duplicate edge', () => {
    const s = 'a -> b: one\na -> b: two\n';
    expect(findDeclaration(s, '(a -> b)[1]')).toBe(2);
  });
});

describe('idAtLine', () => {
  it('maps a cursor line back to the shape id', () => {
    expect(idAtLine(SRC, 2)).toBe('x');
    expect(idAtLine(SRC, 4)).toBe('grp.inner');
    expect(idAtLine(SRC, 5)).toBeNull(); // shape: cylinder — a property, not a shape
    expect(idAtLine(SRC, 10)).toBeNull(); // edges are ambiguous
  });
});

describe('parseDiagnostics', () => {
  it('reads d2 and atlas positions', () => {
    expect(
      parseDiagnostics(
        '-:5:4: maps must be terminated with }\nline 7: link repo:nope — unknown project "nope"\nd2 killed (SIGKILL)'
      )
    ).toEqual([
      { line: 5, col: 4, message: 'maps must be terminated with }' },
      { line: 7, col: 1, message: 'link repo:nope — unknown project "nope"' },
      { line: 0, col: 0, message: 'd2 killed (SIGKILL)' }
    ]);
  });
});

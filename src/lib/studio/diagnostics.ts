import type { Diagnostic } from './types';

/**
 * Pull positions out of a render error: d2 reports `-:<line>:<col>: msg` (stdin is "-"),
 * atlas's own link / public-leak checks report `line <n>: msg`.
 */
export function parseDiagnostics(error: string): Diagnostic[] {
  return error
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const d2 = /^(?:-:)?(\d+):(\d+):\s*(.*)$/.exec(l);
      if (d2) return { line: Number(d2[1]), col: Number(d2[2]), message: d2[3] };
      const own = /^line (\d+):\s*(.*)$/.exec(l);
      if (own) return { line: Number(own[1]), col: 1, message: own[2] };
      return { line: 0, col: 0, message: l };
    });
}

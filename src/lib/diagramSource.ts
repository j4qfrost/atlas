// The read-only, shareable rendition of a diagram's .d2 source (the viewer's "Source" panel and
// /diagrams/<owner>/<name>.d2). Author comments are private: they carry enrichment notes such as
// `# @src marjoram:README.md` that name internal projects, and the public leak gate deliberately
// skips them because they never render. So every comment is stripped here, except the
// `# title:` / `# caption:` header, which atlas already displays.
//
// Line-based, quote-aware, and aware of the two D2 multi-line forms:
//   """ … """          block comments  → dropped
//   |lang … |  (|| …)  block strings   → kept verbatim (a `#` in markdown is content)

const HEADER = /^\s*#\s*(title|caption)\s*:/i;
const BLOCK_COMMENT = /^\s*"""/;
// a block string is always a value: `key: |md` (a bare `a|b` label is not one)
const BLOCK_STRING_OPEN = /:\s*(\|+)[A-Za-z0-9_-]*\s*$/;

/** Cut a trailing `# comment` that isn't inside quotes. */
export function stripTrailingComment(line: string): string {
  let q: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '\\') i++;
      else if (c === q) q = null;
    } else if (c === '"' || c === "'") q = c;
    else if (c === '#') return line.slice(0, i).trimEnd();
  }
  return line;
}

export function publicSource(source: string): string {
  const out: string[] = [];
  let inComment = false;
  let blockClose: RegExp | null = null;
  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    if (blockClose) {
      out.push(raw);
      if (blockClose.test(raw)) blockClose = null;
      continue;
    }
    if (inComment) {
      if (raw.includes('"""')) inComment = false;
      continue;
    }
    if (BLOCK_COMMENT.test(raw)) {
      // a one-line """ … """ closes itself
      inComment = raw.indexOf('"""') === raw.lastIndexOf('"""');
      continue;
    }
    if (HEADER.test(raw)) {
      out.push(raw.trimEnd());
      continue;
    }
    if (/^\s*#/.test(raw)) continue;
    const line = stripTrailingComment(raw);
    const open = line.match(BLOCK_STRING_OPEN);
    if (open) {
      const pipes = open[1].replace(/\|/g, '\\|');
      blockClose = new RegExp(`^\\s*${pipes}`);
    }
    // a line that was only a trailing comment ("  # note") collapses to blank
    out.push(line.trim() === '' ? '' : line);
  }
  // collapse the blank runs that removed comment blocks leave behind
  return `${out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()}\n`;
}

/** Any comment that isn't the displayed header — must be empty for a stripped source. */
export function strayComments(source: string): number[] {
  const bad: number[] = [];
  source.split('\n').forEach((l, i) => {
    if (/^\s*#/.test(l) && !HEADER.test(l)) bad.push(i + 1);
  });
  return bad;
}

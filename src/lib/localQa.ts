// The browser only formats commands. Nothing here executes or persists them.
export type GraphOperation = 'context' | 'impact';

export function qaCheckoutPath(path: string): string | null {
  const safeSegment = /^[a-z0-9_][a-z0-9._-]*$/i;
  return path.split('/').every((part) => safeSegment.test(part)) ? path : null;
}

function shellQuote(text: string): string {
  return `'${text.replaceAll("'", "'\\''")}'`;
}

function inCheckout(path: string, command: string): string {
  // Require the checkout itself: Git's directory search could otherwise pick the parent repo.
  return `(cd -- "$HOME/Projects/${path}" && test -e .git && ${command})`;
}

export function localQaCommands(path: string) {
  const safe = qaCheckoutPath(path);
  if (safe === null) return null;
  return {
    review: inCheckout(safe, 'forge pi-review --no-approve'),
    sandbox: inCheckout(safe, 'forge sandbox -- python3 --version')
  };
}

export function graphCommand(
  path: string,
  operation: GraphOperation,
  symbol: string,
  file: string,
  ref: string
): string | null {
  const safe = qaCheckoutPath(path);
  const target = symbol.trim();
  // A copy action should always produce a single line. Reject control characters even
  // though they would remain quoted, since terminals can act on them before parsing.
  if (
    safe === null ||
    !target ||
    /[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(symbol + file + ref)
  ) {
    return null;
  }
  const args = ['forge graph'];
  if (ref.trim()) args.push(`--ref=${shellQuote(ref.trim())}`);
  args.push(operation);
  if (file.trim()) args.push(`--file=${shellQuote(file.trim())}`);
  args.push('--', shellQuote(target));
  return inCheckout(safe, args.join(' '));
}

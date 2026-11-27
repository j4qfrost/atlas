// Response hardening applied by hooks.server.ts to every response. atlas is the only origin the
// public reaches on the box (through the Cloudflare tunnel, which adds none of these), so it emits
// them itself. The page CSP lives in svelte.config.js (`kit.csp`), because SvelteKit has to nonce
// its own inline hydration scripts; this module covers everything else and never overrides a
// header a route set on purpose (e.g. the stricter CSP on rendered SVGs).

/** Paths other sites may embed with <img>: rendered diagrams and the social-card images. */
export function isEmbeddable(pathname: string): boolean {
  return (
    pathname.endsWith('.svg') ||
    pathname.endsWith('/og.png') ||
    pathname === '/og-default.png' ||
    pathname === '/favicon.png'
  );
}

/** The header set for one response (`https` = the request arrived over TLS). */
export function securityHeaders(pathname: string, https: boolean): Record<string, string> {
  const h: Record<string, string> = {
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy':
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-resource-policy': isEmbeddable(pathname) ? 'cross-origin' : 'same-origin',
    'x-permitted-cross-domain-policies': 'none'
  };
  if (https) h['strict-transport-security'] = 'max-age=31536000; includeSubDomains';
  return h;
}

/** Set the hardening headers that `res` doesn't already carry. */
export function applySecurityHeaders(res: Response, pathname: string, https: boolean): void {
  for (const [k, v] of Object.entries(securityHeaders(pathname, https))) {
    if (!res.headers.has(k)) res.headers.set(k, v);
  }
}

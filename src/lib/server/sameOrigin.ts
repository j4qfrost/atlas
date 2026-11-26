import { error } from '@sveltejs/kit';

// Editor/studio write surfaces take JSON fetches, which SvelteKit's form-CSRF check doesn't cover,
// so require same-origin explicitly. Compare HOSTS, not full origins: adapter-node assumes https
// unless ORIGIN is set, so a plain http instance (snowman, behind tailscale serve) would otherwise
// refuse its own editor. A cross-site request still carries a different host and is refused.
export function assertSameOrigin(request: Request, url: URL): void {
  const origin = request.headers.get('origin');
  let host: string | null = null;
  try {
    host = origin ? new URL(origin).host : null;
  } catch {
    host = null;
  }
  if (!host || host !== url.host) throw error(403, 'cross-origin write refused');
}

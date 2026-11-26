// See https://svelte.dev/docs/kit/types#app
import type { Access } from '$lib/server/access';
import type { User } from '$lib/server/oauth';

declare global {
  namespace App {
    interface Locals {
      /** signed-in account (OAuth mode) */
      user: User | null;
      /** the viewer's grants — Forgejo-derived in OAuth mode (see access.ts) */
      access: Access;
      /** this request's view — mirrors currentView() */
      view: 'public' | 'internal';
    }
  }
}

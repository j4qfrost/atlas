// See https://svelte.dev/docs/kit/types#app
import type { User } from '$lib/server/oauth';

declare global {
  namespace App {
    interface Locals {
      /** signed-in account (OAuth mode), allowlisted or not */
      user: User | null;
      /** this request's view — mirrors currentView() */
      view: 'public' | 'internal';
    }
  }
}

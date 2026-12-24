import { fail } from '@sveltejs/kit';
import { ownerKey, planFor, taskBoard, updateTask } from '$lib/server/deployments';
import { cloudCredential, forgetGrant, oauthAvailable } from '$lib/server/cloudflareAuth';
import { inspectCloudflare, targetFor } from '$lib/server/integrations/cloudflare';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, cookies, setHeaders }) => {
  const owner = ownerKey();
  setHeaders({ 'cache-control': 'private, no-store' });
  return {
    board: taskBoard(params.project),
    signedIn: Boolean(owner),
    configured: Boolean(targetFor(params.project)),
    canConnect: Boolean(owner && oauthAvailable()),
    credential: cloudCredential(owner, cookies)?.kind ?? null
  };
};

export const actions = {
  update: async ({ params, request }) => {
    planFor(params.project);
    const form = await request.formData();
    updateTask(params.project, String(form.get('id')), String(form.get('status')));
    return { updated: true };
  },
  check: async ({ params, cookies }) => {
    planFor(params.project);
    const auth = cloudCredential(ownerKey(), cookies);
    const target = targetFor(params.project);
    if (!auth || !target)
      return fail(400, { message: 'Sign in and configure Cloudflare checks first.' });
    return {
      findings: await inspectCloudflare(target, auth.token),
      checked: new Date().toISOString()
    };
  },
  disconnect: ({ params, cookies }) => {
    planFor(params.project);
    forgetGrant(cookies);
    return { disconnected: true };
  }
} satisfies Actions;

// View + edit a single workspace note. Internal-only.

import { requireInternal } from '$lib/server/data';
import { readNote, writeNote } from '$lib/server/workspace';
import { error, fail } from '@sveltejs/kit';

export const load = async ({ params }) => {
  requireInternal();
  const note = await readNote(params.slug);
  if (!note) throw error(404, `no note "${params.slug}"`);
  return { note };
};

export const actions = {
  save: async ({ params, request }) => {
    requireInternal();
    const fd = await request.formData();
    const markdown = String(fd.get('markdown') ?? '');
    try {
      await writeNote(params.slug, markdown);
    } catch {
      return fail(400, { message: 'Could not save (invalid note).' });
    }
    return { saved: true };
  }
};

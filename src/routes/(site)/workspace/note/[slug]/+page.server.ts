// View + edit a single workspace note. Owner-only (readNote / writeNote gate).

import { readNote, writeNote } from '$lib/server/workspace';
import { error, fail, isHttpError } from '@sveltejs/kit';

export const load = async ({ params }) => {
  const note = await readNote(params.slug);
  if (!note) throw error(404, `no note "${params.slug}"`);
  return { note };
};

export const actions = {
  save: async ({ params, request }) => {
    const fd = await request.formData();
    const markdown = String(fd.get('markdown') ?? '');
    try {
      await writeNote(params.slug, markdown);
    } catch (e) {
      if (isHttpError(e)) throw e; // the owner gate's 404
      return fail(400, { message: 'Could not save (invalid note).' });
    }
    return { saved: true };
  }
};

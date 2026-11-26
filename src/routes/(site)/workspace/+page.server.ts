// Workspace landing — notes list + migration tracker summary. Internal-only.

import { requireOwner } from '$lib/server/data';
import { listNotes, readMigration, slugify, writeNote } from '$lib/server/workspace';
import { fail, redirect } from '@sveltejs/kit';

export const load = async () => {
  requireOwner();
  const [notes, migration] = await Promise.all([listNotes(), readMigration()]);
  return { notes, migration: { summary: migration.summary, available: migration.available } };
};

export const actions = {
  create: async ({ request }) => {
    requireOwner();
    const fd = await request.formData();
    const title = String(fd.get('title') ?? '').trim();
    if (!title) return fail(400, { message: 'A title is required.' });
    const slug = slugify(title);
    await writeNote(slug, `# ${title}\n\n`);
    redirect(303, `/workspace/note/${slug}`);
  }
};

// Workspace landing — notes list + migration tracker summary. Owner-only (workspace.ts gates).

import { listNotes, readMigration, slugify, writeNote } from '$lib/server/workspace';
import { boards } from '$lib/server/deployments';
import { fail, redirect } from '@sveltejs/kit';

export const load = async () => {
  const [notes, migration] = await Promise.all([listNotes(), readMigration()]);
  return {
    notes,
    deployments: boards(),
    migration: { summary: migration.summary, available: migration.available }
  };
};

export const actions = {
  create: async ({ request }) => {
    const fd = await request.formData();
    const title = String(fd.get('title') ?? '').trim();
    if (!title) return fail(400, { message: 'A title is required.' });
    const slug = slugify(title);
    await writeNote(slug, `# ${title}\n\n`);
    redirect(303, `/workspace/note/${slug}`);
  }
};

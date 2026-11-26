import { studioEntries } from '$lib/server/diagrams';
import { gitState } from '$lib/server/studioGit';
import { json } from '@sveltejs/kit';

/** File tree + git status, refreshed by the studio after every save / rename / commit. */
export const GET = async () => json({ entries: await studioEntries(), git: await gitState() });

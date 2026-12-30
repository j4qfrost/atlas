import { apiSpec } from '$lib/apiSpec';
import { editorEnabled } from '$lib/server/diagrams';
import { json } from '@sveltejs/kit';

export const GET = () => json(apiSpec({ studio: editorEnabled() }));

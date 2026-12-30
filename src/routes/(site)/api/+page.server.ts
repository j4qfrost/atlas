import { apiSpec } from '$lib/apiSpec';
import { editorEnabled } from '$lib/server/diagrams';
import { TOOLS } from '../../../../scripts/explain-tools.mjs';

export const load = () => ({ spec: apiSpec({ studio: editorEnabled() }), tools: TOOLS });

import { apiSpec } from '$lib/apiSpec';
import { editorEnabled } from '$lib/server/diagrams';
import { mcpCatalog } from '$lib/server/mcpCatalog';
import { TOOLS } from '../../../../scripts/explain-tools.mjs';

export const load = () => ({
  spec: apiSpec({ studio: editorEnabled() }),
  tools: TOOLS,
  catalog: mcpCatalog()
});

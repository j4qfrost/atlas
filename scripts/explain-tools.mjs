// Tool definitions of the atlas-explain MCP server (explain-mcp.mjs). Side-effect free so the
// /api docs page can list exactly what the server advertises.

export const TOOLS = [
  {
    name: 'diagram_nodes',
    description:
      'List the nodes of an atlas D2 diagram with their enrichment (tooltip, @src/@doc anchors, notes) and which retrieval layer finds explanatory context for each. Nodes with coverage "mention" or "none" are the ones that need a `# @src` anchor.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: 'diagram owner (project slug, portfolio, ideas)' },
        diagram: { type: 'string', default: 'architecture' }
      },
      required: ['project']
    }
  },
  {
    name: 'diagram_node_context',
    description:
      'The source comments/docs the explainer retrieves for one diagram node (by d2 id, e.g. api.server).',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string' },
        diagram: { type: 'string', default: 'architecture' },
        node: { type: 'string' }
      },
      required: ['project', 'node']
    }
  },
  {
    name: 'diagram_node_explain',
    description:
      'Generate an explanation of one diagram node with the local small model, grounded in the retrieved context.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string' },
        diagram: { type: 'string', default: 'architecture' },
        node: { type: 'string' },
        hint: { type: 'string' }
      },
      required: ['project', 'node']
    }
  }
];

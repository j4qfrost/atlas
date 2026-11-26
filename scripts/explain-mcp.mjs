#!/usr/bin/env node
// explain-mcp — MCP (stdio, JSON-RPC 2.0) server exposing the diagram explainer's retrieval to
// Claude Code sessions, so authoring + enrichment use the SAME context the explainer sees:
//
//   diagram_nodes        list a diagram's nodes with their enrichment (tooltip / anchors / notes)
//                        and which retrieval layer finds context for each (anchor|convention|
//                        mention|none) — the worklist for adding `# @src` anchors
//   diagram_node_context the snippets retrieval returns for one node (what the model would read)
//   diagram_node_explain generate an explanation with the local small model (Ollama)
//
// No SDK dependency: the stdio transport is newline-delimited JSON-RPC.
// Register:  claude mcp add atlas-explain -- node ~/Projects/atlas/scripts/explain-mcp.mjs

import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { describeNode, parseD2 } from './d2nodes.mjs';
import { ROOT, parseMeta, sourcePath } from './diagrams.mjs';
import { gatherContext } from './explain-context.mjs';
import { explainNode } from './explain-core.mjs';

const TOOLS = [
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
      'The source comments/docs the explainer retrieves for one diagram node (by d2 id, e.g. ws.conductor).',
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

function load(project, diagram = 'architecture') {
  const src = readFileSync(sourcePath(project, diagram), 'utf8');
  return { src, meta: parseMeta(src, diagram) };
}

function describe(a) {
  const { src, meta } = load(a.project, a.diagram);
  const d = describeNode(src, a.node, {
    project: a.project,
    diagram: a.diagram ?? 'architecture',
    ...meta
  });
  if (!d) throw new Error(`no node "${a.node}" in ${a.project}/${a.diagram ?? 'architecture'}`);
  return d;
}

async function call(name, a) {
  if (name === 'diagram_nodes') {
    const { src } = load(a.project, a.diagram);
    return [...parseD2(src).nodes.values()].map((n) => {
      const d = describeNode(src, n.id, { project: a.project, diagram: a.diagram });
      return {
        id: n.id,
        label: n.label.split('\n')[0],
        line: n.line,
        tooltip: n.tooltip || null,
        anchors: [...n.src, ...n.doc],
        coverage: gatherContext(d).coverage
      };
    });
  }
  if (name === 'diagram_node_context') return gatherContext(describe(a));
  if (name === 'diagram_node_explain') return explainNode(describe(a), { hint: a.hint });
  throw new Error(`unknown tool ${name}`);
}

const out = (msg) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`);

createInterface({ input: process.stdin }).on('line', async (line) => {
  let req;
  try {
    req = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = req;
  if (id === undefined) return; // notifications (initialized, cancelled)
  try {
    if (method === 'initialize') {
      return out({
        id,
        result: {
          protocolVersion: params?.protocolVersion ?? '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'atlas-explain', version: '0.1.0' },
          instructions: `atlas diagrams at ${ROOT}/diagrams; see docs/DIAGRAM-ENRICHMENT.md`
        }
      });
    }
    if (method === 'ping') return out({ id, result: {} });
    if (method === 'tools/list') return out({ id, result: { tools: TOOLS } });
    if (method === 'tools/call') {
      const r = await call(params.name, params.arguments ?? {});
      return out({ id, result: { content: [{ type: 'text', text: JSON.stringify(r, null, 2) }] } });
    }
    out({ id, error: { code: -32601, message: `method not found: ${method}` } });
  } catch (e) {
    if (method === 'tools/call')
      out({
        id,
        result: { isError: true, content: [{ type: 'text', text: String(e?.message ?? e) }] }
      });
    else out({ id, error: { code: -32603, message: String(e?.message ?? e) } });
  }
});

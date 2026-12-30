// The atlas HTTP API as an OpenAPI 3.1 document: served at /openapi.json and rendered at /api.
// apiSpec.test.ts holds it against the route files, so a new endpoint must be listed here (or
// excluded there on purpose).

export interface Operation {
  summary: string;
  description?: string;
  tags: string[];
  parameters?: {
    name: string;
    in: 'path' | 'query';
    required: boolean;
    description?: string;
    schema: object;
  }[];
  requestBody?: { required: true; content: Record<string, { schema: object }> };
  responses: Record<string, { description: string; content?: Record<string, { schema: object }> }>;
}

export type Method = 'get' | 'post' | 'put' | 'delete';

export interface OpenApi {
  openapi: '3.1.0';
  info: { title: string; version: string; description: string };
  tags: { name: string; description: string }[];
  paths: Record<string, Partial<Record<Method, Operation>>>;
}

const str = { type: 'string' };
const nullable = (type: string) => ({ type: [type, 'null'] });
const obj = (properties: Record<string, object>, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required
});
const body = (schema: object) => ({
  required: true as const,
  content: { 'application/json': { schema } }
});
const reply = (description: string, schema: object, type = 'application/json') => ({
  description,
  content: { [type]: { schema } }
});
const fail = (description: string) => ({ description });

const path = (name: string, description?: string) => ({
  name,
  in: 'path' as const,
  required: true,
  description,
  schema: str
});
const query = (name: string, required = true, description?: string) => ({
  name,
  in: 'query' as const,
  required,
  description,
  schema: str
});
const diagram = [path('project', 'diagram owner'), path('name', 'diagram name')];
const notVisible = fail('Unknown, or not visible to this viewer');
const limited = fail('Rate limit exceeded');
const notEditable = fail('Editing is not available to this viewer');

const id = obj({ owner: str, name: str });
const saveResult = obj(
  { ok: { type: 'boolean' }, sha: str, v: str, title: str, caption: str, error: str },
  ['ok']
);

const PUBLIC: OpenApi['paths'] = {
  '/api/search': {
    post: {
      tags: ['Projects'],
      summary: 'Search projects',
      description:
        'Semantic ranking, falling back to text matching when the embedder is unavailable. An empty query lists every visible project. 30 requests/min; body up to 4 KB.',
      requestBody: body(obj({ query: str }, [])),
      responses: {
        '200': reply(
          'Ranked hits',
          obj({
            mode: { enum: ['semantic', 'text'] },
            hits: { type: 'array', items: obj({ name: str, score: { type: 'number' } }) }
          })
        ),
        '413': fail('Body too large'),
        '429': limited
      }
    }
  },
  '/api/status/{name}': {
    get: {
      tags: ['Projects'],
      summary: 'Live repo and CI status',
      description: 'Cached for 60 s. `repo` or `ci` is null when unavailable. 120 requests/min.',
      parameters: [path('name', 'project slug')],
      responses: {
        '200': reply(
          'Status',
          obj({
            repo: {
              anyOf: [
                obj({
                  online: { type: 'boolean' },
                  last_commit_at: nullable('string'),
                  last_commit_message: nullable('string'),
                  default_branch: nullable('string'),
                  html_url: nullable('string')
                }),
                { type: 'null' }
              ]
            },
            ci: {
              anyOf: [
                obj({
                  online: { type: 'boolean' },
                  status: nullable('string'),
                  build_number: nullable('integer'),
                  html_url: nullable('string')
                }),
                { type: 'null' }
              ]
            }
          })
        ),
        '404': notVisible,
        '429': limited
      }
    }
  },
  '/diagrams/{project}/{name}.svg': {
    get: {
      tags: ['Diagrams'],
      summary: 'Rendered diagram',
      parameters: diagram,
      responses: { '200': reply('SVG image', str, 'image/svg+xml'), '404': notVisible }
    }
  },
  '/diagrams/{project}/{name}.d2': {
    get: {
      tags: ['Diagrams'],
      summary: 'Diagram D2 source, comments stripped',
      parameters: [...diagram, query('download', false, 'present to download as a file')],
      responses: { '200': reply('D2 source', str, 'text/plain'), '404': notVisible }
    }
  },
  '/diagrams/{project}/{name}/explain': {
    get: {
      tags: ['Diagrams'],
      summary: 'Explain a diagram node',
      description: 'May return `pending` while an explanation is queued. 60 requests/min.',
      parameters: [...diagram, query('node', true, 'D2 node id')],
      responses: {
        '200': reply(
          'Explanation state',
          obj(
            {
              status: { enum: ['ready', 'pending', 'unavailable'] },
              label: str,
              reason: str,
              stale: { type: 'boolean' },
              explanation: { type: 'object' }
            },
            ['status', 'label']
          )
        ),
        '400': fail('Missing or invalid node'),
        '404': notVisible,
        '429': limited
      }
    },
    post: {
      tags: ['Diagrams'],
      summary: 'Report explanation usage',
      description: 'Feedback that informs when an explanation is rebuilt. 60 requests/min.',
      parameters: diagram,
      requestBody: body(
        obj({
          node: str,
          event: {
            enum: ['view', 'details', 'reopen', 'bounce', 'dwell', 'cite', 'copy', 'up', 'down']
          },
          session: { type: 'string', pattern: '^[A-Za-z0-9_-]{8,64}$' }
        })
      ),
      responses: {
        '200': reply('Whether it was recorded', obj({ ok: { type: 'boolean' } })),
        '400': fail('Invalid body'),
        '429': limited
      }
    }
  },
  '/resume.pdf': {
    get: {
      tags: ['Site'],
      summary: 'Public resume',
      parameters: [query('download', false, 'present to download as a file')],
      responses: {
        '200': reply('PDF', { type: 'string', format: 'binary' }, 'application/pdf'),
        '404': fail('No resume published')
      }
    }
  },
  '/openapi.json': {
    get: {
      tags: ['Site'],
      summary: 'This specification',
      responses: { '200': reply('OpenAPI 3.1 document', { type: 'object' }) }
    }
  }
};

const STUDIO: OpenApi['paths'] = {
  '/api/studio/tree': {
    get: {
      tags: ['Studio'],
      summary: 'Editable diagrams and git status',
      responses: {
        '200': reply(
          'Tree',
          obj({ entries: { type: 'array', items: { type: 'object' } }, git: { type: 'object' } })
        ),
        '404': notEditable
      }
    }
  },
  '/api/studio/render': {
    post: {
      tags: ['Studio'],
      summary: 'Preview D2 without saving',
      requestBody: body(obj({ owner: str, source: str })),
      responses: {
        '200': reply('SVG, or diagnostics when `ok` is false', obj({ ok: { type: 'boolean' } })),
        '404': notEditable,
        '413': fail('Source over 256 KB'),
        '429': fail('Renderer busy')
      }
    }
  },
  '/api/studio/rename': {
    post: {
      tags: ['Studio'],
      summary: 'Rename or move a diagram',
      requestBody: body(obj({ from: id, to: id })),
      responses: {
        '200': reply('Save result', saveResult),
        '404': notEditable,
        '409': fail('Destination exists')
      }
    }
  },
  '/api/studio/git/diff': {
    get: {
      tags: ['Studio'],
      summary: 'Diff one diagram against HEAD',
      parameters: [query('owner'), query('name')],
      responses: { '200': reply('Diff', obj({ diff: str })), '404': notEditable }
    }
  },
  '/api/studio/git/commit': {
    post: {
      tags: ['Studio'],
      summary: 'Commit diagram changes',
      description: 'On a push-mode deployment this also pushes and opens a pull request.',
      requestBody: body(obj({ message: str })),
      responses: {
        '200': reply('Commit result', obj({ ok: { type: 'boolean' } })),
        '400': fail('Missing or oversized message'),
        '404': notEditable
      }
    }
  },
  '/diagrams/{project}/{name}/source': {
    get: {
      tags: ['Studio'],
      summary: 'Read raw D2 source',
      parameters: diagram,
      responses: {
        '200': reply(
          'Source, or a starter template for a new diagram',
          obj({ source: nullable('string'), sha: nullable('string'), template: nullable('string') })
        ),
        '404': notEditable
      }
    },
    put: {
      tags: ['Studio'],
      summary: 'Save and render a diagram',
      parameters: diagram,
      requestBody: body(obj({ source: str, baseSha: nullable('string') }, ['source'])),
      responses: {
        '200': reply('Save result', saveResult),
        '404': notEditable,
        '409': fail('File changed since `baseSha`')
      }
    },
    delete: {
      tags: ['Studio'],
      summary: 'Delete a diagram',
      parameters: diagram,
      responses: { '200': reply('Deleted', obj({ ok: { type: 'boolean' } })), '404': notEditable }
    }
  }
};

/** The spec for one viewer: studio endpoints are listed only for people who can edit. */
export function apiSpec({ studio }: { studio: boolean }): OpenApi {
  return {
    openapi: '3.1.0',
    info: {
      title: 'atlas API',
      version: '1',
      description:
        'Same-origin HTTP API. Results are limited to what the viewer can see; signing in uses a browser session cookie (there are no API tokens). State-changing requests from another site are refused with 403.'
    },
    tags: [
      { name: 'Projects', description: 'Search and live status' },
      { name: 'Diagrams', description: 'Diagrams and node explanations' },
      { name: 'Site', description: 'Documents' },
      ...(studio ? [{ name: 'Studio', description: 'Diagram editing (signed-in editors)' }] : [])
    ],
    paths: studio ? { ...PUBLIC, ...STUDIO } : PUBLIC
  };
}

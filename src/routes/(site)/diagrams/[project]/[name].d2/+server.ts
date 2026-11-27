import { readShareableSource } from '$lib/server/diagrams';

// The shareable .d2 source of a visible diagram, comments stripped (readShareableSource). Plain
// text, never rendered as HTML here; view-gated like the SVG (404 for a diagram this viewer can't
// see). `?download` serves it as a file.
export const GET = async ({ params, url }) => {
  const src = await readShareableSource(params.project, params.name);
  const headers: Record<string, string> = {
    'content-type': 'text/plain; charset=utf-8',
    'content-security-policy': "default-src 'none'; sandbox",
    'cache-control': 'public, max-age=300'
  };
  if (url.searchParams.has('download'))
    headers['content-disposition'] = `attachment; filename="${params.project}-${params.name}.d2"`;
  return new Response(src, { headers });
};

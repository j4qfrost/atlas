import { dev } from '$app/environment';
import { readDiagramSvg } from '$lib/server/diagrams';

// Rendered D2 SVG. View-gated (404 for a project not visible in this view). Served for <img>
// embedding only: the strict CSP + nosniff mean that even if an SVG were opened directly, no
// script or external fetch could run from it.
export const GET = async ({ params }) => {
  const svg = await readDiagramSvg(params.project, params.name);
  return new Response(svg, {
    headers: {
      'content-type': 'image/svg+xml; charset=utf-8',
      'content-security-policy':
        "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:",
      'x-content-type-options': 'nosniff',
      // ?v=<svgSha> busts caches on change, so prod can cache hard; dev always revalidates.
      'cache-control': dev ? 'no-store' : 'public, max-age=86400, immutable'
    }
  });
};

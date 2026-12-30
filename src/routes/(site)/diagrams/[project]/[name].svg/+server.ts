import { readDiagramSvg } from '$lib/server/diagrams';
import { revalidated } from '$lib/server/revalidated';

// Rendered D2 SVG. View-gated (404 for a project not visible in this view). Served for <img>
// embedding only: the strict CSP + nosniff mean that even if an SVG were opened directly, no
// script or external fetch could run from it.
export const GET = async ({ params, request }) =>
  revalidated(request, await readDiagramSvg(params.project, params.name), {
    'content-type': 'image/svg+xml; charset=utf-8',
    'content-security-policy':
      "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:",
    'x-content-type-options': 'nosniff'
  });

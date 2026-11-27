import { publicResumePdf } from '$lib/server/publicResume';
import { error } from '@sveltejs/kit';

// The public resume PDF — static, checksum-verified (publicResume.ts). Every view.
export const GET = async ({ url }) => {
  const r = await publicResumePdf();
  if (!r) throw error(404, 'Not found');
  const file = `${r.meta.name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'resume'}-resume.pdf`;
  return new Response(new Uint8Array(r.pdf), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `${url.searchParams.has('download') ? 'attachment' : 'inline'}; filename="${file}"`,
      'content-security-policy': "frame-ancestors 'none'",
      'cache-control': 'public, max-age=3600'
    }
  });
};

import { expect, it } from 'vitest';
import { revalidated } from './revalidated';

const get = (body: string | ArrayBuffer, etag?: string) =>
  revalidated(
    new Request('https://atlas.test/x', { headers: etag ? { 'if-none-match': etag } : {} }),
    body,
    { 'content-type': 'image/svg+xml' }
  );

it('stays out of shared caches and answers 304 only while the content is unchanged', async () => {
  const first = get('<svg/>');
  expect(first.status).toBe(200);
  expect(first.headers.get('cache-control')).toBe('private, no-cache');
  const etag = first.headers.get('etag') as string;

  for (const sent of [etag, `W/${etag}`, `"other", W/${etag}`]) {
    const again = get('<svg/>', sent);
    expect(again.status).toBe(304);
    expect(await again.text()).toBe('');
    expect(again.headers.get('etag')).toBe(etag);
  }
  expect(get('<svg>new</svg>', etag).status).toBe(200);
  expect(get(new TextEncoder().encode('<svg/>').buffer as ArrayBuffer, etag).status).toBe(304);
});

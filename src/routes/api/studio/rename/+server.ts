import { renameDiagram } from '$lib/server/diagrams';
import { assertSameOrigin } from '$lib/server/sameOrigin';
import { error, json } from '@sveltejs/kit';

type Id = { owner: string; name: string };
const isId = (x: unknown): x is Id =>
  !!x && typeof (x as Id).owner === 'string' && typeof (x as Id).name === 'string';

/** { from: {owner,name}, to: {owner,name} } → SaveResult of the new path. 409 if it exists. */
export const POST = async ({ request, url }) => {
  assertSameOrigin(request, url);
  const b = (await request.json().catch(() => null)) as { from?: unknown; to?: unknown } | null;
  if (!b || !isId(b.from) || !isId(b.to)) throw error(400, 'expected { from, to }');
  return json(await renameDiagram(b.from, b.to));
};

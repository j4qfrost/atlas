// Server-only: render a 1200×630 PNG "social card" for OG/Twitter previews via satori (HTML→SVG)
// + resvg (SVG→PNG, a Rust binding). Fonts are loaded from the host's system font set; if none is
// found, renderCard returns null and the route falls back to the static /og-default.png.

import { readFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import satori from 'satori';
import { redirect } from '@sveltejs/kit';
import { revalidated } from './revalidated';
import type { ProjectRecord } from '$lib/types';

const REGULAR_CANDIDATES = [
  '/usr/share/fonts/liberation/LiberationSans-Regular.ttf',
  '/usr/share/fonts/TTF/DejaVuSans.ttf',
  '/usr/share/fonts/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf' // Debian (the Docker image)
];
const BOLD_CANDIDATES = [
  '/usr/share/fonts/liberation/LiberationSans-Bold.ttf',
  '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf' // Debian (the Docker image)
];

function firstReadable(paths: string[]): Buffer | null {
  for (const p of paths) {
    try {
      return readFileSync(p);
    } catch {
      // try next candidate
    }
  }
  return null;
}

// Resolve fonts once at module load.
const REGULAR = firstReadable(REGULAR_CANDIDATES);
const BOLD = firstReadable(BOLD_CANDIDATES) ?? REGULAR;

/** A minimal satori vdom node — avoids pulling React types into a server util. */
interface El {
  type: string;
  props: { style?: Record<string, unknown>; children?: El[] | string };
}

const el = (type: string, style: Record<string, unknown>, children?: El[] | string): El => ({
  type,
  props: { style, children }
});

export interface CardSpec {
  eyebrow: string;
  title: string;
  subtitle: string;
  blurb: string;
}

/** Render a branded card to PNG bytes (a plain ArrayBuffer, a valid Response BodyInit), or null
 * when no usable font is available. */
export async function renderCard(spec: CardSpec): Promise<ArrayBuffer | null> {
  if (!REGULAR || !BOLD) return null;

  const tree = el(
    'div',
    {
      width: '1200px',
      height: '630px',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      padding: '70px',
      background: '#0b0e16',
      color: '#e6e9f2',
      fontFamily: 'Sans'
    },
    [
      el('div', { display: 'flex', flexDirection: 'column' }, [
        el(
          'div',
          { fontSize: '26px', color: '#6ea8fe', textTransform: 'uppercase', letterSpacing: '3px' },
          spec.eyebrow
        ),
        el(
          'div',
          { fontSize: '88px', fontWeight: 700, marginTop: '14px', lineHeight: 1.05 },
          spec.title
        ),
        el('div', { fontSize: '34px', color: '#98a0b8', marginTop: '10px' }, spec.subtitle)
      ]),
      el(
        'div',
        { fontSize: '32px', color: '#c7ccdb', lineHeight: 1.35, maxWidth: '1000px' },
        spec.blurb.length > 160 ? `${spec.blurb.slice(0, 157)}…` : spec.blurb
      ),
      el('div', { display: 'flex', alignItems: 'center', fontSize: '26px', color: '#98a0b8' }, [
        el('div', { color: '#6ea8fe', fontWeight: 700, marginRight: '12px' }, 'atlas'),
        el('div', {}, '· a map of ~/Projects')
      ])
    ]
  );

  const svg = await satori(tree as unknown as Parameters<typeof satori>[0], {
    width: 1200,
    height: 630,
    fonts: [
      { name: 'Sans', data: REGULAR, weight: 400, style: 'normal' },
      { name: 'Sans', data: BOLD, weight: 700, style: 'normal' }
    ]
  });

  const png = new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } }).render().asPng();
  // Copy out of the Node Buffer into a standalone ArrayBuffer so the Web Response accepts it
  // without TS's BufferSource/SharedArrayBuffer friction.
  return png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer;
}

/** Rendered cards by eyebrow + project; the inputs are static public-project fields. */
const CARDS = new Map<string, ArrayBuffer>();

/**
 * The OG image response for a public project's card (cached per process), or a redirect to the
 * static default when there is no project or no font to render with.
 */
export async function cardResponse(
  project: ProjectRecord | undefined,
  eyebrow: string,
  request: Request
): Promise<Response> {
  if (!project) redirect(302, '/og-default.png');
  const key = `${eyebrow}\0${project.name}`;
  let png = CARDS.get(key);
  if (!png) {
    const fresh = await renderCard({
      eyebrow,
      title: project.name,
      subtitle: project.stack,
      blurb: project.blurb
    });
    if (!fresh) redirect(302, '/og-default.png');
    CARDS.set(key, fresh);
    png = fresh;
  }
  return revalidated(request, png, { 'content-type': 'image/png' });
}

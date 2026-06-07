// Regenerate the static fallback OG image (static/og-default.png) — used whenever a dynamic
// card can't be rendered (ledger down / no font). Run: `node scripts/gen-default-og.mjs`.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import satori from 'satori';

const REGULAR = [
  '/usr/share/fonts/liberation/LiberationSans-Regular.ttf',
  '/usr/share/fonts/TTF/DejaVuSans.ttf'
];
const BOLD = [
  '/usr/share/fonts/liberation/LiberationSans-Bold.ttf',
  '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf'
];
const first = (paths) => {
  for (const p of paths) {
    try {
      return readFileSync(p);
    } catch {}
  }
  throw new Error(`no font found in: ${paths.join(', ')}`);
};

const el = (type, style, children) => ({ type, props: { style, children } });

const tree = el(
  'div',
  {
    width: '1200px',
    height: '630px',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    padding: '70px',
    background: '#0b0e16',
    color: '#e6e9f2',
    fontFamily: 'Sans'
  },
  [
    el('div', { fontSize: '96px', fontWeight: 700 }, 'atlas'),
    el('div', { fontSize: '40px', color: '#98a0b8', marginTop: '12px' }, 'a map of ~/Projects')
  ]
);

const svg = await satori(tree, {
  width: 1200,
  height: 630,
  fonts: [
    { name: 'Sans', data: first(REGULAR), weight: 400, style: 'normal' },
    { name: 'Sans', data: first(BOLD), weight: 700, style: 'normal' }
  ]
});

const png = new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } }).render().asPng();
mkdirSync('static', { recursive: true });
writeFileSync('static/og-default.png', png);
console.log(`wrote static/og-default.png (${png.length} bytes)`);

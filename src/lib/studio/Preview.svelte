<script lang="ts">
  // Live preview: the inlined d2 SVG with wheel-zoom (around the cursor), drag-to-pan, fit, and
  // click-to-source (clicking a shape/edge reports its d2 id). Node links don't navigate here —
  // Ctrl/⌘-click opens them in a new tab.
  import { decodeId, encodeId } from './srcmap';

  let {
    svg,
    stale = false,
    onpick
  }: {
    svg: string | null;
    stale?: boolean;
    onpick: (id: string) => void;
  } = $props();

  let stage: HTMLDivElement | undefined = $state();
  let content: HTMLDivElement | undefined = $state();
  let scale = $state(1);
  let tx = $state(0);
  let ty = $state(0);
  let natural = { w: 0, h: 0 };
  let fitted = false;
  let highlighted: string | null = null;

  /** Size the root <svg> to its viewBox so transforms work in diagram units. */
  function measure(): boolean {
    const root = content?.querySelector('svg');
    if (!root) return false;
    const vb = root.getAttribute('viewBox')?.split(/\s+/).map(Number);
    if (!vb || vb.length !== 4) return false;
    natural = { w: vb[2], h: vb[3] };
    root.setAttribute('width', String(natural.w));
    root.setAttribute('height', String(natural.h));
    root.style.maxWidth = 'none';
    return true;
  }

  export function fit() {
    if (!stage || !measure()) return;
    const pad = 24;
    const s = Math.min(
      2,
      (stage.clientWidth - pad * 2) / natural.w,
      (stage.clientHeight - pad * 2) / natural.h
    );
    scale = Math.max(0.05, s);
    tx = (stage.clientWidth - natural.w * scale) / 2;
    ty = (stage.clientHeight - natural.h * scale) / 2;
  }

  export function actual() {
    if (!stage || !measure()) return;
    scale = 1;
    tx = Math.min(24, (stage.clientWidth - natural.w) / 2);
    ty = 24;
  }

  function zoomAt(f: number, cx: number, cy: number) {
    const next = Math.max(0.05, Math.min(8, scale * f));
    const k = next / scale;
    tx = cx - (cx - tx) * k;
    ty = cy - (cy - ty) * k;
    scale = next;
  }

  export function zoom(f: number) {
    if (!stage) return;
    zoomAt(f, stage.clientWidth / 2, stage.clientHeight / 2);
  }

  // New SVG: keep the camera (so typing doesn't jump), but fit the very first render.
  $effect(() => {
    void svg;
    queueMicrotask(() => {
      if (!measure()) return;
      if (!fitted) {
        fit();
        fitted = true;
      }
      if (highlighted) highlight(highlighted);
    });
  });

  /** Outline the shape with this id (from the editor cursor); null clears. */
  export function highlight(id: string | null) {
    highlighted = id;
    for (const el of content?.querySelectorAll('.studio-hl') ?? []) el.classList.remove('studio-hl');
    if (!id || !content) return;
    const el = content.querySelector(`g[class="${CSS.escape(encodeId(id))}"]`);
    el?.classList.add('studio-hl');
  }

  // ── pointer: drag pans, a click (no drag) picks ──────────────────────────────────────────
  let drag = $state<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);

  function down(e: PointerEvent) {
    if (e.button !== 0 && e.button !== 1) return;
    drag = { x: e.clientX, y: e.clientY, tx, ty, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    tx = drag.tx + dx;
    ty = drag.ty + dy;
  }
  let dragged = false;
  function up(e: PointerEvent) {
    const d = drag;
    drag = null;
    dragged = !!d?.moved;
    if (!d || d.moved) return;
    pick(e);
  }

  function pick(e: PointerEvent) {
    // the pointer was captured on the stage — hit-test the real element under the cursor
    const target = document.elementFromPoint(e.clientX, e.clientY);
    let el: Element | null = target;
    while (el && el !== content) {
      if (el.tagName.toLowerCase() === 'g') {
        for (const cls of el.classList) {
          const id = decodeId(cls);
          if (id) {
            onpick(id);
            return;
          }
        }
      }
      el = el.parentElement;
    }
  }

  function click(e: MouseEvent) {
    // The stage captured the pointer, so the click's target is the stage, not the link —
    // hit-test the element under the cursor, as pick() does.
    const a = document.elementFromPoint(e.clientX, e.clientY)?.closest('a');
    if (!a) return;
    e.preventDefault();
    if (dragged) return; // the end of a pan, not a click
    const href = a.getAttribute('href') ?? a.getAttribute('xlink:href');
    if (href && (e.ctrlKey || e.metaKey)) window.open(href, '_blank', 'noopener,noreferrer');
  }

  function wheel(e: WheelEvent) {
    if (!stage) return;
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
      // trackpad pinch arrives as ctrl+wheel; plain wheel also zooms (pan = drag)
      zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
    }
  }
</script>

<div
  class="stage"
  class:stale
  class:grabbing={drag?.moved}
  bind:this={stage}
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  onpointercancel={() => (drag = null)}
  onwheel={wheel}
  onclick={click}
  role="presentation"
>
  {#if svg}
    <div
      class="content"
      bind:this={content}
      style="transform: translate({tx}px, {ty}px) scale({scale})"
    >
      <!-- d2 output from the user's own source; resolveLinks() admits only http(s)/relative links -->
      {@html svg}
    </div>
  {:else}
    <div class="empty">Start typing — the preview renders as you go.</div>
  {/if}
  <div class="zoom">{Math.round(scale * 100)}%</div>
</div>

<style>
  .stage {
    position: relative;
    height: 100%;
    overflow: hidden;
    cursor: grab;
    touch-action: none;
    background:
      radial-gradient(circle, #232a3d 1px, transparent 1px) 0 0 / 22px 22px,
      var(--bg);
  }
  .stage.grabbing {
    cursor: grabbing;
  }
  .content {
    position: absolute;
    top: 0;
    left: 0;
    transform-origin: 0 0;
    will-change: transform;
  }
  .stale .content {
    opacity: 0.55;
    filter: saturate(0.6);
  }
  .content :global(svg) {
    display: block;
  }
  .content :global(g[class]:hover > .shape),
  .content :global(g[class]:hover > path.connection) {
    filter: brightness(1.25);
    cursor: pointer;
  }
  .content :global(.studio-hl > .shape) {
    outline: 2px solid #6ea8fe;
    outline-offset: 3px;
    filter: drop-shadow(0 0 6px #6ea8fe);
  }
  .empty {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    color: var(--muted);
    font-size: 0.9rem;
  }
  .zoom {
    position: absolute;
    right: 0.6rem;
    bottom: 0.5rem;
    font-size: 0.72rem;
    color: var(--muted);
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 0.1rem 0.4rem;
    pointer-events: none;
  }
</style>

<script lang="ts">
  // Side panel for a diagram node's explanation (viewer right-click → "Explain").
  // Emits the usage signals $lib/explainPolicy scores: view, details (expanded "more detail"),
  // cite (opened a source), copy, dwell (open ≥ 15 s), bounce (closed < 3 s, nothing expanded),
  // up/down. Session id = random per tab (sessionStorage): no cookie, nothing personal.

  interface Citation {
    n: number;
    repo: string;
    path: string;
    line: number;
    kind: string;
    excerpt: string;
  }
  interface Explanation {
    summary: string;
    details: string[];
    citations: Citation[];
    coverage: string;
    model: string;
    generatedAt: string;
  }
  type Res =
    | { status: 'ready'; explanation: Explanation; stale: boolean; label: string }
    | { status: 'pending' | 'unavailable'; label: string; reason: string };

  let {
    project,
    name,
    node,
    label,
    onclose
  }: { project: string; name: string; node: string; label: string; onclose: () => void } = $props();

  let res = $state<Res | null>(null);
  let failed = $state<string | null>(null);
  let expanded = $state(false);
  let openSrc = $state<number | null>(null);
  let voted = $state<'up' | 'down' | null>(null);
  let openedAt = 0;
  let interacted = false;
  let dwellTimer: ReturnType<typeof setTimeout> | undefined;

  const base = $derived(`/diagrams/${encodeURIComponent(project)}/${encodeURIComponent(name)}/explain`);

  function session(): string {
    try {
      let s = sessionStorage.getItem('atlas-explain-session');
      if (!s) {
        s = crypto.randomUUID().replaceAll('-', '');
        sessionStorage.setItem('atlas-explain-session', s);
      }
      return s;
    } catch {
      return 'nostorage0';
    }
  }

  function send(event: string) {
    if (res?.status !== 'ready') return;
    if (event !== 'view' && event !== 'bounce' && event !== 'dwell') interacted = true;
    void fetch(base, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ node, event, session: session() }),
      keepalive: true
    }).catch(() => {});
  }

  $effect(() => {
    // (re)load whenever the node changes
    const n = node;
    res = null;
    failed = null;
    expanded = false;
    openSrc = null;
    voted = null;
    interacted = false;
    let live = true;
    fetch(`${base}?node=${encodeURIComponent(n)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(r.status === 404 ? 'no such node' : `error ${r.status}`);
        return (await r.json()) as Res;
      })
      .then((r) => {
        if (!live) return;
        res = r;
        if (r.status === 'ready') {
          openedAt = Date.now();
          send('view');
          clearTimeout(dwellTimer);
          dwellTimer = setTimeout(() => send('dwell'), 15_000);
        }
      })
      .catch((e) => live && (failed = String(e.message ?? e)));
    return () => {
      live = false;
      closeSignals();
    };
  });

  function closeSignals() {
    clearTimeout(dwellTimer);
    if (res?.status === 'ready' && openedAt && !interacted && Date.now() - openedAt < 3000) send('bounce');
    openedAt = 0;
  }

  function close() {
    closeSignals();
    onclose();
  }

  function more() {
    expanded = !expanded;
    if (expanded) send('details');
  }

  function cite(n: number) {
    openSrc = openSrc === n ? null : n;
    if (openSrc) send('cite');
  }

  function vote(v: 'up' | 'down') {
    if (voted) return;
    voted = v;
    send(v);
  }

  /** "[2]" markers → superscript buttons that open that source. */
  function parts(text: string): (string | number)[] {
    return text.split(/(\[\d+\])/).map((p) => (/^\[\d+\]$/.test(p) ? Number(p.slice(1, -1)) : p));
  }
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && close()} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside class="panel" aria-label="Explanation of {label}" oncopy={() => send('copy')}>
  <header>
    <div>
      <p class="kicker">Explain</p>
      <h2>{res?.label ?? label}</h2>
    </div>
    <button class="x" type="button" onclick={close} aria-label="close">×</button>
  </header>

  {#if failed}
    <p class="muted">Couldn't load an explanation ({failed}).</p>
  {:else if !res}
    <p class="muted loading">Reading the source comments and docs…</p>
  {:else if res.status !== 'ready'}
    <p class="muted">{res.reason}</p>
  {:else}
    {@const x = res.explanation}
    <p class="summary">
      {#each parts(x.summary) as p}
        {#if typeof p === 'number'}<button class="ref" type="button" onclick={() => cite(p)}>{p}</button>{:else}{p}{/if}
      {/each}
    </p>

    {#if x.details.length || x.citations.length}
      <button class="more" type="button" aria-expanded={expanded} onclick={more}>
        {expanded ? 'Less' : 'More detail'}
      </button>
    {/if}

    {#if expanded}
      <ul class="details">
        {#each x.details as d}
          <li>
            {#each parts(d) as p}
              {#if typeof p === 'number'}<button class="ref" type="button" onclick={() => cite(p)}>{p}</button>{:else}{p}{/if}
            {/each}
          </li>
        {/each}
      </ul>
      {#if x.citations.length}
        <h3>Sources</h3>
        <ol class="sources">
          {#each x.citations as c}
            <li>
              <button type="button" class="src" aria-expanded={openSrc === c.n} onclick={() => cite(c.n)}>
                <span class="n">{c.n}</span>
                <code>{c.repo}/{c.path}:{c.line}</code>
                <span class="kind">{c.kind}</span>
              </button>
              {#if openSrc === c.n}<pre>{c.excerpt}</pre>{/if}
            </li>
          {/each}
        </ol>
      {/if}
    {:else if openSrc}
      {@const c = x.citations.find((c) => c.n === openSrc)}
      {#if c}<pre class="inline-src"><code>{c.repo}/{c.path}:{c.line}</code>
{c.excerpt}</pre>{/if}
    {/if}

    <footer>
      <span class="muted small">
        {x.model === 'none' ? 'from source comments (model offline)' : `generated by ${x.model}`} ·
        {new Date(x.generatedAt).toLocaleDateString()}{res.stale ? ' · refreshing' : ''}
      </span>
      <span class="vote" role="group" aria-label="Was this helpful?">
        <button type="button" class:on={voted === 'up'} disabled={!!voted} onclick={() => vote('up')} aria-label="helpful">👍</button>
        <button type="button" class:on={voted === 'down'} disabled={!!voted} onclick={() => vote('down')} aria-label="not helpful">👎</button>
      </span>
    </footer>
  {/if}
</aside>

<style>
  .panel {
    position: fixed;
    top: 4.5rem;
    right: 1rem;
    bottom: 1rem;
    width: min(26rem, calc(100vw - 2rem));
    overflow: auto;
    z-index: 40;
    background: var(--panel);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: 0 12px 40px rgb(0 0 0 / 0.45);
    padding: 1rem 1.1rem;
    font-size: 0.92rem;
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1rem;
  }
  .kicker {
    margin: 0;
    font-size: 0.7rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--muted);
  }
  h2 {
    margin: 0.1rem 0 0.6rem;
    font-size: 1.1rem;
  }
  h3 {
    margin: 1rem 0 0.4rem;
    font-size: 0.72rem;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--muted);
  }
  .x {
    background: none;
    border: 0;
    color: var(--muted);
    font-size: 1.4rem;
    line-height: 1;
    cursor: pointer;
  }
  .summary {
    line-height: 1.55;
    margin: 0 0 0.7rem;
  }
  .ref {
    font-size: 0.68rem;
    vertical-align: super;
    padding: 0 0.25rem;
    margin: 0 0.1rem;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: none;
    color: var(--accent, var(--text));
    cursor: pointer;
  }
  .more {
    background: none;
    border: 1px solid var(--border);
    border-radius: 6px;
    color: var(--text);
    padding: 0.3rem 0.7rem;
    cursor: pointer;
  }
  .details {
    padding-left: 1.1rem;
    line-height: 1.5;
  }
  .details li {
    margin: 0.3rem 0;
  }
  .sources {
    list-style: none;
    padding: 0;
    margin: 0;
  }
  .src {
    display: flex;
    gap: 0.5rem;
    align-items: baseline;
    width: 100%;
    text-align: left;
    background: none;
    border: 0;
    color: var(--text);
    padding: 0.2rem 0;
    cursor: pointer;
  }
  .src code {
    font-size: 0.78rem;
    overflow-wrap: anywhere;
  }
  .n {
    color: var(--muted);
    min-width: 1rem;
  }
  .kind {
    margin-left: auto;
    color: var(--muted);
    font-size: 0.72rem;
  }
  pre {
    white-space: pre-wrap;
    font-size: 0.76rem;
    background: color-mix(in srgb, var(--border) 25%, transparent);
    border-radius: 6px;
    padding: 0.5rem 0.6rem;
    max-height: 16rem;
    overflow: auto;
  }
  footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-top: 1rem;
    gap: 0.5rem;
  }
  .vote button {
    background: none;
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 0.15rem 0.45rem;
    cursor: pointer;
    opacity: 0.75;
  }
  .vote button.on {
    opacity: 1;
    border-color: var(--text);
  }
  .vote button:disabled:not(.on) {
    opacity: 0.3;
  }
  .muted {
    color: var(--muted);
  }
  .small {
    font-size: 0.75rem;
  }
  .loading {
    animation: pulse 1.4s ease-in-out infinite;
  }
  @keyframes pulse {
    50% {
      opacity: 0.5;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .loading {
      animation: none;
    }
  }
</style>

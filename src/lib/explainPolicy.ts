// When does a cached node explanation get rebuilt? Pure, deterministic, unit-tested.
//
// The cache is cheap to keep and a regenerated explanation is not automatically better (a small
// model rerolled can get worse), so the policy is deliberately conservative:
//
//   • every behavioral rebuild needs EVIDENCE (a dissatisfaction rate over a Bayesian prior of
//     PRIOR_VIEWS silent views), BREADTH (≥ MIN_SESSIONS distinct sessions complaining, so one
//     curious reader clicking "more detail" five times can't trigger it), and PATIENCE (a
//     cooldown since the last build, and at most MAX_REBUILDS per window per node);
//   • the hint sent with a rebuild names the dominant signal, so the next version addresses it;
//   • a rebuild that tests WORSE than the version it replaced is rolled back and pinned;
//   • non-behavioral staleness (the cited sources changed, the model fell back) is handled on its
//     own clock — it's about correctness, not taste.

export const EVENTS = [
  'view',
  'details',
  'reopen',
  'bounce',
  'dwell',
  'cite',
  'copy',
  'up',
  'down'
] as const;
export type ExplainEvent = (typeof EVENTS)[number];
export type Counts = Partial<Record<ExplainEvent, number>>;

export interface Stats {
  counts: Counts;
  /** hashed session ids that produced a negative signal (bounded) */
  negSessions: string[];
  /** hashed session ids that produced any signal (bounded) */
  sessions: string[];
}

/** Signal weights. Positive = the explanation fell short; negative = it worked. */
export const WEIGHTS: Record<Exclude<ExplainEvent, 'view'>, number> = {
  details: 1, // the user's named signal: "more detail" means the summary wasn't enough
  down: 3, // explicit 👎
  reopen: 0.75, // came back to the same node within 10 min — didn't stick
  bounce: 0.5, // closed in < 3 s without expanding — didn't answer "what is this"
  cite: 0.25, // opened a source excerpt — weak: curiosity or a gap
  up: -3, // explicit 👍
  dwell: -1, // read for ≥ 15 s
  copy: -1 // copied text out of it
};

export const NEGATIVE = new Set<ExplainEvent>(['details', 'down', 'reopen', 'bounce']);

export const PRIOR_VIEWS = 5;
export const THRESHOLD = 0.6;
export const MIN_VIEWS = 5;
export const MIN_SESSIONS = 3;
export const COOLDOWN_DAYS = 7;
export const FAST_COOLDOWN_DAYS = 1; // ≥2 sessions 👎 and nobody 👍
export const MAX_REBUILDS = 3;
export const REBUILD_WINDOW_DAYS = 90;
export const PIN_DAYS = 30;
export const REVERT_MARGIN = 0.15;
export const REVERT_MIN_VIEWS = 8;
export const SOURCE_RECHECK_DAYS = 7;
export const FALLBACK_RETRY_HOURS = 1;
export const TTL_DAYS = 120;
export const DAILY_BUDGET = 20;

const DAY = 86_400_000;

export function emptyStats(): Stats {
  return { counts: {}, negSessions: [], sessions: [] };
}

/** Dissatisfaction rate in [0, ∞): weighted complaints minus praise, over views + prior. */
export function dissatisfaction(s: Stats): number {
  let score = 0;
  for (const [ev, w] of Object.entries(WEIGHTS)) score += w * (s.counts[ev as ExplainEvent] ?? 0);
  return Math.max(0, score) / ((s.counts.view ?? 0) + PRIOR_VIEWS);
}

/** Fold one event into stats (mutates + returns). Session lists are capped at 64. */
export function record(s: Stats, ev: ExplainEvent, session: string): Stats {
  s.counts[ev] = (s.counts[ev] ?? 0) + 1;
  const add = (list: string[]) => {
    if (!list.includes(session)) {
      list.push(session);
      if (list.length > 64) list.shift();
    }
  };
  add(s.sessions);
  if (NEGATIVE.has(ev)) add(s.negSessions);
  return s;
}

const HINTS: Partial<Record<ExplainEvent, string>> = {
  details:
    'Readers kept expanding "more detail": the summary is not enough on its own. Fold the most important detail into the summary and make it concrete.',
  down: 'Readers rated the previous explanation unhelpful. Be specific about what this node does and why it exists here; drop generic statements.',
  bounce:
    'Readers closed it within seconds. Make the first sentence answer "what is this?" directly.',
  reopen:
    'Readers kept coming back to this node. Explain how it connects to its neighbors in this diagram.',
  cite: 'Readers kept opening the source excerpts. Bring the key fact from the sources into the explanation.'
};

/** The signal contributing most to dissatisfaction → the rebuild hint. */
export function dominant(s: Stats): ExplainEvent | null {
  let best: ExplainEvent | null = null;
  let bestScore = 0;
  for (const ev of ['details', 'down', 'bounce', 'reopen', 'cite'] as const) {
    const v = WEIGHTS[ev] * (s.counts[ev] ?? 0);
    if (v > bestScore) {
      best = ev;
      bestScore = v;
    }
  }
  return best;
}

export interface Version {
  builtAt: string; // ISO
  model: string; // 'none' = deterministic fallback
  sourceHash: string;
  stats: Stats;
}

export interface EntryState {
  current: Version;
  previous?: Version;
  rebuilds: string[]; // ISO timestamps of behavioral/drift rebuilds
  pinnedUntil?: string;
  sourceCheckedAt?: string;
  /** set by a source re-check that found a different hash */
  sourceDrift?: boolean;
}

export type Decision =
  | { action: 'keep'; reason: string }
  | { action: 'rebuild'; reason: string; hint?: string; priority: 'high' | 'low' }
  | { action: 'revert'; reason: string }
  | { action: 'recheck-sources'; reason: string };

/**
 * What to do with one cached explanation now. `rebuildsToday` is the box-wide count, so a burst
 * of complaints across many nodes can't monopolize the shared GPU.
 */
export function decide(e: EntryState, now: number, rebuildsToday = 0): Decision {
  const age = now - Date.parse(e.current.builtAt);
  const pinned = e.pinnedUntil && Date.parse(e.pinnedUntil) > now;
  const recent = e.rebuilds.filter((t) => now - Date.parse(t) < REBUILD_WINDOW_DAYS * DAY).length;
  const overBudget = rebuildsToday >= DAILY_BUDGET;

  // 1. correctness first: the model was down → retry soon (not counted against the node)
  if (e.current.model === 'none' && age > FALLBACK_RETRY_HOURS * 3_600_000 && !overBudget) {
    return {
      action: 'rebuild',
      reason: 'fallback explanation — retry the model',
      priority: 'high'
    };
  }
  // 2. a rebuild that tests worse than its predecessor → roll back, stop experimenting for a while
  if (e.previous && (e.current.stats.counts.view ?? 0) >= REVERT_MIN_VIEWS) {
    const now_ = dissatisfaction(e.current.stats);
    const before = dissatisfaction(e.previous.stats);
    if (now_ > before + REVERT_MARGIN) {
      return {
        action: 'revert',
        reason: `rebuild did worse (${now_.toFixed(2)} vs ${before.toFixed(2)})`
      };
    }
  }
  // 3. the cited sources changed → rebuild (once a day at most); periodic re-check otherwise
  if (e.sourceDrift && age > DAY && !overBudget) {
    return { action: 'rebuild', reason: 'cited sources changed', priority: 'high' };
  }
  const checked = e.sourceCheckedAt ? Date.parse(e.sourceCheckedAt) : Date.parse(e.current.builtAt);
  if (now - checked > SOURCE_RECHECK_DAYS * DAY) {
    return { action: 'recheck-sources', reason: 'source re-check due' };
  }
  // 4. behavior — evidence, breadth, patience
  const s = e.current.stats;
  const rate = dissatisfaction(s);
  const downs = s.counts.down ?? 0;
  const fast = downs >= 2 && (s.counts.up ?? 0) === 0;
  const cooldown = (fast ? FAST_COOLDOWN_DAYS : COOLDOWN_DAYS) * DAY;
  if (
    !pinned &&
    !overBudget &&
    rate >= THRESHOLD &&
    (s.counts.view ?? 0) >= MIN_VIEWS &&
    s.negSessions.length >= MIN_SESSIONS &&
    age >= cooldown &&
    recent < MAX_REBUILDS
  ) {
    const d = dominant(s);
    return {
      action: 'rebuild',
      reason: `dissatisfaction ${rate.toFixed(2)} from ${s.negSessions.length} sessions (mostly ${d})`,
      hint: d ? HINTS[d] : undefined,
      priority: 'low'
    };
  }
  // 5. slow TTL refresh (models and prompts improve)
  if (age > TTL_DAYS * DAY && !overBudget && !pinned) {
    return { action: 'rebuild', reason: 'ttl', priority: 'low' };
  }
  return { action: 'keep', reason: pinned ? 'pinned after revert' : `rate ${rate.toFixed(2)}` };
}

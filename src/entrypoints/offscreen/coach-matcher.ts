// The offscreen document's side of the pattern worker (023 FR-058, FR-059, research R11). This file runs on the
// document's own thread, so it never runs a pattern: it posts lines to a worker, times each entry from the worker's own
// `started` messages, and when one entry has not given way within the limit it stops the worker, switches that entry
// off for the meeting and starts a new worker without it. The batch as a whole has no limit. Types only from match.ts.
import type { LineMatches, MatcherEvent, MatcherRequest, MatchLine, MatchPatterns } from '../../core/coach/match';

/** The most lines posted in one batch (contracts/coach-messages.md). */
export const MATCH_BATCH = 50;

/** The part of a `Worker` the matcher uses. */
export interface MatcherWorker {
  postMessage(request: MatcherRequest): void;
  terminate(): void;
  onmessage: ((event: { data: MatcherEvent }) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
}

export interface Matcher {
  /** Matches the lines that are new or changed since the last call and returns the totals over every line seen. */
  update(lines: readonly MatchLine[]): Promise<LineMatches>;
  /** The totals so far, with no work. */
  totals(): LineMatches;
  stop(): void;
}

export interface MatcherDeps {
  spawn: () => MatcherWorker;
  patterns: MatchPatterns;
  /** One entry may take this long, from its `started` message to the next message. */
  limitMs: number;
  timers: { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(handle: unknown): void };
}

interface Seen {
  text: string;
  slips: string[];
  asked: boolean;
}

export function createMatcher(deps: MatcherDeps): Matcher {
  let patterns = deps.patterns;
  const off: string[] = [];
  let consentOff = false;
  let worker: MatcherWorker | null = null;
  let batchNo = 0;
  const seen = new Map<string, Seen>();
  let queue: Promise<unknown> = Promise.resolve();

  const totals = (): LineMatches => {
    const slips: LineMatches['slips'] = [];
    const asked: string[] = [];
    for (const [lineId, s] of seen) {
      for (const entry of s.slips) slips.push({ entry, lineId });
      if (s.asked) asked.push(lineId);
    }
    return { slips, asked, off: [...off], consentOff };
  };

  const dropWorker = () => {
    worker?.terminate();
    worker = null;
  };

  /** Runs one batch to its end, restarting the worker without any entry that overruns. Resolves with the results. */
  function runBatch(lines: MatchLine[]): Promise<Extract<MatcherEvent, { type: 'done' }>> {
    return new Promise((resolve, reject) => {
      const attempt = () => {
        let mine = worker;
        if (!mine) {
          mine = deps.spawn();
          worker = mine;
          mine.postMessage({ type: 'init', patterns });
        }
        const batch = ++batchNo;
        let timer: unknown = null;
        const clear = () => {
          if (timer !== null) deps.timers.clearTimeout(timer);
          timer = null;
        };
        mine.onmessage = ({ data }) => {
          if (worker !== mine || data.batch !== batch) return;
          clear();
          if (data.type === 'done') return resolve(data);
          const entry = data.entry;
          timer = deps.timers.setTimeout(() => {
            if (worker !== mine) return;
            dropWorker();
            if (entry === null) {
              consentOff = true;
              patterns = { ...patterns, consent: [] };
            } else {
              off.push(entry);
              patterns = { ...patterns, neverSay: patterns.neverSay.filter((e) => e.id !== entry) };
            }
            attempt();
          }, deps.limitMs);
        };
        mine.onerror = (event) => {
          if (worker !== mine) return;
          clear();
          dropWorker();
          reject(new Error(event.message ?? 'matcher worker failed'));
        };
        mine.postMessage({ type: 'match', batch, lines });
      };
      attempt();
    });
  }

  async function update(lines: readonly MatchLine[]): Promise<LineMatches> {
    const fresh = lines.filter((line) => seen.get(line.id)?.text !== line.text);
    for (let i = 0; i < fresh.length; i += MATCH_BATCH) {
      const batch = fresh.slice(i, i + MATCH_BATCH);
      const done = await runBatch(batch);
      for (const line of batch)
        seen.set(line.id, {
          text: line.text,
          slips: done.slips.filter((s) => s.lineId === line.id).map((s) => s.entry),
          asked: done.asked.includes(line.id),
        });
    }
    return totals();
  }

  return {
    update: (lines) => {
      const run = queue.then(() => update(lines));
      queue = run.catch(() => undefined);
      return run;
    },
    totals,
    stop: dropWorker,
  };
}

// 023 T032 (SC-011): a catastrophic pattern on a long line, in a real worker thread, is stopped at the limit while the
// calling thread stays responsive, and the entries that are harmless still match.
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';
import type { MatcherEvent, MatcherRequest, MatchPatterns } from '@/core/coach/match';
import { createMatcher, type MatcherWorker } from '@/entrypoints/offscreen/coach-matcher';

const WORKER = fileURLToPath(new URL('../../support/coach-match-node-worker.ts', import.meta.url));
const LIMIT = 100;
const PATTERNS: MatchPatterns = {
  neverSay: [
    { id: 'refund', pattern: '\\brefund\\b' },
    { id: 'slow', pattern: '(\\w+\\s?)+$' },
    { id: 'trial', pattern: '\\btrial\\b' },
  ],
  consent: [],
};

function nodeWorker(log: { startedAt: Map<string, number>; terminatedAt: number[] }): MatcherWorker {
  const thread = new Worker(WORKER, { execArgv: ['--import', 'tsx'] });
  const adapter: MatcherWorker = {
    onmessage: null,
    onerror: null,
    postMessage: (request: MatcherRequest) => thread.postMessage(request),
    terminate: () => {
      log.terminatedAt.push(performance.now());
      void thread.terminate();
    },
  };
  thread.on('message', (data: MatcherEvent) => {
    if (data.type === 'started' && data.entry) log.startedAt.set(data.entry, performance.now());
    adapter.onmessage?.({ data });
  });
  thread.on('error', (e: Error) => adapter.onerror?.({ message: e.message }));
  return adapter;
}

describe('the matcher in a real worker thread', () => {
  it('stops the catastrophic pattern within twice the limit of starting it, with the calling thread responsive', async () => {
    const log = { startedAt: new Map<string, number>(), terminatedAt: [] as number[] };
    const matcher = createMatcher({
      spawn: () => nodeWorker(log),
      patterns: PATTERNS,
      limitMs: LIMIT,
      timers: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as never) },
    });
    // The pattern needs a line it cannot finish on: long, ending in a character that is neither a word nor a space.
    const hostile = { id: 'm1:mixed:1', text: `a refund ${'a'.repeat(2000)}!` };
    expect(hostile.text.length).toBeGreaterThanOrEqual(2000);

    // The calling thread keeps ticking while the worker is stuck.
    let last = performance.now();
    let worstGap = 0;
    const ticker = setInterval(() => {
      const now = performance.now();
      worstGap = Math.max(worstGap, now - last);
      last = now;
    }, 10);
    try {
      const result = await matcher.update([hostile, { id: 'm1:mixed:2', text: 'A trial.' }]);
      expect(result.off).toEqual(['slow']);
      expect(result.slips).toEqual([
        { entry: 'refund', lineId: 'm1:mixed:1' },
        { entry: 'trial', lineId: 'm1:mixed:2' },
      ]);
    } finally {
      clearInterval(ticker);
      matcher.stop();
    }
    const stoppedAfter = log.terminatedAt[0]! - log.startedAt.get('slow')!;
    expect(stoppedAfter).toBeLessThan(2 * LIMIT);
    expect(worstGap).toBeLessThan(LIMIT);
  }, 20_000);
});

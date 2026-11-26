// 023 T032 (FR-058, FR-059, SC-011, research R11): the matcher on the offscreen document's side of the worker. The
// worker is a fake that can fail to answer for one entry, as a badly backtracking pattern would.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileMatchers, matchLines, type MatcherRequest, type MatchPatterns } from '@/core/coach/match';
import { createMatcher, MATCH_BATCH, type MatcherWorker } from '@/entrypoints/offscreen/coach-matcher';

const SLOW = '(\\w+\\s?)+$';
const PATTERNS: MatchPatterns = {
  neverSay: [
    { id: 'refund', pattern: '\\brefund\\b' },
    { id: 'slow', pattern: SLOW },
    { id: 'trial', pattern: '\\btrial\\b' },
  ],
  consent: ['transcrib', '\\bai\\b'],
};
const LIMIT = 100;

class FakeWorker implements MatcherWorker {
  onmessage: MatcherWorker['onmessage'] = null;
  onerror: MatcherWorker['onerror'] = null;
  terminated = false;
  patterns: MatchPatterns = { neverSay: [], consent: [] };
  requests: MatcherRequest[] = [];
  /** Entry ids (null: consent) the worker never gets past. */
  hangOn = new Set<string | null>();
  /** Milliseconds between one entry's start and the next. */
  stepMs = 0;
  postMessage(request: MatcherRequest) {
    this.requests.push(request);
    if (request.type === 'init') this.patterns = request.patterns;
    else void this.run(request);
  }
  terminate() {
    this.terminated = true;
  }
  private async run(request: Extract<MatcherRequest, { type: 'match' }>) {
    const entries: (string | null)[] = [...this.patterns.neverSay.map((e) => e.id)];
    if (this.patterns.consent.length > 0) entries.push(null);
    for (const entry of entries) {
      if (this.terminated) return;
      this.onmessage?.({ data: { type: 'started', batch: request.batch, entry } });
      if (this.hangOn.has(entry)) return;
      if (this.stepMs > 0) await new Promise((r) => setTimeout(r, this.stepMs));
    }
    if (this.terminated) return;
    const { slips, asked } = matchLines(compileMatchers(this.patterns), request.lines);
    this.onmessage?.({ data: { type: 'done', batch: request.batch, slips, asked } });
  }
}

function setup(patterns = PATTERNS, configure: (w: FakeWorker, n: number) => void = () => undefined) {
  const workers: FakeWorker[] = [];
  const matcher = createMatcher({
    spawn: () => {
      const w = new FakeWorker();
      configure(w, workers.length);
      workers.push(w);
      return w;
    },
    patterns,
    limitMs: LIMIT,
    timers: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as never) },
  });
  return { matcher, workers };
}

const line = (n: number, text: string) => ({ id: `m1:mixed:${n}`, text });
const matchRequests = (w: FakeWorker) => w.requests.filter((r) => r.type === 'match');

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('createMatcher', () => {
  it('starts a worker with the pattern sources, posts the lines and gives the totals', async () => {
    const { matcher, workers } = setup();
    const result = await matcher.update([line(1, 'We offer a refund.'), line(2, 'Nothing here.')]);
    expect(workers).toHaveLength(1);
    expect(workers[0]!.requests[0]).toEqual({ type: 'init', patterns: PATTERNS });
    expect(result.slips).toEqual([{ entry: 'refund', lineId: 'm1:mixed:1' }]);
    expect(result.off).toEqual([]);
    expect(matcher.totals()).toEqual(result);
  });

  it('posts a line again only when it is new or its text changed, and keeps results per line id and text', async () => {
    const { matcher, workers } = setup({ ...PATTERNS, neverSay: [PATTERNS.neverSay[0]!] });
    await matcher.update([line(1, 'A refund.'), line(2, 'Nothing.')]);
    await matcher.update([line(1, 'A refund.'), line(2, 'Nothing.')]);
    expect(matchRequests(workers[0]!)).toHaveLength(1);
    const changed = await matcher.update([line(1, 'No longer.'), line(2, 'Nothing.'), line(3, 'Refund again.')]);
    expect(matchRequests(workers[0]!)).toHaveLength(2);
    expect(changed.slips).toEqual([{ entry: 'refund', lineId: 'm1:mixed:3' }]);
  });

  it('sends at most 50 lines in a batch', async () => {
    const { matcher, workers } = setup({ ...PATTERNS, neverSay: [PATTERNS.neverSay[0]!] });
    await matcher.update(Array.from({ length: 120 }, (_, i) => line(i, 'Hello.')));
    const sizes = matchRequests(workers[0]!).map((r) => (r.type === 'match' ? r.lines.length : 0));
    expect(MATCH_BATCH).toBe(50);
    expect(sizes).toEqual([50, 50, 20]);
  });

  it('stops a worker that has not given way within the limit, switches that entry off, starts a new worker without it and sends the batch again', async () => {
    const { matcher, workers } = setup(PATTERNS, (w, n) => {
      if (n === 0) w.hangOn.add('slow');
    });
    const pending = matcher.update([line(1, 'A refund and a trial.'), line(2, 'Fine.')]);
    await vi.advanceTimersByTimeAsync(LIMIT - 1);
    expect(workers[0]!.terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const result = await pending;
    expect(workers[0]!.terminated).toBe(true);
    expect(workers).toHaveLength(2);
    expect(workers[1]!.requests[0]).toEqual({
      type: 'init',
      patterns: { ...PATTERNS, neverSay: [PATTERNS.neverSay[0]!, PATTERNS.neverSay[2]!] },
    });
    expect(matchRequests(workers[1]!)).toHaveLength(1);
    expect(result.off).toEqual(['slow']);
    expect(result.consentOff).toBe(false);
    expect(result.slips).toEqual([
      { entry: 'refund', lineId: 'm1:mixed:1' },
      { entry: 'trial', lineId: 'm1:mixed:1' },
    ]);
  });

  it('later batches go to the new worker, and the entry stays off', async () => {
    const { matcher, workers } = setup(PATTERNS, (w, n) => {
      if (n === 0) w.hangOn.add('slow');
    });
    const first = matcher.update([line(1, 'Words.')]);
    await vi.advanceTimersByTimeAsync(LIMIT);
    await first;
    const second = await matcher.update([line(2, 'A refund.')]);
    expect(workers).toHaveLength(2);
    expect(second.off).toEqual(['slow']);
    expect(second.slips).toEqual([{ entry: 'refund', lineId: 'm1:mixed:2' }]);
  });

  it('a slow consent pattern sets consentOff and the question is no longer matched', async () => {
    const { matcher, workers } = setup(PATTERNS, (w, n) => {
      if (n === 0) w.hangOn.add(null);
    });
    const pending = matcher.update([line(1, 'We transcribe and AI reads it.')]);
    await vi.advanceTimersByTimeAsync(LIMIT);
    const result = await pending;
    expect(result.consentOff).toBe(true);
    expect(result.asked).toEqual([]);
    expect(result.off).toEqual([]);
    expect(workers[1]!.requests[0]).toEqual({ type: 'init', patterns: { ...PATTERNS, consent: [] } });
  });

  it('two slow entries in turn are both switched off, the harmless ones keep working', async () => {
    const { matcher } = setup(PATTERNS, (w, n) => {
      if (n === 0) w.hangOn.add('slow');
      if (n === 1) w.hangOn.add('trial');
    });
    const pending = matcher.update([line(1, 'A refund, a trial.')]);
    await vi.advanceTimersByTimeAsync(LIMIT);
    await vi.advanceTimersByTimeAsync(LIMIT);
    const result = await pending;
    expect(result.off).toEqual(['slow', 'trial']);
    expect(result.slips).toEqual([{ entry: 'refund', lineId: 'm1:mixed:1' }]);
  });

  it('a batch of 50 lines and 100 quick entries that takes longer than the limit in all switches nothing off', async () => {
    const many: MatchPatterns = {
      neverSay: Array.from({ length: 100 }, (_, i) => ({ id: `e${i}`, pattern: `\\bword${i}\\b` })),
      consent: ['transcrib'],
    };
    const { matcher, workers } = setup(many, (w) => {
      w.stepMs = 60; // each entry quick, the batch 6 seconds in all
    });
    const pending = matcher.update(Array.from({ length: 50 }, (_, i) => line(i, `word7 line ${i}`)));
    await vi.advanceTimersByTimeAsync(60 * 101 + 10);
    const result = await pending;
    expect(workers).toHaveLength(1);
    expect(workers[0]!.terminated).toBe(false);
    expect(result.off).toEqual([]);
    expect(result.slips).toHaveLength(50);
  });

  it('stop() ends the worker, and a worker error fails the update without a timer left behind', async () => {
    const { matcher, workers } = setup();
    await matcher.update([line(1, 'x')]);
    expect(workers).toHaveLength(1);
    matcher.stop();
    expect(workers[0]!.terminated).toBe(true);

    const second = setup(PATTERNS, (w) => {
      w.hangOn.add('refund');
    });
    const failing = second.matcher.update([line(1, 'x')]);
    await vi.advanceTimersByTimeAsync(0);
    const assertion = expect(failing).rejects.toThrow('worker error');
    second.workers[0]!.onerror?.({ message: 'worker error' });
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });
});

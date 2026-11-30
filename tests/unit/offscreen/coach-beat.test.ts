// 023 T018 (FR-016, research R1): the clock and the relay in the offscreen document. Every 15 seconds the settled lines of the
// user go to the pattern worker and the totals go to the service worker; the view that comes back is relayed to the panels. A
// failing send or a failing matcher never throws into the host, and the beat never waits on the meeting's capture.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coachView, type CoachView } from '@/core/coach/view';
import type { LineMatches } from '@/core/coach/match';
import type { LiveEvent } from '@/core/messaging/protocol';
import { createCoachBeat, type CoachBeatDeps } from '@/entrypoints/offscreen/coach-beat';
import { storedCoachRecord } from '../../support/stored-meetings';

const NONE: LineMatches = { slips: [], asked: [], off: [], consentOff: false };
const TIMING = { beatMs: 15_000, settleMs: 10_000, matchLimitMs: 100 };

const view = (status: CoachView['status'] = 'on'): CoachView => ({
  ...coachView(storedCoachRecord('m1'), {
    nowMs: 20_000,
    meeting: { userName: 'Alex', speakerRenames: {} },
    segments: [],
    namesWorking: true,
  }),
  status,
});

function setup(over: Partial<CoachBeatDeps> = {}) {
  const sent: unknown[] = [];
  const posted: LiveEvent[] = [];
  const updates: { id: string; text: string }[][] = [];
  const state = {
    lines: [{ id: 'm1:mixed:1', text: 'Hello there.' }],
    final: [
      { id: 'm1:mixed:1', text: 'Hello there.' },
      { id: 'm1:mixed:9', text: 'Goodbye.' },
    ],
    names: true,
  };
  let totals: LineMatches = NONE;
  const deps: CoachBeatDeps = {
    meetingId: 'm1',
    send: (m) => {
      sent.push(m);
      return Promise.resolve({ view: view(), stop: false });
    },
    broadcast: (e) => void posted.push(e),
    matcher: {
      update: (lines) => {
        updates.push([...lines]);
        totals = { ...NONE, slips: [{ entry: 'refund-window', lineId: lines[0]?.id ?? 'x' }] };
        return Promise.resolve(totals);
      },
      totals: () => totals,
      stop: vi.fn(),
    },
    lines: (final) => (final ? state.final : state.lines),
    namesWorking: () => state.names,
    timing: TIMING,
    ...over,
  };
  return { beat: createCoachBeat(deps), sent, posted, updates, state, deps };
}
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('the clock', () => {
  it('sends coach/beat every 15 seconds with the totals the matcher has, and not before', async () => {
    const { beat, sent, updates } = setup();
    beat.start();
    await tick(14_999);
    expect(sent).toEqual([]);
    await tick(1);
    expect(sent).toEqual([
      {
        type: 'coach/beat',
        meetingId: 'm1',
        matches: { ...NONE, slips: [{ entry: 'refund-window', lineId: 'm1:mixed:1' }] },
      },
    ]);
    expect(updates).toEqual([[{ id: 'm1:mixed:1', text: 'Hello there.' }]]);
    await tick(15_000);
    expect(sent).toHaveLength(2);
    beat.stop();
  });

  it('takes its beat from offscreen/begin, never from storage', async () => {
    const { beat, sent } = setup({ timing: { beatMs: 1_000, settleMs: 500, matchLimitMs: 50 } });
    beat.start();
    await tick(3_000);
    expect(sent).toHaveLength(3);
    beat.stop();
  });

  it('sends none while one is unanswered, for up to 40 seconds', async () => {
    const answers: ((v: unknown) => void)[] = [];
    const sent2: unknown[] = [];
    const { beat } = setup({
      send: (m) => {
        sent2.push(m);
        return new Promise((r) => answers.push(r));
      },
    });
    beat.start();
    await tick(15_000);
    expect(sent2).toHaveLength(1);
    await tick(15_000);
    await tick(10_000);
    expect(sent2).toHaveLength(1); // 25 s after the first: still waiting
    await tick(20_000);
    expect(sent2).toHaveLength(2); // the beat at 60 s finds the first 45 s old: the next one goes
    beat.stop();
  });

  it('a late answer to a beat that was given up on is not relayed over a newer one', async () => {
    const answers: ((v: unknown) => void)[] = [];
    const { beat, posted } = setup({ send: () => new Promise((r) => answers.push(r)) });
    beat.start();
    await tick(15_000);
    await tick(45_000);
    expect(answers).toHaveLength(2);
    answers[1]!({ view: view('paused'), stop: false });
    await tick(0);
    answers[0]!({ view: view('on'), stop: false });
    await tick(0);
    expect(posted.map((e) => (e.type === 'live/coach' ? e.view.status : e.type))).toEqual(['paused']);
    beat.stop();
  });

  it('a reply with stop ends the beat for that meeting', async () => {
    const sent: unknown[] = [];
    const { beat } = setup({
      send: (m) => {
        sent.push(m);
        return Promise.resolve({ view: view('ended'), stop: true });
      },
    });
    beat.start();
    await tick(15_000);
    await tick(60_000);
    expect(sent).toHaveLength(1);
  });

  it('stop() ends it, and a beat still pending when it ends relays nothing', async () => {
    const answers: ((v: unknown) => void)[] = [];
    const { beat, posted } = setup({ send: () => new Promise((r) => answers.push(r)) });
    beat.start();
    await tick(15_000);
    beat.stop();
    answers[0]!({ view: view(), stop: false });
    await tick(60_000);
    expect(posted).toEqual([]);
    expect(answers).toHaveLength(1);
  });
});

describe('the relay', () => {
  it('relays each view as live/coach, with whether speaker names are working taken from here', async () => {
    const { beat, posted, state } = setup();
    beat.start();
    state.names = false;
    await tick(15_000);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({
      type: 'live/coach',
      meetingId: 'm1',
      view: { status: 'on', namesWorking: false },
    });
    state.names = true;
    await tick(15_000);
    expect(posted.at(-1)).toMatchObject({ view: { namesWorking: true } });
    expect(beat.latestView()?.namesWorking).toBe(true);
    beat.stop();
  });

  it('relays a command’s reply the same way, and keeps it as the latest view', () => {
    const { beat, posted } = setup();
    beat.relay(view('off'));
    expect(posted.map((e) => (e.type === 'live/coach' ? [e.meetingId, e.view.status] : e.type))).toEqual([
      ['m1', 'off'],
    ]);
    expect(beat.latestView()?.status).toBe('off');
    beat.relay(null);
    expect(posted).toHaveLength(1);
  });

  it('ignores a reply that is not a view and a view for another meeting', async () => {
    const replies = [
      { view: { status: 'on' }, stop: false },
      'nonsense',
      { view: { ...view(), meetingId: 'other' }, stop: false },
    ];
    const { beat, posted } = setup({ send: () => Promise.resolve(replies.shift()) });
    beat.start();
    for (let i = 0; i < 3; i += 1) await tick(15_000);
    expect(posted).toEqual([]);
    expect(beat.latestView()).toBeNull();
    beat.stop();
  });
});

describe('failures never reach the host', () => {
  it('a send that rejects is dropped and the next beat goes on', async () => {
    let calls = 0;
    const { beat } = setup({
      send: () => {
        calls += 1;
        return calls === 1
          ? Promise.reject(new Error('worker asleep'))
          : Promise.resolve({ view: view(), stop: false });
      },
    });
    beat.start();
    await tick(15_000);
    await tick(15_000);
    expect(calls).toBe(2);
    beat.stop();
  });

  it('a send that throws at once is dropped too', async () => {
    const { beat } = setup({
      send: () => {
        throw new Error('port closed');
      },
    });
    beat.start();
    await tick(30_000);
    expect(beat.latestView()).toBeNull();
    beat.stop();
  });

  it('a matcher that fails does not stop the beat: the totals it has are sent', async () => {
    const { beat, sent } = setup({
      matcher: {
        update: () => Promise.reject(new Error('worker would not start')),
        totals: () => NONE,
        stop: vi.fn(),
      },
    });
    beat.start();
    await tick(15_000);
    expect(sent).toEqual([{ type: 'coach/beat', meetingId: 'm1', matches: NONE }]);
    beat.stop();
  });

  it('a lines reader that throws is dropped', async () => {
    const { beat, sent } = setup({
      lines: () => {
        throw new Error('no meeting');
      },
    });
    beat.start();
    await tick(15_000);
    expect(sent.length).toBeLessThanOrEqual(1);
    beat.stop();
  });
});

describe('the end of the meeting', () => {
  it('finish matches every line of the finished meeting, returns the totals, stops the clock and the worker', async () => {
    const { beat, sent, updates, deps } = setup();
    beat.start();
    const matches = await beat.finish();
    expect(updates.at(-1)).toEqual([
      { id: 'm1:mixed:1', text: 'Hello there.' },
      { id: 'm1:mixed:9', text: 'Goodbye.' },
    ]);
    expect(matches.slips[0]?.entry).toBe('refund-window');
    expect(deps.matcher.stop).toHaveBeenCalled();
    await tick(60_000);
    expect(sent).toEqual([]);
  });

  it('finish still returns what the matcher has when it fails, and stops everything', async () => {
    const stop = vi.fn();
    const { beat } = setup({
      matcher: { update: () => Promise.reject(new Error('gone')), totals: () => ({ ...NONE, off: ['slow'] }), stop },
    });
    beat.start();
    expect(await beat.finish()).toEqual({ ...NONE, off: ['slow'] });
    expect(stop).toHaveBeenCalled();
  });

  it('finish is safe to call twice', async () => {
    const { beat } = setup();
    beat.start();
    const first = await beat.finish();
    expect(await beat.finish()).toEqual(first);
  });
});

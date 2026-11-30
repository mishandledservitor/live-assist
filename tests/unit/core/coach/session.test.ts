// 023 T008 (FR-016, FR-020, FR-025 to FR-027, FR-035, FR-046 to FR-048, FR-060 to FR-062, research R2, R7, R8, R15): the
// beat's step on hand-built lines. Every name and sentence is invented.
import { describe, expect, it } from 'vitest';
import { parseChecklist, type Checklist } from '@/core/coach/checklist';
import { coachLines } from '@/core/coach/lines';
import {
  mayRequest,
  newRecord,
  READABLE_LIMIT,
  RETRY_SPACING_MS,
  runWaitsForUser,
  type CoachRecord,
} from '@/core/coach/record';
import { closeRecord, completeBeat, prepareBeat, type BeatInput, type BeatOutcome } from '@/core/coach/session';
import type { TranscriptSegment } from '@/core/transcript/model';
import { callSignals } from '@/core/coach/signals';
import { HOST, MEETING, RAW_CHECKLIST, RAW_CHECKLIST_V2, matchesOf, seg } from './support';

const RAW = { ...structuredClone(RAW_CHECKLIST_V2), neverSay: structuredClone(RAW_CHECKLIST.neverSay) };
RAW.items = structuredClone(RAW.items).map((i) => (i.id === 'notice' ? { ...i, mustHit: true } : i)) as never;
const parsed = (raw: unknown = RAW): Checklist => {
  const result = parseChecklist(raw);
  if (!result.ok) throw new Error(result.errors.join('; '));
  return result.checklist;
};
const checklist = parsed();

const ASK = 'I transcribe my calls and AI reads the transcript. Is that okay with you?';
const CALL: TranscriptSegment[] = [
  seg(1, 'host', ASK, 0, 5000),
  seg(2, 'lead', 'Yes, that is fine.', 6000, 7000),
  seg(3, 'host', 'You get a refund within 14 days.', 8000, 12_000),
  seg(4, 'lead', 'I am worried about the monthly price.', 13_000, 15_000),
  seg(5, 'host', 'The price is twelve dollars a month.', 16_000, 19_000),
];
const NOW = 40_000;
/** The question asked again, and a plain no from the other party: consent holds. */
const HELD_CALL: TranscriptSegment[] = [
  ...CALL,
  seg(6, 'host', ASK, 20_000, 24_000),
  seg(7, 'lead', 'No, I would rather you did not.', 25_000, 27_000),
];

const record = (over: Partial<CoachRecord> = {}): CoachRecord => ({
  ...newRecord({
    meetingId: 'm1',
    checklist,
    provider: 'openai',
    model: 'gpt-6.1-sol',
    confirmedAt: 1_700_000_000_000,
  }),
  ...over,
});

function input(over: Partial<BeatInput> = {}): BeatInput {
  const segments = over.segments ?? CALL;
  const lines = coachLines(MEETING, segments, 1e9);
  return {
    meeting: MEETING,
    segments,
    notes: null,
    matches: matchesOf(checklist, lines),
    nowMs: NOW,
    final: false,
    settingOn: true,
    keyPresent: true,
    token: 't1',
    ...over,
  };
}

const answer = (json: object): BeatOutcome => ({ kind: 'answer', text: JSON.stringify(json), usage: usage(100, 20) });
const usage = (inputTokens: number, outputTokens: number) => ({
  inputTokens,
  outputTokens,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
});
const READABLE = answer({ done: [{ item: 'kite-size', line: 'L2' }], slips: [], risks: [], suggestion: null });

/** The request of a beat that is expected to make one, and the record carrying its `inFlight`. */
function begin(rec: CoachRecord, over: Partial<BeatInput> = {}) {
  const prepared = prepareBeat(rec, input(over));
  if (!prepared.request) throw new Error(`no request: ${String(prepared.refusal)}`);
  return { record: prepared.record, request: prepared.request };
}
const refusalOf = (rec: CoachRecord, over: Partial<BeatInput> = {}) => prepareBeat(rec, input(over)).refusal;

describe('prepareBeat: when a request is made', () => {
  it('makes one for a confirmed meeting with new lines, and records the token', () => {
    const { record: next, request } = begin(record());
    expect(request.built.request.turns).toHaveLength(1);
    expect(next.inFlight).toEqual({ token: 't1', since: NOW });
    expect(request.token).toBe('t1');
  });

  // 023 decision 134: nothing is confirmed at Start; the notice point is ticked when the host is heard saying it.
  it('ticks the notice point on the host line that says it, and asks the model nothing about it', () => {
    const { record: next, request } = begin(record());
    expect(next.ticks.ticks.notice).toMatchObject({ lineId: 'm1:mixed:1', answerLineId: null, by: 'consent' });
    const first = request.built.request.turns[0]!;
    if (first.role !== 'user') throw new Error('user turn');
    expect(first.context).not.toContain('- notice');
  });

  it('sends its first request after Start with no confirmation and no spoken consent, and leaves the notice point open', () => {
    const quiet = [seg(1, 'host', 'Hello, thanks for joining.', 0, 3000), seg(2, 'lead', 'Hi there.', 4000, 5000)];
    const { record: next, request } = begin(record(), { segments: quiet });
    expect(request.built.request.turns).toHaveLength(1);
    expect(next.ticks.ticks.notice).toBeUndefined();
    expect(next.consent.state).toBe('yes');
  });

  it('does not tick the notice point before the host says it, and ticks it at the beat that finds the line', () => {
    const early = [seg(1, 'host', 'Hello, thanks for joining.', 0, 3000)];
    const first = prepareBeat(record(), input({ segments: early, nowMs: 10_000 }));
    expect(first.record.ticks.ticks.notice).toBeUndefined();
    const later = prepareBeat(
      first.record,
      input({ segments: [...early, seg(2, 'host', ASK, 4000, 8000)], nowMs: 20_000 }),
    );
    expect(later.record.ticks.ticks.notice).toMatchObject({ lineId: 'm1:mixed:2', by: 'consent', atMs: 20_000 });
  });

  it('makes no request without the confirmation', () => {
    expect(refusalOf(record({ confirmedAt: 0 }))).toBe('unconfirmed');
  });

  it.each([
    ['the switch off', { switch: 'off' as const }, {}, 'switch-off'],
    ['Coach’s setting off', {}, { settingOn: false }, 'setting-off'],
    ['no key', {}, { keyPresent: false }, 'no-key'],
    ['consent held', {}, { segments: HELD_CALL }, 'held'],
    [
      'consent declined',
      { consent: { state: 'declined' as const, sinceMs: 1, hostLine: 'a', answerLine: 'b' } },
      {},
      'declined',
    ],
    ['a request in flight', { inFlight: { token: 'old', since: NOW - 1000 } }, {}, 'in-flight'],
    ['the record closing', { phase: 'closing' as const }, {}, 'closed'],
    ['the record ended', { phase: 'ended' as const }, {}, 'closed'],
  ])('makes no request with %s', (_name, recordOver, inputOver, why) => {
    expect(refusalOf(record(recordOver), inputOver)).toBe(why);
  });

  it('makes no request at the limit, and the local checks go on', () => {
    const rec = record({ counts: { ...record().counts, readable: READABLE_LIMIT } });
    const prepared = prepareBeat(rec, input());
    expect(prepared.refusal).toBe('limit');
    expect(prepared.record.patternSlips).toHaveLength(1);
    expect(prepared.record.ticks.ticks.notice?.by).toBe('consent');
    expect(READABLE_LIMIT).toBe(360);
  });

  it('makes no request before run.nextTryAtMs, and the first beat after it makes it by itself', () => {
    const run = { ...record().run, notReadable: 1, lastKind: 'unavailable' as const, nextTryAtMs: NOW + 5000 };
    expect(refusalOf(record({ run }))).toBe('retry-spacing');
    expect(refusalOf(record({ run }), { nowMs: NOW + 4999 })).toBe('retry-spacing');
    expect(refusalOf(record({ run }), { nowMs: NOW + 5000 })).toBeNull();
  });

  it('makes no request while the run waits for the user', () => {
    const base = record().run;
    for (const run of [
      { ...base, notReadable: 10, lastKind: 'network' as const },
      { ...base, notReadable: 5, unreadable: 5, lastKind: 'unreadable' as const },
      { ...base, notReadable: 1, lastKind: 'invalid-key' as const },
      { ...base, notReadable: 1, lastKind: 'billing' as const },
      { ...base, notReadable: 1, lastKind: 'model-unavailable' as const },
    ])
      expect(refusalOf(record({ run }), { nowMs: NOW + 1e6 })).toBe('waiting-for-you');
  });

  it('makes no request with nothing new, and one for an item to judge again', () => {
    const first = begin(record());
    const done = completeBeat(first.record, first.request, READABLE, NOW + 3000);
    expect(prepareBeat(done, input({ nowMs: NOW + 15_000, token: 't2' })).refusal).toBe('nothing-new');
    const more = [...CALL, seg(6, 'host', 'One more thing.', 30_000, 31_000)];
    expect(prepareBeat(done, input({ segments: more, nowMs: 50_000, token: 't2' })).request).not.toBeNull();
  });

  it('leaves out a line that has not settled yet', () => {
    const late = [...CALL, seg(6, 'host', 'Right now.', 35_000, 38_000)];
    const { request } = begin(record(), { segments: late });
    expect(Object.keys(request.built.turn.sentLines)).not.toContain('m1:mixed:6');
  });
});

describe('prepareBeat: what it changes', () => {
  it('finds a pattern slip on the user’s line from the matches, once, at the time first seen', () => {
    const first = prepareBeat(record(), input()).record;
    expect(first.patternSlips).toEqual([{ entry: 'refund-window', lineId: 'm1:mixed:3', atMs: NOW }]);
    const again = prepareBeat(first, input({ nowMs: NOW + 15_000, token: 't2' })).record;
    expect(again.patternSlips).toEqual(first.patternSlips);
  });

  it('drops a pattern slip whose line was corrected so it no longer matches', () => {
    const first = prepareBeat(record(), input()).record;
    const fixed = CALL.map((s) => (s.id === 'm1:mixed:3' ? { ...s, text: 'You get a refund within 30 days.' } : s));
    expect(prepareBeat(first, input({ segments: fixed, nowMs: NOW + 15_000 })).record.patternSlips).toEqual([]);
  });

  it('records the due minute the first beat that sees an item overdue, and keeps it', () => {
    const own = parsed({
      version: 2,
      name: 'Due',
      items: [
        { id: 'a', label: 'A', who: 'host', description: 'a', mustHit: true },
        { id: 'b', label: 'B', who: 'host', description: 'b', mustHit: true, dueBy: 10 },
        { id: 'c', label: 'C', who: 'other', description: 'c', mustHit: true, dueBy: 'end' },
      ],
    });
    const rec = record({ checklist: own });
    const calls = [seg(1, 'lead', 'Hello.', 0, 1000), seg(2, 'host', 'Hi.', 2000, 3000)];
    const one = prepareBeat(rec, input({ segments: calls, nowMs: 119_999, matches: matchesOf(own, []) })).record;
    expect(one.overdue).toEqual({});
    const two = prepareBeat(one, input({ segments: calls, nowMs: 121_000, matches: matchesOf(own, []) })).record;
    expect(two.overdue).toEqual({ a: 2 });
    const ten = prepareBeat(two, input({ segments: calls, nowMs: 700_000, matches: matchesOf(own, []) })).record;
    expect(ten.overdue).toEqual({ a: 2, b: 10 });
    const later = prepareBeat(ten, input({ segments: calls, nowMs: 9_000_000, matches: matchesOf(own, []) })).record;
    expect(later.overdue).toEqual({ a: 2, b: 10 });
  });

  it('withdraws a tick whose line changed and queues the item, counting it', () => {
    const first = begin(record());
    const done = completeBeat(first.record, first.request, READABLE, NOW + 3000);
    expect(done.ticks.ticks['kite-size']).toBeDefined();
    const edited = CALL.map((s) => (s.id === 'm1:mixed:2' ? { ...s, text: 'Hm, not sure.' } : s));
    const next = prepareBeat(done, input({ segments: edited, nowMs: NOW + 15_000, token: 't2' }));
    expect(next.record.ticks.ticks['kite-size']).toBeUndefined();
    expect(next.record.ticks.rejudge).toEqual(['kite-size']);
    expect(next.record.counts.withdrawn).toBe(1);
    expect(next.request).not.toBeNull();
  });

  it('adds the notes to the first request', () => {
    const { request } = begin(record(), { notes: { version: 1, text: 'Flies a delta kite.' } });
    const turn = request.built.request.turns[0]!;
    if (turn.role !== 'user') throw new Error('user turn');
    expect(turn.notes).toContain('Flies a delta kite.');
  });
});

describe('consent in the beat', () => {
  const ASKED_AGAIN = HELD_CALL;

  it('stays yes when the question is asked again and answered yes', () => {
    const segments = [...CALL, seg(6, 'host', ASK, 20_000, 24_000), seg(7, 'lead', 'Sure.', 25_000, 26_000)];
    expect(prepareBeat(record(), input({ segments, nowMs: 60_000 })).record.consent.state).toBe('yes');
  });

  it('holds on a plain no after the question asked again, with both lines and the time, and sends nothing', () => {
    const prepared = prepareBeat(record(), input({ segments: ASKED_AGAIN, nowMs: 60_000 }));
    expect(prepared.record.consent).toEqual({
      state: 'hold',
      sinceMs: 25_000,
      hostLine: 'm1:mixed:6',
      answerLine: 'm1:mixed:7',
    });
    expect(prepared.refusal).toBe('held');
    // The host did say it: the heard no holds Coach but does not take the point away.
    expect(prepared.record.ticks.ticks.notice?.by).toBe('consent');
  });

  it('goes back to yes when the user agreed, and the same pair is not held again', () => {
    const held = prepareBeat(record(), input({ segments: ASKED_AGAIN, nowMs: 60_000 })).record;
    const ruled = {
      ...held,
      hostRuling: { answer: 'agreed' as const, hostLine: 'm1:mixed:6', answerLine: 'm1:mixed:7' },
    };
    const next = prepareBeat(ruled, input({ segments: ASKED_AGAIN, nowMs: 75_000, token: 't2' }));
    expect(next.record.consent.state).toBe('yes');
    expect(next.request).not.toBeNull();
  });

  it('is declined for good when the user declined, even if the lines change after', () => {
    const held = prepareBeat(record(), input({ segments: ASKED_AGAIN, nowMs: 60_000 })).record;
    const ruled = {
      ...held,
      hostRuling: { answer: 'declined' as const, hostLine: 'm1:mixed:6', answerLine: 'm1:mixed:7' },
    };
    const declined = prepareBeat(ruled, input({ segments: ASKED_AGAIN, nowMs: 75_000 }));
    expect(declined.record.consent.state).toBe('declined');
    expect(declined.refusal).toBe('declined');
    expect(declined.consentState).toMatchObject({
      status: 'declined',
      hostLine: 'm1:mixed:6',
      answerLine: 'm1:mixed:7',
    });
    const relabelled = ASKED_AGAIN.map((s) => (s.seq === 7 ? { ...s, labelOverride: HOST } : s));
    expect(prepareBeat(declined.record, input({ segments: relabelled, nowMs: 90_000 })).record.consent.state).toBe(
      'declined',
    );
  });

  it('lifts a hold when the answer line is relabelled as the user’s', () => {
    const held = prepareBeat(record(), input({ segments: ASKED_AGAIN, nowMs: 60_000 })).record;
    const relabelled = ASKED_AGAIN.map((s) => (s.seq === 7 ? { ...s, labelOverride: HOST } : s));
    expect(prepareBeat(held, input({ segments: relabelled, nowMs: 75_000 })).record.consent.state).toBe('yes');
  });

  it('does not listen for the question once its patterns were switched off, and says so', () => {
    const matches = { ...matchesOf(checklist, coachLines(MEETING, ASKED_AGAIN, 1e9)), consentOff: true };
    const prepared = prepareBeat(
      record(),
      input({ segments: ASKED_AGAIN, nowMs: 60_000, matches: { ...matches, asked: [] } }),
    );
    expect(prepared.record.consentOff).toBe(true);
    expect(prepared.record.consent.state).toBe('yes');
    const kept = prepareBeat(prepared.record, input({ segments: ASKED_AGAIN, nowMs: 75_000 }));
    expect(kept.record.consent.state).toBe('yes');
    expect(kept.record.consentOff).toBe(true);
  });

  it('keeps a hold when the consent pattern is switched off while consent is held (FR-014): only a ruling lifts it', () => {
    const held = prepareBeat(record(), input({ segments: ASKED_AGAIN, nowMs: 60_000 }));
    expect(held.record.consent.state).toBe('hold');
    const overran = {
      ...matchesOf(checklist, coachLines(MEETING, ASKED_AGAIN, 1e9)),
      consentOff: true,
      asked: [] as string[],
    };
    const later = prepareBeat(held.record, input({ segments: ASKED_AGAIN, nowMs: 75_000, matches: overran }));
    expect(later.record.consentOff).toBe(true);
    expect(later.record.consent).toMatchObject({ state: 'hold', hostLine: 'm1:mixed:6', answerLine: 'm1:mixed:7' });
    expect(later.refusal).toBe('held');
    expect(later.request).toBeNull();
    // And it stays held on every later beat.
    const again = prepareBeat(later.record, input({ segments: ASKED_AGAIN, nowMs: 90_000, matches: overran }));
    expect(again.record.consent.state).toBe('hold');
    expect(again.request).toBeNull();
  });

  it('with the consent pattern switched off, the user’s ruling still lifts the hold or declines it', () => {
    const held = prepareBeat(record(), input({ segments: ASKED_AGAIN, nowMs: 60_000 })).record;
    const overran = {
      ...matchesOf(checklist, coachLines(MEETING, ASKED_AGAIN, 1e9)),
      consentOff: true,
      asked: [] as string[],
    };
    const pair = { hostLine: 'm1:mixed:6', answerLine: 'm1:mixed:7' };
    const agreed = prepareBeat(
      { ...held, hostRuling: { answer: 'agreed' as const, ...pair } },
      input({ segments: ASKED_AGAIN, nowMs: 75_000, matches: overran }),
    );
    expect(agreed.record.consent.state).toBe('yes');
    const declined = prepareBeat(
      { ...held, hostRuling: { answer: 'declined' as const, ...pair } },
      input({ segments: ASKED_AGAIN, nowMs: 75_000, matches: overran }),
    );
    expect(declined.record.consent.state).toBe('declined');
  });

  it('keeps the entries that were switched off, from the matches', () => {
    const matches = { ...matchesOf(checklist, []), off: ['trial'] };
    const next = prepareBeat(record(), input({ matches })).record;
    expect(next.patternsOff).toEqual([{ id: 'trial', sinceMs: NOW }]);
    const later = prepareBeat(
      next,
      input({ matches: { ...matches, off: ['trial', 'refund-window'] }, nowMs: NOW + 15_000 }),
    );
    expect(later.record.patternsOff).toEqual([
      { id: 'trial', sinceMs: NOW },
      { id: 'refund-window', sinceMs: NOW + 15_000 },
    ]);
  });
});

describe('completeBeat: the four outcomes', () => {
  it('readable: clears the run, counts towards the limit, keeps the turn, applies the answer and adds the usage', () => {
    const run = { ...record().run, notReadable: 3, unreadable: 1, lastKind: 'network' as const, nextTryAtMs: 1 };
    const first = begin(record({ run }), { nowMs: NOW + 1e6, segments: CALL });
    const out = completeBeat(
      first.record,
      first.request,
      answer({
        done: [
          { item: 'kite-size', line: 'L2' },
          { item: 'price', line: 'L5' },
          { item: 'ghost', line: 'L5' },
        ],
        slips: [{ entry: 'member-name', line: 'L3' }],
        risks: [{ text: 'Worried about the price', line: 'L4' }],
        suggestion: null,
      }),
      NOW + 1e6 + 3000,
    );
    expect(out.counts).toMatchObject({ readable: 1, ignored: 1, unreadable: 0, failures: 0 });
    expect(out.run).toEqual({
      notReadable: 0,
      unreadable: 0,
      lastKind: null,
      nextTryAtMs: null,
      lastOutcomeAt: NOW + 1e6 + 3000,
    });
    expect(out.turns).toHaveLength(1);
    expect(out.turns[0]!.answer).not.toBeNull();
    expect(Object.keys(out.ticks.ticks).sort()).toEqual(['kite-size', 'notice', 'price']);
    expect(out.ticks.judgedSlips.map((s) => s.entry)).toEqual(['member-name']);
    expect(out.ticks.doubts.map((d) => d.text)).toEqual(['Worried about the price']);
    expect(out.usage).toEqual(usage(100, 20));
    expect(out.inFlight).toBeNull();
    expect(out.checkedUntilMs).toBe(19_000);
  });

  it('failed and unreadable keep no turn, add to the run and space the next try 15, 30, 60, 120, 120 seconds', () => {
    let rec = record();
    const spacing: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const nowMs = NOW + i * 200_000;
      const first = begin(rec, { nowMs, token: `t${i}` });
      rec = completeBeat(first.record, first.request, { kind: 'failed', error: 'network' }, nowMs + 1000);
      spacing.push(rec.run.nextTryAtMs! - (nowMs + 1000));
    }
    expect(spacing).toEqual([...RETRY_SPACING_MS, 120_000]);
    expect(rec.turns).toEqual([]);
    expect(rec.counts).toMatchObject({ failures: 5, readable: 0, unreadable: 0 });
    expect(rec.run).toMatchObject({ notReadable: 5, unreadable: 0, lastKind: 'network' });
    expect(rec.inFlight).toBeNull();
  });

  it('unreadable: no turn, its tokens counted, the lines go again at the next beat after the spacing', () => {
    const first = begin(record());
    const out = completeBeat(
      first.record,
      first.request,
      { kind: 'answer', text: 'I cannot say.', usage: usage(50, 5) },
      NOW + 2000,
    );
    expect(out.turns).toEqual([]);
    expect(out.counts).toMatchObject({ unreadable: 1, failures: 0, readable: 0 });
    expect(out.usage).toEqual(usage(50, 5));
    expect(out.run).toMatchObject({
      notReadable: 1,
      unreadable: 1,
      lastKind: 'unreadable',
      nextTryAtMs: NOW + 2000 + 15_000,
    });
    expect(out.checkedUntilMs).toBe(0);
    expect(prepareBeat(out, input({ nowMs: NOW + 16_999, token: 't2' })).refusal).toBe('retry-spacing');
    const again = prepareBeat(out, input({ nowMs: NOW + 17_000, token: 't2' }));
    expect(Object.keys(again.request!.built.turn.sentLines)).toHaveLength(5);
  });

  it('a timeout is a failure of its own kind', () => {
    const first = begin(record());
    const out = completeBeat(first.record, first.request, { kind: 'failed', error: 'timeout' }, NOW + 30_000);
    expect(out.run.lastKind).toBe('timeout');
    expect(out.counts.failures).toBe(1);
  });

  it('ten not readable in any mix wait for the user and leave counts.readable unmoved', () => {
    let rec = record();
    for (let i = 0; i < 10; i += 1) {
      const nowMs = NOW + i * 1e6;
      const first = begin(rec, { nowMs, token: `t${i}` });
      const outcome: BeatOutcome =
        i % 2 === 0 ? { kind: 'failed', error: 'unavailable' } : { kind: 'answer', text: 'nope', usage: null };
      rec = completeBeat(first.record, first.request, outcome, nowMs + 1000);
    }
    expect(rec.run.notReadable).toBe(10);
    expect(runWaitsForUser(rec.run)).toBe(true);
    expect(rec.counts.readable).toBe(0);
    expect(refusalOf(rec, { nowMs: NOW + 1e9 })).toBe('waiting-for-you');
  });

  it('five unreadable with failures between them wait for the user: a failure does not reset that count', () => {
    let rec = record();
    for (let i = 0; i < 9; i += 1) {
      const nowMs = NOW + i * 1e6;
      const first = begin(rec, { nowMs, token: `t${i}` });
      const unreadable = i % 2 === 0;
      rec = completeBeat(
        first.record,
        first.request,
        unreadable ? { kind: 'answer', text: 'nope', usage: null } : { kind: 'failed', error: 'network' },
        nowMs + 1000,
      );
    }
    expect(rec.run).toMatchObject({ notReadable: 9, unreadable: 5 });
    expect(refusalOf(rec, { nowMs: NOW + 1e9 })).toBe('waiting-for-you');
  });

  it('a refused key waits for the user at once', () => {
    const first = begin(record());
    const out = completeBeat(first.record, first.request, { kind: 'failed', error: 'invalid-key' }, NOW + 1000);
    expect(refusalOf(out, { nowMs: NOW + 1e9 })).toBe('waiting-for-you');
  });

  it('Try again pressed after the last outcome clears the run at the next beat, once', () => {
    const first = begin(record());
    const failed = completeBeat(first.record, first.request, { kind: 'failed', error: 'invalid-key' }, NOW + 1000);
    expect(refusalOf({ ...failed, retryAskedAt: NOW + 1000 }, { nowMs: NOW + 5000 })).toBe('waiting-for-you');
    expect(refusalOf({ ...failed, retryAskedAt: NOW + 900 }, { nowMs: NOW + 5000 })).toBe('waiting-for-you');
    const cleared = prepareBeat({ ...failed, retryAskedAt: NOW + 2000 }, input({ nowMs: NOW + 5000, token: 't2' }));
    expect(cleared.request).not.toBeNull();
    expect(cleared.record.run).toEqual({
      notReadable: 0,
      unreadable: 0,
      lastKind: null,
      nextTryAtMs: null,
      lastOutcomeAt: NOW + 1000,
    });
    const failedAgain = completeBeat(
      cleared.record,
      cleared.request!,
      { kind: 'failed', error: 'invalid-key' },
      NOW + 6000,
    );
    expect(refusalOf(failedAgain, { nowMs: NOW + 9000, token: 't3' })).toBe('waiting-for-you');
  });

  it('aborted changes nothing at all', () => {
    const first = begin(record());
    expect(completeBeat(first.record, first.request, { kind: 'aborted' }, NOW + 1000)).toBe(first.record);
  });

  it('discards a result whose token is no longer the record’s, or when Coach is off or the meeting is not running', () => {
    const first = begin(record());
    const { record: rec, request } = first;
    expect(completeBeat({ ...rec, inFlight: { token: 'other', since: NOW } }, request, READABLE, NOW + 1)).toEqual({
      ...rec,
      inFlight: { token: 'other', since: NOW },
    });
    expect(completeBeat({ ...rec, inFlight: null }, request, READABLE, NOW + 1)).toEqual({ ...rec, inFlight: null });
    const off = { ...rec, switch: 'off' as const };
    expect(completeBeat(off, request, READABLE, NOW + 1)).toBe(off);
    const closing = { ...rec, phase: 'closing' as const };
    expect(completeBeat(closing, request, READABLE, NOW + 1)).toBe(closing);
    const ended = { ...rec, phase: 'ended' as const };
    expect(completeBeat(ended, { ...request, final: true }, READABLE, NOW + 1)).toBe(ended);
  });
});

describe('who owns what', () => {
  const owned = [
    'ticks',
    'patternSlips',
    'suggestion',
    'overdue',
    'counts',
    'usage',
    'run',
    'consent',
    'checkedUntilMs',
    'patternsOff',
    'consentOff',
    'turns',
    'inFlight',
  ];
  /** Every field a command or Stop owns, set to something other than a default so a change would show. */
  const others = () =>
    record({
      phase: 'running',
      closingAt: null,
      switch: 'on',
      switchedOffAtMs: 1234,
      retryAskedAt: 5,
      hostRuling: { answer: 'agreed', hostLine: 'x', answerLine: 'y' },
      dismissedSlip: { entry: 'trial', lineId: 'm1:mixed:9' },
      unchecked: { fromMs: 9, why: 'off' },
      final: null,
      confirmedAt: 42,
      provider: 'anthropic',
      model: 'some-model',
    });
  const fieldsNotOwned = (rec: CoachRecord) =>
    Object.fromEntries(Object.entries(rec).filter(([key]) => !owned.includes(key)));

  it('prepareBeat and completeBeat change only the fields a beat owns, for every outcome', () => {
    const start = others();
    const prepared = begin(start);
    expect(fieldsNotOwned(prepared.record)).toEqual(fieldsNotOwned(start));
    const outcomes: BeatOutcome[] = [
      READABLE,
      { kind: 'answer', text: 'nothing readable', usage: usage(5, 5) },
      { kind: 'failed', error: 'network' },
      { kind: 'failed', error: 'invalid-key' },
      { kind: 'aborted' },
    ];
    for (const outcome of outcomes) {
      const out = completeBeat(prepared.record, prepared.request, outcome, NOW + 1000);
      expect(fieldsNotOwned(out)).toEqual(fieldsNotOwned(start));
    }
    for (const refused of [{ settingOn: false }, { keyPresent: false }]) {
      expect(fieldsNotOwned(prepareBeat(start, input(refused)).record)).toEqual(fieldsNotOwned(start));
    }
  });

  it('leaves a doubt the user marked dealt with as it is when the same risk comes again', () => {
    const first = begin(record());
    const risk = answer({
      done: [],
      slips: [],
      risks: [{ text: 'Worried about the price', line: 'L4' }],
      suggestion: null,
    });
    const one = completeBeat(first.record, first.request, risk, NOW + 1000);
    const marked = {
      ...one,
      ticks: { ...one.ticks, doubts: one.ticks.doubts.map((d) => ({ ...d, dealtWith: true })) },
    };
    const more = [...CALL, seg(6, 'host', 'And another.', 30_000, 31_000)];
    const second = begin(marked, { segments: more, nowMs: 60_000, token: 't2' });
    const two = completeBeat(second.record, second.request, risk, 61_000);
    expect(two.ticks.doubts).toHaveLength(1);
    expect(two.ticks.doubts[0]!.dealtWith).toBe(true);
  });
});

describe('the suggestion', () => {
  const withSuggestion = (text: string, line: string | null, fromNotes = false) =>
    answer({ done: [], slips: [], risks: [], suggestion: { text, line, fromNotes } });

  it('is shown when it rests on a line that was sent, with that line, and when it rests on the notes', () => {
    const first = begin(record());
    const line = completeBeat(first.record, first.request, withSuggestion('What size is your kite?', 'L4'), NOW + 1000);
    expect(line.suggestion).toEqual({
      text: 'What size is your kite?',
      lineId: 'm1:mixed:4',
      lineText: 'I am worried about the monthly price.',
      fromNotes: false,
      shownAtMs: NOW + 1000,
    });
    const noted = begin(record(), { notes: { version: 1, text: 'Flies a delta kite.' } });
    const fromNotes = completeBeat(
      noted.record,
      noted.request,
      withSuggestion('Ask about the delta kite?', null, true),
      NOW + 1000,
    );
    expect(fromNotes.suggestion).toMatchObject({ lineId: null, fromNotes: true });
  });

  it('is dropped when it cites a line that was never sent, or the notes when there are none', () => {
    const first = begin(record());
    expect(
      completeBeat(first.record, first.request, withSuggestion('A question?', 'L99'), NOW + 1000).suggestion,
    ).toBeNull();
    expect(
      completeBeat(first.record, first.request, withSuggestion('A question?', null, true), NOW + 1000).suggestion,
    ).toBeNull();
  });

  it('does not change within 30 seconds, is replaced or cleared after, and goes at once when its line changes', () => {
    const first = begin(record());
    const shown = completeBeat(first.record, first.request, withSuggestion('First question?', 'L4'), NOW + 1000);
    const more = [...CALL, seg(6, 'host', 'And another.', 30_000, 31_000)];
    const second = begin(shown, { segments: more, nowMs: 50_000, token: 't2' });
    const kept = completeBeat(
      second.record,
      second.request,
      withSuggestion('Second question?', 'L4'),
      NOW + 1000 + 29_999,
    );
    expect(kept.suggestion!.text).toBe('First question?');
    const keptNull = completeBeat(second.record, second.request, withSuggestion('x', null, false), NOW + 1000 + 29_999);
    expect(keptNull.suggestion!.text).toBe('First question?');
    const replaced = completeBeat(
      second.record,
      second.request,
      withSuggestion('Second question?', 'L4'),
      NOW + 1000 + 30_000,
    );
    expect(replaced.suggestion).toMatchObject({ text: 'Second question?', shownAtMs: NOW + 31_000 });
    const cleared = completeBeat(
      second.record,
      second.request,
      answer({ done: [], slips: [], risks: [], suggestion: null }),
      NOW + 31_000,
    );
    expect(cleared.suggestion).toBeNull();
    const edited = CALL.map((s) => (s.id === 'm1:mixed:4' ? { ...s, text: 'Actually the price is fine.' } : s));
    expect(prepareBeat(shown, input({ segments: edited, nowMs: NOW + 5000 })).record.suggestion).toBeNull();
    expect(prepareBeat(shown, input({ nowMs: NOW + 5000 })).record.suggestion).toEqual(shown.suggestion);
  });
});

describe('counts, usage and checkedUntilMs', () => {
  it('add up over several beats, and checkedUntilMs moves only on a readable answer', () => {
    let rec = record();
    const first = begin(rec);
    rec = completeBeat(first.record, first.request, { kind: 'failed', error: 'network' }, NOW + 1000);
    expect(rec.checkedUntilMs).toBe(0);
    const second = begin(rec, { nowMs: NOW + 20_000, token: 't2' });
    rec = completeBeat(
      second.record,
      second.request,
      { kind: 'answer', text: 'garbage', usage: usage(10, 1) },
      NOW + 21_000,
    );
    expect(rec.checkedUntilMs).toBe(0);
    const third = begin(rec, { nowMs: NOW + 60_000, token: 't3' });
    rec = completeBeat(
      third.record,
      third.request,
      answer({ done: [], slips: [], risks: [], suggestion: null }),
      NOW + 61_000,
    );
    expect(rec.checkedUntilMs).toBe(19_000);
    const more = [...CALL, seg(6, 'host', 'And another.', 30_000, 33_000)];
    const fourth = begin(rec, { segments: more, nowMs: 80_000, token: 't4' });
    rec = completeBeat(
      fourth.record,
      fourth.request,
      { kind: 'answer', text: '{"done":[]}', usage: usage(7, 2) },
      81_000,
    );
    expect(rec.checkedUntilMs).toBe(33_000);
    expect(rec.counts).toEqual({ readable: 2, unreadable: 1, failures: 1, dropped: 0, ignored: 0, withdrawn: 0 });
    expect(rec.usage).toEqual(usage(100 + 10 + 7, 20 + 1 + 2));
  });
});

describe('the final step', () => {
  const FINAL = (over: Partial<BeatInput> = {}) => input({ final: true, nowMs: 21_000, ...over });
  const closing = (over: Partial<CoachRecord> = {}) => record({ phase: 'closing', closingAt: 20_000, ...over });

  it('treats every line that is not pending as settled, however recent', () => {
    const prepared = prepareBeat(closing(), FINAL());
    expect(Object.keys(prepared.request!.built.turn.sentLines)).toHaveLength(5);
    const pending = [...CALL, seg(6, 'pending', 'Not yet named.', 18_000, 20_000)];
    expect(
      Object.keys(prepareBeat(closing(), FINAL({ segments: pending })).request!.built.turn.sentLines),
    ).toHaveLength(5);
  });

  it('ignores the limit, the retry spacing, the waiting run and a request in flight, and only those', () => {
    const run = { ...record().run, notReadable: 12, unreadable: 6, lastKind: 'invalid-key' as const, nextTryAtMs: 1e9 };
    const rec = closing({
      run,
      counts: { ...record().counts, readable: READABLE_LIMIT },
      inFlight: { token: 'old', since: 1 },
    });
    expect(prepareBeat(rec, FINAL()).request).not.toBeNull();
    expect(prepareBeat({ ...rec, phase: 'running' }, FINAL()).request).not.toBeNull();
    expect(refusalOf({ ...rec, phase: 'running' }, { nowMs: 21_000, token: 't2' })).not.toBeNull();
  });

  it.each([
    ['the switch off', { switch: 'off' as const }, {}, 'switch-off'],
    ['the setting off', {}, { settingOn: false }, 'setting-off'],
    ['no key', {}, { keyPresent: false }, 'no-key'],
    ['consent held', {}, { segments: HELD_CALL }, 'held'],
    [
      'consent declined',
      { consent: { state: 'declined' as const, sinceMs: 1, hostLine: 'a', answerLine: 'b' } },
      {},
      'declined',
    ],
    ['the record ended', { phase: 'ended' as const }, {}, 'closed'],
  ])('returns no request with %s', (_n, recordOver, inputOver, why) => {
    expect(prepareBeat(closing(recordOver), FINAL(inputOver)).refusal).toBe(why);
  });

  it('is made once its answer is applied to a closing record, and a readable answer moves checkedUntilMs to the end', () => {
    const prepared = prepareBeat(closing(), FINAL());
    const out = completeBeat(prepared.record, prepared.request!, READABLE, 22_000);
    expect(out.checkedUntilMs).toBe(19_000);
    expect(out.phase).toBe('closing');
    expect(out.counts.readable).toBe(1);
  });
});

describe('closeRecord', () => {
  const lines = coachLines(MEETING, CALL, 1e9);
  const END = 19_000;

  function afterOneAnswer(): CoachRecord {
    const first = begin(record());
    return completeBeat(
      first.record,
      first.request,
      answer({
        done: [{ item: 'kite-size', line: 'L2' }],
        slips: [],
        risks: [{ text: 'Worried about the price', line: 'L4' }],
        suggestion: null,
      }),
      NOW + 1000,
    );
  }

  it('writes the final state once, removes the conversation and ends the record', () => {
    const rec = { ...afterOneAnswer(), phase: 'closing' as const, closingAt: 20_000 };
    const closed = closeRecord(rec, { endMs: END, why: null, lines, lastCheck: true });
    expect(closed.phase).toBe('ended');
    expect(closed.turns).toEqual([]);
    expect(closed.inFlight).toBeNull();
    expect(closed.unchecked).toBeNull();
    expect(closed.final).toMatchObject({ at: END, lastCheck: true });
    expect(closed.final!.signals).toEqual(callSignals(lines));
    expect(closed.closingAt).toBe(20_000);
  });

  it('records an open point as not done only when the call was checked to its end', () => {
    const closed = closeRecord(afterOneAnswer(), { endMs: END, why: null, lines });
    const states = Object.fromEntries(closed.final!.items.map((i) => [i.id, i.state]));
    expect(states).toEqual({
      notice: 'done',
      price: 'not-done',
      'next-step': 'not-done',
      'kite-size': 'done',
    });
    expect(closed.final!.items.find((i) => i.id === 'notice')).toEqual({
      id: 'notice',
      state: 'done',
      lineId: 'm1:mixed:1',
      atMs: 0,
      overdueMinute: null,
    });
  });

  it('keeps the line and its start for a point ticked by an answer, the overdue minute and the slips and doubts with their line times', () => {
    const start = afterOneAnswer();
    const rec = { ...start, overdue: { price: 10 } };
    const closed = closeRecord(rec, { endMs: END, why: null, lines });
    expect(closed.final!.items.find((i) => i.id === 'kite-size')).toBeDefined();
    const price = closed.final!.items.find((i) => i.id === 'price')!;
    expect(price).toMatchObject({ state: 'not-done', overdueMinute: 10 });
    expect(closed.final!.slips).toEqual([{ entry: 'refund-window', lineId: 'm1:mixed:3', atMs: 8000, by: 'pattern' }]);
    expect(closed.final!.doubts).toEqual([
      {
        key: 'm1:mixed:4 Worried about the price',
        text: 'Worried about the price',
        lineId: 'm1:mixed:4',
        atMs: 13_000,
      },
    ]);
    expect(closed.final!.items.find((i) => i.id === 'kite-size')).toEqual({
      id: 'kite-size',
      state: 'done',
      lineId: 'm1:mixed:2',
      atMs: 6000,
      overdueMinute: null,
    });
  });

  it.each([
    ['off', 'off', 'switchedOffAtMs', 7000],
    ['no-key', 'no-key', null, 3000],
    ['failed', 'failed', null, 3000],
    ['interrupted', 'interrupted', null, 3000],
  ] as const)('%s: not checked from the right time, every open point not checked', (_n, why, _field, fromMs) => {
    const rec = { ...afterOneAnswer(), switchedOffAtMs: why === 'off' ? 7000 : null, checkedUntilMs: 3000 };
    const closed = closeRecord(rec, { endMs: END, why, lines });
    expect(closed.unchecked).toEqual({ fromMs, why });
    const open = closed.final!.items.filter((i) => i.state !== 'done');
    expect(open.length).toBeGreaterThan(0);
    expect(open.every((i) => i.state === 'not-checked')).toBe(true);
  });

  it('held and declined: from the time of the hold', () => {
    const consent = { state: 'hold' as const, sinceMs: 25_000, hostLine: 'a', answerLine: 'b' };
    const rec = { ...afterOneAnswer(), consent, checkedUntilMs: 3000 };
    expect(closeRecord(rec, { endMs: END, why: 'held', lines }).unchecked).toEqual({ fromMs: 25_000, why: 'held' });
    expect(
      closeRecord({ ...rec, consent: { ...consent, state: 'declined' } }, { endMs: END, why: 'declined', lines })
        .unchecked,
    ).toEqual({
      fromMs: 25_000,
      why: 'declined',
    });
  });

  it('reads a null reason with lines left unchecked as interrupted, never as not done', () => {
    const rec = { ...afterOneAnswer(), checkedUntilMs: 3000 };
    const closed = closeRecord(rec, { endMs: END, why: null, lines });
    expect(closed.unchecked).toEqual({ fromMs: 3000, why: 'interrupted' });
    expect(closed.final!.items.some((i) => i.state === 'not-done')).toBe(false);
  });

  it('carries the pattern slip and the judged slip with the start of their lines', () => {
    const first = begin(record());
    const withJudged = completeBeat(
      first.record,
      first.request,
      answer({ done: [], slips: [{ entry: 'member-name', line: 'L3' }], risks: [], suggestion: null }),
      NOW + 1000,
    );
    const closed = closeRecord(withJudged, { endMs: END, why: null, lines });
    expect(closed.final!.slips).toEqual([
      { entry: 'refund-window', lineId: 'm1:mixed:3', atMs: 8000, by: 'pattern' },
      { entry: 'member-name', lineId: 'm1:mixed:3', atMs: 8000, by: 'model' },
    ]);
  });

  it('is never a request: mayRequest refuses an ended record even for the last check', () => {
    const closed = closeRecord(record(), { endMs: END, why: 'off', lines });
    expect(mayRequest(closed, { settingOn: true, keyPresent: true, final: true, nowMs: 1 })).toEqual({
      ok: false,
      why: 'closed',
    });
  });
});

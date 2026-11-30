// 023 T011 (FR-026, FR-029, FR-030, FR-032 to FR-034, FR-038, FR-041, FR-059, data-model.md "Coach view"): what the strip
// draws, worked out from the record's fields in a fixed order and never from a stored status.
import { describe, expect, it } from 'vitest';
import { parseChecklist, type Checklist } from '@/core/coach/checklist';
import { newRecord, READABLE_LIMIT, type CoachRecord, type FinalState } from '@/core/coach/record';
import { closeRecord } from '@/core/coach/session';
import { coachView, viewStatus, type CoachView, type ViewInput, type ViewStatus } from '@/core/coach/view';
import { coachLines } from '@/core/coach/lines';
import { MEETING, RAW_CHECKLIST, RAW_CHECKLIST_V2, seg } from './support';

const raw = {
  ...structuredClone(RAW_CHECKLIST_V2),
  neverSay: structuredClone(RAW_CHECKLIST.neverSay),
  items: [
    {
      id: 'notice',
      label: 'Transcript notice',
      who: 'host',
      description: 'The notice.',
      group: 'Opening',
      mustHit: true,
    },
    { id: 'kite-size', label: 'Kite size', who: 'other', description: 'Their size.' },
    {
      id: 'price',
      label: 'Price said',
      who: 'host',
      description: 'The price.',
      group: 'Price',
      mustHit: true,
      dueBy: 10,
    },
    { id: 'plan', label: 'Plan agreed', who: 'other', description: 'The plan.', group: 'Opening' },
    {
      id: 'next-step',
      label: 'Dated next step',
      who: 'other',
      description: 'The step.',
      group: 'Next step',
      mustHit: true,
      dueBy: 'end',
    },
    { id: 'colour', label: 'Colour', who: 'other', description: 'Their colour.' },
  ],
};
const checklist: Checklist = (() => {
  const result = parseChecklist(raw);
  if (!result.ok) throw new Error(result.errors.join('; '));
  return result.checklist;
})();

const MIN = 60_000;
const CALL = [
  seg(1, 'host', 'Hello.', 0, 2000),
  seg(2, 'lead', 'Hi there.', 5000, 7000),
  seg(3, 'host', 'You get a refund within 14 days.', 20_000, 24_000),
  seg(4, 'lead', 'I worry about the monthly price.', 30_000, 33_000),
];
const record = (over: Partial<CoachRecord> = {}): CoachRecord => ({
  ...newRecord({ meetingId: 'm1', checklist, provider: 'openai', model: 'gpt-6.1-sol', confirmedAt: 1 }),
  ...over,
});
const view = (rec: CoachRecord, over: Partial<ViewInput> = {}): CoachView =>
  coachView(rec, { nowMs: 60_000, meeting: MEETING, segments: CALL, namesWorking: true, ...over });
const items = (v: CoachView) => v.groups.flatMap((g) => g.items);
const tick = (item: string, lineId: string | null, by: 'model' | 'consent' = 'model', atMs = 50_000) => ({
  item,
  lineId,
  answerLineId: null,
  role: 'other' as const,
  text: 'x',
  atMs,
  by,
});
const withTicks = (rec: CoachRecord, ticks: ReturnType<typeof tick>[]): CoachRecord => ({
  ...rec,
  ticks: { ...rec.ticks, ticks: Object.fromEntries(ticks.map((t) => [t.item, t])) },
});

describe('groups and points', () => {
  it('groups in the order they first appear, with points that have no group first and no heading', () => {
    const v = view(record());
    expect(v.groups.map((g) => g.name)).toEqual([null, 'Opening', 'Price', 'Next step']);
    expect(v.groups.map((g) => g.items.map((i) => i.id))).toEqual([
      ['kite-size', 'colour'],
      ['notice', 'plan'],
      ['price'],
      ['next-step'],
    ]);
  });

  it('shows a point done with the start of its line, the notice point too (ticked from the host’s line, not from Start)', () => {
    const v = view(withTicks(record(), [tick('notice', 'm1:mixed:1', 'consent', 0), tick('kite-size', 'm1:mixed:2')]));
    expect(items(v).find((i) => i.id === 'kite-size')).toMatchObject({
      state: 'done',
      lineId: 'm1:mixed:2',
      atMs: 5000,
    });
    expect(items(v).find((i) => i.id === 'notice')).toMatchObject({ state: 'done', lineId: 'm1:mixed:1', atMs: 0 });
  });

  it('marks exactly one open point as next: the first in the file’s order, not the first drawn', () => {
    const v = view(withTicks(record(), [tick('notice', 'm1:mixed:1', 'consent', 0)]));
    const marked = items(v).filter((i) => i.next);
    expect(marked.map((i) => i.id)).toEqual(['kite-size']);
    const later = view(
      withTicks(record(), [tick('notice', 'm1:mixed:1', 'consent', 0), tick('kite-size', 'm1:mixed:2')]),
    );
    expect(
      items(later)
        .filter((i) => i.next)
        .map((i) => i.id),
    ).toEqual(['price']); // the file's order puts the price before the plan; the groups are drawn in another order
  });

  it('marks none as next when nothing is open, when Coach is off, after a decline and after the call', () => {
    const all = ['notice', 'kite-size', 'price', 'plan', 'next-step', 'colour'].map((id) => tick(id, 'm1:mixed:2'));
    expect(items(view(withTicks(record(), all))).some((i) => i.next)).toBe(false);
    expect(items(view(record({ switch: 'off' }))).some((i) => i.next)).toBe(false);
    const declined = record({ consent: { state: 'declined', sinceMs: 1, hostLine: 'a', answerLine: 'b' } });
    expect(items(view(declined)).some((i) => i.next)).toBe(false);
    expect(items(view(record({ phase: 'closing' }))).some((i) => i.next)).toBe(false);
  });

  it('shows an overdue point, and keeps the minute when it was done later', () => {
    // The other party first speaks at 0:05; the notice has no due point of its own, so it is due at 2:05.
    const overdue = view(record({ overdue: { notice: 2 } }), { nowMs: 130_000 });
    expect(items(overdue).find((i) => i.id === 'notice')).toMatchObject({ state: 'overdue', overdueMinute: 2 });
    const done = view(withTicks(record({ overdue: { notice: 2 } }), [tick('notice', 'm1:mixed:1')]), {
      nowMs: 130_000,
    });
    expect(items(done).find((i) => i.id === 'notice')).toMatchObject({ state: 'done', overdueMinute: 2 });
  });

  it('shows a point due by the end as still to do from the closing minute, and not before', () => {
    const before = view(record(), { nowMs: 5000 + 12 * MIN - 1 });
    expect(items(before).find((i) => i.id === 'next-step')!.state).toBe('open');
    const after = view(record(), { nowMs: 5000 + 12 * MIN });
    expect(items(after).find((i) => i.id === 'next-step')!.state).toBe('still-to-do');
    // Still open, so still a candidate for next, but only one is.
    expect(items(after).filter((i) => i.next)).toHaveLength(1);
  });

  it('shows no clock-based state when no named other party has spoken', () => {
    const v = view(record(), { segments: [seg(1, 'host', 'Hello?', 0, 2000)], nowMs: 100 * MIN });
    expect(items(v).every((i) => i.state === 'open')).toBe(true);
  });
});

describe('the latest slip, the count and the doubts', () => {
  const slipped = (over: Partial<CoachRecord> = {}) =>
    record({
      patternSlips: [{ entry: 'refund-window', lineId: 'm1:mixed:3', atMs: 40_000 }],
      ...over,
    });

  it('shows the latest slip with its label, the right figure and the start of its line, and counts them', () => {
    const v = view(slipped());
    expect(v.slip).toEqual({
      entry: 'refund-window',
      label: 'Refund window',
      correct: '30 days from the first payment',
      lineId: 'm1:mixed:3',
      atMs: 20_000,
    });
    expect(v.slipCount).toBe(1);
  });

  it('shows the latest of several, by line, and counts them all, a model-judged one included', () => {
    const rec = slipped({
      ticks: { ...record().ticks, judgedSlips: [{ entry: 'member-name', lineId: 'm1:mixed:1', text: 'Hello.' }] },
    });
    const v = view(rec);
    expect(v.slip!.entry).toBe('refund-window');
    expect(v.slipCount).toBe(2);
  });

  it('stays until dismissed, and a later slip replaces a dismissed one', () => {
    const dismissed = slipped({ dismissedSlip: { entry: 'refund-window', lineId: 'm1:mixed:3' } });
    expect(view(dismissed).slip).toBeNull();
    expect(view(dismissed).slipCount).toBe(1);
    const later = {
      ...dismissed,
      patternSlips: [...dismissed.patternSlips, { entry: 'trial', lineId: 'm1:mixed:4', atMs: 50_000 }],
    };
    expect(view(later).slip).toMatchObject({ entry: 'trial', correct: null });
    expect(view(later).slipCount).toBe(2);
  });

  it('lists the doubts with the coach’s words and the line’s start, open ones and dealt-with ones, not yet listed before the closing minute', () => {
    const doubts = [
      {
        key: 'm1:mixed:4 Worried about the price',
        text: 'Worried about the price',
        lineId: 'm1:mixed:4',
        lineText: 'x',
        atMs: 45_000,
        dealtWith: false,
      },
      { key: 'm1:mixed:2 Unsure', text: 'Unsure', lineId: 'm1:mixed:2', lineText: 'x', atMs: 46_000, dealtWith: true },
    ];
    const rec = record({ ticks: { ...record().ticks, doubts } });
    const v = view(rec);
    expect(v.doubts).toEqual([
      { key: doubts[0]!.key, text: 'Worried about the price', lineId: 'm1:mixed:4', atMs: 30_000, dealtWith: false },
      { key: doubts[1]!.key, text: 'Unsure', lineId: 'm1:mixed:2', atMs: 5000, dealtWith: true },
    ]);
    expect(v.doubtsListed).toBe(false);
  });

  it('lists the doubts from the closing minute on, and after the call; a checklist without one never does while it runs', () => {
    expect(view(record(), { nowMs: 5000 + 12 * MIN }).doubtsListed).toBe(true);
    expect(view(record(), { nowMs: 5000 + 12 * MIN - 1 }).doubtsListed).toBe(false);
    const noClosing = record({ checklist: { ...checklist, closingMinute: null } });
    expect(view(noClosing, { nowMs: 500 * MIN }).doubtsListed).toBe(false);
    expect(view(record({ phase: 'closing' })).doubtsListed).toBe(true);
    expect(view(record({ phase: 'ended' })).doubtsListed).toBe(true);
  });
});

describe('the suggestion, the limit, entries switched off and speaker names', () => {
  it('shows the suggestion with its line’s start, or from the notes, only while Coach is on', () => {
    const rec = record({
      suggestion: {
        text: 'What size is it?',
        lineId: 'm1:mixed:4',
        lineText: 'x',
        fromNotes: false,
        shownAtMs: 40_000,
      },
    });
    expect(view(rec).suggestion).toEqual({
      text: 'What size is it?',
      lineId: 'm1:mixed:4',
      atMs: 30_000,
      fromNotes: false,
    });
    const notes = record({
      suggestion: { text: 'Ask about the delta.', lineId: null, lineText: null, fromNotes: true, shownAtMs: 40_000 },
    });
    expect(view(notes).suggestion).toEqual({ text: 'Ask about the delta.', lineId: null, atMs: null, fromNotes: true });
    expect(view({ ...rec, switch: 'off' }).suggestion).toBeNull();
    expect(view({ ...rec, phase: 'closing' }).suggestion).toBeNull();
  });

  it('counts the answers against the limit and says from when lines wait once it is reached', () => {
    const half = view(record({ counts: { ...record().counts, readable: 40 } }));
    expect(half).toMatchObject({ answered: 40, limit: 360, waitingFromMs: null, status: 'on' });
    const full = view(record({ counts: { ...record().counts, readable: READABLE_LIMIT }, checkedUntilMs: 59_000 }));
    expect(full).toMatchObject({ status: 'at-limit', waitingFromMs: 59_000 });
  });

  it('names the never-say entries that are no longer checked, and whether the question is still listened for', () => {
    const v = view(
      record({
        patternsOff: [
          { id: 'trial', sinceMs: 750_000 },
          { id: 'gone', sinceMs: 1 },
        ],
        consentOff: true,
      }),
    );
    expect(v.patternsOff).toEqual([{ id: 'trial', label: 'The word "trial"', sinceMs: 750_000 }]);
    expect(v.consentOff).toBe(true);
    expect(view(record()).patternsOff).toEqual([]);
  });

  it('carries whether speaker names work', () => {
    expect(view(record(), { namesWorking: false }).namesWorking).toBe(false);
    expect(view(record()).namesWorking).toBe(true);
  });

  it('carries the provider and the meeting', () => {
    expect(view(record())).toMatchObject({ meetingId: 'm1', provider: 'openai' });
  });
});

describe('the status, rung by rung (data-model.md "Who owns what")', () => {
  const run = (over: Partial<CoachRecord['run']>) => ({ ...record().run, ...over });
  const rungs: [ViewStatus, Partial<CoachRecord>][] = [
    ['ended', { phase: 'ended' }],
    ['closing', { phase: 'closing' }],
    ['declined', { consent: { state: 'declined', sinceMs: 1, hostLine: 'a', answerLine: 'b' } }],
    ['off', { switch: 'off' }],
    ['hold', { consent: { state: 'hold', sinceMs: 1, hostLine: 'a', answerLine: 'b' } }],
    ['waiting-for-you', { run: run({ notReadable: 10, lastKind: 'network' }) }],
    ['waiting-for-you', { run: run({ notReadable: 5, unreadable: 5, lastKind: 'unreadable' }) }],
    ['waiting-for-you', { run: run({ notReadable: 1, lastKind: 'invalid-key' }) }],
    ['paused', { run: run({ notReadable: 1, lastKind: 'network' }) }],
    ['paused', { run: run({ notReadable: 2, unreadable: 2, lastKind: 'unreadable' }) }],
    ['at-limit', { counts: { ...record().counts, readable: READABLE_LIMIT } }],
    ['on', {}],
    ['on', { run: run({ notReadable: 1, unreadable: 1, lastKind: 'unreadable' }) }],
  ];

  it.each(rungs)('is %s', (status, over) => {
    expect(view(record(over)).status).toBe(status);
    expect(viewStatus(record(over))).toBe(status);
  });

  it('takes the first rung that holds, from the top', () => {
    const everything = record({
      phase: 'ended',
      switch: 'off',
      consent: { state: 'declined', sinceMs: 1, hostLine: 'a', answerLine: 'b' },
      run: run({ notReadable: 12, lastKind: 'invalid-key' }),
      counts: { ...record().counts, readable: READABLE_LIMIT },
    });
    expect(viewStatus(everything)).toBe('ended');
    expect(viewStatus({ ...everything, phase: 'closing' })).toBe('closing');
    expect(viewStatus({ ...everything, phase: 'running' })).toBe('declined');
    expect(viewStatus({ ...everything, phase: 'running', consent: record().consent })).toBe('off');
    expect(viewStatus({ ...everything, phase: 'running', consent: record().consent, switch: 'on' })).toBe(
      'waiting-for-you',
    );
  });

  it('reads no field named status: a stray one changes nothing', () => {
    const stray = { ...record(), status: 'ended' } as CoachRecord;
    expect(view(stray).status).toBe('on');
    expect(viewStatus({ ...record({ phase: 'ended' }), status: 'on' } as CoachRecord)).toBe('ended');
  });

  it.each([
    ['network', 'unreachable'],
    ['unavailable', 'unreachable'],
    ['timeout', 'unreachable'],
    ['rate-limited', 'rate-limited'],
    ['invalid-key', 'key'],
    ['forbidden', 'key'],
    ['missing-key', 'key'],
    ['billing', 'billing'],
    ['model-unavailable', 'model'],
    ['unreadable', 'unreadable'],
  ] as const)('a pause after %s is %s, and Try again is for the user only once the run waits', (kind, reason) => {
    const waiting = ['invalid-key', 'forbidden', 'missing-key', 'billing', 'model-unavailable'].includes(kind);
    const v = view(record({ run: run({ notReadable: 2, unreadable: kind === 'unreadable' ? 2 : 0, lastKind: kind }) }));
    expect(v.paused).toEqual({ reason, retry: waiting });
    const ten = view(
      record({ run: run({ notReadable: 10, unreadable: kind === 'unreadable' ? 5 : 0, lastKind: kind }) }),
    );
    expect(ten.paused).toEqual({ reason, retry: true });
  });

  it("a rate-limited ending with five or more unreadable answers is P6b like every other five-unreadable case (the contract's P1b text does not name rate limiting)", () => {
    const five = view(record({ run: run({ notReadable: 10, unreadable: 5, lastKind: 'rate-limited' }) }));
    expect(five.paused).toEqual({ reason: 'unreadable', retry: true });
    const fewer = view(record({ run: run({ notReadable: 10, unreadable: 4, lastKind: 'rate-limited' }) }));
    expect(fewer.paused).toEqual({ reason: 'rate-limited', retry: true });
  });

  it('ten requests in any mix, the last unreadable, with fewer than five unreadable, is the unreachable pause (P1b), not the unreadable one (P6b)', () => {
    const mixed = view(record({ run: run({ notReadable: 10, unreadable: 3, lastKind: 'unreadable' }) }));
    expect(mixed.paused).toEqual({ reason: 'unreachable', retry: true });
    const five = view(record({ run: run({ notReadable: 7, unreadable: 5, lastKind: 'unreadable' }) }));
    expect(five.paused).toEqual({ reason: 'unreadable', retry: true });
  });

  it('five unreadable answers with no readable one between them, the last request a network failure, is the unreadable pause (P6b), not P1b', () => {
    // P6b's condition (five unreadable, no readable answer between them) holds whatever came last; P1b needs ten in a row.
    const six = view(record({ run: run({ notReadable: 6, unreadable: 5, lastKind: 'network' }) }));
    expect(six.paused).toEqual({ reason: 'unreadable', retry: true });
    const mixed = view(record({ run: run({ notReadable: 10, unreadable: 3, lastKind: 'network' }) }));
    expect(mixed.paused).toEqual({ reason: 'unreachable', retry: true });
  });

  it('has no pause line when nothing failed', () => {
    expect(view(record()).paused).toBeNull();
    expect(view(record({ switch: 'off', run: run({ notReadable: 3, lastKind: 'network' }) })).paused).toBeNull();
  });
});

describe('the closing and the final views', () => {
  const lines = coachLines(MEETING, CALL, 1e9);
  const ended = (over: Partial<CoachRecord> = {}, why: Parameters<typeof closeRecord>[1]['why'] = null): CoachRecord =>
    closeRecord(withTicks(record({ checkedUntilMs: 33_000, ...over }), [tick('kite-size', 'm1:mixed:2')]), {
      endMs: 33_000,
      why,
      lines,
    });

  it('the closing view is the running view without a next point or a suggestion, with its status', () => {
    const v = view(record({ phase: 'closing', closingAt: 50_000 }));
    expect(v.status).toBe('closing');
    expect(v.final).toBeNull();
  });

  it('the final view, checked to the end: done points with their line, the rest not done, overdue kept', () => {
    const v = view(ended({ overdue: { price: 10 } }));
    expect(v.status).toBe('ended');
    expect(v.unchecked).toBeNull();
    expect(items(v).map((i) => [i.id, i.state])).toEqual([
      ['kite-size', 'done'],
      ['colour', 'not-done'],
      ['notice', 'not-done'],
      ['plan', 'not-done'],
      ['price', 'not-done'],
      ['next-step', 'not-done'],
    ]);
    expect(items(v).find((i) => i.id === 'price')!.overdueMinute).toBe(10);
    expect(items(v).find((i) => i.id === 'kite-size')).toMatchObject({ lineId: 'm1:mixed:2', atMs: 5000 });
    expect(items(v).some((i) => i.next)).toBe(false);
    expect(v.final!.at).toBe(33_000);
  });

  it('the final view, not checked to the end: every open point not checked, with from when and why', () => {
    const v = view(ended({ checkedUntilMs: 10_000 }, 'failed'));
    expect(v.unchecked).toEqual({ fromMs: 10_000, why: 'failed' });
    expect(
      items(v)
        .filter((i) => i.state !== 'done')
        .every((i) => i.state === 'not-checked'),
    ).toBe(true);
    expect(
      items(v)
        .filter((i) => i.state === 'done')
        .map((i) => i.id),
    ).toEqual(['kite-size']);
  });

  it('keeps the doubts with their flags and the slips after the call, the slips with their line’s start', () => {
    const doubts = [
      { key: 'm1:mixed:4 W', text: 'W', lineId: 'm1:mixed:4', lineText: 'x', atMs: 40_000, dealtWith: false },
    ];
    const rec = ended({
      ticks: { ...record().ticks, doubts },
      patternSlips: [{ entry: 'refund-window', lineId: 'm1:mixed:3', atMs: 40_000 }],
    });
    const v = view(rec);
    expect(v.doubts).toEqual([
      { key: 'm1:mixed:4 W', text: 'W', lineId: 'm1:mixed:4', atMs: 30_000, dealtWith: false },
    ]);
    expect(v.doubtsListed).toBe(true);
    expect(v.slip).toMatchObject({ entry: 'refund-window', atMs: 20_000 });
  });

  it('carries the observations in the final state', () => {
    const final: FinalState = view(ended()).final!;
    expect(final.signals).toEqual({ hostShare: null, questionsBunched: false });
  });
});

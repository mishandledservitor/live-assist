// 022 T019 (FR-005, FR-006, FR-008, FR-014, FR-015): a tick is tied to a line id and to the right speaker, is re-judged
// when its line changes, and otherwise never comes off.
import { describe, expect, it } from 'vitest';
import type { CoachAnswer } from '@/core/coach/answer';
import { checkConsent } from '@/core/coach/consent';
import { coachLines, lineRef } from '@/core/coach/lines';
import { applyAnswer, applyConsent, EMPTY_TICKS, mustHitOverdue, rejudge, type TickState } from '@/core/coach/ticks';
import type { TranscriptSegment } from '@/core/transcript/model';
import { HOST, MEETING, matchesOf, parsed, seg } from './support';

const ASK = 'I transcribe my calls and AI reads the transcript. Is that okay with you?';
const CALL = [
  seg(1, 'host', ASK, 0, 5000),
  seg(2, 'lead', 'Yes.', 6000, 7000),
  seg(3, 'host', 'I will explain how the club works. Does that work? Yes, good.', 8000, 12_000),
  seg(4, 'lead', 'That works.', 13_000, 14_000),
  seg(5, 'others', 'Yes, that works for me.', 15_000, 16_000),
  seg(6, 'host', 'It is twelve dollars a month.', 17_000, 19_000),
];
const checklist = parsed();
const consentOf = (lines: ReturnType<typeof coachLines>) =>
  checkConsent(checklist, lines, { asked: matchesOf(checklist, lines).asked });
const linesOf = (segments: TranscriptSegment[]) => coachLines(MEETING, segments, 1_000_000);
const sentOf = (segments: TranscriptSegment[]) => new Map(segments.map((s) => [lineRef(s.id), s.id]));
const answer = (over: Partial<CoachAnswer>): CoachAnswer => ({
  done: [],
  slips: [],
  risks: [],
  suggestion: null,
  dropped: 0,
  ...over,
});

function apply(state: TickState, a: Partial<CoachAnswer>, segments = CALL, nowMs = 30_000, asked: string[] = []) {
  return applyAnswer(state, answer(a), { checklist, lines: linesOf(segments), sent: sentOf(segments), nowMs, asked });
}

describe('applyAnswer', () => {
  it('ticks an item on a line spoken by the right party', () => {
    const { state, ignored } = apply(EMPTY_TICKS, {
      done: [
        { item: 'plan-yes', ref: 'L4' },
        { item: 'price', ref: 'L6' },
      ],
    });
    expect(ignored).toBe(0);
    expect(state.ticks['plan-yes']).toEqual({
      item: 'plan-yes',
      lineId: 'm1:mixed:4',
      answerLineId: null,
      role: 'other',
      text: 'That works.',
      atMs: 30_000,
      by: 'model',
    });
    expect(state.ticks.price?.lineId).toBe('m1:mixed:6');
  });

  it("never ticks the other party's item from the host's line", () => {
    const { state, ignored } = apply(EMPTY_TICKS, { done: [{ item: 'plan-yes', ref: 'L3' }] });
    expect(state.ticks).toEqual({});
    expect(ignored).toBe(1);
  });

  it("never ticks the host's item from the other party's line", () => {
    expect(apply(EMPTY_TICKS, { done: [{ item: 'price', ref: 'L4' }] }).state.ticks).toEqual({});
  });

  it('ticks nothing from an unidentified line', () => {
    const { state } = apply(EMPTY_TICKS, {
      done: [
        { item: 'plan-yes', ref: 'L5' },
        { item: 'price', ref: 'L5' },
      ],
    });
    expect(state.ticks).toEqual({});
  });

  it('ticks nothing from a reference that was never sent, a line that is not current, or an unknown item', () => {
    const { state, ignored } = applyAnswer(
      EMPTY_TICKS,
      answer({
        done: [
          { item: 'plan-yes', ref: 'L9' },
          { item: 'plan-yes', ref: 'L4' },
          { item: 'nonsense', ref: 'L6' },
        ],
      }),
      { checklist, lines: linesOf(CALL.slice(0, 3)), sent: sentOf(CALL), nowMs: 30_000, asked: [] },
    );
    expect(state.ticks).toEqual({});
    expect(ignored).toBe(3);
  });

  it('never lets an answer tick the consent item', () => {
    expect(apply(EMPTY_TICKS, { done: [{ item: 'notice', ref: 'L1' }] }).state.ticks).toEqual({});
  });

  it('keeps a tick when a later answer omits it, and keeps its first line and time when cited again', () => {
    const first = apply(EMPTY_TICKS, { done: [{ item: 'price', ref: 'L6' }] }).state;
    const later = apply(first, { done: [] }, CALL, 60_000).state;
    expect(later.ticks.price).toEqual(first.ticks.price);
    const again = apply(later, { done: [{ item: 'price', ref: 'L3' }] }, CALL, 90_000).state;
    expect(again.ticks.price).toEqual(first.ticks.price);
  });

  it('counts a judged slip only on a line spoken by the host, for a described entry, once', () => {
    const { state, ignored } = apply(EMPTY_TICKS, {
      slips: [
        { entry: 'member-name', ref: 'L6' },
        { entry: 'member-name', ref: 'L6' },
        { entry: 'member-name', ref: 'L4' },
        { entry: 'member-name', ref: 'L5' },
        { entry: 'refund-window', ref: 'L6' },
        { entry: 'nonsense', ref: 'L6' },
      ],
    });
    expect(state.judgedSlips).toEqual([
      { entry: 'member-name', lineId: 'm1:mixed:6', text: 'It is twelve dollars a month.' },
    ]);
    expect(ignored).toBe(4);
  });
});

describe('rejudge', () => {
  const ticked = apply(EMPTY_TICKS, {
    done: [
      { item: 'plan-yes', ref: 'L4' },
      { item: 'price', ref: 'L6' },
    ],
    slips: [{ entry: 'member-name', ref: 'L6' }],
  }).state;

  it('changes nothing while the cited lines are as they were', () => {
    expect(rejudge(ticked, linesOf(CALL))).toEqual(ticked);
  });

  it('withdraws a tick whose line was relabelled, and queues the item', () => {
    const relabelled = CALL.map((s) => (s.seq === 4 ? { ...s, labelOverride: HOST } : s));
    const state = rejudge(ticked, linesOf(relabelled));
    expect(state.ticks['plan-yes']).toBeUndefined();
    expect(state.ticks.price).toBeDefined();
    expect(state.rejudge).toEqual(['plan-yes']);
  });

  it("withdraws a tick, and a judged slip, whose line's text was corrected", () => {
    const corrected = CALL.map((s) => (s.seq === 6 ? { ...s, textOverride: 'It is twelve dollars a year.' } : s));
    const state = rejudge(ticked, linesOf(corrected));
    expect(state.ticks.price).toBeUndefined();
    expect(state.judgedSlips).toEqual([]);
    expect(state.rejudge).toEqual(['price']);
  });

  it('withdraws a tick whose line was split, and re-judges it against the pieces', () => {
    const split = [
      ...CALL.filter((s) => s.seq !== 4),
      { ...seg(4, 'lead', 'That', 13_000, 13_400) },
      { ...seg(4, 'host', 'works.', 13_500, 14_000), id: 'm1:mixed:4.w1' },
    ];
    const withdrawn = rejudge(ticked, linesOf(split));
    expect(withdrawn.rejudge).toEqual(['plan-yes']);
    const wrongPiece = apply(withdrawn, { done: [{ item: 'plan-yes', ref: 'L4.w1' }] }, split, 60_000, [
      'plan-yes',
    ]).state;
    expect(wrongPiece.ticks['plan-yes']).toBeUndefined();
    expect(wrongPiece.rejudge).toEqual([]);
    const rightPiece = apply(withdrawn, { done: [{ item: 'plan-yes', ref: 'L4' }] }, split, 60_000, ['plan-yes']).state;
    expect(rightPiece.ticks['plan-yes']).toMatchObject({ lineId: 'm1:mixed:4', text: 'That', atMs: 60_000 });
  });

  it('withdraws a tick whose line is gone', () => {
    expect(rejudge(ticked, linesOf(CALL.filter((s) => s.seq !== 6))).rejudge).toEqual(['price']);
  });

  it('keeps an item queued until it has been put to the model', () => {
    const relabelled = CALL.map((s) => (s.seq === 4 ? { ...s, labelOverride: HOST } : s));
    const queued = rejudge(ticked, linesOf(relabelled));
    expect(apply(queued, {}, relabelled, 60_000, []).state.rejudge).toEqual(['plan-yes']);
    expect(apply(queued, {}, relabelled, 60_000, ['plan-yes']).state.rejudge).toEqual([]);
    expect(rejudge(queued, linesOf(relabelled)).rejudge).toEqual(['plan-yes']);
  });
});

describe('applyConsent', () => {
  it('ticks the consent item on the two lines the local check rests on', () => {
    const lines = linesOf(CALL);
    const state = applyConsent(EMPTY_TICKS, checklist, consentOf(lines), lines, 20_000);
    expect(state.ticks.notice).toEqual({
      item: 'notice',
      lineId: 'm1:mixed:1',
      answerLineId: 'm1:mixed:2',
      role: 'host',
      text: ASK,
      atMs: 20_000,
      by: 'consent',
    });
  });

  it('keeps the first time, and unticks when the check no longer says yes', () => {
    const lines = linesOf(CALL);
    const first = applyConsent(EMPTY_TICKS, checklist, consentOf(lines), lines, 20_000);
    expect(applyConsent(first, checklist, consentOf(lines), lines, 50_000).ticks.notice?.atMs).toBe(20_000);
    const corrected = linesOf(CALL.map((s) => (s.seq === 2 ? { ...s, labelOverride: HOST } : s)));
    expect(applyConsent(first, checklist, consentOf(corrected), corrected, 50_000).ticks.notice).toBeUndefined();
  });

  it('is left alone by rejudge and by answers', () => {
    const lines = linesOf(CALL);
    const state = applyConsent(EMPTY_TICKS, checklist, consentOf(lines), lines, 20_000);
    expect(rejudge(state, linesOf(CALL.slice(2))).ticks.notice).toBeDefined();
  });
});

// 023 T006 (FR-012, research R3): the confirmation at Start ticks the consent item, and nothing else does.
describe('the start tick', () => {
  const lines = linesOf([seg(1, 'host', ASK, 0), seg(2, 'lead', 'No.', 9000)]);
  const start = { status: 'yes', hostLine: null, answerLine: null, by: 'start' } as const;

  it('ticks the consent item by the confirmation, with no line, at the time it is given', () => {
    const state = applyConsent(EMPTY_TICKS, checklist, start, [], 0);
    expect(state.ticks.notice).toEqual({
      item: 'notice',
      lineId: null,
      answerLineId: null,
      role: 'host',
      text: '',
      atMs: 0,
      by: 'start',
    });
  });

  it('keeps the same tick, and its time, at every later beat', () => {
    const first = applyConsent(EMPTY_TICKS, checklist, start, [], 0);
    expect(applyConsent(first, checklist, start, lines, 60_000).ticks.notice).toBe(first.ticks.notice);
  });

  it('keeps it through a hold and a decline: the user did confirm before Start', () => {
    const first = applyConsent(EMPTY_TICKS, checklist, start, [], 0);
    const hold = { status: 'hold', hostLine: 'm1:mixed:1', answerLine: 'm1:mixed:2', sinceMs: 9000 } as const;
    const declined = { ...hold, status: 'declined' } as const;
    expect(applyConsent(first, checklist, hold, lines, 20_000, true).ticks.notice).toBe(first.ticks.notice);
    expect(applyConsent(first, checklist, declined, lines, 20_000, true).ticks.notice).toBe(first.ticks.notice);
    expect(applyConsent(EMPTY_TICKS, checklist, hold, lines, 20_000, true).ticks.notice?.by).toBe('start');
  });

  it('is never withdrawn by re-judging, and never ticked or changed by an answer', () => {
    const first = applyConsent(EMPTY_TICKS, checklist, start, [], 0);
    expect(rejudge(first, lines).ticks.notice).toBe(first.ticks.notice);
    expect(rejudge(first, lines).rejudge).toEqual([]);
    const cited = apply(first, { done: [{ item: 'notice', ref: 'L1' }] }, CALL);
    expect(cited.state.ticks.notice).toBe(first.ticks.notice);
    expect(cited.ignored).toBe(1);
  });

  it('a checklist with no consent entry ticks nothing', () => {
    expect(applyConsent(EMPTY_TICKS, { consent: null }, start, [], 0)).toBe(EMPTY_TICKS);
  });

  it('without the confirmation the 022 rule stands: the line ticks it and a change takes it away', () => {
    const asked = linesOf(CALL);
    const ticked = applyConsent(EMPTY_TICKS, checklist, consentOf(asked), asked, 20_000);
    expect(ticked.ticks.notice?.by).toBe('consent');
    expect(applyConsent(ticked, checklist, { status: 'waiting' }, asked, 30_000).ticks.notice).toBeUndefined();
  });
});

describe('mustHitOverdue reads the due states', () => {
  const lead = (seq: number, startMs: number) => seg(seq, 'lead', 'Hello.', startMs, startMs + 1000);

  it('reports a number at its minute, never an item due by the end, and the same two minutes for a version-1 file', () => {
    const v2 = parsed({
      version: 2,
      name: 'Due',
      items: [
        { id: 'a', label: 'A', who: 'host', description: 'a', mustHit: true },
        { id: 'b', label: 'B', who: 'host', description: 'b', mustHit: true, dueBy: 10 },
        { id: 'c', label: 'C', who: 'other', description: 'c', mustHit: true, dueBy: 'end' },
      ],
    });
    const lines = linesOf([lead(1, 0)]);
    expect(mustHitOverdue(v2, EMPTY_TICKS, lines, 2 * 60_000)).toEqual(['a']);
    expect(mustHitOverdue(v2, EMPTY_TICKS, lines, 10 * 60_000)).toEqual(['a', 'b']);
    expect(mustHitOverdue(v2, EMPTY_TICKS, lines, 500 * 60_000)).toEqual(['a', 'b']);
  });
});

describe('mustHitOverdue', () => {
  const lead = (seq: number, startMs: number) => seg(seq, 'lead', 'Hello.', startMs, startMs + 1000);

  it('does not run while no named other party has spoken', () => {
    const lines = linesOf([seg(1, 'host', 'Hello?', 0), seg(2, 'others', 'Hi.', 5000)]);
    expect(mustHitOverdue(checklist, EMPTY_TICKS, lines, 10_000_000)).toEqual([]);
  });

  it("starts at the first named other party's line and reports a must-hit item open two minutes later", () => {
    const lines = linesOf([seg(1, 'host', 'Hello?', 0), lead(2, 300_000)]);
    expect(mustHitOverdue(checklist, EMPTY_TICKS, lines, 300_000 + 119_999)).toEqual([]);
    expect(mustHitOverdue(checklist, EMPTY_TICKS, lines, 300_000 + 120_000)).toEqual(['notice']);
  });

  it('reports nothing once the item is ticked, and never an item that is not must-hit', () => {
    const lines = linesOf(CALL);
    const state = applyConsent(EMPTY_TICKS, checklist, consentOf(lines), lines, 20_000);
    expect(mustHitOverdue(checklist, state, lines, 10_000_000)).toEqual([]);
  });
});

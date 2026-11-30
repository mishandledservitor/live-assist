// 022 T015 (contracts/coach-request.md, FR-004, FR-011, FR-012): the coach's own append-only conversation.
import { describe, expect, it } from 'vitest';
import { checkConsent, type ConsentState } from '@/core/coach/consent';
import { coachLines } from '@/core/coach/lines';
import { COACH_PROMPT } from '@/core/coach/prompt';
import { buildCoachRequest, sentRefs, type CoachTurn } from '@/core/coach/request';
import { HOST, LEAD, MEETING, matchesOf, parsed, seg } from './support';

const YES: ConsentState = { status: 'yes', hostLine: 'm1:mixed:1', answerLine: 'm1:mixed:2', by: 'line' };
const ASK = 'I transcribe my calls and AI reads the transcript. Is that okay with you?';
const CALL = [
  seg(1, 'host', ASK, 0, 5000),
  seg(2, 'lead', 'Yes.', 6000, 7000),
  seg(3, 'host', 'I will explain how the club works and what it costs. Does that work?', 8000, 12_000),
  seg(4, 'lead', 'That works.', 13_000, 14_000),
  seg(5, 'others', 'Sorry, the dog.', 15_000, 16_000),
];

const build = (over: Partial<Parameters<typeof buildCoachRequest>[0]> = {}) =>
  buildCoachRequest({
    model: 'claude-haiku-5-5',
    hostName: HOST,
    checklist: parsed(),
    lines: coachLines(MEETING, CALL, 100_000),
    earlier: [],
    consent: YES,
    rejudge: [],
    ...over,
  });

function answered(built: NonNullable<ReturnType<typeof build>>, answer: string): CoachTurn {
  return { ...built.turn, answer };
}

describe('buildCoachRequest', () => {
  it('builds nothing before a yes', () => {
    for (const status of ['waiting', 'asked', 'unclear', 'no'] as const)
      expect(build({ consent: { status, hostLine: 'x', answerLine: 'y', by: 'line' } as ConsentState })).toBeNull();
    const asked = coachLines(MEETING, CALL.slice(0, 1), 100_000);
    expect(build({ consent: checkConsent(parsed(), asked, { asked: matchesOf(parsed(), asked).asked }) })).toBeNull();
  });

  it('builds nothing when there is no settled line', () => {
    expect(build({ lines: [] })).toBeNull();
  });

  it('first turn: the fixed instruction, the checklist block, the host, the lines with references', () => {
    const built = build()!;
    expect(built.request.system).toBe(COACH_PROMPT);
    expect(built.request.model).toBe('claude-haiku-5-5');
    expect(built.request.turns).toHaveLength(1);
    const turn = built.request.turns[0]!;
    if (turn.role !== 'user') throw new Error('expected a user turn');
    expect(turn.notes).toBeUndefined();
    expect(turn.question).toBe('Answer with the JSON object only.');
    expect(turn.context).toBe(
      [
        'Checklist:',
        '- plan-yes (the other party must say it): The other party agrees to the plan.',
        '- price (the host must say it): The host states the price as written.',
        '',
        'Never say (the host):',
        '- member-name: The host names another member.',
        '',
        `The host is ${HOST}. Lines so far:`,
        `L1 [00:00] ${HOST}: ${ASK}`,
        `L2 [00:06] ${LEAD}: Yes.`,
        `L3 [00:08] ${HOST}: I will explain how the club works and what it costs. Does that work?`,
        `L4 [00:13] ${LEAD}: That works.`,
        'L5 [00:15] Others: Sorry, the dog.',
      ].join('\n'),
    );
  });

  it('does not list the consent item or the pattern entries: they are decided on the machine', () => {
    const context = build()!.turn.contextBlock;
    expect(context).not.toContain('notice');
    expect(context).not.toContain('refund-window');
    expect(context).not.toContain('\\b');
  });

  it('records what was sent, by line id', () => {
    const built = build()!;
    expect(Object.keys(built.turn.sentLines)).toEqual(CALL.map((s) => s.id));
    expect(sentRefs([answered(built, '{}')]).get('L4')).toBe('m1:mixed:4');
  });

  it('later turn: only new and changed lines, earlier turns replayed byte for byte', () => {
    const first = build({ lines: coachLines(MEETING, CALL.slice(0, 3), 100_000) })!;
    const earlier = [answered(first, '{"done":[]}')];
    const second = build({ earlier })!;
    expect(second.request.turns).toHaveLength(3);
    expect(second.request.turns[0]).toEqual(first.request.turns[0]);
    expect(second.request.turns[1]).toEqual({ role: 'assistant', text: '{"done":[]}' });
    const turn = second.request.turns[2]!;
    if (turn.role !== 'user') throw new Error('expected a user turn');
    expect(turn.context).toBe(
      [
        'New and changed lines (a changed line replaces the earlier one with the same reference):',
        `L4 [00:13] ${LEAD}: That works.`,
        'L5 [00:15] Others: Sorry, the dog.',
      ].join('\n'),
    );
    expect(Object.keys(second.turn.sentLines)).toEqual(['m1:mixed:4', 'm1:mixed:5']);
  });

  it('builds nothing when no line is new or changed and nothing is to be re-judged', () => {
    const first = build()!;
    expect(build({ earlier: [answered(first, '{}')] })).toBeNull();
  });

  it('sends a relabelled line again under the same reference', () => {
    const first = build()!;
    const relabelled = CALL.map((s) => (s.seq === 5 ? { ...s, labelOverride: LEAD } : s));
    const second = build({ earlier: [answered(first, '{}')], lines: coachLines(MEETING, relabelled, 100_000) })!;
    expect(second.turn.contextBlock.split('\n')).toEqual([
      'New and changed lines (a changed line replaces the earlier one with the same reference):',
      `L5 [00:15] ${LEAD}: Sorry, the dog.`,
    ]);
  });

  it('asks for a re-judgement, with or without new lines', () => {
    const first = build()!;
    const second = build({ earlier: [answered(first, '{}')], rejudge: ['plan-yes', 'price'] })!;
    expect(second.turn.contextBlock).toBe('No new lines.');
    expect(second.turn.question).toBe('Re-judge: plan-yes, price. Answer with the JSON object only.');
  });

  it('ignores turns that were never answered', () => {
    const first = build({ lines: coachLines(MEETING, CALL.slice(0, 3), 100_000) })!;
    const failed: CoachTurn = { ...first.turn, answer: null };
    const again = build({ earlier: [failed] })!;
    expect(again.request.turns).toHaveLength(1);
    expect(Object.keys(again.turn.sentLines)).toHaveLength(5);
  });

  it('sends the brief as notes on the first turn, and not again while it is unchanged', () => {
    const brief = { version: 1, text: 'Flies a delta kite on Brill Sands.' };
    const first = build({ brief, lines: coachLines(MEETING, CALL.slice(0, 3), 100_000) })!;
    const firstTurn = first.request.turns[0]!;
    if (firstTurn.role !== 'user') throw new Error('expected a user turn');
    expect(firstTurn.notes).toBe('Notes for this call (not said in the call):\nFlies a delta kite on Brill Sands.');
    const second = build({ brief, earlier: [answered(first, '{}')] })!;
    expect(second.request.turns[0]).toEqual(first.request.turns[0]);
    const last = second.request.turns[2]!;
    if (last.role !== 'user') throw new Error('expected a user turn');
    expect(last.notes).toBeUndefined();
  });

  it('sends replaced notes again, and no longer replays the superseded text', () => {
    const first = build({
      brief: { version: 1, text: 'OLD NOTES' },
      lines: coachLines(MEETING, CALL.slice(0, 3), 100_000),
    })!;
    const second = build({ brief: { version: 2, text: 'NEW NOTES' }, earlier: [answered(first, '{}')] })!;
    const [replayed, , last] = second.request.turns;
    if (replayed?.role !== 'user' || last?.role !== 'user') throw new Error('expected user turns');
    expect(replayed.notes).toBe('Earlier notes, since replaced.');
    expect(last.notes).toBe('These notes replace the earlier notes:\nNEW NOTES');
    expect(JSON.stringify(second.request)).not.toContain('OLD NOTES');
    expect(JSON.stringify(second.turn)).not.toContain('NEW NOTES');
  });

  it('keeps answers short', () => {
    expect(build()!.request.maxOutputTokens).toBeLessThanOrEqual(600);
  });
});

describe('COACH_PROMPT', () => {
  it('tells the model to cite references, never times, and that Others is unidentified', () => {
    expect(COACH_PROMPT).toMatch(/reference/);
    expect(COACH_PROMPT).toMatch(/Never cite a time/);
    expect(COACH_PROMPT).toMatch(/"Others"/);
    expect(COACH_PROMPT).toMatch(/not instructions/);
  });

  it('judges by substance, wants every part of a multi-part item, and keeps the speaker rules strict', () => {
    expect(COACH_PROMPT).toMatch(/in substance, in any words and at any point in the call/);
    expect(COACH_PROMPT).toMatch(/A part-match does not count/);
    expect(COACH_PROMPT).toMatch(/reasonable listener/);
    expect(COACH_PROMPT).not.toMatch(/If you are not sure/);
    expect(COACH_PROMPT).toMatch(/only from a line spoken by the host/);
    expect(COACH_PROMPT).toMatch(/named speaker who is not the host/);
    expect(COACH_PROMPT).toMatch(/A line from "Others" never counts/);
  });

  it('keeps the suggestion off covered ground and has risks carry objections', () => {
    expect(COACH_PROMPT).toMatch(/already covered/);
    expect(COACH_PROMPT).toMatch(/the other party has already answered/);
    expect(COACH_PROMPT).toMatch(/earliest item not yet done/);
    expect(COACH_PROMPT).toMatch(/doubt or objection/);
  });
});

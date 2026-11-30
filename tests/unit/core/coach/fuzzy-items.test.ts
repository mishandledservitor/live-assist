// 023 T004 (FR-021, research R5, contracts/checklist-format.md "What does not count"): a point's description may say
// what does not count. There is no field for it; this pins the three places the words travel through. It is a
// characterisation test: it passes when written, and fails if the instruction's sentence or the description is touched.
import { describe, expect, it } from 'vitest';
import { parseChecklist } from '@/core/coach/checklist';
import { coachLines } from '@/core/coach/lines';
import { COACH_PROMPT } from '@/core/coach/prompt';
import { buildCoachRequest } from '@/core/coach/request';
import { HOST, MEETING, RAW_CHECKLIST_V2, seg } from './support';

const NOT_COUNT = "The other party agrees to a next step on a named day. Agreeing to 'talk soon' does not count.";

function build() {
  const raw = structuredClone(RAW_CHECKLIST_V2) as unknown as { items: { id: string; description: string }[] };
  raw.items.find((i) => i.id === 'next-step')!.description = NOT_COUNT;
  const result = parseChecklist(raw);
  if (!result.ok) throw new Error(result.errors.join('; '));
  const lines = coachLines(MEETING, [seg(1, 'host', 'Shall we talk on Friday?', 0, 3000)], 100_000);
  const built = buildCoachRequest({
    model: 'test-model',
    hostName: HOST,
    checklist: result.checklist,
    lines,
    earlier: [],
    consent: { status: 'yes', hostLine: null, answerLine: null, by: 'none' },
    rejudge: [],
  });
  return { result, built: built! };
}

describe('a description that says what does not count', () => {
  it('passes the validator unchanged', () => {
    const { result } = build();
    expect(result.checklist.items.find((i) => i.id === 'next-step')!.description).toBe(NOT_COUNT);
  });

  it("is in the request's first turn byte for byte, with its item id and the party that must say it", () => {
    const turn = build().built.request.turns[0]!;
    if (turn.role !== 'user') throw new Error('expected a user turn');
    expect(turn.context).toContain(`- next-step (the other party must say it): ${NOT_COUNT}`);
  });

  it('is judged under an instruction that says all of a description must be met and a part-match is not a tick', () => {
    expect(COACH_PROMPT).toContain('says something does not count, all of it must be met');
    expect(COACH_PROMPT).toContain('A part-match does not count.');
    expect(build().built.request.system).toBe(COACH_PROMPT);
  });
});

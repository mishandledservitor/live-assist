// 022 T013 (FR-007, research R6-R7): slips a pattern can decide, on the host's settled lines only.
import { describe, expect, it } from 'vitest';
import { parseChecklist, type Checklist } from '@/core/coach/checklist';
import { coachLines } from '@/core/coach/lines';
import { findSlips } from '@/core/coach/never-say';
import { MEETING, RAW_CHECKLIST, seg } from './support';

function parsed(): Checklist {
  const result = parseChecklist(structuredClone(RAW_CHECKLIST));
  if (!result.ok) throw new Error(result.errors.join('; '));
  return result.checklist;
}

const slipsIn = (...segments: ReturnType<typeof seg>[]) =>
  findSlips(parsed(), coachLines(MEETING, segments, 10_000_000));

describe('findSlips', () => {
  it('catches the wrong refund window in digits', () => {
    expect(slipsIn(seg(1, 'host', 'We refund you within 14 days.', 0))).toEqual([
      {
        entry: 'refund-window',
        label: 'Refund window',
        lineId: 'm1:mixed:1',
        correct: '30 days from the first payment',
      },
    ]);
  });

  it('catches it spoken as words, in either order', () => {
    expect(slipsIn(seg(1, 'host', 'You get a refund within fourteen days.', 0))).toHaveLength(1);
    expect(slipsIn(seg(1, 'host', 'Within Fourteen days we refund it.', 0))).toHaveLength(1);
  });

  it('does not fire on the right figure, in digits or words', () => {
    expect(slipsIn(seg(1, 'host', 'We refund it in full within 30 days.', 0))).toEqual([]);
    expect(slipsIn(seg(1, 'host', 'Within thirty days we refund it in full.', 0))).toEqual([]);
  });

  it('does not fire on an approved line', () => {
    expect(slipsIn(...RAW_CHECKLIST.approvedLines.map((text, i) => seg(i + 1, 'host', text, i * 3000)))).toEqual([]);
  });

  it("does not fire on the other party's line or an unidentified one", () => {
    expect(
      slipsIn(
        seg(1, 'lead', 'So I get a refund within fourteen days?', 0),
        seg(2, 'others', 'A refund within fourteen days.', 3000),
      ),
    ).toEqual([]);
  });

  it('carries no correct figure when the entry has none', () => {
    expect(slipsIn(seg(1, 'host', 'Think of the first month as a trial.', 0))).toEqual([
      { entry: 'trial', label: 'The word "trial"', lineId: 'm1:mixed:1', correct: null },
    ]);
  });

  it('reports one slip per entry per line, and each entry that matches', () => {
    const found = slipsIn(seg(1, 'host', 'A trial, a trial: refund in 7 days, refund in 14 days.', 0));
    expect(found.map((s) => s.entry)).toEqual(['refund-window', 'trial']);
  });

  it('never matches a described entry locally', () => {
    expect(slipsIn(seg(1, 'host', 'The host names another member.', 0))).toEqual([]);
  });

  it('follows the corrected text of a line', () => {
    const corrected = { ...seg(1, 'host', 'We refund within 14 days.', 0), textOverride: 'We refund within 30 days.' };
    expect(slipsIn(corrected)).toEqual([]);
  });
});

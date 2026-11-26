// 022 T013 (FR-007, research R6-R7): slips a pattern can decide, on the host's settled lines only.
import { describe, expect, it } from 'vitest';
import { parseChecklist, type Checklist } from '@/core/coach/checklist';
import { coachLines } from '@/core/coach/lines';
import type { LineMatches } from '@/core/coach/match';
import { findSlips } from '@/core/coach/never-say';
import { MEETING, RAW_CHECKLIST, matchesOf, seg } from './support';

function parsed(): Checklist {
  const result = parseChecklist(structuredClone(RAW_CHECKLIST));
  if (!result.ok) throw new Error(result.errors.join('; '));
  return result.checklist;
}

const slipsIn = (...segments: ReturnType<typeof seg>[]) => {
  const checklist = parsed();
  const lines = coachLines(MEETING, segments, 10_000_000);
  return findSlips(checklist, lines, matchesOf(checklist, lines));
};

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

// 023 T006 (research R11): findSlips reads the matches the matcher worker found and runs no pattern itself.
describe('findSlips from matches', () => {
  const checklist = parsed();
  const lines = coachLines(
    MEETING,
    [
      seg(1, 'host', 'A trial, and a refund in 14 days.', 0),
      seg(2, 'lead', 'A refund in 14 days?', 4000),
      seg(3, 'others', 'Another trial.', 8000),
    ],
    10_000_000,
  );
  const none: LineMatches = { slips: [], asked: [], off: [], consentOff: false };

  it('finds nothing without matches, whatever the lines say: it compiles and runs no pattern', () => {
    expect(findSlips(checklist, lines, none)).toEqual([]);
  });

  it('gives one slip per entry per line, in line order then the checklist’s entry order, whatever order the matches come in', () => {
    const slips = [
      { entry: 'trial', lineId: 'm1:mixed:1' },
      { entry: 'refund-window', lineId: 'm1:mixed:1' },
      { entry: 'trial', lineId: 'm1:mixed:1' },
    ];
    expect(findSlips(checklist, lines, { ...none, slips }).map((s) => s.entry)).toEqual(['refund-window', 'trial']);
  });

  it('still counts only the user’s settled lines now, and only entries the checklist has as patterns', () => {
    const slips = [
      { entry: 'trial', lineId: 'm1:mixed:2' },
      { entry: 'trial', lineId: 'm1:mixed:3' },
      { entry: 'trial', lineId: 'm1:mixed:99' },
      { entry: 'member-name', lineId: 'm1:mixed:1' },
      { entry: 'no-such-entry', lineId: 'm1:mixed:1' },
    ];
    expect(findSlips(checklist, lines, { ...none, slips })).toEqual([]);
  });

  it('keeps what an entry found before it was switched off', () => {
    const slips = [{ entry: 'trial', lineId: 'm1:mixed:1' }];
    const matches: LineMatches = { ...none, slips, off: ['trial'] };
    expect(findSlips(checklist, lines, matches)).toHaveLength(1);
  });
});

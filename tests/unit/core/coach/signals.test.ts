// 023 T010 (FR-042, FR-043, research R12): the two observations shown after a call, computed on the machine.
import { describe, expect, it } from 'vitest';
import { coachLines, type CoachLine } from '@/core/coach/lines';
import { callSignals } from '@/core/coach/signals';
import type { TranscriptSegment } from '@/core/transcript/model';
import { MEETING, seg } from './support';

const words = (n: number) => Array.from({ length: n }, () => 'word').join(' ');
const linesOf = (segments: TranscriptSegment[]): CoachLine[] => coachLines(MEETING, segments, 1e9);
/** A call where the host speaks `host` words and the named other party speaks `other` words, nothing unidentified. */
const shareCall = (host: number, other: number) =>
  linesOf([seg(1, 'host', words(host), 0, 5000), seg(2, 'lead', words(other), 6000, 9000)]);

describe('callSignals: the share of words', () => {
  it.each([
    [59, 41, null],
    [60, 40, null],
    [61, 39, 61],
    [90, 10, 90],
  ])('host %i words, other %i: %j', (host, other, share) => {
    expect(callSignals(shareCall(host, other)).hostShare).toBe(share);
  });

  it('rounds to a whole percentage', () => {
    expect(callSignals(shareCall(2, 1)).hostShare).toBe(67);
  });

  it('counts only lines with an identified speaker, and is null when they hold under 80% of all words', () => {
    // 80 identified words (65 host) and 20 unidentified: exactly 80% identified, so the share shows.
    const at80 = linesOf([
      seg(1, 'host', words(65), 0),
      seg(2, 'lead', words(15), 10_000),
      seg(3, 'others', words(20), 20_000),
    ]);
    expect(callSignals(at80).hostShare).toBe(81);
    const under = linesOf([
      seg(1, 'host', words(65), 0),
      seg(2, 'lead', words(14), 10_000),
      seg(3, 'others', words(21), 20_000),
    ]);
    expect(callSignals(under).hostShare).toBeNull();
  });

  it('is null when no named other party spoke, even if the host holds every identified word', () => {
    expect(callSignals(linesOf([seg(1, 'host', words(50), 0)])).hostShare).toBeNull();
    expect(
      callSignals(linesOf([seg(1, 'host', words(50), 0), seg(2, 'others', words(5), 60_000)])).hostShare,
    ).toBeNull();
  });

  it('is null for a call with no words', () => {
    expect(callSignals([]).hostShare).toBeNull();
    expect(callSignals(linesOf([seg(1, 'host', ' ', 0)])).hostShare).toBeNull();
  });
});

describe('callSignals: questions bunched early', () => {
  /** The named other party speaks from 0 to 90 s, so the first third ends at 30 s. Questions are the host's. */
  const callWith = (questionStartsSec: number[]) =>
    linesOf([
      seg(1, 'lead', 'Hello.', 0, 1000),
      ...questionStartsSec.map((s, i) => seg(10 + i, 'host', 'Is that right?', s * 1000, s * 1000 + 1000)),
      seg(99, 'lead', 'Goodbye.', 89_000, 90_000),
    ]);

  it('is false with five questions, however early', () => {
    expect(callSignals(callWith([1, 2, 3, 4, 5])).questionsBunched).toBe(false);
  });

  it('is false with six questions spread across the call', () => {
    expect(callSignals(callWith([5, 20, 35, 50, 65, 80])).questionsBunched).toBe(false);
  });

  it('is false when exactly half are early, and true when more than half are', () => {
    expect(callSignals(callWith([2, 4, 6, 40, 50, 60])).questionsBunched).toBe(false);
    expect(callSignals(callWith([2, 4, 6, 8, 50, 60])).questionsBunched).toBe(true);
  });

  it('is true with six questions bunched in the first third', () => {
    expect(callSignals(callWith([2, 4, 6, 8, 10, 12])).questionsBunched).toBe(true);
  });

  it('counts each sentence that ends in a question mark, several on one line, and nothing else', () => {
    const lines = linesOf([
      seg(1, 'lead', 'Hello.', 0, 1000),
      seg(2, 'host', 'Is it? Really? Are you sure? Ok? Well? Fine?', 2000, 8000),
      seg(3, 'lead', 'Bye.', 89_000, 90_000),
    ]);
    expect(callSignals(lines).questionsBunched).toBe(true);
    const statements = linesOf([
      seg(1, 'lead', 'Hello.', 0, 1000),
      seg(2, 'host', 'It is. Really. You are sure. Ok. Well. Fine.', 2000, 8000),
      seg(3, 'lead', 'Bye.', 89_000, 90_000),
    ]);
    expect(callSignals(statements).questionsBunched).toBe(false);
  });

  it("ignores the other party's questions", () => {
    const lines = linesOf([
      ...[1, 2, 3, 4, 5, 6].map((s) => seg(s, 'lead', 'Really?', s * 1000, s * 1000 + 500)),
      seg(9, 'lead', 'Bye.', 89_000, 90_000),
    ]);
    expect(callSignals(lines).questionsBunched).toBe(false);
  });

  it('is false with no named other party, however many questions the host asks', () => {
    const lines = linesOf([1, 2, 3, 4, 5, 6, 7].map((s) => seg(s, 'host', 'Anyone there?', s * 1000, s * 1000 + 500)));
    expect(callSignals(lines).questionsBunched).toBe(false);
    const unnamed = linesOf([
      ...[1, 2, 3, 4, 5, 6].map((s) => seg(s, 'host', 'Anyone there?', s * 1000, s * 1000 + 500)),
      seg(9, 'others', 'Yes.', 89_000, 90_000),
    ]);
    expect(callSignals(unnamed).questionsBunched).toBe(false);
  });
});

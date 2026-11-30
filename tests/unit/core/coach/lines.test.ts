// 022 T007 (research R1-R3, FR-009, FR-010): who spoke, which lines are settled, and how a line is referred to.
import { describe, expect, it } from 'vitest';
import { coachLines, lineRef, speakerRole } from '@/core/coach/lines';
import { ATTRIBUTION } from '@/core/speakers/attribution';
import { HOST, LEAD, MEETING, seg } from './support';

const DEADLINE = ATTRIBUTION.RESOLVE_DEADLINE_MS;

describe('speakerRole', () => {
  it("is host for Meet's self label", () => {
    expect(speakerRole(seg(1, 'host', 'Hello.', 0), MEETING)).toBe('host');
  });

  it('is other for a caption name', () => {
    expect(speakerRole(seg(1, 'lead', 'Hi.', 0), MEETING)).toBe('other');
  });

  it('is unknown for Others and for a pending line', () => {
    expect(speakerRole(seg(1, 'others', 'Hi.', 0), MEETING)).toBe('unknown');
    expect(speakerRole(seg(1, 'pending', 'Hi.', 0), MEETING)).toBe('unknown');
  });

  it("follows a correction by hand: to the user's name is host, to another name is other", () => {
    expect(speakerRole({ ...seg(1, 'others', 'Hi.', 0), labelOverride: ` ${HOST.toUpperCase()} ` }, MEETING)).toBe(
      'host',
    );
    expect(speakerRole({ ...seg(1, 'host', 'Hi.', 0), labelOverride: LEAD }, MEETING)).toBe('other');
  });

  it('keeps the host after the self label is renamed', () => {
    const meeting = { userName: HOST, speakerRenames: { self: { name: 'D. Whitlock', origin: 'manual' as const } } };
    expect(speakerRole(seg(1, 'host', 'Hi.', 0), meeting)).toBe('host');
  });
});

describe('lineRef', () => {
  it('is the sequence number, with the piece suffix for a split piece', () => {
    expect(lineRef('m1:mixed:12')).toBe('L12');
    expect(lineRef('m1:mixed:12.w5')).toBe('L12.w5');
  });
});

describe('coachLines', () => {
  const segments = [
    seg(2, 'lead', 'Yes, that works.', 5000, 7000),
    seg(1, 'host', 'Does that\nwork?', 1000, 4000),
    seg(3, 'others', 'Sorry, go on.', 8000, 9000),
    seg(4, 'pending', 'Not yet named.', 9500, 10_000),
  ];

  it('keeps only lines past the resolve deadline, in transcript order', () => {
    expect(coachLines(MEETING, segments, 4000 + DEADLINE - 1)).toEqual([]);
    expect(coachLines(MEETING, segments, 4000 + DEADLINE).map((l) => l.ref)).toEqual(['L1']);
    expect(coachLines(MEETING, segments, 9000 + DEADLINE).map((l) => l.ref)).toEqual(['L1', 'L2', 'L3']);
  });

  it('takes the time a line needs to settle as a fourth argument (023 T018: the e2e build shortens it), 10 seconds by default', () => {
    expect(coachLines(MEETING, segments, 4000 + 1000, 1000).map((l) => l.ref)).toEqual(['L1']);
    expect(coachLines(MEETING, segments, 4000 + 999, 1000)).toEqual([]);
    expect(coachLines(MEETING, segments, 4000 + DEADLINE).map((l) => l.ref)).toEqual(['L1']);
  });

  it('never returns a pending line, however old', () => {
    expect(coachLines(MEETING, segments, 10_000_000).map((l) => l.ref)).toEqual(['L1', 'L2', 'L3']);
  });

  it('renders the reference, the time, the name and the text on one line; an unidentified speaker is Others', () => {
    const lines = coachLines(MEETING, segments, 10_000_000);
    expect(lines[0]).toMatchObject({ id: 'm1:mixed:1', role: 'host', rendered: `L1 [00:01] ${HOST}: Does that work?` });
    expect(lines[1]).toMatchObject({ role: 'other', rendered: `L2 [00:05] ${LEAD}: Yes, that works.` });
    expect(lines[2]).toMatchObject({ role: 'unknown', rendered: 'L3 [00:08] Others: Sorry, go on.' });
  });

  it("uses the user's correction of the text", () => {
    const corrected = [{ ...seg(1, 'host', 'Does that work?', 0, 1000), textOverride: 'Does that plan work?' }];
    expect(coachLines(MEETING, corrected, 1000 + DEADLINE)[0]!.text).toBe('Does that plan work?');
  });

  it('keeps two lines that start in the same second apart', () => {
    const same = [seg(7, 'host', 'Does that work?', 41_000, 42_000), seg(8, 'lead', 'Yes.', 41_600, 42_200)];
    const lines = coachLines(MEETING, same, 100_000);
    expect(lines.map((l) => l.rendered)).toEqual([`L7 [00:41] ${HOST}: Does that work?`, `L8 [00:41] ${LEAD}: Yes.`]);
  });
});

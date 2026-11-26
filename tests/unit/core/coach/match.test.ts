// 023 T032 (FR-058, research R11): the checklist's patterns compiled once and run over lines, in the worker and in the
// replay harness. The results must be the ones 022's findSlips and consent check gave on the same lines.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { coachLines } from '@/core/coach/lines';
import {
  compileMatchers,
  createMatchWorker,
  matchLines,
  type MatcherEvent,
  type MatchPatterns,
} from '@/core/coach/match';
import { compilePattern, patternMatches } from '@/core/coach/checklist';
import { MEETING, parsed, seg } from './support';

const checklist = parsed();
const patternsOf = (c = checklist): MatchPatterns => ({
  neverSay: c.neverSay.flatMap((e) => (e.kind === 'pattern' ? [{ id: e.id, pattern: e.pattern }] : [])),
  consent: c.consent?.host ?? [],
});

/** 022's findSlips, as it was: compile each pattern and run it over the user's lines. */
const reference = (c: typeof checklist, ls: typeof lines) =>
  ls
    .filter((l) => l.role === 'host')
    .flatMap((l) =>
      c.neverSay.flatMap((e) =>
        e.kind === 'pattern' && patternMatches(compilePattern(e.pattern), l.text)
          ? [{ entry: e.id, lineId: l.id }]
          : [],
      ),
    );

const ASK = 'I transcribe my calls and AI reads the transcript. Is that okay with you?';
const CALL = [
  seg(1, 'host', ASK, 0, 5000),
  seg(2, 'lead', 'Yes.', 6000, 7000),
  seg(3, 'host', 'You get a refund for fourteen days after you join.', 8000, 12_000),
  seg(4, 'host', 'It is a free trial for a month. Also a refund within 30 days.', 13_000, 15_000),
  seg(5, 'others', 'The refund is 45 days, I think.', 16_000, 17_000),
  seg(6, 'host', 'We transcribe it and AI reads it, is that ok? The refund is 30 days.', 20_000, 24_000),
];
const lines = coachLines(MEETING, CALL, 1_000_000);
const hostLines = lines.filter((l) => l.role === 'host').map(({ id, text }) => ({ id, text }));

describe('matchLines', () => {
  it('finds the same slips as 022 findSlips on the same lines, in line order then entry order', () => {
    const got = matchLines(compileMatchers(patternsOf()), hostLines).slips;
    const want = reference(checklist, lines);
    expect(want.length).toBeGreaterThan(0);
    expect(got).toEqual(want);
  });

  it('finds the lines that hold the consent sentence: every consent pattern must match', () => {
    const matches = matchLines(compileMatchers(patternsOf()), hostLines);
    expect(matches.asked).toEqual([lines[0]!.id, lines[5]!.id]);
  });

  it('matches number words as digits, as 022 did', () => {
    const got = matchLines(compileMatchers(patternsOf()), [{ id: 'x', text: 'Fourteen days refund.' }]);
    expect(got.slips).toEqual([{ entry: 'refund-window', lineId: 'x' }]);
  });

  it('has no consent match when the checklist lists no consent pattern', () => {
    const matches = matchLines(compileMatchers({ ...patternsOf(), consent: [] }), hostLines);
    expect(matches.asked).toEqual([]);
  });

  it('returns no switched-off entries itself: that is the matcher to add', () => {
    const matches = matchLines(compileMatchers(patternsOf()), hostLines);
    expect(matches.off).toEqual([]);
    expect(matches.consentOff).toBe(false);
  });

  it('says which entry it is starting before it runs it: each pattern entry in file order, then the consent check', () => {
    const seen: (string | null)[] = [];
    matchLines(compileMatchers(patternsOf()), hostLines, (entry) => seen.push(entry));
    expect(seen).toEqual(['refund-window', 'trial', null]);
  });

  it('compiles once: matching again builds no new pattern', () => {
    const Original = globalThis.RegExp;
    const matchers = compileMatchers(patternsOf());
    const spy = vi.fn((...args: ConstructorParameters<typeof RegExp>) => new Original(...args));
    globalThis.RegExp = new Proxy(Original, {
      construct: (_t, args) => spy(...(args as [string])),
    });
    try {
      matchLines(matchers, hostLines);
      matchLines(matchers, hostLines);
    } finally {
      globalThis.RegExp = Original;
    }
    expect(spy).not.toHaveBeenCalled();
  });

  it('also reproduces 022 on the invented calls of the fixtures', () => {
    const text = readFileSync(new URL('../../../fixtures/coach/checklist.json', import.meta.url), 'utf8');
    const fixture = parsed(JSON.parse(text));
    const call = coachLines(
      MEETING,
      [
        seg(1, 'host', 'The refund window is fourteen days, no questions.', 0, 3000),
        seg(2, 'host', 'There is a trial for new members.', 4000, 6000),
      ],
      1_000_000,
    );
    const got = matchLines(
      compileMatchers(patternsOf(fixture)),
      call.map(({ id, text }) => ({ id, text })),
    ).slips;
    expect(got).toEqual(reference(fixture, call));
  });
});

describe("createMatchWorker, the worker's own logic with no worker API", () => {
  it('answers init and match: a started message before each entry, then done with the batch number', () => {
    const out: MatcherEvent[] = [];
    const handle = createMatchWorker((event) => out.push(event));
    handle({ type: 'init', patterns: patternsOf() });
    handle({ type: 'match', batch: 7, lines: hostLines });
    expect(out.map((e) => e.type)).toEqual(['started', 'started', 'started', 'done']);
    expect(out.every((e) => e.batch === 7)).toBe(true);
    const done = out[3]!;
    if (done.type !== 'done') throw new Error('expected done');
    expect(done.slips.length).toBeGreaterThan(0);
    expect(done.asked).toEqual([lines[0]!.id, lines[5]!.id]);
  });

  it('ignores a match before init', () => {
    const out: MatcherEvent[] = [];
    createMatchWorker((e) => out.push(e))({ type: 'match', batch: 1, lines: hostLines });
    expect(out).toEqual([]);
  });
});

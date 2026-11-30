// 023 T034 (FR-060, research R15): what each owner may write. A change names the fields of its owner and nothing else:
// a command cannot write the run or consent, a beat cannot write the switch or the phase. This is held by the types
// (the @ts-expect-error lines fail the typecheck the day the types let it through) and again when the change is applied.
import { describe, expect, it } from 'vitest';
import { BEAT_FIELDS, beatChange, COMMAND_FIELDS, commandChange, STOP_FIELDS, stopChange } from '@/core/coach/changes';
import { NEW_RUN } from '@/core/coach/record';
import { storedCoachRecord } from '../../../support/stored-meetings';

const record = () => storedCoachRecord('m1');
const withDoubt = () =>
  storedCoachRecord('m1', {
    ticks: {
      ticks: {},
      rejudge: [],
      judgedSlips: [],
      doubts: [
        { key: 'a', text: 'One.', lineId: 'l1', lineText: 'x', atMs: 1, dealtWith: false },
        { key: 'b', text: 'Two.', lineId: 'l2', lineText: 'y', atMs: 2, dealtWith: false },
      ],
    },
  });

describe('the fields each owner may write', () => {
  it('are the three lists of data-model.md "Who owns what"', () => {
    expect([...BEAT_FIELDS].sort()).toEqual(
      [
        'checkedUntilMs',
        'consent',
        'consentOff',
        'counts',
        'inFlight',
        'model',
        'overdue',
        'patternSlips',
        'patternsOff',
        'provider',
        'run',
        'suggestion',
        'ticks',
        'turns',
        'usage',
      ].sort(),
    );
    expect([...COMMAND_FIELDS].sort()).toEqual(
      ['dismissedSlip', 'hostRuling', 'inFlight', 'retryAskedAt', 'switch', 'switchedOffAtMs'].sort(),
    );
    expect([...STOP_FIELDS].sort()).toEqual(['closingAt', 'final', 'inFlight', 'phase', 'turns', 'unchecked'].sort());
  });
});

describe('a beat’s change', () => {
  it('writes its own fields and leaves every other field as it was', () => {
    const before = record();
    const next = beatChange(() => ({
      counts: { ...before.counts, readable: 3 },
      run: { ...NEW_RUN, notReadable: 2 },
    })).apply(before);
    expect(next?.counts.readable).toBe(3);
    expect(next?.run.notReadable).toBe(2);
    expect({ ...next, counts: before.counts, run: before.run }).toEqual(before);
  });

  it('cannot write the switch or the phase: not by its types and not when applied', () => {
    // @ts-expect-error the switch belongs to the commands
    const sneaky = beatChange(() => ({ switch: 'off' }));
    expect(() => sneaky.apply(record())).toThrow(/switch/);
    // @ts-expect-error the phase belongs to Stop
    const phase = beatChange(() => ({ phase: 'ended' }));
    expect(() => phase.apply(record())).toThrow(/phase/);
  });

  it('writes nothing when it has nothing to change', () => {
    expect(beatChange(() => null).apply(record())).toBeNull();
    expect(beatChange(() => ({})).apply(record())).toBeNull();
    const before = record();
    expect(beatChange(() => ({ counts: { ...before.counts } })).apply(before)).toBeNull();
  });
});

describe('a command’s change', () => {
  it('writes the switch, the ruling, the retry request and the dismissal', () => {
    const next = commandChange(() => ({
      switch: 'off',
      switchedOffAtMs: 4_000,
      retryAskedAt: 9,
      hostRuling: { answer: 'agreed', hostLine: 'a', answerLine: 'b' },
      dismissedSlip: { entry: 'e', lineId: 'l' },
    })).apply(record());
    expect(next).toMatchObject({
      switch: 'off',
      switchedOffAtMs: 4_000,
      retryAskedAt: 9,
      dismissedSlip: { entry: 'e' },
    });
    expect(next?.hostRuling?.answer).toBe('agreed');
  });

  it('may clear the request in flight when it switches Coach off, and write nothing else into it', () => {
    const flying = storedCoachRecord('m1', { inFlight: { token: 't', since: 1 } });
    const next = commandChange(() => ({ switch: 'off', inFlight: null })).apply(flying);
    expect(next).toMatchObject({ switch: 'off', inFlight: null });
    // @ts-expect-error a command only ever clears it
    const sets = commandChange(() => ({ inFlight: { token: 'mine', since: 2 } }));
    expect(() => sets.apply(flying)).toThrow(/inFlight/);
  });

  it('cannot write the run or consent: not by its types and not when applied', () => {
    // @ts-expect-error the run belongs to the beat
    const run = commandChange(() => ({ run: NEW_RUN }));
    expect(() => run.apply(record())).toThrow(/run/);
    const consent = commandChange(() => ({
      // @ts-expect-error consent belongs to the beat
      consent: { state: 'yes', sinceMs: null, hostLine: null, answerLine: null },
    }));
    expect(() => consent.apply(record())).toThrow(/consent/);
    // @ts-expect-error nor the ticks as a whole
    const ticks = commandChange(() => ({ ticks: record().ticks }));
    expect(() => ticks.apply(record())).toThrow(/ticks/);
  });

  it('marks one doubt dealt with and touches nothing else of the ticks', () => {
    const before = withDoubt();
    const next = commandChange(() => ({ doubt: { key: 'b', dealtWith: true } })).apply(before);
    expect(next?.ticks.doubts.map((d) => [d.key, d.dealtWith])).toEqual([
      ['a', false],
      ['b', true],
    ]);
    expect(next?.ticks.ticks).toBe(before.ticks.ticks);
    const back = commandChange(() => ({ doubt: { key: 'b', dealtWith: false } })).apply(next!);
    expect(back?.ticks.doubts[1]?.dealtWith).toBe(false);
  });

  it('a doubt that is not there, or already as asked, is no change', () => {
    expect(commandChange(() => ({ doubt: { key: 'zzz', dealtWith: true } })).apply(withDoubt())).toBeNull();
    expect(commandChange(() => ({ doubt: { key: 'a', dealtWith: false } })).apply(withDoubt())).toBeNull();
  });
});

describe('Stop’s change', () => {
  it('writes the phase, the reason, the final state and removes the conversation', () => {
    const next = stopChange(() => ({ phase: 'closing', closingAt: 7, inFlight: null, turns: [] })).apply(
      storedCoachRecord('m1', { inFlight: { token: 't', since: 1 } }),
    );
    expect(next).toMatchObject({ phase: 'closing', closingAt: 7, inFlight: null, turns: [] });
  });

  it('cannot write the ticks, the run or the switch', () => {
    // @ts-expect-error ticks belong to the beat
    const ticks = stopChange(() => ({ ticks: record().ticks }));
    expect(() => ticks.apply(record())).toThrow(/ticks/);
    // @ts-expect-error the switch belongs to the commands
    const off = stopChange(() => ({ switch: 'off' }));
    expect(() => off.apply(record())).toThrow(/switch/);
  });
});

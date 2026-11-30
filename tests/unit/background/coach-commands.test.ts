// 023 T017 (FR-005, FR-009, FR-012 to FR-015, FR-020, FR-039, FR-040, FR-051; contracts/coach-messages.md): the panel's nine
// commands. Each change is one `update` to a field the commands own; each for a meeting that has ended closes a stale record
// first; none ever causes a request. Everything here is invented.
import { describe, expect, it } from 'vitest';
import { stopChange } from '@/core/coach/changes';
import { MAX_PATTERN_CHARS } from '@/core/coach/import';
import type { CoachRecord } from '@/core/coach/record';
import { createCoachCommands, type CoachCommand } from '@/entrypoints/background/coach-commands';
import { CoachChecklistStore, type StoredChecklist } from '@/storage/coach-checklist-store';
import { FakeStorageArea } from '../../support/fake-chrome-storage';
import {
  answerText,
  coachSession,
  deferred,
  endMeeting,
  flush,
  freshRecord,
  HELD_CALL,
  stored,
  world,
  type World,
} from '../../support/coach-world';
import { RAW_CHECKLIST, RAW_CHECKLIST_V2 } from '../core/coach/support';

const ID = 'm1';

function commandsFor(w: World, checklists = new CoachChecklistStore(new FakeStorageArea())) {
  const session = coachSession(w);
  const commands = createCoachCommands({
    session,
    records: w.store,
    checklists,
    meetings: { getMeeting: () => Promise.resolve(structuredClone(w.meeting)) },
    now: w.now,
  });
  return { session, commands, checklists };
}
const run = (c: ReturnType<typeof commandsFor>, command: CoachCommand) => c.commands.handle(command);

const seed = (w: World, over: Partial<CoachRecord> = {}) => void w.store.map.set(ID, freshRecord(over));
const setCmd = (on: boolean) => ({ type: 'coach/set', meetingId: ID, on }) as const;
const file = (raw: unknown) => JSON.stringify(raw);

describe('the checklist commands (FR-005, FR-006)', () => {
  it('import: stores a good file whole and replies with its name, its number of points and the date', async () => {
    const w = world();
    const c = commandsFor(w);
    const reply = await run(c, { type: 'coach/import-checklist', fileName: 'kite.json', text: file(RAW_CHECKLIST) });
    expect(reply).toEqual({ ok: true, name: 'Kite club sales call', items: 3, importedAt: w.now() });
    const kept = (await c.checklists.get()) as StoredChecklist;
    expect(kept.fileName).toBe('kite.json');
    expect(kept.checklist.items).toHaveLength(3);
  });

  it('import: a refused file lists every problem, stores nothing and leaves the earlier checklist', async () => {
    const w = world();
    const c = commandsFor(w);
    await run(c, { type: 'coach/import-checklist', fileName: 'kite.json', text: file(RAW_CHECKLIST_V2) });
    const bad = { ...structuredClone(RAW_CHECKLIST), name: '', items: [] };
    const reply = (await run(c, { type: 'coach/import-checklist', fileName: 'bad.json', text: file(bad) })) as {
      ok: boolean;
      errors: string[];
    };
    expect(reply.ok).toBe(false);
    expect(reply.errors.length).toBeGreaterThanOrEqual(2);
    expect((await c.checklists.get())?.fileName).toBe('kite.json');
  });

  it('import: checks size, count and pattern length again, because the panel is not trusted', async () => {
    const w = world();
    const c = commandsFor(w);
    const long = {
      ...structuredClone(RAW_CHECKLIST),
      neverSay: [{ id: 'x', label: 'X', pattern: 'a'.repeat(MAX_PATTERN_CHARS + 1) }],
    };
    expect(await run(c, { type: 'coach/import-checklist', fileName: 'long.json', text: file(long) })).toMatchObject({
      ok: false,
    });
    expect(
      await run(c, { type: 'coach/import-checklist', fileName: 'big.json', text: 'x'.repeat(100_001) }),
    ).toMatchObject({ ok: false });
    expect(await c.checklists.get()).toBeNull();
  });

  it('import: runs no pattern, so a file whose pattern never finishes costs the service worker nothing', async () => {
    const w = world();
    const c = commandsFor(w);
    const hostile = {
      ...structuredClone(RAW_CHECKLIST),
      approvedLines: [],
      neverSay: [{ id: 'slow', label: 'Slow', pattern: '(\\w+\\s?)+$' }],
    };
    const began = performance.now();
    const reply = await run(c, { type: 'coach/import-checklist', fileName: 'slow.json', text: file(hostile) });
    // The panel's worker is what refuses such a file (T033); this side only checks shape, and is not held by it.
    expect(reply).toMatchObject({ ok: true });
    expect(performance.now() - began).toBeLessThan(200);
  });

  it('remove and info', async () => {
    const w = world();
    const c = commandsFor(w);
    expect(await run(c, { type: 'coach/checklist-info' })).toBeNull();
    await run(c, { type: 'coach/import-checklist', fileName: 'kite.json', text: file(RAW_CHECKLIST) });
    expect(await run(c, { type: 'coach/checklist-info' })).toEqual({
      name: 'Kite club sales call',
      items: 3,
      importedAt: w.now(),
    });
    expect(await run(c, { type: 'coach/remove-checklist' })).toEqual({ ok: true });
    expect(await run(c, { type: 'coach/checklist-info' })).toBeNull();
  });

  it('removing the checklist changes no stored record (FR-045)', async () => {
    const w = world();
    seed(w);
    const c = commandsFor(w);
    await run(c, { type: 'coach/import-checklist', fileName: 'kite.json', text: file(RAW_CHECKLIST) });
    const before = JSON.stringify(stored(w));
    await run(c, { type: 'coach/remove-checklist' });
    expect(JSON.stringify(stored(w))).toBe(before);
  });
});

describe('coach/set (FR-015)', () => {
  it('off: one update to the switch, abandoning the request in flight, which is no failure', async () => {
    const w = world();
    seed(w);
    const c = commandsFor(w);
    const gate = deferred<string>();
    w.provider.then({ kind: 'gate', gate: gate.promise });
    const beat = c.session.beat(ID, w.matches());
    await flush();
    const writes = w.store.writes;
    const view = await run(c, setCmd(false));
    expect(view).toMatchObject({ status: 'off' });
    expect(w.store.writes).toBe(writes + 1);
    expect(stored(w)).toMatchObject({ switch: 'off', inFlight: null, switchedOffAtMs: 40_000 });
    expect(w.provider.signals[0]?.aborted).toBe(true);
    await beat;
    expect(stored(w).counts).toMatchObject({ failures: 0, readable: 0 });
    expect(stored(w).run.notReadable).toBe(0);
    gate.resolve(answerText());
  });

  it('a switch-off whose reply is slow never aborts a request made after Coach was switched on again', async () => {
    const w = world();
    seed(w);
    const first = commandsFor(w);
    const hold = deferred<void>();
    // The first command's view is read late: everything below happens between its update and its reply.
    const slowView: typeof first.session.view = async (id) => {
      await hold.promise;
      return first.session.view(id);
    };
    const slow = createCoachCommands({
      session: { ...first.session, view: slowView },
      records: w.store,
      checklists: first.checklists,
      meetings: { getMeeting: () => Promise.resolve(structuredClone(w.meeting)) },
      now: w.now,
    });
    const gate = deferred<string>();
    w.provider.then({ kind: 'gate', gate: gate.promise });
    const beatA = first.session.beat(ID, w.matches());
    await flush();
    const off = slow.handle(setCmd(false));
    await flush();
    expect(stored(w).switch).toBe('off');
    // Abandoned when the switch-off applied, not when its reply is made.
    const abandonedOnApply = w.provider.signals[0]?.aborted;
    // On again, and the next beat makes a new request.
    await run(first, setCmd(true));
    const second = deferred<string>();
    w.provider.then({ kind: 'gate', gate: second.promise });
    const beatB = first.session.beat(ID, w.matches());
    await flush();
    expect(w.provider.requests).toHaveLength(2);
    hold.resolve();
    await off;
    await flush();
    expect(w.provider.signals[1]?.aborted).toBe(false);
    expect(w.provider.signals[0]?.aborted).toBe(true);
    expect(abandonedOnApply).toBe(true);
    second.resolve(answerText());
    await beatB;
    await beatA;
    expect(stored(w).inFlight).toBeNull();
    expect(stored(w).counts.readable).toBe(1);
    gate.resolve(answerText());
  });

  it('on again resumes; on after the other party declined is refused and the view comes back unchanged', async () => {
    const w = world();
    seed(w, { switch: 'off', switchedOffAtMs: 5_000 });
    const c = commandsFor(w);
    expect(await run(c, setCmd(true))).toMatchObject({ status: 'on' });
    expect(stored(w).switch).toBe('on');

    seed(w, { consent: { state: 'declined', sinceMs: 1, hostLine: 'a', answerLine: 'b' }, switch: 'off' });
    const refused = await run(c, setCmd(true));
    expect(refused).toMatchObject({ status: 'declined' });
    expect(stored(w).switch).toBe('off');
  });

  it('on a closed record is refused', async () => {
    const w = world();
    seed(w, { phase: 'ended', switch: 'off' });
    endMeeting(w);
    const c = commandsFor(w);
    expect(await run(c, setCmd(true))).toMatchObject({ status: 'ended' });
    expect(stored(w).switch).toBe('off');
    expect(await run(c, setCmd(false))).toMatchObject({ status: 'ended' });
  });

  it('makes no request, ever', async () => {
    const w = world();
    seed(w);
    const c = commandsFor(w);
    await run(c, setCmd(false));
    await run(c, setCmd(true));
    expect(w.provider.requests).toHaveLength(0);
  });

  it('a meeting that has no record answers null', async () => {
    const w = world();
    expect(await run(commandsFor(w), setCmd(false))).toBeNull();
  });
});

describe('coach/ruling (FR-014)', () => {
  it('stores the ruling for the pair of lines the hold names, and only while consent is held', async () => {
    const w = world({ segments: HELD_CALL });
    seed(w, { consent: { state: 'hold', sinceMs: 25_000, hostLine: 'm1:mixed:6', answerLine: 'm1:mixed:7' } });
    const c = commandsFor(w);
    await run(c, { type: 'coach/ruling', meetingId: ID, answer: 'agreed' });
    expect(stored(w).hostRuling).toEqual({ answer: 'agreed', hostLine: 'm1:mixed:6', answerLine: 'm1:mixed:7' });
  });

  it('is ignored when nothing is held', async () => {
    const w = world();
    seed(w);
    const c = commandsFor(w);
    expect(await run(c, { type: 'coach/ruling', meetingId: ID, answer: 'declined' })).toMatchObject({ status: 'on' });
    expect(stored(w).hostRuling).toBeNull();
  });

  it('the next beat reads it: agreed lets the call go on, with no request made by the command itself', async () => {
    const w = world({ segments: HELD_CALL });
    seed(w, { consent: { state: 'hold', sinceMs: 25_000, hostLine: 'm1:mixed:6', answerLine: 'm1:mixed:7' } });
    const c = commandsFor(w);
    await run(c, { type: 'coach/ruling', meetingId: ID, answer: 'agreed' });
    expect(w.provider.requests).toHaveLength(0);
    await c.session.beat(ID, w.matches());
    expect(stored(w).consent.state).toBe('yes');
    expect(w.provider.requests).toHaveLength(1);
  });
});

describe('coach/doubt and coach/dismiss-slip (FR-040)', () => {
  const doubt = {
    key: 'm1:mixed:4 monthly price',
    text: 'Worried about the monthly price.',
    lineId: 'm1:mixed:4',
    lineText: 'I am worried about the monthly price.',
    atMs: 13_000,
    dealtWith: false,
  };
  const withDoubt = (): Partial<CoachRecord> => ({ ticks: { ...freshRecord().ticks, doubts: [doubt] } });

  it('marks a doubt dealt with, and back', async () => {
    const w = world();
    seed(w, withDoubt());
    const c = commandsFor(w);
    const view = (await run(c, { type: 'coach/doubt', meetingId: ID, key: doubt.key, dealtWith: true })) as {
      doubts: { dealtWith: boolean }[];
    };
    expect(view.doubts[0]?.dealtWith).toBe(true);
    await run(c, { type: 'coach/doubt', meetingId: ID, key: doubt.key, dealtWith: false });
    expect(stored(w).ticks.doubts[0]?.dealtWith).toBe(false);
  });

  it('an unknown doubt changes nothing', async () => {
    const w = world();
    seed(w, withDoubt());
    const writes = w.store.writes;
    await run(commandsFor(w), { type: 'coach/doubt', meetingId: ID, key: 'nope', dealtWith: true });
    expect(w.store.writes).toBe(writes);
  });

  it('dismisses the slip the strip shows', async () => {
    const w = world();
    seed(w, { patternSlips: [{ entry: 'refund-window', lineId: 'm1:mixed:3', atMs: 30_000 }] });
    const c = commandsFor(w);
    const before = (await c.session.view(ID))!;
    expect(before.slip).toMatchObject({ entry: 'refund-window', lineId: 'm1:mixed:3' });
    const after = (await run(c, { type: 'coach/dismiss-slip', meetingId: ID })) as { slip: unknown; slipCount: number };
    expect(after.slip).toBeNull();
    expect(after.slipCount).toBe(1);
    expect(stored(w).dismissedSlip).toEqual({ entry: 'refund-window', lineId: 'm1:mixed:3' });
  });

  it('both are accepted on a closed record, and nothing else is', async () => {
    const w = world();
    seed(w, {
      ...withDoubt(),
      phase: 'ended',
      patternSlips: [{ entry: 'refund-window', lineId: 'm1:mixed:3', atMs: 30_000 }],
    });
    endMeeting(w);
    const c = commandsFor(w);
    await run(c, { type: 'coach/doubt', meetingId: ID, key: doubt.key, dealtWith: true });
    await run(c, { type: 'coach/dismiss-slip', meetingId: ID });
    expect(stored(w).ticks.doubts[0]?.dealtWith).toBe(true);
    expect(stored(w).dismissedSlip).not.toBeNull();
    await run(c, { type: 'coach/retry', meetingId: ID });
    await run(c, { type: 'coach/ruling', meetingId: ID, answer: 'agreed' });
    await run(c, setCmd(true));
    expect(stored(w).retryAskedAt).toBeNull();
    expect(stored(w).hostRuling).toBeNull();
    expect(stored(w).switch).toBe('on');
    expect(w.provider.requests).toHaveLength(0);
  });
});

describe('coach/retry (FR-046 to FR-048)', () => {
  it('stores the request on the meeting clock, later than the last outcome, and the next beat clears the run', async () => {
    const w = world();
    seed(w, {
      run: { notReadable: 10, unreadable: 0, lastKind: 'network', nextTryAtMs: 999_999, lastOutcomeAt: 40_000 },
    });
    const c = commandsFor(w);
    expect(await run(c, { type: 'coach/retry', meetingId: ID })).toMatchObject({ status: 'waiting-for-you' });
    expect(stored(w).retryAskedAt).toBeGreaterThan(40_000);
    expect(w.provider.requests).toHaveLength(0);
    await c.session.beat(ID, w.matches());
    expect(w.provider.requests).toHaveLength(1);
    expect(stored(w).run.notReadable).toBe(0);
  });
});

describe('coach/view (FR-051, FR-062, SC-014)', () => {
  const closing = (w: World) =>
    seed(w, {
      phase: 'closing',
      closingAt: 60_000,
      checkedUntilMs: 12_000,
      turns: [{ contextBlock: 'x', sentLines: {}, question: 'q', brief: null, answer: 'a' }],
    });

  it.each([
    ['with Coach’s setting off', { enabled: false }],
    ['with it on and a key present', { enabled: true }],
  ])('closes a stale closing record as not checked and makes no request, %s', async (_name, change) => {
    const w = world();
    closing(w);
    endMeeting(w);
    Object.assign(w.settings, change);
    const view = await run(commandsFor(w), { type: 'coach/view', meetingId: ID });
    expect(view).toMatchObject({ status: 'ended', unchecked: { why: 'interrupted', fromMs: 12_000 } });
    expect(stored(w)).toMatchObject({ phase: 'ended', turns: [] });
    expect(w.provider.requests).toHaveLength(0);
  });

  it('returns the running meeting’s view untouched, and closes nothing for the service worker having started', async () => {
    const w = world();
    seed(w);
    const view = await run(commandsFor(w), { type: 'coach/view', meetingId: ID });
    expect(view).toMatchObject({ status: 'on' });
    expect(stored(w).phase).toBe('running');
    expect(w.provider.requests).toHaveLength(0);
  });

  it('every other command for an ended meeting closes a stale record first', async () => {
    const w = world();
    seed(w, { checkedUntilMs: 7_000 });
    endMeeting(w);
    const c = commandsFor(w);
    await run(c, { type: 'coach/retry', meetingId: ID });
    expect(stored(w)).toMatchObject({ phase: 'ended', retryAskedAt: null });
    expect(stored(w).unchecked).toEqual({ fromMs: 7_000, why: 'interrupted' });
  });
});

describe('a command that lands as Stop runs (FR-060, contracts: the table of commands by phase)', () => {
  /** The meeting read between a command's first look and its update is held; Stop lands in that gap. */
  async function landsDuringStop(
    over: Partial<CoachRecord>,
    phase: 'closing' | 'ended',
    command: CoachCommand,
  ): Promise<{ w: World; before: string; abandoned: number }> {
    const w = world();
    seed(w, over);
    const gate = deferred<void>();
    const base = coachSession(w);
    let abandoned = 0;
    const session = {
      closeStale: (id: string) => base.closeStale(id),
      view: (id: string) => base.view(id),
      abandon: (id: string) => {
        abandoned += 1;
        base.abandon(id);
      },
    };
    const commands = createCoachCommands({
      session,
      records: w.store,
      checklists: new CoachChecklistStore(new FakeStorageArea()),
      meetings: {
        getMeeting: async () => {
          await gate.promise;
          return structuredClone(w.meeting);
        },
      },
      now: w.now,
    });
    const pending = commands.handle(command);
    await flush();
    await w.store.update(
      ID,
      stopChange(() => ({ phase, closingAt: 41_000, inFlight: null })),
    );
    const before = JSON.stringify(stored(w));
    gate.resolve();
    await pending;
    return { w, before, abandoned };
  }
  const HOLD = { state: 'hold', sinceMs: 30_000, hostLine: 'm1:mixed:6', answerLine: 'm1:mixed:7' } as const;

  it.each(['closing', 'ended'] as const)('coach/set off writes nothing onto a %s record', async (phase) => {
    const { w, before, abandoned } = await landsDuringStop({}, phase, setCmd(false));
    expect(abandoned).toBe(0);
    expect(JSON.stringify(stored(w))).toBe(before);
    expect(stored(w).switch).toBe('on');
    expect(stored(w).switchedOffAtMs).toBeNull();
  });

  it.each(['closing', 'ended'] as const)('coach/set on writes nothing onto a %s record', async (phase) => {
    const { w, before } = await landsDuringStop({ switch: 'off', switchedOffAtMs: 20_000 }, phase, setCmd(true));
    expect(JSON.stringify(stored(w))).toBe(before);
    expect(stored(w).switch).toBe('off');
  });

  it.each(['closing', 'ended'] as const)('coach/retry writes nothing onto a %s record', async (phase) => {
    const { w, before } = await landsDuringStop({}, phase, { type: 'coach/retry', meetingId: ID });
    expect(JSON.stringify(stored(w))).toBe(before);
    expect(stored(w).retryAskedAt).toBeNull();
  });

  it.each(['closing', 'ended'] as const)('coach/ruling writes nothing onto a %s record', async (phase) => {
    const { w, before } = await landsDuringStop({ consent: HOLD }, phase, {
      type: 'coach/ruling',
      meetingId: ID,
      answer: 'declined',
    });
    expect(JSON.stringify(stored(w))).toBe(before);
    expect(stored(w).hostRuling).toBeNull();
  });
});

describe('coach/set off during the Stop flow (FR-061)', () => {
  it('does not abort the last check, which is then recorded as made and not as failed', async () => {
    const w = world();
    seed(w);
    const gate = deferred<string>();
    w.provider.then({ kind: 'gate', gate: gate.promise });
    const c = commandsFor(w);
    endMeeting(w);
    const finishing = c.session.finish(ID, w.matches());
    await flush();
    expect(stored(w)).toMatchObject({ phase: 'closing' });
    expect(w.provider.requests).toHaveLength(1);
    await run(c, setCmd(false));
    expect(w.provider.signals[0]?.aborted).toBe(false);
    gate.resolve(answerText());
    await finishing;
    const record = stored(w);
    expect(record).toMatchObject({ phase: 'ended', switch: 'on', unchecked: null });
    expect(record.final?.lastCheck).toBe(true);
    expect(record.counts).toMatchObject({ failures: 0, readable: 1 });
  });

  it('abandons nothing when the command changed nothing, such as Coach switched off twice', async () => {
    const w = world();
    // A request is recorded in flight, so that a switch-off that applies has one to abandon (by its token).
    seed(w, { switch: 'off', switchedOffAtMs: 20_000, inFlight: { token: 't1', since: 19_000 } });
    const base = coachSession(w);
    let abandoned = 0;
    const commands = createCoachCommands({
      session: {
        closeStale: (id: string) => base.closeStale(id),
        view: (id: string) => base.view(id),
        abandon: () => void (abandoned += 1),
      },
      records: w.store,
      checklists: new CoachChecklistStore(new FakeStorageArea()),
      meetings: { getMeeting: () => Promise.resolve(structuredClone(w.meeting)) },
      now: w.now,
    });
    await commands.handle(setCmd(false));
    expect(abandoned).toBe(0);
    await commands.handle(setCmd(true));
    await commands.handle(setCmd(false));
    expect(abandoned).toBe(1);
  });
});

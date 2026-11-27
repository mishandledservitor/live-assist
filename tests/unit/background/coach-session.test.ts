// 023 T016 and the session half of T034 (FR-016 to FR-018, FR-020, FR-026, FR-027, FR-046 to FR-051, FR-054, FR-060 to FR-062,
// SC-012, SC-014, SC-015; contracts/coach-messages.md "The service worker's beat" and "Stop"): one beat, the Stop flow, and what
// a command or Stop does while a request is in flight. Fake store, fake clock, scripted provider. Everything is invented.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { commandChange, stopChange } from '@/core/coach/changes';
import { defaultModel } from '@/core/chat/models';
import { COACH_PROMPT } from '@/core/coach/prompt';
import { READABLE_LIMIT, type CoachRecord, type UncheckedWhy } from '@/core/coach/record';
import {
  answerText,
  CALL,
  coachSession,
  endMeeting,
  deferred,
  flush,
  freshRecord,
  HELD_CALL,
  stored,
  world,
  type World,
} from '../../support/coach-world';

const ID = 'm1';

const sessionFor = coachSession;

const seed = (w: World, over: Partial<CoachRecord> = {}) => void w.store.map.set(ID, freshRecord(over));
const ended = endMeeting;

describe('one beat', () => {
  it('reads the meeting, asks the model, applies the answer and replies with the view', async () => {
    const w = world();
    seed(w);
    const reply = await sessionFor(w).beat(ID, w.matches());
    expect(reply.stop).toBe(false);
    expect(w.provider.requests).toHaveLength(1);
    expect(w.provider.requests[0]?.model).toBe('gpt-6.1-sol');
    const record = stored(w);
    expect(record.ticks.ticks['kite-size']).toMatchObject({ lineId: 'm1:mixed:2', by: 'model' });
    expect(record.counts.readable).toBe(1);
    expect(record.inFlight).toBeNull();
    expect(record.turns).toHaveLength(1);
    expect(record.usage.inputTokens).toBe(100);
    expect(reply.view?.answered).toBe(1);
    expect(reply.view?.status).toBe('on');
    expect(reply.view?.groups.flatMap((g) => g.items).find((i) => i.id === 'kite-size')?.state).toBe('done');
  });

  it('writes the record as two updates around the provider call, and none for a beat that asks nothing', async () => {
    const w = world();
    seed(w);
    const session = sessionFor(w);
    await session.beat(ID, w.matches());
    // Update 1 sets inFlight and the beat's local checks; update 2 stores the answer.
    expect(w.store.writes).toBe(2);
    const before = w.store.writes;
    await session.beat(ID, w.matches());
    expect(w.provider.requests).toHaveLength(1);
    expect(w.store.writes).toBe(before);
  });

  it('replies stop for a meeting with no record, with nothing read and nothing asked', async () => {
    const w = world();
    const reply = await sessionFor(w).beat(ID, w.matches());
    expect(reply).toEqual({ view: null, stop: true });
    expect(w.provider.requests).toHaveLength(0);
    expect(w.store.creates).toBe(0);
  });

  it('abandons a request that has not finished in 30 seconds and counts it as failed, spacing the next try', async () => {
    const w = world();
    seed(w);
    w.provider.then({ kind: 'hang' });
    const pending = sessionFor(w).beat(ID, w.matches());
    await flush();
    expect(stored(w).inFlight).not.toBeNull();
    await w.advance(30_000);
    const reply = await pending;
    const record = stored(w);
    expect(w.provider.signals[0]?.aborted).toBe(true);
    expect(record.run).toMatchObject({ notReadable: 1, lastKind: 'timeout', nextTryAtMs: 70_000 + 15_000 });
    expect(record.counts.failures).toBe(1);
    expect(record.counts.readable).toBe(0);
    expect(record.inFlight).toBeNull();
    expect(reply.view?.status).toBe('paused');
  });

  it('makes no second request while one is in flight, and the late first one still lands', async () => {
    const w = world();
    seed(w);
    const gate = deferred<string>();
    w.provider.then({ kind: 'gate', gate: gate.promise });
    const session = sessionFor(w);
    const first = session.beat(ID, w.matches());
    await flush();
    const second = await session.beat(ID, w.matches());
    expect(w.provider.requests).toHaveLength(1);
    expect(second.view?.status).toBe('on');
    gate.resolve(answerText());
    await first;
    expect(stored(w).counts.readable).toBe(1);
  });

  it('treats an answer that cannot be read as no answer: no tick, no turn kept, the lines go again after the spacing', async () => {
    const w = world();
    seed(w);
    w.provider.then({ kind: 'answer', text: 'I could not decide.' });
    const session = sessionFor(w);
    await session.beat(ID, w.matches());
    let record = stored(w);
    expect(record.run).toMatchObject({ notReadable: 1, unreadable: 1, lastKind: 'unreadable' });
    expect(record.counts).toMatchObject({ unreadable: 1, readable: 0 });
    expect(record.turns).toEqual([]);
    await w.advance(5_000);
    await session.beat(ID, w.matches());
    expect(w.provider.requests).toHaveLength(1);
    await w.advance(10_000);
    await session.beat(ID, w.matches());
    expect(w.provider.requests).toHaveLength(2);
    expect(JSON.stringify(w.provider.requests[1])).toContain(CALL[0]!.text);
    record = stored(w);
    expect(record.run.notReadable).toBe(0);
    expect(record.counts.readable).toBe(1);
  });

  it('waits for the user after a refused key, and makes no request until the next try is asked for', async () => {
    const w = world();
    seed(w);
    w.provider.then({ kind: 'fail', error: 'invalid-key' });
    const session = sessionFor(w);
    const reply = await session.beat(ID, w.matches());
    expect(stored(w).run.lastKind).toBe('invalid-key');
    expect(reply.view?.status).toBe('waiting-for-you');
    await w.advance(3_600_000);
    await session.beat(ID, w.matches());
    expect(w.provider.requests).toHaveLength(1);
  });

  it('catches every throw: a provider that crashes is a failed request of kind unknown, and the beat still replies', async () => {
    const w = world();
    seed(w);
    w.provider.then({ kind: 'crash' });
    const reply = await sessionFor(w).beat(ID, w.matches());
    expect(stored(w).run).toMatchObject({ notReadable: 1, lastKind: 'unknown' });
    expect(reply.view).not.toBeNull();
  });

  it('catches a store that fails to read, stores a failed outcome of kind unknown and never throws into the caller', async () => {
    const w = world();
    seed(w);
    let broken = true;
    const session = sessionFor(w, {
      meetings: {
        getMeeting: () => (broken ? Promise.reject(new Error('disk')) : Promise.resolve(structuredClone(w.meeting))),
        listSegments: () => Promise.resolve(structuredClone(w.segments)),
      },
    });
    const reply = await session.beat(ID, w.matches());
    expect(reply.stop).toBe(false);
    expect(w.provider.requests).toHaveLength(0);
    expect(stored(w).run).toMatchObject({ notReadable: 1, lastKind: 'unknown' });
    broken = false;
  });

  it('applies the meeting’s notes once, and only the notes block carries them', async () => {
    const w = world();
    seed(w);
    w.notes = { version: 1, notes: { text: 'NOTES-SENTINEL: the club has two sizes.' } };
    const session = sessionFor(w);
    await session.beat(ID, w.matches());
    const sent = JSON.stringify(w.provider.requests[0]);
    expect(sent).toContain('NOTES-SENTINEL');
    expect(stored(w).turns[0]?.brief).toEqual({ version: 1, kind: 'first' });
    expect(JSON.stringify(stored(w))).not.toContain('NOTES-SENTINEL');
  });
});

describe('FR-062: every send is checked at the moment of sending', () => {
  it('makes no request with Coach’s setting off, and writes no failure', async () => {
    const w = world();
    seed(w);
    w.settings.enabled = false;
    await sessionFor(w).beat(ID, w.matches());
    expect(w.provider.requests).toHaveLength(0);
    expect(stored(w).run.notReadable).toBe(0);
    expect(stored(w).inFlight).toBeNull();
  });

  it('makes no request with no key', async () => {
    const w = world();
    seed(w);
    w.settings.keyPresent = false;
    await sessionFor(w).beat(ID, w.matches());
    expect(w.provider.requests).toHaveLength(0);
  });

  it('reads the setting and the key again just before it sends: one turned off in between stops the send, with no failure', async () => {
    const w = world();
    seed(w);
    let reads = 0;
    const session = sessionFor(w, {
      coachSettings: () => {
        reads += 1;
        return Promise.resolve({ enabled: reads === 1 });
      },
    });
    await session.beat(ID, w.matches());
    expect(reads).toBeGreaterThanOrEqual(2);
    expect(w.provider.requests).toHaveLength(0);
    const record = stored(w);
    expect(record.inFlight).toBeNull();
    expect(record.run.notReadable).toBe(0);
    expect(record.counts).toMatchObject({ failures: 0, readable: 0 });
  });

  it('stops the send when the key goes between the first read and the send', async () => {
    const w = world();
    seed(w);
    let reads = 0;
    const credentials = {
      ...w.credentials,
      status: () => {
        reads += 1;
        return Promise.resolve(reads === 1 ? { configured: true, hint: '1234' } : { configured: false });
      },
    };
    await sessionFor(w, { credentials }).beat(ID, w.matches());
    expect(w.provider.requests).toHaveLength(0);
    expect(stored(w).inFlight).toBeNull();
  });

  describe('the setting and the key are the last things read, after the wait for the write queue', () => {
    /** Runs `change` while the beat waits on its second update, the queue barrier that comes after its request was decided. */
    function atBarrier(w: World, change: () => void) {
      const real = w.store.update.bind(w.store);
      let calls = 0;
      w.store.update = (id, c) => {
        calls += 1;
        if (calls === 2) change();
        return real(id, c);
      };
    }

    it('Coach’s setting switched off while the beat waits for the queue stops the send, with no failure', async () => {
      const w = world();
      seed(w);
      atBarrier(w, () => (w.settings.enabled = false));
      await sessionFor(w).beat(ID, w.matches());
      expect(w.provider.requests).toHaveLength(0);
      expect(stored(w).inFlight).toBeNull();
      expect(stored(w).counts).toMatchObject({ failures: 0, readable: 0 });
    });

    it('the key removed while the beat waits for the queue stops the send, with no failure', async () => {
      const w = world();
      seed(w);
      atBarrier(w, () => (w.settings.keyPresent = false));
      await sessionFor(w).beat(ID, w.matches());
      expect(w.provider.requests).toHaveLength(0);
      expect(stored(w).inFlight).toBeNull();
      expect(stored(w).counts).toMatchObject({ failures: 0, readable: 0 });
    });
  });

  describe('a look that throws before anything is sent is not a failed request', () => {
    const throwing = (w: World) => ({
      ...w.credentials,
      providerFor: () => Promise.reject(new Error('the key store is unavailable')),
    });

    it('a beat: nothing is sent, no failure is counted, no retry is scheduled and the request is cleared', async () => {
      const w = world();
      seed(w);
      await sessionFor(w, { credentials: throwing(w) }).beat(ID, w.matches());
      expect(w.provider.requests).toHaveLength(0);
      const record = stored(w);
      expect(record.inFlight).toBeNull();
      expect(record.counts).toMatchObject({ failures: 0, readable: 0 });
      expect(record.run).toMatchObject({ notReadable: 0, nextTryAtMs: null, lastKind: null });
    });

    it('a beat whose wait for the write queue throws: the same', async () => {
      const w = world();
      seed(w);
      const real = w.store.update.bind(w.store);
      let calls = 0;
      w.store.update = (id, c) => {
        calls += 1;
        return calls === 2 ? Promise.reject(new Error('the store failed')) : real(id, c);
      };
      await sessionFor(w).beat(ID, w.matches());
      expect(w.provider.requests).toHaveLength(0);
      expect(stored(w).counts).toMatchObject({ failures: 0, readable: 0 });
      expect(stored(w).run).toMatchObject({ notReadable: 0, nextTryAtMs: null });
      expect(stored(w).inFlight).toBeNull();
    });

    it('the last check: nothing is sent and the record is not closed as failed', async () => {
      const w = world();
      seed(w);
      ended(w);
      await sessionFor(w, { credentials: throwing(w) }).finish(ID, w.matches());
      expect(w.provider.requests).toHaveLength(0);
      expect(stored(w)).toMatchObject({ phase: 'ended' });
      expect(stored(w).unchecked?.why).not.toBe('failed');
      expect(stored(w).counts.failures).toBe(0);
    });
  });

  describe('with no key and Coach switched off or held at once, the switch or the hold is the reason (data-model order)', () => {
    const hold = { state: 'hold', sinceMs: 25_000, hostLine: 'm1:mixed:6', answerLine: 'm1:mixed:7' } as const;

    it('the last check, decided before it is sent: held', async () => {
      const w = world();
      seed(w, { consent: hold });
      w.settings.keyPresent = false;
      ended(w);
      await sessionFor(w).finish(ID, w.matches());
      expect(stored(w).unchecked).toEqual({ fromMs: 25_000, why: 'held' });
    });

    it('the last check, with the hold and the loss of the key both coming while the last look waits: held', async () => {
      const w = world();
      seed(w);
      ended(w);
      const real = w.store.update.bind(w.store);
      let calls = 0;
      w.store.update = (id, c) => {
        calls += 1;
        if (calls === 3) {
          w.settings.keyPresent = false;
          w.store.map.get(ID)!.consent = hold;
        }
        return real(id, c);
      };
      await sessionFor(w).finish(ID, w.matches());
      expect(w.provider.requests).toHaveLength(0);
      expect(stored(w).unchecked).toEqual({ fromMs: 25_000, why: 'held' });
    });

    it('the last check, with the switch turned off and the key lost while the last look waits: off', async () => {
      const w = world();
      seed(w);
      ended(w);
      const real = w.store.update.bind(w.store);
      let calls = 0;
      w.store.update = (id, c) => {
        calls += 1;
        if (calls === 3) {
          w.settings.keyPresent = false;
          Object.assign(w.store.map.get(ID)!, { switch: 'off', switchedOffAtMs: 41_000 });
        }
        return real(id, c);
      };
      await sessionFor(w).finish(ID, w.matches());
      expect(stored(w).unchecked?.why).toBe('off');
    });
  });

  it('makes no request while consent is held, and none once it is declined', async () => {
    const w = world({ segments: HELD_CALL });
    seed(w);
    const session = sessionFor(w);
    const held = await session.beat(ID, w.matches());
    expect(held.view?.status).toBe('hold');
    expect(w.provider.requests).toHaveLength(0);
    // The user's ruling is read by the next beat.
    await w.store.update(
      ID,
      commandChange(() => ({ hostRuling: { answer: 'declined', hostLine: 'm1:mixed:6', answerLine: 'm1:mixed:7' } })),
    );
    const declined = await session.beat(ID, w.matches());
    expect(declined).toMatchObject({ stop: true });
    expect(w.provider.requests).toHaveLength(0);
    expect(stored(w).consent.state).toBe('declined');
  });
});

describe('what a command or Stop does while a request is in flight (T034, SC-012)', () => {
  /** A beat whose request waits on a gate, with the session and the gate. */
  async function inFlight(w: World, extra: Partial<CoachRecord> = {}) {
    seed(w, extra);
    const gate = deferred<string>();
    w.provider.then({ kind: 'gate', gate: gate.promise });
    const session = sessionFor(w);
    const beat = session.beat(ID, w.matches());
    await flush();
    expect(stored(w).inFlight).not.toBeNull();
    return { session, gate, beat };
  }

  it('coach/set off: stored as off, the request aborted, no failure, the run untouched, no request at the next beats', async () => {
    const w = world();
    const { session, gate, beat } = await inFlight(w);
    await w.store.update(
      ID,
      commandChange(() => ({ switch: 'off', switchedOffAtMs: 40_000, inFlight: null })),
    );
    session.abandon(ID);
    gate.resolve(answerText());
    await beat;
    const record = stored(w);
    expect(w.provider.signals[0]?.aborted).toBe(true);
    expect(record).toMatchObject({ switch: 'off', switchedOffAtMs: 40_000, inFlight: null });
    expect(record.run).toMatchObject({ notReadable: 0, nextTryAtMs: null, lastKind: null, lastOutcomeAt: 0 });
    expect(record.counts).toMatchObject({ failures: 0, readable: 0, unreadable: 0 });
    expect(record.ticks.ticks['kite-size']).toBeUndefined();
    for (let i = 0; i < 3; i += 1) {
      await w.advance(15_000);
      await session.beat(ID, w.matches());
    }
    expect(w.provider.requests).toHaveLength(1);
  });

  it('an abandoned beat clears its own request from the record, and abandon with another token touches nothing', async () => {
    const w = world();
    const { session, gate, beat } = await inFlight(w);
    session.abandon(ID, 'not-this-one');
    expect(w.provider.signals[0]?.aborted).toBe(false);
    session.abandon(ID, stored(w).inFlight?.token);
    expect(w.provider.signals[0]?.aborted).toBe(true);
    await beat;
    expect(stored(w).inFlight).toBeNull();
    expect(stored(w).counts).toMatchObject({ failures: 0, readable: 0 });
    gate.resolve(answerText());
  });

  it('coach/set off then on: the late answer of the first request is dropped by its token, the next beat asks again', async () => {
    const w = world();
    seed(w);
    // Two workers over one store: the first keeps a request in flight that ignores its signal and answers late.
    const lateGate = deferred<string>();
    w.provider.then({ kind: 'stubborn', gate: lateGate.promise });
    const first = sessionFor(w);
    const firstBeat = first.beat(ID, w.matches());
    await flush();
    const firstToken = stored(w).inFlight?.token;
    expect(firstToken).toBeDefined();
    await w.store.update(
      ID,
      commandChange(() => ({ switch: 'off', switchedOffAtMs: 40_000, inFlight: null })),
    );
    first.abandon(ID);
    await w.store.update(
      ID,
      commandChange(() => ({ switch: 'on' })),
    );
    await firstBeat; // the first beat saw its own abandonment and wrote nothing
    expect(stored(w).counts.readable).toBe(0);

    w.provider.then({
      kind: 'answer',
      text: answerText({ done: [{ item: 'price', line: 'L5' }], slips: [], risks: [] }),
    });
    await w.advance(15_000);
    await first.beat(ID, w.matches());
    const record = stored(w);
    expect(w.provider.requests).toHaveLength(2);
    expect(record.ticks.ticks.price).toBeDefined();
    expect(record.ticks.ticks['kite-size']).toBeUndefined();
    expect(record.counts.readable).toBe(1);
    lateGate.resolve(answerText());
    await flush();
    expect(stored(w).counts.readable).toBe(1);
    expect(stored(w).ticks.ticks['kite-size']).toBeUndefined();
  });

  it('coach/doubt: a doubt marked dealt with during the request is still dealt with after it', async () => {
    const w = world();
    const doubt = {
      key: 'm1:mixed:4 monthly price',
      text: 'Worried about the monthly price.',
      lineId: 'm1:mixed:4',
      lineText: 'I am worried about the monthly price.',
      atMs: 13_000,
      dealtWith: false,
    };
    const base = freshRecord();
    const { gate, beat } = await inFlight(w, { ticks: { ...base.ticks, doubts: [doubt] } });
    await w.store.update(
      ID,
      commandChange(() => ({ doubt: { key: doubt.key, dealtWith: true } })),
    );
    gate.resolve(answerText());
    await beat;
    const record = stored(w);
    expect(record.counts.readable).toBe(1);
    expect(record.ticks.doubts.find((d) => d.key === doubt.key)?.dealtWith).toBe(true);
    expect(record.ticks.ticks['kite-size']).toBeDefined();
  });

  it('coach/dismiss-slip: a dismissal made during the request is kept', async () => {
    const w = world();
    const { gate, beat } = await inFlight(w);
    await w.store.update(
      ID,
      commandChange(() => ({ dismissedSlip: { entry: 'refund-window', lineId: 'm1:mixed:3' } })),
    );
    gate.resolve(answerText());
    await beat;
    expect(stored(w).dismissedSlip).toEqual({ entry: 'refund-window', lineId: 'm1:mixed:3' });
    expect(stored(w).counts.readable).toBe(1);
  });

  it('coach/ruling: a ruling stored during the request is kept', async () => {
    const w = world();
    const { gate, beat } = await inFlight(w);
    await w.store.update(
      ID,
      commandChange(() => ({ hostRuling: { answer: 'agreed', hostLine: 'L6', answerLine: 'L7' } })),
    );
    gate.resolve(answerText());
    await beat;
    expect(stored(w).hostRuling).toEqual({ answer: 'agreed', hostLine: 'L6', answerLine: 'L7' });
  });

  it('coach/retry: a retry asked for during the request is kept', async () => {
    const w = world();
    const { gate, beat } = await inFlight(w);
    await w.store.update(
      ID,
      commandChange(() => ({ retryAskedAt: 12_345 })),
    );
    gate.resolve(answerText());
    await beat;
    expect(stored(w).retryAskedAt).toBe(12_345);
  });

  it('Stop: aborts the request without a failure, puts its lines in the one last check, closes the record once, and a late answer changes nothing', async () => {
    const w = world();
    const late = deferred<string>();
    seed(w);
    w.provider.then({ kind: 'stubborn', gate: late.promise }, { kind: 'answer', text: answerText() });
    const session = sessionFor(w);
    const beat = session.beat(ID, w.matches());
    await flush();
    ended(w);
    await session.finish(ID, w.matches());
    await beat;
    const record = stored(w);
    expect(w.provider.requests).toHaveLength(2);
    expect(JSON.stringify(w.provider.requests[1])).toContain(CALL[0]!.text);
    expect(record).toMatchObject({ phase: 'ended', inFlight: null, turns: [], unchecked: null });
    expect(record.counts).toMatchObject({ failures: 0, unreadable: 0, readable: 1 });
    expect(record.final?.lastCheck).toBe(true);
    const snapshot = JSON.stringify(record);
    late.resolve(answerText({ done: [{ item: 'price', line: 'L5' }], slips: [], risks: [] }));
    await flush();
    expect(JSON.stringify(stored(w))).toBe(snapshot);
  });
});

describe('the e2e build’s time limits (023 T019)', () => {
  it('a settle time from the dependency makes a line count sooner than the 10 seconds', async () => {
    const w = world({ clockMs: 20_500 });
    seed(w);
    await sessionFor(w).beat(ID, w.matches());
    // L5 ends at 19 s: not settled at 20.5 s by the default rule.
    expect(JSON.stringify(w.provider.requests[0])).not.toContain('L5 [00:16]');
    const quick = world({ clockMs: 20_500 });
    seed(quick);
    await sessionFor(quick, { settleMs: () => Promise.resolve(1_000) }).beat(ID, quick.matches());
    expect(JSON.stringify(quick.provider.requests[0])).toContain('L5 [00:16]');
  });

  it('a last-check limit from the dependency replaces the 20 seconds', async () => {
    const w = world();
    seed(w);
    ended(w);
    w.provider.then({ kind: 'hang' });
    const done = sessionFor(w, { lastCheckLimitMs: () => Promise.resolve(2_000) }).finish(ID, w.matches());
    await flush();
    await w.advance(2_000);
    await done;
    expect(stored(w).unchecked?.why).toBe('failed');
  });
});

describe('a restarted worker', () => {
  it('continues the running record, closes nothing, clears a lost request without a failure and drops the old answer', async () => {
    const w = world();
    seed(w);
    const late = deferred<string>();
    w.provider.then({ kind: 'stubborn', gate: late.promise }, { kind: 'answer', text: answerText() });
    // The old worker is gone with its timers: nothing of it fires again.
    const old = sessionFor(w, { timers: { set: () => 0, clear: () => undefined } });
    const oldBeat = old.beat(ID, w.matches());
    await flush();
    const lost = stored(w).inFlight;
    expect(lost).not.toBeNull();

    // The browser stopped the worker: a new session over the same store knows nothing of the request.
    const fresh = sessionFor(w);
    await fresh.beat(ID, w.matches());
    expect(w.provider.requests).toHaveLength(1); // not yet 40 s old: it may still be alive
    expect(stored(w).phase).toBe('running');

    await w.advance(41_000);
    await fresh.beat(ID, w.matches());
    const record = stored(w);
    expect(w.provider.requests).toHaveLength(2);
    expect(record).toMatchObject({ phase: 'running', counts: { failures: 0, readable: 1 } });
    expect(record.run.notReadable).toBe(0);
    expect(record.inFlight).toBeNull();

    late.resolve(answerText({ done: [{ item: 'price', line: 'L5' }], slips: [], risks: [] }));
    await oldBeat;
    expect(stored(w).ticks.ticks.price).toBeUndefined();
    expect(stored(w).counts.readable).toBe(1);
  });
});

describe('the last check (Stop flow)', () => {
  it('is one request with consent yes: every line checked, the record closed with its final state', async () => {
    const w = world();
    seed(w);
    ended(w);
    await sessionFor(w).finish(ID, w.matches());
    expect(w.provider.requests).toHaveLength(1);
    const record = stored(w);
    expect(record).toMatchObject({ phase: 'ended', turns: [], inFlight: null, unchecked: null });
    expect(record.final?.lastCheck).toBe(true);
    expect(record.final?.items.find((i) => i.id === 'kite-size')?.state).toBe('done');
    expect(record.final?.items.find((i) => i.id === 'price')?.state).toBe('not-done');
    expect(record.counts.readable).toBe(1);
  });

  it('is made once whatever asks for it: two Stop events, or Stop and the ended notice', async () => {
    const w = world();
    seed(w);
    ended(w);
    const session = sessionFor(w);
    await Promise.all([session.finish(ID, w.matches()), session.finish(ID, w.matches())]);
    await session.finish(ID, w.matches());
    expect(w.provider.requests).toHaveLength(1);
    expect(stored(w).phase).toBe('ended');
  });

  it('ignores the limit and the failure pause, and nothing else', async () => {
    const w = world();
    seed(w, {
      counts: { readable: READABLE_LIMIT, unreadable: 0, failures: 0, dropped: 0, ignored: 0, withdrawn: 0 },
      run: { notReadable: 10, unreadable: 0, lastKind: 'network', nextTryAtMs: 1e9, lastOutcomeAt: 5 },
    });
    ended(w);
    await sessionFor(w).finish(ID, w.matches());
    expect(w.provider.requests).toHaveLength(1);
    expect(stored(w).unchecked).toBeNull();
  });

  const refusals: [string, (w: World) => void, UncheckedWhy, number][] = [
    ['the switch is off', (w) => seed(w, { switch: 'off', switchedOffAtMs: 20_000 }), 'off', 20_000],
    [
      'Coach’s setting is off',
      (w) => {
        seed(w);
        w.settings.enabled = false;
      },
      'off',
      0,
    ],
    [
      'no key is saved',
      (w) => {
        seed(w);
        w.settings.keyPresent = false;
      },
      'no-key',
      0,
    ],
    [
      'consent is held for the user’s ruling',
      (w) => seed(w, { consent: { state: 'hold', sinceMs: 25_000, hostLine: 'm1:mixed:6', answerLine: 'm1:mixed:7' } }),
      'held',
      25_000,
    ],
    [
      'the other party declined',
      (w) =>
        seed(w, { consent: { state: 'declined', sinceMs: 25_000, hostLine: 'm1:mixed:6', answerLine: 'm1:mixed:7' } }),
      'declined',
      25_000,
    ],
  ];
  it.each(refusals)(
    'is not made when %s: nothing is sent and the record says why',
    async (_name, arrange, why, fromMs) => {
      const w = world();
      arrange(w);
      ended(w);
      await sessionFor(w).finish(ID, w.matches());
      expect(w.provider.requests).toHaveLength(0);
      const record = stored(w);
      expect(record).toMatchObject({ phase: 'ended', turns: [], inFlight: null });
      expect(record.unchecked).toEqual({ fromMs, why });
      expect(record.final?.lastCheck).toBe(false);
      expect(record.final?.items.every((i) => i.state === 'done' || i.state === 'not-checked')).toBe(true);
    },
  );

  it('is cut off at 20 seconds, once, and the record is closed as failed from the last checked time', async () => {
    const w = world();
    seed(w, { checkedUntilMs: 9_000 });
    ended(w);
    w.provider.then({ kind: 'hang' });
    const done = sessionFor(w).finish(ID, w.matches());
    await flush();
    expect(stored(w).phase).toBe('closing');
    await w.advance(19_000);
    expect(stored(w).phase).toBe('closing');
    await w.advance(1_000);
    await done;
    const record = stored(w);
    expect(w.provider.requests).toHaveLength(1);
    expect(record.phase).toBe('ended');
    expect(record.unchecked).toEqual({ fromMs: 9_000, why: 'failed' });
    expect(record.final?.items.every((i) => i.state !== 'not-done')).toBe(true);
  });

  it('a failed last check is closed as failed, and is not tried again', async () => {
    const w = world();
    seed(w);
    ended(w);
    w.provider.then({ kind: 'fail', error: 'overloaded' });
    const session = sessionFor(w);
    await session.finish(ID, w.matches());
    await session.finish(ID, w.matches());
    await session.beat(ID, w.matches());
    expect(w.provider.requests).toHaveLength(1);
    expect(stored(w).unchecked?.why).toBe('failed');
  });

  it('is not made for a record with nothing new to say, and the call counts as checked to its end', async () => {
    const w = world();
    seed(w);
    const session = sessionFor(w);
    await session.beat(ID, w.matches());
    expect(w.provider.requests).toHaveLength(1);
    ended(w);
    await session.finish(ID, w.matches());
    expect(w.provider.requests).toHaveLength(1);
    expect(stored(w).unchecked).toBeNull();
    expect(stored(w).final?.items.find((i) => i.id === 'price')?.state).toBe('not-done');
  });
});

describe('a record stuck in `closing` never sends (FR-051, FR-062, SC-014)', () => {
  const closing = (w: World) =>
    seed(w, {
      phase: 'closing',
      closingAt: 60_000,
      checkedUntilMs: 12_000,
      turns: [{ contextBlock: 'x', sentLines: {}, question: 'q', brief: null, answer: 'a' }],
    });

  it('closeStale closes it as interrupted, removes the conversation and calls no provider, setting and key present', async () => {
    const w = world();
    closing(w);
    ended(w);
    await sessionFor(w).closeStale(ID);
    const record = stored(w);
    expect(record).toMatchObject({ phase: 'ended', turns: [], inFlight: null });
    expect(record.unchecked).toEqual({ fromMs: 12_000, why: 'interrupted' });
    expect(w.provider.requests).toHaveLength(0);
  });

  it.each([
    ['setting on and key present', {}],
    ['the setting turned off since', { enabled: false }],
    ['the key removed since', { keyPresent: false }],
  ])('a beat that meets it closes it and replies stop, with %s', async (_name, change) => {
    const w = world();
    closing(w);
    Object.assign(w.settings, change);
    const reply = await sessionFor(w).beat(ID, w.matches());
    expect(reply.stop).toBe(true);
    expect(stored(w)).toMatchObject({ phase: 'ended', turns: [] });
    expect(stored(w).unchecked?.why).toBe('interrupted');
    expect(w.provider.requests).toHaveLength(0);
  });

  it('a new session over the same store closes it as soon as anything for that meeting reaches it', async () => {
    const w = world();
    closing(w);
    ended(w);
    const view = await (async () => {
      const session = sessionFor(w);
      await session.closeStale(ID);
      return session.view(ID);
    })();
    expect(view?.status).toBe('ended');
    expect(view?.unchecked?.why).toBe('interrupted');
    expect(w.provider.requests).toHaveLength(0);
  });

  it('leaves a closing record alone while this worker is making its last check, until 30 seconds have passed', async () => {
    const w = world();
    seed(w);
    ended(w);
    w.provider.then({ kind: 'hang' });
    const session = sessionFor(w);
    const finish = session.finish(ID, w.matches());
    await flush();
    await w.advance(10_000);
    await session.closeStale(ID);
    expect(stored(w).phase).toBe('closing');
    await w.advance(10_000);
    await finish;
    expect(stored(w).phase).toBe('ended');
  });

  it('closes a running record whose meeting has ended and is not the running one (a crash), as interrupted', async () => {
    const w = world();
    seed(w, { checkedUntilMs: 7_000 });
    ended(w);
    await sessionFor(w).closeStale(ID);
    expect(stored(w).unchecked).toEqual({ fromMs: 7_000, why: 'interrupted' });
    expect(w.provider.requests).toHaveLength(0);
  });

  it('never closes the running meeting’s record for the worker having restarted', async () => {
    const w = world();
    seed(w);
    await sessionFor(w).closeStale(ID);
    expect(stored(w).phase).toBe('running');
  });

  it('closeOpen closes every open record, sending nothing, and leaves one whose last check this worker is making', async () => {
    const w = world();
    seed(w);
    w.store.map.set('m2', { ...freshRecord(), meetingId: 'm2', phase: 'closing', closingAt: 1 });
    w.store.map.set('m3', { ...freshRecord(), meetingId: 'm3', phase: 'ended' });
    const session = sessionFor(w);
    await session.closeOpen();
    expect(w.provider.requests).toHaveLength(0);
    expect(stored(w, 'm1')).toMatchObject({ phase: 'ended' });
    expect(stored(w, 'm2')).toMatchObject({ phase: 'ended' });
    expect(stored(w, 'm2').unchecked?.why).toBe('interrupted');
  });
});

describe('what reaches the provider and the log (FR-017, FR-054)', () => {
  it('is the instruction, the checklist’s ids, who and descriptions, the described never-say entries, the lines, the notes and nothing else', async () => {
    const w = world();
    seed(w);
    w.notes = { version: 1, notes: { text: 'NOTES-SENTINEL' } };
    await sessionFor(w).beat(ID, w.matches());
    const request = w.provider.requests[0]!;
    const text = JSON.stringify(request);
    expect(request.system).toBe(COACH_PROMPT);
    for (const wanted of [
      'kite-size',
      'The other party says which size of kite they fly',
      'The host names another member.',
      'NOTES-SENTINEL',
      CALL[2]!.text,
    ])
      expect(text).toContain(wanted);
    // Never: patterns, labels, approved lines, the consent patterns, a key, Ask's words.
    for (const never of [
      '(?!30',
      'refund-window',
      'Refund window',
      'within 30 days of your first payment',
      'all right|alright',
      'sk_',
      'Authorization',
      'apiKey',
    ])
      expect(text, never).not.toContain(never);
    expect(Object.keys(request).sort()).toEqual(['maxOutputTokens', 'model', 'system', 'turns']);
  });

  it('log lines hold counts, kinds, model ids and timings and never a line, a checklist text, the notes or an answer', async () => {
    const w = world();
    seed(w);
    w.notes = { version: 1, notes: { text: 'NOTES-SENTINEL' } };
    w.provider.then({
      kind: 'answer',
      text: answerText({ done: [], slips: [], risks: [{ text: 'RISK-SENTINEL words', line: 'L4' }] }),
    });
    const session = sessionFor(w);
    await session.beat(ID, w.matches());
    w.provider.then({ kind: 'fail', error: 'rate-limited' });
    await w.advance(15_000);
    ended(w);
    await session.finish(ID, w.matches());
    const logged = JSON.stringify(w.log);
    expect(w.log.length).toBeGreaterThan(0);
    expect(logged).toContain('coach');
    for (const secret of [
      'NOTES-SENTINEL',
      'RISK-SENTINEL',
      'refund',
      'worried',
      'twelve dollars',
      'kite-size',
      'The host names',
      'Kite club',
    ])
      expect(logged, secret).not.toContain(secret);
  });

  it('the module imports nothing that runs a checklist pattern', () => {
    const source = readFileSync(
      new URL('../../../src/entrypoints/background/coach-session.ts', import.meta.url),
      'utf8',
    );
    // Types only may come from match.ts: a value import of any of these would run a pattern in the service worker.
    for (const banned of [
      'coach/match',
      'parseChecklist\\b',
      'compilePattern',
      'patternMatches',
      'approvedLineClashes',
      'stressCheck',
      'createMatchWorker',
      'createCheckWorker',
    ])
      expect(source, banned).not.toMatch(new RegExp(`^import\\s+(?!type\\b)[^;]*${banned}`, 'm'));
  });
});

/**
 * FR-062 and FR-061: the window between "a request was decided on" and "it left". Each test holds one await of the send path
 * (the provider lookup, or the second read of Coach's setting) on a gate, changes the world while it is held, releases it and
 * asserts that no request left. Switching Coach off is what coach/set does: one update, then `abandon`.
 */
describe('the window before a request leaves (FR-062, FR-061)', () => {
  const OFF = () => commandChange(() => ({ switch: 'off', switchedOffAtMs: 40_000, inFlight: null }));
  const switchOff = async (w: World, session: ReturnType<typeof sessionFor>) => {
    await w.store.update(ID, OFF());
    session.abandon(ID);
  };
  /** A credential source whose `n`th provider lookup waits for a gate. */
  const slowLookup = (w: World, nth: number) => {
    const gate = deferred<void>();
    let calls = 0;
    const credentials = {
      ...w.credentials,
      providerFor: async (...args: Parameters<typeof w.credentials.providerFor>) => {
        calls += 1;
        if (calls === nth) await gate.promise;
        return w.credentials.providerFor(...args);
      },
    };
    return { gate, credentials };
  };
  /** Coach's setting, whose `n`th read waits for a gate. */
  const slowSetting = (w: World, nth: number) => {
    const gate = deferred<void>();
    let reads = 0;
    const coachSettings = async () => {
      reads += 1;
      if (reads === nth) await gate.promise;
      return { enabled: w.settings.enabled, provider: w.settings.provider };
    };
    return { gate, coachSettings };
  };

  it('a beat whose provider lookup is pending when Coach is switched off sends nothing', async () => {
    const w = world();
    seed(w);
    const { gate, credentials } = slowLookup(w, 1);
    const session = sessionFor(w, { credentials });
    const beat = session.beat(ID, w.matches());
    await flush();
    expect(stored(w).inFlight).not.toBeNull();
    await switchOff(w, session);
    gate.resolve();
    await beat;
    expect(w.provider.requests).toHaveLength(0);
    expect(stored(w)).toMatchObject({ switch: 'off', inFlight: null });
    expect(stored(w).counts).toMatchObject({ failures: 0, readable: 0 });
  });

  it('a beat whose last read of the setting is pending when Coach is switched off sends nothing, even if the abort came first', async () => {
    const w = world();
    seed(w);
    const { gate, coachSettings } = slowSetting(w, 2);
    const session = sessionFor(w, { coachSettings });
    const beat = session.beat(ID, w.matches());
    await flush();
    expect(stored(w).inFlight).not.toBeNull();
    // The store changes with no abort at all: the record itself must be what stops the send.
    await w.store.update(ID, OFF());
    gate.resolve();
    await beat;
    expect(w.provider.requests).toHaveLength(0);
    expect(stored(w)).toMatchObject({ switch: 'off', inFlight: null });
  });

  it('a beat whose provider lookup is pending when Stop begins sends nothing: only the last check is made', async () => {
    const w = world();
    seed(w);
    const { gate, credentials } = slowLookup(w, 1);
    const session = sessionFor(w, { credentials });
    const beat = session.beat(ID, w.matches());
    await flush();
    expect(stored(w).inFlight).not.toBeNull();
    ended(w);
    await session.finish(ID, w.matches());
    gate.resolve();
    await beat;
    expect(w.provider.requests).toHaveLength(1);
    expect(stored(w)).toMatchObject({ phase: 'ended', unchecked: null });
    expect(stored(w).final?.lastCheck).toBe(true);
    expect(stored(w).counts).toMatchObject({ failures: 0, readable: 1 });
  });

  it('a beat whose last read of the setting is pending when the record goes to closing sends nothing', async () => {
    const w = world();
    seed(w);
    const { gate, coachSettings } = slowSetting(w, 2);
    const session = sessionFor(w, { coachSettings });
    const beat = session.beat(ID, w.matches());
    await flush();
    await w.store.update(
      ID,
      stopChange(() => ({ phase: 'closing', closingAt: 40_000, inFlight: null })),
    );
    gate.resolve();
    await beat;
    expect(w.provider.requests).toHaveLength(0);
    expect(stored(w).counts).toMatchObject({ failures: 0, readable: 0 });
  });

  it('the beat sends nothing when the record was made to hold consent while its last read was pending', async () => {
    const w = world();
    seed(w);
    const { gate, coachSettings } = slowSetting(w, 2);
    const session = sessionFor(w, { coachSettings });
    const beat = session.beat(ID, w.matches());
    await flush();
    const record = w.store.map.get(ID)!;
    record.consent = { state: 'hold', sinceMs: 30_000, hostLine: 'm1:mixed:6', answerLine: 'm1:mixed:7' };
    gate.resolve();
    await beat;
    expect(w.provider.requests).toHaveLength(0);
  });

  it('the last check sends nothing when Coach’s setting is turned off while the provider lookup is pending', async () => {
    const w = world();
    seed(w);
    const { gate, credentials } = slowLookup(w, 1);
    const session = sessionFor(w, { credentials });
    ended(w);
    const finishing = session.finish(ID, w.matches());
    await flush();
    w.settings.enabled = false;
    gate.resolve();
    await finishing;
    expect(w.provider.requests).toHaveLength(0);
    expect(stored(w)).toMatchObject({ phase: 'ended', unchecked: { why: 'off' } });
  });

  it('the last check checks the switch again at the moment of sending, not only the setting and the key', async () => {
    const w = world();
    seed(w);
    const { gate, coachSettings } = slowSetting(w, 2);
    const session = sessionFor(w, { coachSettings });
    ended(w);
    const finishing = session.finish(ID, w.matches());
    await flush();
    await w.store.update(ID, OFF());
    gate.resolve();
    await finishing;
    expect(w.provider.requests).toHaveLength(0);
    expect(stored(w)).toMatchObject({ phase: 'ended', unchecked: { why: 'off' } });
  });

  it('the last check checks consent again at the moment of sending', async () => {
    const w = world();
    seed(w);
    const { gate, coachSettings } = slowSetting(w, 2);
    const session = sessionFor(w, { coachSettings });
    ended(w);
    const finishing = session.finish(ID, w.matches());
    await flush();
    w.store.map.get(ID)!.consent = { state: 'hold', sinceMs: 30_000, hostLine: 'm1:mixed:6', answerLine: 'm1:mixed:7' };
    gate.resolve();
    await finishing;
    expect(w.provider.requests).toHaveLength(0);
    expect(stored(w)).toMatchObject({ phase: 'ended', unchecked: { why: 'held' } });
  });
});

describe('an abandoned last check is not a failed one (FR-061)', () => {
  it('is closed as interrupted, with no failure counted and nothing scheduled', async () => {
    const w = world();
    seed(w);
    w.provider.then({ kind: 'hang' });
    const session = sessionFor(w);
    ended(w);
    const finishing = session.finish(ID, w.matches());
    await flush();
    expect(w.provider.requests).toHaveLength(1);
    session.abandon(ID);
    await finishing;
    const record = stored(w);
    expect(w.provider.signals[0]?.aborted).toBe(true);
    expect(record).toMatchObject({ phase: 'ended', unchecked: { why: 'interrupted' } });
    expect(record.counts).toMatchObject({ failures: 0, readable: 0 });
    expect(record.run).toMatchObject({ notReadable: 0, nextTryAtMs: null });
  });
});

describe('no provider at the moment of sending (a key that vanished after the status read)', () => {
  const noProvider = (w: World) => ({ ...w.credentials, providerFor: () => Promise.resolve(null) });

  it('a beat clears its request through the normal path, counts nothing, and the next beat is not refused for 40 seconds', async () => {
    const w = world();
    seed(w);
    const session = sessionFor(w, { credentials: noProvider(w) });
    await session.beat(ID, w.matches());
    expect(w.provider.requests).toHaveLength(0);
    expect(stored(w).inFlight).toBeNull();
    expect(stored(w).counts).toMatchObject({ failures: 0, readable: 0 });
    expect(stored(w).run).toMatchObject({ notReadable: 0, nextTryAtMs: null });
    // The key is back: the very next beat asks.
    await w.advance(15_000);
    await sessionFor(w).beat(ID, w.matches());
    expect(w.provider.requests).toHaveLength(1);
  });

  it('the last check is closed as not checked for want of a key, not as failed', async () => {
    const w = world();
    seed(w);
    ended(w);
    await sessionFor(w, { credentials: noProvider(w) }).finish(ID, w.matches());
    expect(w.provider.requests).toHaveLength(0);
    expect(stored(w)).toMatchObject({ phase: 'ended', unchecked: { why: 'no-key' } });
    expect(stored(w).counts.failures).toBe(0);
  });
});

describe('a store error while the beat replies does not end Coach for the meeting (contracts: `stop: true` is for real cases)', () => {
  /** The store's `get` fails, once, from its `nth` call on; every other path is the world's own. */
  const failingGet = (w: World, nth: number, times = 1) => {
    let calls = 0;
    return {
      ...w.store,
      get: (id: string) => {
        calls += 1;
        return calls >= nth && calls < nth + times ? Promise.reject(new Error('transient')) : w.store.get(id);
      },
    };
  };

  it('replies no view and no stop, so the clock keeps beating, and the next beat works', async () => {
    const w = world();
    seed(w);
    w.settings.enabled = false; // a beat that asks nothing: its reply is the last read
    const session = sessionFor(w, { records: failingGet(w, 2) });
    const reply = await session.beat(ID, w.matches());
    expect(reply).toEqual({ view: null, stop: false });
    w.settings.enabled = true;
    await w.advance(15_000);
    const next = await session.beat(ID, w.matches());
    expect(next.stop).toBe(false);
    expect(next.view).not.toBeNull();
    expect(w.provider.requests).toHaveLength(1);
  });

  it('still stops for the real cases: no record, and a record that has ended', async () => {
    const w = world();
    expect(await sessionFor(w).beat(ID, w.matches())).toEqual({ view: null, stop: true });
    seed(w, { phase: 'ended' });
    expect((await sessionFor(w).beat(ID, w.matches())).stop).toBe(true);
  });
});

// 023 FR-018, decision 130 (owner, 2026-11-27: "(b) Coach uses Ask's provider"): Coach has no provider of its own. One
// meeting's transcript goes to one provider: the chat provider, read at every send.
describe('Coach sends only to the chat provider, read at every send', () => {
  const sent = (w: World, id: 'openai' | 'anthropic') => w.providers[id].requests;

  it('with the chat provider on Anthropic, the request goes to Anthropic with the Coach model for Anthropic and never to OpenAI', async () => {
    const w = world();
    seed(w); // the record was seeded on OpenAI and Sol: it does not decide where a request goes
    w.settings.provider = 'anthropic';
    await sessionFor(w).beat(ID, w.matches());
    expect(sent(w, 'anthropic')).toHaveLength(1);
    expect(sent(w, 'anthropic')[0]?.model).toBe(defaultModel('anthropic'));
    expect(sent(w, 'openai')).toHaveLength(0);
    expect(stored(w)).toMatchObject({ provider: 'anthropic', model: defaultModel('anthropic') });
  });

  it('with the chat provider on OpenAI the request uses gpt-6.1-sol, whatever model the record or Ask holds', async () => {
    const w = world();
    seed(w, { model: 'gpt-6-luna' });
    w.settings.provider = 'openai';
    await sessionFor(w).beat(ID, w.matches());
    expect(sent(w, 'openai')).toHaveLength(1);
    expect(sent(w, 'openai')[0]?.model).toBe('gpt-6.1-sol');
    expect(sent(w, 'anthropic')).toHaveLength(0);
  });

  it('a change of chat provider between two beats sends the second beat to the new provider', async () => {
    const w = world();
    seed(w);
    const session = sessionFor(w);
    await session.beat(ID, w.matches());
    expect(sent(w, 'openai')).toHaveLength(1);
    w.settings.provider = 'anthropic';
    w.provider.then({ kind: 'answer', text: 'unused' });
    // A first answer that could not be read spaces the next try; here the first was readable, so new lines make the second.
    w.segments = [
      ...w.segments,
      { ...w.segments[w.segments.length - 1]!, id: 'late', text: 'One more thing from the call.' },
    ];
    await w.advance(60_000);
    await session.beat(ID, w.matches());
    expect(sent(w, 'openai')).toHaveLength(1);
    expect(sent(w, 'anthropic')).toHaveLength(1);
    expect(sent(w, 'anthropic')[0]?.model).toBe(defaultModel('anthropic'));
    expect(stored(w).provider).toBe('anthropic');
  });

  it('reads the chat provider again at the last look: a change while the beat waited decides where it goes, with that provider’s own checks', async () => {
    const w = world();
    seed(w);
    let reads = 0;
    const session = sessionFor(w, {
      chatProvider: () => {
        reads += 1;
        return Promise.resolve(reads === 1 ? 'openai' : 'anthropic');
      },
    });
    await session.beat(ID, w.matches());
    expect(reads).toBeGreaterThanOrEqual(2);
    expect(sent(w, 'openai')).toHaveLength(0);
    expect(sent(w, 'anthropic')).toHaveLength(1);
    expect(sent(w, 'anthropic')[0]?.model).toBe(defaultModel('anthropic'));
  });

  it('no key for the chat provider is no request at all: it never falls back to the provider that has a key', async () => {
    const w = world();
    seed(w);
    w.settings.provider = 'anthropic';
    w.keys.anthropic = false;
    await sessionFor(w).beat(ID, w.matches());
    await sessionFor(w).finish(ID, w.matches());
    expect(sent(w, 'openai')).toHaveLength(0);
    expect(sent(w, 'anthropic')).toHaveLength(0);
  });

  it.each(['openai', 'anthropic'] as const)(
    'with the chat provider on %s, no beat and no last check reaches the key store or a request for any other provider',
    async (chat) => {
      const w = world();
      seed(w);
      w.settings.provider = chat;
      const session = sessionFor(w);
      await session.beat(ID, w.matches());
      await session.finish(ID, w.matches());
      const other = chat === 'openai' ? 'anthropic' : 'openai';
      expect(sent(w, other)).toHaveLength(0);
      expect(sent(w, chat).length).toBeGreaterThanOrEqual(1);
      expect(w.asked.length).toBeGreaterThan(0);
      expect(new Set(w.asked)).toEqual(new Set([chat]));
      expect(stored(w).phase).toBe('ended');
    },
  );
});

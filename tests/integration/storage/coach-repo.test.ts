// 023 T014 (FR-039, FR-045, FR-050, FR-051, SC-007): the coach record's store. Version 5 adds `coachRecords` and touches
// nothing else; `get` and `listOpen` read it; the offscreen document's store wrapper has no way to write it.
import { readFileSync } from 'node:fs';
import { openDB } from 'idb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beatChange, commandChange } from '@/core/coach/changes';
import { CoachRepo } from '@/storage/coach-repo';
import { DB_VERSION, openLiveAssistDb, type LiveAssistDb } from '@/storage/db';
import { MeetingRepo } from '@/storage/meeting-repo';
import { offscreenStore } from '@/entrypoints/offscreen/store';
import { spokenBy, storedCoachRecord, storedMeeting, storedSegment } from '../../support/stored-meetings';

let n = 0;
let name: string;
let db: LiveAssistDb;

beforeEach(async () => {
  n += 1;
  name = `coach-repo-test-${n}`;
  db = await openLiveAssistDb(name);
});

describe('IndexedDB version 5 (023)', () => {
  it('is version 5', () => expect(DB_VERSION).toBe(5));

  it('creates the coachRecords store, keyed by meeting id, beside the other five', () => {
    expect([...db.objectStoreNames].sort()).toEqual([
      'captionTurns',
      'chatTurns',
      'coachRecords',
      'meetingContexts',
      'meetings',
      'segments',
    ]);
    const store = db.transaction('coachRecords').store;
    expect(store.keyPath).toBe('meetingId');
    expect(store.autoIncrement).toBe(false);
  });

  it('upgrades a version-4 database: every row of every store as it was, an empty coachRecords', async () => {
    const upgradeName = `${name}-from-4`;
    const meeting = storedMeeting({ id: 'old' });
    const segment = storedSegment('old', 0, spokenBy('Jane'));
    const v4 = await openDB(upgradeName, 4, {
      upgrade(d) {
        const m = d.createObjectStore('meetings', { keyPath: 'id' });
        m.createIndex('startedAt', 'startedAt');
        const s = d.createObjectStore('segments', { keyPath: 'id' });
        s.createIndex('meetingId', 'meetingId');
        s.createIndex('meetingStart', ['meetingId', 'startMs']);
        const c = d.createObjectStore('chatTurns', { keyPath: 'id' });
        c.createIndex('meetingId', 'meetingId');
        c.createIndex('meetingSeq', ['meetingId', 'seq']);
        d.createObjectStore('meetingContexts', { keyPath: 'meetingId' });
        d.createObjectStore('captionTurns', { keyPath: ['meetingId', 'seq'] });
      },
    });
    await v4.put('meetings', meeting);
    await v4.put('segments', segment);
    await v4.put('chatTurns', { id: 'old:chat:0', meetingId: 'old', seq: 0, question: 'Q', answer: 'A' });
    await v4.put('meetingContexts', { meetingId: 'old', version: 1, notes: null, updatedAt: 1, schemaVersion: 1 });
    await v4.put('captionTurns', { meetingId: 'old', seq: 0, startMs: 0, speakerName: 'Jane', self: false, text: 'x' });
    v4.close();

    const upgraded = await openLiveAssistDb(upgradeName);
    expect(upgraded.version).toBe(5);
    expect(await upgraded.count('coachRecords')).toBe(0);
    expect(await upgraded.get('meetings', 'old')).toEqual(meeting);
    expect(await upgraded.get('segments', segment.id)).toEqual(segment);
    expect(await upgraded.count('chatTurns')).toBe(1);
    expect(await upgraded.count('meetingContexts')).toBe(1);
    expect(await upgraded.count('captionTurns')).toBe(1);
    expect([...upgraded.transaction('segments').store.indexNames].sort()).toEqual(['meetingId', 'meetingStart']);
    upgraded.close();
  });
});

describe('CoachRepo', () => {
  it('has no record for a meeting that has none', async () => {
    expect(await new CoachRepo(db).get('nope')).toBeUndefined();
  });

  it('reads a record as it was stored', async () => {
    const record = storedCoachRecord('m1');
    await db.put('coachRecords', record);
    expect(await new CoachRepo(db).get('m1')).toEqual(record);
  });

  it('lists the records whose phase is not ended, a closing one included', async () => {
    await db.put('coachRecords', storedCoachRecord('a', { phase: 'running' }));
    await db.put('coachRecords', storedCoachRecord('b', { phase: 'closing', closingAt: 5 }));
    await db.put('coachRecords', storedCoachRecord('c', { phase: 'ended' }));
    const open = await new CoachRepo(db).listOpen();
    expect(open.map((r) => r.meetingId).sort()).toEqual(['a', 'b']);
  });

  it('lists nothing when no record is open', async () => {
    await db.put('coachRecords', storedCoachRecord('c', { phase: 'ended' }));
    expect(await new CoachRepo(db).listOpen()).toEqual([]);
  });

  it('has no put: a record is made by `create` and changed by `update`, and by nothing else (T034)', () => {
    const repo = new CoachRepo(db) as unknown as Record<string, unknown>;
    expect(repo.put).toBeUndefined();
    expect(repo.set).toBeUndefined();
    expect(repo.add).toBeUndefined();
    expect(typeof repo.update).toBe('function');
    expect(typeof repo.create).toBe('function');
  });
});

// 023 T034 (FR-060, SC-012, research R15): the one write path.
describe('CoachRepo.create', () => {
  it('writes a new record once its meeting exists, and says so', async () => {
    await new MeetingRepo(db).createMeeting(storedMeeting({ id: 'm1', endedAt: null, endReason: null }));
    expect(await new CoachRepo(db).create(storedCoachRecord('m1'))).toBe(true);
    expect(await db.get('coachRecords', 'm1')).toEqual(storedCoachRecord('m1'));
  });

  it('writes nothing for a meeting that does not exist', async () => {
    expect(await new CoachRepo(db).create(storedCoachRecord('ghost'))).toBe(false);
    expect(await db.count('coachRecords')).toBe(0);
  });

  it('never replaces a record that is there', async () => {
    await new MeetingRepo(db).createMeeting(storedMeeting({ id: 'm1', endedAt: null, endReason: null }));
    const repo = new CoachRepo(db);
    await repo.create(storedCoachRecord('m1', { checkedUntilMs: 5 }));
    expect(await repo.create(storedCoachRecord('m1', { checkedUntilMs: 99 }))).toBe(false);
    expect((await db.get('coachRecords', 'm1'))?.checkedUntilMs).toBe(5);
  });
});

describe('CoachRepo.update', () => {
  afterEach(() => vi.restoreAllMocks());

  const seed = (over = {}) => db.put('coachRecords', storedCoachRecord('m1', over));

  it('reads the record, applies the change to it as it is, and stores the result', async () => {
    await seed({ checkedUntilMs: 7 });
    const next = await new CoachRepo(db).update(
      'm1',
      beatChange((r) => ({ checkedUntilMs: r.checkedUntilMs + 5 })),
    );
    expect(next?.checkedUntilMs).toBe(12);
    expect((await db.get('coachRecords', 'm1'))?.checkedUntilMs).toBe(12);
  });

  it('with no record, resolves undefined and creates nothing', async () => {
    expect(
      await new CoachRepo(db).update(
        'nope',
        beatChange(() => ({ checkedUntilMs: 1 })),
      ),
    ).toBeUndefined();
    expect(await db.count('coachRecords')).toBe(0);
  });

  it('a change that returns no change writes nothing', async () => {
    await seed();
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    const repo = new CoachRepo(db);
    expect(
      await repo.update(
        'm1',
        beatChange(() => null),
      ),
    ).toEqual(storedCoachRecord('m1'));
    expect(
      await repo.update(
        'm1',
        commandChange(() => ({ switch: 'on' })),
      ),
    ).toEqual(storedCoachRecord('m1'));
    expect(put).not.toHaveBeenCalled();
  });

  it('two updates asked together both survive: neither reads the record before the other has written it', async () => {
    await seed();
    const repo = new CoachRepo(db);
    await Promise.all([
      repo.update(
        'm1',
        commandChange(() => ({ retryAskedAt: 11 })),
      ),
      repo.update(
        'm1',
        beatChange((r) => ({ counts: { ...r.counts, readable: r.counts.readable + 1 } })),
      ),
      repo.update(
        'm1',
        commandChange(() => ({ switch: 'off', switchedOffAtMs: 3 })),
      ),
      repo.update(
        'm1',
        beatChange((r) => ({ counts: { ...r.counts, readable: r.counts.readable + 1 } })),
      ),
    ]);
    expect(await db.get('coachRecords', 'm1')).toMatchObject({
      retryAskedAt: 11,
      switch: 'off',
      switchedOffAtMs: 3,
      counts: { readable: 2 },
    });
  });

  it('two repos over one database, as two workers would be, both survive', async () => {
    await seed();
    const other = await openLiveAssistDb(name);
    const a = new CoachRepo(db);
    const b = new CoachRepo(other);
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        (i % 2 === 0 ? a : b).update(
          'm1',
          beatChange((r) => ({ counts: { ...r.counts, readable: r.counts.readable + 1 } })),
        ),
      ),
    );
    expect((await db.get('coachRecords', 'm1'))?.counts.readable).toBe(10);
    other.close();
  });

  it('a change that throws leaves the record as it was and the error reaches the caller', async () => {
    await seed({ checkedUntilMs: 4 });
    await expect(
      new CoachRepo(db).update(
        'm1',
        beatChange(() => {
          throw new Error('bad change');
        }),
      ),
    ).rejects.toThrow('bad change');
    expect((await db.get('coachRecords', 'm1'))?.checkedUntilMs).toBe(4);
  });

  it('a change that asks to write a field its owner does not own is refused and nothing is written', async () => {
    await seed();
    const sneaky = beatChange(() => ({ switch: 'off' }) as never);
    await expect(new CoachRepo(db).update('m1', sneaky)).rejects.toThrow(/switch/);
    expect((await db.get('coachRecords', 'm1'))?.switch).toBe('on');
  });
});

describe('the offscreen document and the coach record (FR-051, FR-060)', () => {
  it('its store wrapper has no coach method at all', () => {
    const repo = new MeetingRepo(db);
    const store = offscreenStore(Promise.resolve(repo));
    expect(Object.keys(store).filter((k) => /coach/i.test(k))).toEqual([]);
  });

  it('its store file never names the coach record', () => {
    const source = readFileSync(new URL('../../../src/entrypoints/offscreen/store.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/coachRecords|CoachRepo|coach-repo/);
  });
});

// 023 T014 (FR-039, FR-045, FR-050, FR-051, SC-007): the coach record's store. Version 5 adds `coachRecords` and touches
// nothing else; `get` and `listOpen` read it; the offscreen document's store wrapper has no way to write it.
import { readFileSync } from 'node:fs';
import { openDB } from 'idb';
import { beforeEach, describe, expect, it } from 'vitest';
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

  it('has no put: the one way to write a record is `update` (T034)', () => {
    const repo = new CoachRepo(db) as unknown as Record<string, unknown>;
    expect(repo.put).toBeUndefined();
    expect(repo.set).toBeUndefined();
    expect(repo.add).toBeUndefined();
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

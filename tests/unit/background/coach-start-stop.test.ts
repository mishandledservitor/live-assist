// 023 T017 (FR-001, FR-009, FR-012, FR-015, FR-020, FR-039, FR-051, FR-055, SC-001, SC-015): Start with Coach, the record that is
// written after the meeting began, the Stop flow's wiring, routing in the service worker, and that with Coach's setting off
// nothing is sent and nothing is stored. The chrome APIs are fakes, the database is fake-indexeddb, and the "network" throws.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultModel } from '@/core/chat/models';
import type { LineMatches } from '@/core/coach/match';
import type { CoachRecord } from '@/core/coach/record';
import { createMeetingControl, coachSettingSwitchedOff } from '@/entrypoints/background/meeting-control';
import { COACH_CHECKLIST_KEY } from '@/storage/coach-checklist-store';
import { DB_NAME, openLiveAssistDb, type LiveAssistDb } from '@/storage/db';
import { MeetingRepo } from '@/storage/meeting-repo';
import { CREDENTIALS_KEY, SETTINGS_KEY } from '@/storage/settings-store';
import { FakeStorageArea } from '../../support/fake-chrome-storage';
import { STORED_CHECKLIST, storedCoachRecord, storedMeeting } from '../../support/stored-meetings';

type Listener = (message: unknown, sender: unknown, sendResponse: (r: unknown) => void) => boolean | undefined;
type StorageChanges = Record<string, { oldValue?: unknown; newValue?: unknown }>;

const MEET_TAB = 7;
const OFFSCREEN = { id: 'ext', url: 'chrome-extension://ext/offscreen.html' };
const PANEL = { id: 'ext', url: 'chrome-extension://ext/sidepanel.html' };
const NO_MATCHES: LineMatches = { slips: [], asked: [], off: [], consentOff: false };

let onMessage: Listener | null;
let onStorageChanged: ((changes: StorageChanges, area: string) => void) | null;
let local: FakeStorageArea;
let session: FakeStorageArea;
let offscreenOpen: boolean;
let sent: unknown[];
let offscreenReply: unknown;
let endReply: unknown;
let tabs: Record<number, { id: number; url?: string; title?: string }>;
let getMediaStreamId: ReturnType<typeof vi.fn>;
let createDocument: ReturnType<typeof vi.fn>;
let fetchSpy: ReturnType<typeof vi.fn>;
let db: LiveAssistDb;
/** Called as the fake offscreen document handles offscreen/begin: what the coach record looked like at that moment. */
let recordAtBegin: CoachRecord | null | undefined;
/** Runs as the fake offscreen document answers `offscreen/begin`: what the real one's clock could send from then on. */
let duringBegin: ((meetingId: string) => void) | null;

const ready = () => {
  local.data.set(SETTINGS_KEY, {
    schemaVersion: 1,
    userName: 'Alex',
    keyterms: [],
    consentReminder: true,
    firstRunComplete: true,
    headphonesNoticeDismissed: false,
    // Stored before decision 130, with Coach's old provider field: read and dropped.
    coach: { enabled: true, provider: 'openai' },
  });
  local.data.set(CREDENTIALS_KEY, { elevenLabsApiKey: 'sk_test_fixture_bg_key_b4c1' });
  local.data.set('openaiCredential', 'sk_test_fixture_openai_9f2e');
  local.data.set(COACH_CHECKLIST_KEY, { checklist: STORED_CHECKLIST, fileName: 'club.json', importedAt: 5 });
};

beforeEach(async () => {
  vi.resetModules();
  (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
  db = await openLiveAssistDb(DB_NAME);
  onMessage = onStorageChanged = null;
  local = new FakeStorageArea();
  session = new FakeStorageArea();
  offscreenOpen = false;
  sent = [];
  offscreenReply = { ok: true };
  endReply = { ok: true };
  recordAtBegin = undefined;
  duringBegin = null;
  tabs = {
    [MEET_TAB]: { id: MEET_TAB, url: 'https://meet.google.com/abc-defg-hij', title: 'Standup' },
    10: { id: 10, url: 'https://example.com/call', title: 'Other site' },
    11: { id: 11, url: 'https://meet.google.com/landing', title: 'Meet home' },
  };
  getMediaStreamId = vi.fn(() => Promise.resolve('stream-xyz'));
  createDocument = vi.fn(() => {
    offscreenOpen = true;
    return Promise.resolve();
  });
  fetchSpy = vi.fn(() => Promise.reject(new Error('no network in this test')));
  vi.stubGlobal('fetch', fetchSpy);
  vi.stubGlobal('chrome', {
    storage: {
      local,
      sync: new FakeStorageArea(),
      session,
      onChanged: { addListener: (l: (changes: StorageChanges, area: string) => void) => (onStorageChanged = l) },
    },
    sidePanel: { setPanelBehavior: vi.fn(() => Promise.resolve()), open: vi.fn(() => Promise.resolve()) },
    action: { onClicked: { addListener: vi.fn() } },
    tabCapture: { getMediaStreamId },
    offscreen: {
      createDocument,
      closeDocument: vi.fn(() => {
        offscreenOpen = false;
        return Promise.resolve();
      }),
      Reason: { USER_MEDIA: 'USER_MEDIA' },
    },
    tabs: {
      get: vi.fn((id: number) => (tabs[id] ? Promise.resolve(tabs[id]) : Promise.reject(new Error('No tab')))),
      sendMessage: vi.fn(() => Promise.resolve({ ok: true })),
      onRemoved: { addListener: vi.fn() },
      onUpdated: { addListener: vi.fn() },
    },
    runtime: {
      onConnect: { addListener: vi.fn() },
      id: 'ext',
      ContextType: { OFFSCREEN_DOCUMENT: 'OFFSCREEN_DOCUMENT' },
      getURL: (p: string) => `chrome-extension://ext/${p}`,
      getContexts: vi.fn(() => Promise.resolve(offscreenOpen ? [{ contextType: 'OFFSCREEN_DOCUMENT' }] : [])),
      sendMessage: vi.fn(async (m: unknown) => {
        sent.push(m);
        const message = m as { type: string; meetingId?: string };
        if (message.type === 'offscreen/begin') {
          recordAtBegin = (await db.get('coachRecords', message.meetingId!)) ?? null;
          // The offscreen document makes the meeting; the service worker's record needs it to exist.
          if ((offscreenReply as { ok: boolean }).ok)
            await new MeetingRepo(db).createMeeting(
              storedMeeting({ id: message.meetingId!, endedAt: null, endReason: null }),
            );
          duringBegin?.(message.meetingId!);
          return offscreenReply;
        }
        return message.type === 'offscreen/end' ? endReply : { ok: true };
      }),
      onMessage: { addListener: (l: Listener) => (onMessage = l) },
    },
  });
  const background = (await import('@/entrypoints/background')).default as { main: () => void };
  background.main();
});

afterEach(() => {
  vi.unstubAllGlobals();
  db.close();
});

async function send(message: unknown, sender: unknown = PANEL): Promise<unknown> {
  let resolve: (r: unknown) => void = () => {};
  const replied = new Promise((r) => (resolve = r));
  const handled = onMessage!(message, sender, resolve);
  expect(handled).toBe(true);
  return replied;
}
const start = (tabId = MEET_TAB, coach?: { confirmedAt: number }) =>
  send({ type: 'meeting/start', tabId, language: { kind: 'auto' }, ...(coach ? { coach } : {}) });
/** The user's chat settings, as Settings → Questions saves them (Coach has no provider of its own: decision 130). */
const setChat = (chat: { provider: 'openai' | 'anthropic'; models?: { openai?: string; anthropic?: string } }) =>
  local.data.set(SETTINGS_KEY, { ...(local.data.get(SETTINGS_KEY) as object), chat });
const ofType = (type: string) => sent.filter((m) => (m as { type: string }).type === type);
const records = () => db.getAll('coachRecords');

describe('Start with Coach: the refusals start nothing and write no record (FR-009)', () => {
  it.each([
    [
      'Coach’s setting is off',
      () =>
        local.data.set(SETTINGS_KEY, {
          ...(local.data.get(SETTINGS_KEY) as object),
          coach: { enabled: false },
        }),
      MEET_TAB,
      'coach-unavailable',
    ],
    ['no checklist is stored', () => local.data.delete(COACH_CHECKLIST_KEY), MEET_TAB, 'coach-unavailable'],
    [
      'no key is saved for the chat provider',
      () => local.data.delete('openaiCredential'),
      MEET_TAB,
      'coach-unavailable',
    ],
    [
      'the other provider’s key is saved, not the chat provider’s',
      () => {
        local.data.delete('openaiCredential');
        local.data.set('anthropicCredential', 'sk_test_fixture_anth_1111');
      },
      MEET_TAB,
      'coach-unavailable',
    ],
    [
      'the chat provider is Anthropic and only OpenAI’s key is saved',
      () => setChat({ provider: 'anthropic' }),
      MEET_TAB,
      'coach-unavailable',
    ],
    ['the tab is not a Meet call', () => undefined, 10, 'coach-not-meet'],
    ['the tab is the Meet landing page, not a call', () => undefined, 11, 'coach-not-meet'],
  ] as [string, () => void, number, string][])('when %s', async (_name, arrange, tabId, error) => {
    ready();
    arrange();
    expect(await start(tabId, { confirmedAt: 1_700_000_000_000 })).toEqual({ ok: false, error });
    expect(getMediaStreamId).not.toHaveBeenCalled();
    expect(createDocument).not.toHaveBeenCalled();
    expect(ofType('offscreen/begin')).toEqual([]);
    expect(await records()).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('Start with Coach', () => {
  it('passes the pattern sources and the timing to the offscreen document, and writes the record only once it answered ok', async () => {
    ready();
    const result = (await start(MEET_TAB, { confirmedAt: 1_700_000_000_000 })) as { ok: boolean; meetingId: string };
    expect(result.ok).toBe(true);
    const begin = ofType('offscreen/begin')[0] as { coach?: unknown };
    expect(begin.coach).toEqual({
      patterns: { neverSay: [], consent: ['transcrib'] },
      timing: { beatMs: 15_000, settleMs: 10_000, matchLimitMs: 100 },
    });
    // Nothing of the checklist but pattern sources: no label, description, approved line or name.
    expect(JSON.stringify(begin.coach)).not.toMatch(/promise|Invented club call|Notice/);
    expect(recordAtBegin).toBeNull();
    const [record] = await records();
    expect(record).toMatchObject({
      meetingId: result.meetingId,
      confirmedAt: 1_700_000_000_000,
      provider: 'openai',
      model: 'gpt-6.1-sol',
      phase: 'running',
      switch: 'on',
      checklist: { name: 'Invented club call' },
    });
    // Nobody confirmed anything at Start (decision 134): no point is ticked, and consent is not waiting on a spoken yes.
    expect(record!.ticks.ticks).toEqual({});
    expect(record!.consent.state).toBe('yes');
  });

  it('writes the record for the chat provider with Coach’s model for it: Anthropic’s key and the Anthropic Coach model', async () => {
    ready();
    local.data.delete('openaiCredential');
    local.data.set('anthropicCredential', 'sk_test_fixture_anth_1111');
    setChat({ provider: 'anthropic' });
    expect(await start(MEET_TAB, { confirmedAt: 5 })).toMatchObject({ ok: true });
    const [record] = await records();
    expect(record).toMatchObject({ provider: 'anthropic', model: defaultModel('anthropic') });
  });

  it('on OpenAI the record’s model is gpt-6.1-sol even when Ask is set to another OpenAI model', async () => {
    ready();
    setChat({ provider: 'openai', models: { openai: 'gpt-6-luna' } });
    expect(await start(MEET_TAB, { confirmedAt: 5 })).toMatchObject({ ok: true });
    const [record] = await records();
    expect(record).toMatchObject({ provider: 'openai', model: 'gpt-6.1-sol' });
  });

  it('the timing travels in the begin message in both modes: the constants in production, the test’s stored values in the e2e build', async () => {
    ready();
    local.data.set('e2eCoachBeatMs', 500);
    local.data.set('e2eCoachSettleMs', 1_000);
    local.data.set('e2eCoachMatchLimitMs', 50);
    await start(MEET_TAB, { confirmedAt: 5 });
    // The test ran in production mode: the stored e2e values are never read.
    expect((ofType('offscreen/begin')[0] as { coach: { timing: unknown } }).coach.timing).toEqual({
      beatMs: 15_000,
      settleMs: 10_000,
      matchLimitMs: 100,
    });
    await send({ type: 'meeting/stop' });
    sent.length = 0;

    vi.stubEnv('MODE', 'e2e');
    try {
      vi.resetModules();
      onMessage = null;
      const background = (await import('@/entrypoints/background')).default as { main: () => void };
      background.main();
      await start(MEET_TAB, { confirmedAt: 6 });
      expect((ofType('offscreen/begin')[0] as { coach: { timing: unknown } }).coach.timing).toEqual({
        beatMs: 500,
        settleMs: 1_000,
        matchLimitMs: 50,
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('a start whose offscreen document says no leaves no record', async () => {
    ready();
    offscreenReply = { ok: false, message: 'getUserMedia failed' };
    expect(await start(MEET_TAB, { confirmedAt: 5 })).toEqual({ ok: false, error: 'offscreen-failed' });
    expect(await records()).toEqual([]);
  });

  it('a start without coach sends no coach, writes no record and never touches the provider', async () => {
    ready();
    expect(await start()).toMatchObject({ ok: true });
    expect(ofType('offscreen/begin')[0]).not.toHaveProperty('coach');
    expect(await records()).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('Coach’s setting off by default: nothing is sent, nothing is stored, from Start to Stop and a beat after', async () => {
    local.data.set(SETTINGS_KEY, {
      schemaVersion: 1,
      userName: 'Alex',
      keyterms: [],
      consentReminder: true,
      firstRunComplete: true,
      headphonesNoticeDismissed: false,
    });
    local.data.set(CREDENTIALS_KEY, { elevenLabsApiKey: 'sk_test_fixture_bg_key_b4c1' });
    const { meetingId } = (await start()) as { meetingId: string };
    expect(await send({ type: 'coach/beat', meetingId, matches: NO_MATCHES }, OFFSCREEN)).toEqual({
      view: null,
      stop: true,
    });
    expect(await send({ type: 'coach/view', meetingId })).toBeNull();
    await send({ type: 'meeting/stop' });
    expect(await records()).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
    const everything = JSON.stringify(sent);
    expect(everything).not.toMatch(/coach/i);
  });

  it('closes an interrupted meeting’s record and a stale closing one at the next start, sending nothing', async () => {
    ready();
    const meetings = new MeetingRepo(db);
    await meetings.createMeeting(storedMeeting({ id: 'crashed', endedAt: null, endReason: null }));
    await meetings.createMeeting(storedMeeting({ id: 'cut-short' }));
    await db.put('coachRecords', storedCoachRecord('crashed', { phase: 'running', checkedUntilMs: 3_000 }));
    await db.put(
      'coachRecords',
      storedCoachRecord('cut-short', { phase: 'closing', closingAt: 1, checkedUntilMs: 9_000 }),
    );
    expect(await start()).toMatchObject({ ok: true });
    const closed = Object.fromEntries((await records()).map((r) => [r.meetingId, r]));
    expect(closed.crashed).toMatchObject({ phase: 'ended', turns: [] });
    expect(closed.crashed?.unchecked).toEqual({ fromMs: 3_000, why: 'interrupted' });
    expect(closed['cut-short']?.unchecked).toEqual({ fromMs: 9_000, why: 'interrupted' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('does not close the record of a meeting whose start is refused', async () => {
    ready();
    await db.put('coachRecords', storedCoachRecord('crashed', { phase: 'running' }));
    expect(await start(10, { confirmedAt: 5 })).toMatchObject({ ok: false });
    expect((await records())[0]?.phase).toBe('running');
  });
});

describe('the gap at Start (FR-039, FR-051, FR-062)', () => {
  const beatFor = (meetingId: string) => send({ type: 'coach/beat', meetingId, matches: NO_MATCHES }, OFFSCREEN);

  it('a beat that arrives before the record is written is skipped, not told to stop for good', async () => {
    ready();
    const early: { reply?: Promise<unknown> } = {};
    duringBegin = (meetingId) => void (early.reply = beatFor(meetingId));
    const { meetingId } = (await start(MEET_TAB, { confirmedAt: 5 })) as { meetingId: string };
    expect(await early.reply).toEqual({ view: null, stop: false });
    // The record is there once Start has answered, and the clock's next beat is served.
    expect(await beatFor(meetingId)).toMatchObject({ stop: false, view: { meetingId } });
  });

  it('a coach/view between the record being written and the meeting being remembered does not close it as interrupted', async () => {
    ready();
    let during: unknown;
    const set = session.set.bind(session);
    session.set = async (items: Record<string, unknown>) => {
      const active = items.activeMeeting as { meetingId: string } | undefined;
      if (active) during = await send({ type: 'coach/view', meetingId: active.meetingId });
      return set(items);
    };
    const { meetingId } = (await start(MEET_TAB, { confirmedAt: 5 })) as { meetingId: string };
    expect(during).toMatchObject({ meetingId, status: 'on' });
    const [record] = await records();
    expect(record).toMatchObject({ meetingId, phase: 'running', unchecked: null });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a beat between the record being written and the meeting being remembered is served, not closed', async () => {
    ready();
    let during: unknown;
    const set = session.set.bind(session);
    session.set = async (items: Record<string, unknown>) => {
      const active = items.activeMeeting as { meetingId: string } | undefined;
      if (active) during = await beatFor(active.meetingId);
      return set(items);
    };
    const { meetingId } = (await start(MEET_TAB, { confirmedAt: 5 })) as { meetingId: string };
    expect(during).toMatchObject({ stop: false, view: { meetingId } });
    expect((await records())[0]).toMatchObject({ phase: 'running' });
  });

  it('a start that fails leaves no record, whatever reached the service worker meanwhile, and a later beat is told to stop', async () => {
    ready();
    offscreenReply = { ok: false, message: 'getUserMedia failed' };
    duringBegin = (meetingId) => void beatFor(meetingId);
    expect(await start(MEET_TAB, { confirmedAt: 5 })).toEqual({ ok: false, error: 'offscreen-failed' });
    expect(await records()).toEqual([]);
    expect(await beatFor('someone-else')).toEqual({ view: null, stop: true });
  });

  it('once Start has finished a meeting with no record is not a starting one: its beat stops', async () => {
    ready();
    const { meetingId } = (await start(MEET_TAB, { confirmedAt: 5 })) as { meetingId: string };
    await db.delete('coachRecords', meetingId);
    expect(await beatFor(meetingId)).toEqual({ view: null, stop: true });
  });
});

describe('Stop and the meeting ending by itself', () => {
  const MATCHES: LineMatches = {
    slips: [{ entry: 'refund-window', lineId: 'm:mixed:1' }],
    asked: [],
    off: [],
    consentOff: false,
  };

  it('Stop replies at once and hands the end’s matches to the last check, which is not waited for', async () => {
    ready();
    const { meetingId } = (await start(MEET_TAB, { confirmedAt: 5 })) as { meetingId: string };
    endReply = { ok: true, coachMatches: MATCHES };
    expect(await send({ type: 'meeting/stop' })).toEqual({ ok: true });
    // The meeting row was never ended by the fake offscreen document and no key can answer here: the point is that the
    // record is closed by the Stop flow, not by the reply.
    await vi.waitFor(async () => expect((await db.get('coachRecords', meetingId))?.phase).toBe('ended'));
    expect(ofType('offscreen/end')).toHaveLength(1);
  });

  it('the offscreen document ending the meeting by itself starts the same flow with the matches it sent', async () => {
    ready();
    const { meetingId } = (await start(MEET_TAB, { confirmedAt: 5 })) as { meetingId: string };
    expect(await send({ type: 'offscreen/ended', reason: 'call-ended', coachMatches: MATCHES }, OFFSCREEN)).toEqual({
      ok: true,
    });
    await vi.waitFor(async () => expect((await db.get('coachRecords', meetingId))?.phase).toBe('ended'));
  });

  it('a meeting without Coach has no Stop flow for it', async () => {
    ready();
    await start();
    await send({ type: 'meeting/stop' });
    expect(await records()).toEqual([]);
  });
});

describe('routing', () => {
  it('coach/beat is accepted only from the offscreen document', async () => {
    ready();
    const { meetingId } = (await start(MEET_TAB, { confirmedAt: 5 })) as { meetingId: string };
    const reply = (await send({ type: 'coach/beat', meetingId, matches: NO_MATCHES }, OFFSCREEN)) as {
      view: unknown;
      stop: boolean;
    };
    expect(reply.stop).toBe(false);
    expect(reply.view).toMatchObject({ meetingId, status: 'on' });
    // From the side panel, or from nothing we know, it is not handled at all.
    expect(onMessage!({ type: 'coach/beat', meetingId, matches: NO_MATCHES }, PANEL, () => undefined)).toBe(false);
    expect(
      onMessage!({ type: 'coach/beat', meetingId, matches: NO_MATCHES }, { id: 'someone-else' }, () => undefined),
    ).toBe(false);
  });

  it('the panel’s commands reach the commands: import, info, view, set', async () => {
    ready();
    local.data.delete(COACH_CHECKLIST_KEY);
    const raw = {
      version: 1,
      name: 'Kite',
      items: [{ id: 'a', label: 'A', who: 'host', description: 'The host says a.' }],
    };
    expect(await send({ type: 'coach/import-checklist', fileName: 'k.json', text: JSON.stringify(raw) })).toMatchObject(
      { ok: true, name: 'Kite', items: 1 },
    );
    expect(await send({ type: 'coach/checklist-info' })).toMatchObject({ name: 'Kite', items: 1 });
    const { meetingId } = (await start(MEET_TAB, { confirmedAt: 5 })) as { meetingId: string };
    expect(await send({ type: 'coach/view', meetingId })).toMatchObject({ status: 'on' });
    expect(await send({ type: 'coach/set', meetingId, on: false })).toMatchObject({ status: 'off' });
    expect(await send({ type: 'coach/remove-checklist' })).toEqual({ ok: true });
  });

  it('turning Coach’s setting off in Settings switches the running meeting off at once', async () => {
    ready();
    const { meetingId } = (await start(MEET_TAB, { confirmedAt: 5 })) as { meetingId: string };
    const settings = local.data.get(SETTINGS_KEY) as { coach: object };
    onStorageChanged!(
      {
        [SETTINGS_KEY]: {
          oldValue: settings,
          newValue: { ...settings, coach: { enabled: false } },
        },
      },
      'local',
    );
    await vi.waitFor(async () => expect((await db.get('coachRecords', meetingId))?.switch).toBe('off'));
  });

  it('an unrelated change to the settings does nothing to it', async () => {
    ready();
    const { meetingId } = (await start(MEET_TAB, { confirmedAt: 5 })) as { meetingId: string };
    const settings = local.data.get(SETTINGS_KEY) as object;
    onStorageChanged!(
      { [SETTINGS_KEY]: { oldValue: settings, newValue: { ...settings, askEnabled: false } } },
      'local',
    );
    await new Promise((r) => setTimeout(r, 20));
    expect((await db.get('coachRecords', meetingId))?.switch).toBe('on');
  });
});

describe('coachSettingSwitchedOff', () => {
  const change = (oldCoach: unknown, newCoach: unknown) => ({
    [SETTINGS_KEY]: { oldValue: { coach: oldCoach }, newValue: { coach: newCoach } },
  });
  it('is true only when Coach went from on to off in the local area', () => {
    expect(coachSettingSwitchedOff(change({ enabled: true }, { enabled: false }), 'local')).toBe(true);
    expect(coachSettingSwitchedOff(change({ enabled: false }, { enabled: true }), 'local')).toBe(false);
    expect(coachSettingSwitchedOff(change({ enabled: true }, { enabled: true, provider: 'anthropic' }), 'local')).toBe(
      false,
    );
    expect(coachSettingSwitchedOff(change({ enabled: true }, { enabled: false }), 'sync')).toBe(false);
    expect(coachSettingSwitchedOff({ other: { oldValue: 1, newValue: 2 } }, 'local')).toBe(false);
    expect(coachSettingSwitchedOff({ [SETTINGS_KEY]: { oldValue: { coach: { enabled: true } } } }, 'local')).toBe(true);
  });
});

describe('createMeetingControl with Coach hooks (the Stop flow is started, never waited for)', () => {
  const hooks = (finish: () => Promise<void>) => {
    const calls: unknown[][] = [];
    const created: unknown[] = [];
    return {
      calls,
      created,
      coach: {
        checklist: () => Promise.resolve({ checklist: STORED_CHECKLIST, fileName: 'c.json', importedAt: 1 }),
        timing: () => Promise.resolve({ beatMs: 15_000, settleMs: 10_000, matchLimitMs: 100 }),
        records: { create: (r: unknown) => (created.push(r), Promise.resolve(true)) },
        session: {
          closeOpen: () => (calls.push(['closeOpen', sent.length]), Promise.resolve()),
          finish: (...a: unknown[]) => (calls.push(['finish', ...a]), finish()),
        },
      },
    };
  };
  const control = (h: ReturnType<typeof hooks>) =>
    createMeetingControl({ streamIdFor: () => Promise.resolve('s') }, undefined, { coach: h.coach });

  it('closeOpen runs for every start, before offscreen/begin; finish gets the meeting and the matches and is not waited for', async () => {
    ready();
    const h = hooks(() => new Promise(() => undefined));
    const c = control(h);
    const started = (await c.start(MEET_TAB, { kind: 'auto' }, { confirmedAt: 9 })) as {
      ok: boolean;
      meetingId: string;
    };
    expect(started.ok).toBe(true);
    const beginIndex = sent.findIndex((m) => (m as { type: string }).type === 'offscreen/begin');
    expect(h.calls[0]).toEqual(['closeOpen', beginIndex]);
    expect(h.created).toHaveLength(1);
    endReply = { ok: true, coachMatches: NO_MATCHES };
    await expect(c.stop()).resolves.toEqual({ ok: true });
    expect(h.calls[1]).toEqual(['finish', started.meetingId, NO_MATCHES]);
  });

  it('a meeting started without coach never reaches finish', async () => {
    ready();
    const h = hooks(() => Promise.resolve());
    const c = control(h);
    await c.start(MEET_TAB, { kind: 'auto' });
    await c.stop();
    expect(h.calls.map((x) => x[0])).toEqual(['closeOpen']);
    expect(h.created).toHaveLength(0);
  });

  it('the meeting ending by itself reaches finish with the notice’s matches', async () => {
    ready();
    const h = hooks(() => Promise.resolve());
    const c = control(h);
    const started = (await c.start(MEET_TAB, { kind: 'auto' }, { confirmedAt: 9 })) as { meetingId: string };
    await c.ended({ type: 'offscreen/ended', reason: 'failed', coachMatches: NO_MATCHES });
    expect(h.calls.at(-1)).toEqual(['finish', started.meetingId, NO_MATCHES]);
  });
});

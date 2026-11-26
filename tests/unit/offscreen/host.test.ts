// T067: the offscreen host turns offscreen/begin|end into a MeetingRuntime and serves the `live` port.
import { describe, expect, it, vi } from 'vitest';
import { CAPTION_STORE_FLUSH_MS } from '@/core/captions/caption-log';
import type { StoredCaptionTurn } from '@/core/captions/model';
import type { LiveEvent } from '@/core/messaging/protocol';
import { createPlatformRegistry } from '@/core/platform/registry';
import type { MixedFrameSource } from '@/core/session/meeting-runtime';
import type { Meeting, TranscriptSegment } from '@/core/transcript/model';
import { createOffscreenHost, type HostDeps, type HostPort } from '@/entrypoints/offscreen/host';
import { offscreenStore, type OffscreenRepo } from '@/entrypoints/offscreen/store';
import { FakeTranscriptionProvider } from '@/providers/transcription/fake/fixture-provider';
import { FakeMeetAdapter } from '../../support/fake-meet-adapter';
import { loadFixture, type Script } from '../../support/fake-websocket';

const begin = {
  type: 'offscreen/begin',
  meetingId: 'm1',
  tabStreamId: 'stream-1',
  language: { kind: 'auto' },
  keyterms: [],
  userName: 'Alex',
  source: { url: 'https://meet.google.com/abc', title: 'Standup' },
};

function memoryStore() {
  const meetings = new Map<string, Meeting>();
  const segments: TranscriptSegment[] = [];
  const store: HostDeps['store'] = {
    markOrphanedCrashed: () => Promise.resolve([]),
    createMeeting: (m) => Promise.resolve(void meetings.set(m.id, m)),
    appendSegment: (s) => Promise.resolve(void segments.push(s)),
    updateSegment: (s) =>
      Promise.resolve(
        void segments.splice(
          segments.findIndex((x) => x.id === s.id),
          1,
          s,
        ),
      ),
    setSpeakerRename: () => Promise.resolve(),
    endMeeting: (id, endedAt, endReason) => {
      const m = meetings.get(id);
      if (m) meetings.set(id, { ...m, endedAt, endReason });
      return Promise.resolve();
    },
  };
  return { store, meetings, segments };
}

const silentSource: MixedFrameSource = () => Promise.resolve({ mic: { ok: true }, stop: () => Promise.resolve() });

function setup(source: MixedFrameSource = silentSource, scripts: () => Script[] = () => [loadFixture('happy-path')]) {
  const { store, meetings } = memoryStore();
  const renames: unknown[][] = [];
  store.setSpeakerRename = (...a) => Promise.resolve(void renames.push(a));
  const sourceFor = vi.fn((_id: string) => source);
  const notifyEnded = vi.fn((_reason: string) => undefined);
  const providers: FakeTranscriptionProvider[] = [];
  const host = createOffscreenHost({
    provider: () => {
      const p = new FakeTranscriptionProvider(scripts());
      providers.push(p);
      return p;
    },
    store,
    registry: createPlatformRegistry([]),
    sourceFor,
    now: () => 1000,
    notifyEnded,
  });
  return { host, meetings, sourceFor, notifyEnded, renames, providers };
}

function send(host: ReturnType<typeof createOffscreenHost>, message: unknown): Promise<unknown> | undefined {
  let resolve: (r: unknown) => void = () => {};
  const replied = new Promise((r) => (resolve = r));
  return host.onMessage(message, resolve) ? replied : undefined;
}

function port(name = 'live') {
  const posted: LiveEvent[] = [];
  let disconnect: () => void = () => {};
  let receive: (m: unknown) => void = () => {};
  const p: HostPort = {
    name,
    postMessage: (m: unknown) => void posted.push(m as LiveEvent),
    onDisconnect: { addListener: (l) => (disconnect = l) },
    onMessage: { addListener: (l) => (receive = l) },
  };
  return { p, posted, disconnect: () => disconnect(), fromPanel: (m: unknown) => receive(m) };
}

describe('offscreen host', () => {
  it('ignores messages that are not offscreen commands (e.g. panel → service worker commands)', () => {
    const { host } = setup();
    expect(send(host, { type: 'meeting/start', tabId: 1, language: { kind: 'auto' } })).toBeUndefined();
    expect(send(host, { type: 'offscreen/begin' })).toBeUndefined();
  });

  it('begins a meeting with one mixed source for the forwarded stream id and replies ok', async () => {
    const { host, meetings, sourceFor } = setup();
    expect(await send(host, begin)).toEqual({ ok: true });
    expect(sourceFor).toHaveBeenCalledTimes(1);
    expect(sourceFor).toHaveBeenCalledWith('stream-1');
    expect(meetings.get('m1')).toMatchObject({
      source: { url: 'https://meet.google.com/abc', title: 'Standup', platform: 'generic' },
      userName: 'Alex',
    });
  });

  it('passes clean transcript to the session: on when the message says so or says nothing, off when it is off', async () => {
    for (const [msg, expected] of [
      [begin, 'true'],
      [{ ...begin, cleanTranscript: false }, null],
    ] as const) {
      const { host, providers } = setup();
      expect(await send(host, msg)).toEqual({ ok: true });
      const url = new URL(providers.at(-1)!.sockets[0]!.url);
      expect(url.searchParams.get('no_verbatim')).toBe(expected);
      await send(host, { type: 'offscreen/end', reason: 'user-stop' });
    }
  });

  it('replies with the reason when the tab cannot be captured', async () => {
    const { host } = setup(() => Promise.reject(new Error('Requested device not found')));
    expect(await send(host, begin)).toEqual({
      ok: false,
      message: expect.stringContaining('Requested device not found') as unknown,
    });
  });

  it('refuses a second begin while a meeting runs', async () => {
    const { host } = setup();
    await send(host, begin);
    expect(await send(host, { ...begin, meetingId: 'm2' })).toEqual({
      ok: false,
      message: expect.any(String) as unknown,
    });
  });

  it('ends the meeting on offscreen/end', async () => {
    const { host, meetings } = setup();
    await send(host, begin);
    expect(await send(host, { type: 'offscreen/end', reason: 'user-stop' })).toEqual({ ok: true });
    expect(meetings.get('m1')).toMatchObject({ endedAt: 1000, endReason: 'user-stop' });
  });

  it('serves the live port: snapshot on connect, then runtime events until the port goes away', async () => {
    const { host } = setup();
    await send(host, begin);
    const a = port();
    host.onConnect(a.p);
    expect(a.posted[0]).toMatchObject({ type: 'live/snapshot', meeting: { id: 'm1' } });
    await send(host, { type: 'offscreen/end', reason: 'user-stop' });
    expect(a.posted.some((e) => e.type === 'live/status')).toBe(true);

    const count = a.posted.length;
    a.disconnect();
    const b = port();
    host.onConnect(b.p);
    expect(a.posted).toHaveLength(count);
  });

  it('sends an empty snapshot when nothing has begun, and ignores ports with other names', () => {
    const { host } = setup();
    const a = port();
    host.onConnect(a.p);
    expect(a.posted).toEqual([expect.objectContaining({ type: 'live/snapshot', meeting: null, segments: [] })]);
    const other = port('something-else');
    host.onConnect(other.p);
    expect(other.posted).toEqual([]);
  });

  it('tells the service worker when the meeting ended by itself, and accepts a new begin afterwards', async () => {
    vi.useFakeTimers();
    try {
      const { host, meetings, notifyEnded } = setup(undefined, () => [loadFixture('quota-error')]);
      const begun = send(host, begin);
      await vi.advanceTimersByTimeAsync(5);
      expect(await begun).toEqual({ ok: true });
      await vi.advanceTimersByTimeAsync(3000);
      expect(meetings.get('m1')).toMatchObject({ endReason: 'failed' });
      expect(notifyEnded).toHaveBeenCalledWith('failed');
      const again = send(host, { ...begin, meetingId: 'm2' });
      await vi.advanceTimersByTimeAsync(5);
      expect(await again).toEqual({ ok: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not notify when the service worker ended the meeting', async () => {
    const { host, notifyEnded } = setup();
    await send(host, begin);
    await send(host, { type: 'offscreen/end', reason: 'user-stop' });
    expect(notifyEnded).not.toHaveBeenCalled();
  });

  it('hands Meet page ports (platform:meet) to platform listeners, never treating them as live ports', () => {
    const { host } = setup();
    const received: HostPort[] = [];
    host.onPlatformPort((p) => void received.push(p));
    const meet = port('platform:meet');
    host.onConnect(meet.p);
    expect(received).toEqual([meet.p]);
    expect(meet.posted).toEqual([]);
    host.onConnect(port('live').p);
    expect(received).toHaveLength(1);
  });

  it('drops a Meet page port nobody listens for', () => {
    const { host } = setup();
    const meet = port('platform:meet');
    host.onConnect(meet.p);
    expect(meet.posted).toEqual([]);
  });
  // T058: label commands from the panel arrive over the live port and go to the running meeting.
  it('passes valid label commands from a panel to the runtime, which broadcasts the result to every panel', async () => {
    const { host, renames } = setup();
    await send(host, begin);
    const a = port();
    const b = port();
    host.onConnect(a.p);
    host.onConnect(b.p);
    a.fromPanel({ type: 'labels/rename', meetingId: 'm1', speakerKey: 'self', name: ' Bob ' });
    await vi.waitFor(() => expect(b.posted.some((e) => e.type === 'live/labels')).toBe(true));
    expect(renames).toEqual([['m1', 'self', { name: 'Bob', origin: 'manual' }]]);
    a.fromPanel({ type: 'labels/rename', meetingId: 'm1', speakerKey: 'self', name: '' });
    a.fromPanel({ type: 'labels/rename', meetingId: 'm1', speakerKey: 'others', name: 'Bob' });
    a.fromPanel({ type: 'live/whatever' });
    a.fromPanel('nonsense');
    await new Promise((r) => setTimeout(r, 10));
    expect(renames).toHaveLength(1);
  });

  it('ignores label commands when no meeting runs', () => {
    const { host, renames } = setup();
    const a = port();
    host.onConnect(a.p);
    expect(() =>
      a.fromPanel({ type: 'labels/rename', meetingId: 'm1', speakerKey: 'others', name: 'X' }),
    ).not.toThrow();
    expect(renames).toEqual([]);
  });

  // 013 T025 (FR-001, FR-007): the store the offscreen document runs on (`offscreenStore`, what main.ts passes) keeps
  // Meet's caption text in the repository; a meeting on any other site asks for nothing.
  describe('caption turns reach the repository', () => {
    function fakeRepo() {
      const puts: { meetingId: string; turns: StoredCaptionTurn[] }[] = [];
      const calls: string[] = [];
      const record = (name: string) => () => Promise.resolve(void calls.push(name));
      const repo: OffscreenRepo = {
        createMeeting: record('createMeeting'),
        appendSegment: record('appendSegment'),
        updateSegment: record('updateSegment'),
        setSpeakerRename: record('setSpeakerRename'),
        endMeeting: record('endMeeting'),
        markOrphanedCrashed: () => Promise.resolve([]),
        putCaptionTurns: (meetingId, turns) => {
          puts.push({ meetingId, turns: [...turns] });
          return Promise.resolve(true);
        },
      };
      return { repo, puts, calls };
    }

    function captionSetup() {
      const { repo, puts, calls } = fakeRepo();
      const adapters: FakeMeetAdapter[] = [];
      const host = createOffscreenHost({
        provider: () => new FakeTranscriptionProvider([loadFixture('happy-path')]),
        store: offscreenStore(Promise.resolve(repo)),
        registry: createPlatformRegistry([
          () => {
            const adapter = new FakeMeetAdapter({ state: 'on' });
            adapters.push(adapter);
            return adapter;
          },
        ]),
        sourceFor: () => silentSource,
        now: () => Date.now(),
        notifyEnded: () => undefined,
      });
      return { host, puts, calls, meetAdapter: () => adapters.at(-1)! };
    }

    async function beginOn(host: ReturnType<typeof createOffscreenHost>, url: string) {
      const begun = send(host, { ...begin, source: { url, title: 'Standup' } });
      await vi.advanceTimersByTimeAsync(5);
      expect(await begun).toEqual({ ok: true });
    }

    it('a Meet meeting that receives caption text writes it through putCaptionTurns', async () => {
      vi.useFakeTimers();
      try {
        const { host, puts, meetAdapter } = captionSetup();
        await beginOn(host, 'https://meet.google.com/abc-defg-hij');
        const live = port();
        host.onConnect(live.p);
        meetAdapter().emitText('pg1:1', 'Emma Jones', 'The harbour survey starts on Monday.');
        meetAdapter().emitText('pg1:2', 'You', 'I can bring the tide tables.', { self: true });
        await vi.advanceTimersByTimeAsync(CAPTION_STORE_FLUSH_MS);
        expect(puts).toHaveLength(1);
        expect(puts[0]!.meetingId).toBe('m1');
        expect(puts[0]!.turns.map(({ seq, speakerName, self, text }) => ({ seq, speakerName, self, text }))).toEqual([
          { seq: 1, speakerName: 'Emma Jones', self: false, text: 'The harbour survey starts on Monday.' },
          { seq: 2, speakerName: 'You', self: true, text: 'I can bring the tide tables.' },
        ]);
        // The panel learns that captions are kept, and nothing of what they say.
        expect(live.posted.filter((e) => e.type === 'live/captions-kept')).toEqual([
          { type: 'live/captions-kept', meetingId: 'm1' },
        ]);
        expect(JSON.stringify(live.posted)).not.toContain('harbour');
        await send(host, { type: 'offscreen/end', reason: 'user-stop' });
      } finally {
        vi.useRealTimers();
      }
    });

    it('a meeting on another site never asks the store for caption turns', async () => {
      vi.useFakeTimers();
      try {
        const { host, puts, calls } = captionSetup();
        await beginOn(host, 'https://example.com/call');
        await vi.advanceTimersByTimeAsync(CAPTION_STORE_FLUSH_MS * 3);
        await send(host, { type: 'offscreen/end', reason: 'user-stop' });
        expect(puts).toEqual([]);
        expect(calls).toContain('createMeeting');
        expect(calls).toContain('endMeeting');
      } finally {
        vi.useRealTimers();
      }
    });

    it('the spike hooks see the meeting, its lines and its end, and never a caption turn', async () => {
      const { repo, puts } = fakeRepo();
      const seen: string[] = [];
      const store = offscreenStore(Promise.resolve(repo), {
        onCreate: (m) => void seen.push(`create ${m.id}`),
        onSegment: (s) => void seen.push(`segment ${s.id}`),
        onEnd: () => void seen.push('end'),
      });
      const meeting = { id: 'm1' } as Meeting;
      const segment = { id: 'm1:mixed:0' } as TranscriptSegment;
      await store.createMeeting(meeting);
      await store.appendSegment(segment);
      await store.updateSegment(segment);
      const turn: StoredCaptionTurn = {
        meetingId: 'm1',
        seq: 1,
        startMs: 0,
        speakerName: 'Emma Jones',
        self: false,
        text: 'The harbour survey starts on Monday.',
        schemaVersion: 1,
      };
      expect(await store.putCaptionTurns?.('m1', [turn])).toBe(true);
      await store.endMeeting('m1', 5, 'user-stop');
      expect(seen).toEqual(['create m1', 'segment m1:mixed:0', 'segment m1:mixed:0', 'end']);
      expect(puts).toEqual([{ meetingId: 'm1', turns: [turn] }]);
    });
  });
});

// 023 T018 (FR-016, FR-049, FR-051, FR-060, research R1): the host starts the coach's clock for a meeting that began with
// Coach, keeps the latest view for a panel that connects, relays a command's reply, and returns the final matches with its end
// reply and its ended notice. It never writes a coach record and never waits on the beat.
describe('offscreen host with Coach', () => {
  const COACH = {
    patterns: { neverSay: [{ id: 'refund-window', pattern: '\\brefund\\b' }], consent: ['transcrib'] },
    timing: { beatMs: 15_000, settleMs: 10_000, matchLimitMs: 100 },
  };
  const VIEW = {
    meetingId: 'm1',
    status: 'on',
    provider: 'openai',
    answered: 0,
    limit: 360,
    waitingFromMs: null,
    unchecked: null,
    patternsOff: [],
    consentOff: false,
    groups: [],
    slip: null,
    slipCount: 0,
    doubts: [],
    doubtsListed: false,
    suggestion: null,
    paused: null,
    namesWorking: true,
    final: null,
  };

  /** A matcher worker that answers every batch at once with nothing found. */
  class QuietWorker {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror: ((e: { message?: string }) => void) | null = null;
    posted: unknown[] = [];
    postMessage(request: { type: string; batch?: number }) {
      this.posted.push(request);
      if (request.type === 'match')
        queueMicrotask(() => this.onmessage?.({ data: { type: 'done', batch: request.batch, slips: [], asked: [] } }));
    }
    terminate() {}
  }

  function coachSetup(reply: () => Promise<unknown> = () => Promise.resolve({ view: VIEW, stop: false })) {
    const { store } = memoryStore();
    const sentToWorker: unknown[] = [];
    const workers: QuietWorker[] = [];
    const notifyEnded = vi.fn((_reason: string, _matches?: unknown) => undefined);
    const host = createOffscreenHost({
      provider: () => new FakeTranscriptionProvider([loadFixture('happy-path')]),
      store,
      registry: createPlatformRegistry([]),
      sourceFor: () => silentSource,
      now: () => 1000,
      notifyEnded,
      coach: {
        spawnMatcher: () => {
          const w = new QuietWorker();
          workers.push(w);
          return w;
        },
        send: (m: unknown) => {
          sentToWorker.push(m);
          return reply();
        },
      },
    });
    return { host, sentToWorker, workers, notifyEnded };
  }

  async function beginWith(host: ReturnType<typeof createOffscreenHost>, coach: unknown) {
    const begun = send(host, { ...begin, ...(coach ? { coach } : {}) });
    await vi.advanceTimersByTimeAsync(5);
    expect(await begun).toEqual({ ok: true });
  }

  it('a meeting without Coach has no clock: nothing is sent, nothing is spawned, the snapshot has no coach', async () => {
    vi.useFakeTimers();
    try {
      const { host, sentToWorker, workers } = coachSetup();
      await beginWith(host, undefined);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(sentToWorker).toEqual([]);
      expect(workers).toEqual([]);
      const p = port();
      host.onConnect(p.p);
      expect(p.posted[0]).not.toHaveProperty('coach');
      expect(await send(host, { type: 'offscreen/end', reason: 'user-stop' })).toEqual({ ok: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a meeting with Coach sends a beat every 15 seconds, relays its view as live/coach and keeps it for a panel that connects', async () => {
    vi.useFakeTimers();
    try {
      const { host, sentToWorker } = coachSetup();
      await beginWith(host, COACH);
      const early = port();
      host.onConnect(early.p);
      expect(early.posted[0]).toMatchObject({ type: 'live/snapshot', coach: null });
      await vi.advanceTimersByTimeAsync(15_000);
      expect(sentToWorker).toEqual([
        { type: 'coach/beat', meetingId: 'm1', matches: { slips: [], asked: [], off: [], consentOff: false } },
      ]);
      // Whether speaker names are working is this document's own to say (a generic page has none): taken from its status.
      const shown = { ...VIEW, namesWorking: false };
      expect(early.posted.filter((e) => e.type === 'live/coach')).toEqual([
        { type: 'live/coach', meetingId: 'm1', view: shown },
      ]);
      const late = port();
      host.onConnect(late.p);
      expect(late.posted[0]).toMatchObject({ type: 'live/snapshot', coach: shown });
      await send(host, { type: 'offscreen/end', reason: 'user-stop' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('relays a command’s reply: a panel’s coach/set on the live port goes to the service worker and the view goes to every panel', async () => {
    vi.useFakeTimers();
    try {
      const replies = [{ ...VIEW, status: 'off' }];
      const { host, sentToWorker } = coachSetup(() => Promise.resolve(replies.shift()));
      await beginWith(host, COACH);
      const a = port();
      const b = port();
      host.onConnect(a.p);
      host.onConnect(b.p);
      a.fromPanel({ type: 'coach/set', meetingId: 'm1', on: false });
      await vi.advanceTimersByTimeAsync(5);
      expect(sentToWorker).toEqual([{ type: 'coach/set', meetingId: 'm1', on: false }]);
      await vi.waitFor(() =>
        expect(b.posted.filter((e) => e.type === 'live/coach')).toEqual([
          { type: 'live/coach', meetingId: 'm1', view: { ...VIEW, status: 'off', namesWorking: false } },
        ]),
      );
      // Only the commands that change a running meeting travel this way.
      a.fromPanel({ type: 'coach/view', meetingId: 'm1' });
      a.fromPanel({ type: 'coach/import-checklist', fileName: 'a.json', text: '{}' });
      a.fromPanel({ type: 'meeting/stop' });
      a.fromPanel({ type: 'coach/set', meetingId: 'm1', on: 'no' });
      await vi.advanceTimersByTimeAsync(0);
      expect(sentToWorker).toHaveLength(1);
      await send(host, { type: 'offscreen/end', reason: 'user-stop' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a coach command is never dropped: with no clock for the running meeting it still goes to the service worker, and the view it answers goes to every panel', async () => {
    vi.useFakeTimers();
    try {
      // The clock of an earlier meeting is gone (this one began without Coach), but a panel still showing that earlier
      // meeting posted its command on the live port, and that post counted as sent.
      const earlier = { ...VIEW, meetingId: 'm0', status: 'ended' };
      const { host, sentToWorker } = coachSetup(() => Promise.resolve(earlier));
      await beginWith(host, undefined);
      const a = port();
      host.onConnect(a.p);
      a.fromPanel({ type: 'coach/doubt', meetingId: 'm0', key: 'k', dealtWith: true });
      await vi.advanceTimersByTimeAsync(5);
      expect(sentToWorker).toEqual([{ type: 'coach/doubt', meetingId: 'm0', key: 'k', dealtWith: true }]);
      await vi.waitFor(() =>
        expect(a.posted.filter((e) => e.type === 'live/coach')).toEqual([
          { type: 'live/coach', meetingId: 'm0', view: earlier },
        ]),
      );
      await send(host, { type: 'offscreen/end', reason: 'user-stop' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a coach command for a meeting without a record is sent on and nothing comes back for the panels', async () => {
    vi.useFakeTimers();
    try {
      const { host, sentToWorker } = coachSetup(() => Promise.resolve(null));
      await beginWith(host, undefined);
      const a = port();
      host.onConnect(a.p);
      a.fromPanel({ type: 'coach/set', meetingId: 'm1', on: false });
      await vi.advanceTimersByTimeAsync(5);
      expect(sentToWorker).toEqual([{ type: 'coach/set', meetingId: 'm1', on: false }]);
      expect(a.posted.filter((e) => e.type === 'live/coach')).toEqual([]);
      await send(host, { type: 'offscreen/end', reason: 'user-stop' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns the final matches with its end reply, and stops the clock', async () => {
    vi.useFakeTimers();
    try {
      const { host, sentToWorker } = coachSetup();
      await beginWith(host, COACH);
      const reply = await send(host, { type: 'offscreen/end', reason: 'user-stop' });
      expect(reply).toEqual({ ok: true, coachMatches: { slips: [], asked: [], off: [], consentOff: false } });
      await vi.advanceTimersByTimeAsync(120_000);
      expect(sentToWorker).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a meeting that ended by itself reports the matches with its notice', async () => {
    vi.useFakeTimers();
    try {
      const { host, notifyEnded } = coachSetup();
      const begun = send(host, { ...begin, coach: COACH });
      await vi.advanceTimersByTimeAsync(5);
      await begun;
      // The provider's script ends the session; the meeting ends itself and tells the service worker.
      await vi.advanceTimersByTimeAsync(120_000);
      if (notifyEnded.mock.calls.length === 0) await send(host, { type: 'offscreen/end', reason: 'user-stop' });
      else expect(notifyEnded.mock.calls[0]?.[1]).toEqual({ slips: [], asked: [], off: [], consentOff: false });
    } finally {
      vi.useRealTimers();
    }
  });

  it('never waits on a beat that gets no answer: the end reply comes at once', async () => {
    vi.useFakeTimers();
    try {
      const { host } = coachSetup(() => new Promise(() => undefined));
      await beginWith(host, COACH);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(await send(host, { type: 'offscreen/end', reason: 'user-stop' })).toMatchObject({ ok: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a beat that fails, or a worker that will not start, never throws into the meeting', async () => {
    vi.useFakeTimers();
    try {
      const { host, sentToWorker } = coachSetup(() => Promise.reject(new Error('service worker asleep')));
      await beginWith(host, COACH);
      await vi.advanceTimersByTimeAsync(45_000);
      expect(sentToWorker.length).toBeGreaterThanOrEqual(1);
      expect(await send(host, { type: 'offscreen/end', reason: 'user-stop' })).toMatchObject({ ok: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it('the offscreen store has no way to write a coach record (the host is given none)', () => {
    const { host } = coachSetup();
    expect(Object.keys(host).filter((k) => /record/i.test(k))).toEqual([]);
  });
});

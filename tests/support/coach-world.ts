// A small world for the service worker's coach tests (023 T016, T017): an in-memory coach store with the one write path,
// a meeting, a fake clock with timers, a scripted chat provider and the settings and key as the test sets them. Every name
// and sentence is invented.
import { expect } from 'vitest';
import { parseChecklist, type Checklist } from '@/core/coach/checklist';
import { coachLines } from '@/core/coach/lines';
import type { LineMatches } from '@/core/coach/match';
import { newRecord, type CoachRecord } from '@/core/coach/record';
import type { CoachChange } from '@/core/coach/changes';
import {
  ChatError,
  type ChatCredentialSource,
  type ChatErrorKind,
  type ChatEvent,
  type ChatProvider,
  type ChatRequest,
} from '@/core/chat/provider';
import type { ChatProviderId } from '@/core/chat/models';
import type { Meeting, TranscriptSegment } from '@/core/transcript/model';
import type { CoachStore } from '@/entrypoints/background/coach-record-queue';
import type { MeetingContextRecord } from '@/core/chat/notes';
import { createCoachSession, type CoachSessionDeps } from '@/entrypoints/background/coach-session';
import { HOST, RAW_CHECKLIST, RAW_CHECKLIST_V2, matchesOf, seg } from '../unit/core/coach/support';

export const START = 1_000_000;
export const ASK = 'I transcribe my calls and AI reads the transcript. Is that okay with you?';

const RAW = { ...structuredClone(RAW_CHECKLIST_V2), neverSay: structuredClone(RAW_CHECKLIST.neverSay) };
RAW.items = structuredClone(RAW.items).map((i) => (i.id === 'notice' ? { ...i, mustHit: true } : i)) as never;
export const CHECKLIST: Checklist = (() => {
  const result = parseChecklist(RAW);
  if (!result.ok) throw new Error(result.errors.join('; '));
  return result.checklist;
})();

export const CALL: TranscriptSegment[] = [
  seg(1, 'host', ASK, 0, 5000),
  seg(2, 'lead', 'Yes, that is fine.', 6000, 7000),
  seg(3, 'host', 'You get a refund within 14 days.', 8000, 12_000),
  seg(4, 'lead', 'I am worried about the monthly price.', 13_000, 15_000),
  seg(5, 'host', 'The price is twelve dollars a month.', 16_000, 19_000),
];
/** The question asked again, and a plain no from the other party: consent holds. */
export const HELD_CALL: TranscriptSegment[] = [
  ...CALL,
  seg(6, 'host', ASK, 20_000, 24_000),
  seg(7, 'lead', 'No, I would rather you did not.', 25_000, 27_000),
];

/** A coach answer as the model would write it, ticking the kite-size item on L2. */
export const answerText = (
  json: object = { done: [{ item: 'kite-size', line: 'L2' }], slips: [], risks: [] },
): string => JSON.stringify(json);

export const usage = (inputTokens = 100, outputTokens = 20) => ({
  inputTokens,
  outputTokens,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
});

type Step =
  | { kind: 'answer'; text: string }
  | { kind: 'hang' }
  | { kind: 'gate'; gate: Promise<string> }
  /** Answers when the gate opens whether or not the request was aborted: a provider that ignores its signal. */
  | { kind: 'stubborn'; gate: Promise<string> }
  | { kind: 'fail'; error: ChatErrorKind }
  | { kind: 'crash' };

/** A scripted coach provider: each request takes the next step; every request and its abort signal are kept. */
export function scriptedProvider(id: ChatProviderId = 'openai') {
  const requests: ChatRequest[] = [];
  const signals: AbortSignal[] = [];
  const steps: Step[] = [];
  const provider: ChatProvider = {
    id,
    checkKey: () => Promise.resolve({ ok: true }),
    async *stream(request: ChatRequest, signal: AbortSignal): AsyncGenerator<ChatEvent> {
      requests.push(structuredClone(request));
      signals.push(signal);
      const step: Step = steps.shift() ?? { kind: 'answer', text: answerText() };
      const untilAborted = () =>
        new Promise<void>((resolve) => {
          if (signal.aborted) return resolve();
          signal.addEventListener('abort', () => resolve(), { once: true });
        });
      if (step.kind === 'fail') throw new ChatError(step.error);
      if (step.kind === 'crash') throw new TypeError('a bug in the provider');
      if (step.kind === 'hang') {
        await untilAborted();
        return;
      }
      if (step.kind === 'stubborn') {
        const late = await step.gate;
        yield { type: 'model', model: request.model };
        yield { type: 'text', text: late };
        yield { type: 'done', finish: 'complete', usage: usage() };
        return;
      }
      const text = step.kind === 'gate' ? await Promise.race([step.gate, untilAborted().then(() => null)]) : step.text;
      if (text === null || signal.aborted) return;
      yield { type: 'model', model: request.model };
      yield { type: 'text', text };
      yield { type: 'done', finish: 'complete', usage: usage() };
    },
  };
  return {
    provider,
    requests,
    signals,
    then: (...next: Step[]) => void steps.push(...next),
  };
}

/** A promise a test settles by hand. */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** A coach store in memory with the one write path of CoachRepo: `update` applies the change at once, as a transaction would. */
export function memoryStore(): CoachStore & {
  map: Map<string, CoachRecord>;
  writes: number;
  creates: number;
} {
  const map = new Map<string, CoachRecord>();
  const store = {
    map,
    writes: 0,
    creates: 0,
    get: (id: string) => Promise.resolve(structuredClone(map.get(id))),
    listOpen: () =>
      Promise.resolve([...map.values()].filter((r) => r.phase !== 'ended').map((r) => structuredClone(r))),
    create: (record: CoachRecord) => {
      if (map.has(record.meetingId)) return Promise.resolve(false);
      store.creates += 1;
      map.set(record.meetingId, structuredClone(record));
      return Promise.resolve(true);
    },
    update: async (id: string, change: CoachChange) => {
      await Promise.resolve();
      const current = map.get(id);
      if (!current) return undefined;
      const next = change.apply(structuredClone(current));
      if (next !== null) {
        store.writes += 1;
        map.set(id, structuredClone(next));
      }
      return structuredClone(next ?? current);
    },
  };
  return store;
}

export interface World {
  store: ReturnType<typeof memoryStore>;
  /** The OpenAI fake (the one most tests watch). */
  provider: ReturnType<typeof scriptedProvider>;
  /** One fake per provider: whatever the session reaches, it reaches through `credentials.providerFor`. */
  providers: Record<ChatProviderId, ReturnType<typeof scriptedProvider>>;
  /** The provider ids the session asked the key store for, in order (023 FR-018: only ever the chat provider). */
  asked: string[];
  meeting: Meeting;
  segments: TranscriptSegment[];
  notes: { version: number; notes: { text: string } | null } | null;
  /** Coach's setting, whether keys are saved and the chat provider (the one Coach sends to), as the test leaves them. */
  settings: { enabled: boolean; keyPresent: boolean; provider: ChatProviderId };
  /** Which providers have a key saved, when `keyPresent` is on. */
  keys: Record<ChatProviderId, boolean>;
  running: boolean;
  /** The meeting clock in ms. */
  clock: { ms: number };
  log: unknown[][];
  now: () => number;
  timers: { set(fn: () => void, ms: number): unknown; clear(handle: unknown): void };
  /** Moves the meeting clock on and fires the timers that fall due, letting the work they start run. */
  advance: (ms: number) => Promise<void>;
  credentials: ChatCredentialSource;
  logger: { error(...a: unknown[]): void; warn(...a: unknown[]): void; info(...a: unknown[]): void };
  tokens: () => string;
  matches: () => LineMatches;
}

export const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export function world(over: { segments?: TranscriptSegment[]; clockMs?: number } = {}): World {
  const store = memoryStore();
  const provider = scriptedProvider('openai');
  const providers = { openai: provider, anthropic: scriptedProvider('anthropic') };
  const clock = { ms: over.clockMs ?? 40_000 };
  const timersDue: { at: number; fn: () => void; id: number }[] = [];
  let timerId = 0;
  let token = 0;
  const w: World = {
    store,
    provider,
    providers,
    asked: [],
    keys: { openai: true, anthropic: true },
    meeting: {
      id: 'm1',
      startedAt: START,
      endedAt: null,
      endReason: null,
      source: { url: 'https://meet.google.com/abc-defg-hij', title: 'Meet', platform: 'meet' },
      languageMode: { kind: 'auto' },
      userName: HOST,
      speakerRenames: {},
      schemaVersion: 2,
    },
    segments: over.segments ?? [...CALL],
    notes: null,
    settings: { enabled: true, keyPresent: true, provider: 'openai' },
    running: true,
    clock,
    log: [],
    now: () => START + clock.ms,
    timers: {
      set: (fn, ms) => {
        timerId += 1;
        timersDue.push({ at: clock.ms + ms, fn, id: timerId });
        return timerId;
      },
      clear: (handle) => {
        const i = timersDue.findIndex((t) => t.id === handle);
        if (i >= 0) timersDue.splice(i, 1);
      },
    },
    async advance(ms) {
      const target = clock.ms + ms;
      for (;;) {
        timersDue.sort((a, b) => a.at - b.at);
        const next = timersDue[0];
        if (!next || next.at > target) break;
        timersDue.shift();
        clock.ms = Math.max(clock.ms, next.at);
        next.fn();
        await flush();
      }
      clock.ms = target;
      await flush();
    },
    credentials: {
      id: 'local-key',
      status: (p) => {
        w.asked.push(p);
        return Promise.resolve(
          w.settings.keyPresent && w.keys[p] ? { configured: true, hint: '1234' } : { configured: false },
        );
      },
      providerFor: (p) => {
        w.asked.push(p);
        return Promise.resolve(w.settings.keyPresent && w.keys[p] ? providers[p].provider : null);
      },
    },
    logger: {
      error: (...a) => void w.log.push(a),
      warn: (...a) => void w.log.push(a),
      info: (...a) => void w.log.push(a),
    },
    tokens: () => `token-${(token += 1)}`,
    matches: () =>
      matchesOf(CHECKLIST, coachLines({ userName: HOST, speakerRenames: {} }, w.segments, Number.POSITIVE_INFINITY)),
  };
  return w;
}

/** A fresh running record for the world's meeting. */
export const freshRecord = (over: Partial<CoachRecord> = {}): CoachRecord => ({
  ...newRecord({
    meetingId: 'm1',
    checklist: CHECKLIST,
    provider: 'openai',
    model: 'gpt-6.1-sol',
    confirmedAt: START,
  }),
  ...over,
});

export const stored = (w: World, id = 'm1'): CoachRecord => {
  const record = w.store.map.get(id);
  expect(record, `no coach record for ${id}`).toBeDefined();
  return record!;
};

/** A coach session over the world: every dependency from the test's own state. */
export function coachSession(w: World, over: Partial<CoachSessionDeps> = {}) {
  return createCoachSession({
    records: w.store,
    meetings: {
      getMeeting: () => Promise.resolve(structuredClone(w.meeting)),
      listSegments: () => Promise.resolve(structuredClone(w.segments)),
    },
    contexts: { get: () => Promise.resolve(w.notes as unknown as MeetingContextRecord | undefined) },
    coachSettings: () => Promise.resolve({ enabled: w.settings.enabled }),
    chatProvider: () => Promise.resolve(w.settings.provider),
    credentials: w.credentials,
    now: w.now,
    newToken: w.tokens,
    logger: w.logger,
    timers: w.timers,
    isRunning: () => Promise.resolve(w.running),
    ...over,
  });
}

/** The meeting has ended and is no longer the running one. */
export function endMeeting(w: World): void {
  w.meeting.endedAt = w.meeting.startedAt + 60_000;
  w.meeting.endReason = 'user-stop';
  w.running = false;
}

// The coach in the service worker (023 contracts/coach-messages.md "The service worker's beat" and "Stop", research R1, R8,
// R15). One beat reads the record, asks the core what to do, calls the provider outside any write and applies the answer to
// the record as it then is; Stop makes the one last check, once, in the Stop flow, and closes the record; nothing is ever sent
// for a meeting that has ended. Every change to a coach record is one `CoachStore.update`. This module runs no checklist
// pattern (the matches arrive from the offscreen document's worker) and logs counts and kinds only (FR-054).
import type { ChatProviderId } from '../../core/chat/models';
import type { MeetingContextRecord } from '../../core/chat/notes';
import {
  ChatError,
  type ChatCredentialSource,
  type ChatProvider,
  type ChatUsage,
  isChatErrorKind,
} from '../../core/chat/provider';
import { coachDefaultModel } from '../../core/coach/defaults';
import { beatChange, beatPatchOf, stopChange, stopPatchOf } from '../../core/coach/changes';
import { coachLines } from '../../core/coach/lines';
import type { LineMatches } from '../../core/coach/match';
import {
  IN_FLIGHT_STALE_MS,
  LAST_CHECK_LIMIT_MS,
  mayRequest,
  REQUEST_LIMIT_MS,
  type CoachRecord,
  type RequestRefusal,
  type RunKind,
  type UncheckedWhy,
} from '../../core/coach/record';
import type { CoachBrief } from '../../core/coach/request';
import {
  closeRecord,
  completeBeat,
  failBeat,
  prepareBeat,
  uncheckedWhyOf,
  type BeatOutcome,
  type BeatRequest,
} from '../../core/coach/session';
import { coachView, type CoachView } from '../../core/coach/view';
import type { Logger } from '../../core/log';
import type { CoachBeatReply } from '../../core/messaging/protocol';
import type { CoachSettings } from '../../core/settings/schema';
import type { Meeting, TranscriptSegment } from '../../core/transcript/model';
import type { ContextRepo } from '../../storage/context-repo';
import type { MeetingRepo } from '../../storage/meeting-repo';
import type { CoachStore } from './coach-record-queue';

/** A `closing` record this worker is not making the last check for is stale at once; one it is, after this long (R8). */
export const CLOSING_STALE_MS = 30_000;

export interface CoachSessionDeps {
  /** The coach record's one write path (CoachRepo through the per-meeting queue). */
  records: CoachStore;
  meetings: Pick<MeetingRepo, 'getMeeting' | 'listSegments'>;
  contexts: Pick<ContextRepo, 'get'>;
  /** Coach's setting, read at the moment of every send (FR-062). */
  coachSettings: () => Promise<CoachSettings>;
  /**
   * The chat provider setting: the one provider Coach sends to (decision 130, owner 2026-11-27). Read at every send and never
   * kept for the meeting; the record's own `provider` only says where the latest request went.
   */
  chatProvider: () => Promise<ChatProviderId>;
  /** The key, read at the moment of every send: only whether one is configured, never its value. */
  credentials: ChatCredentialSource;
  /** Epoch ms. */
  now: () => number;
  newToken?: () => string;
  /** Counts, kinds, model ids and timings only. */
  logger: Logger;
  timers?: { set(fn: () => void, ms: number): unknown; clear(handle: unknown): void };
  /** Whether this meeting is the one running now: a running record is never closed for the worker having restarted. */
  isRunning: (meetingId: string) => Promise<boolean>;
  /** Whether this meeting's Start is under way with Coach: its record is not written yet, which is not a meeting that is over. */
  isStarting?: (meetingId: string) => boolean;
  /** The time the last check is allowed, when it is not LAST_CHECK_LIMIT_MS: only the e2e build sets it. */
  lastCheckLimitMs?: () => Promise<number>;
  /** The time a line takes to settle, when it is not the 10 seconds: only the e2e build sets it (research R13). */
  settleMs?: () => Promise<number>;
}

export interface CoachSession {
  /** One 15-second beat of a running meeting. Never throws. */
  beat(meetingId: string, matches: LineMatches): Promise<CoachBeatReply>;
  /** The Stop flow: abandons the request in flight, makes the one last check if allowed, closes the record. Never throws. */
  finish(meetingId: string, matches: LineMatches | undefined): Promise<void>;
  /**
   * Coach was switched off or the meeting stopped: the request in flight is abandoned (not a failure, FR-061). With a token,
   * only the request that carries it: a late call never reaches a request made afterwards.
   */
  abandon(meetingId: string, token?: string): void;
  /** Closes the meeting's record as not checked (interrupted) when it is stale; sends nothing. */
  closeStale(meetingId: string): Promise<void>;
  /** Closes every open record that is not being closed by a last check here; sends nothing (FR-051). */
  closeOpen(): Promise<void>;
  /** The view of the meeting's record as it now is, or null. Makes no request. */
  view(meetingId: string): Promise<CoachView | null>;
}

const defaultTimers = {
  set: (fn: () => void, ms: number): unknown => setTimeout(fn, ms),
  clear: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** What the record already knows of the matches, for a Stop that was not handed them. */
const matchesOfRecord = (record: CoachRecord): LineMatches => ({
  slips: record.patternSlips.map((s) => ({ entry: s.entry, lineId: s.lineId })),
  asked: [],
  off: record.patternsOff.map((p) => p.id),
  consentOff: record.consentOff,
});

/** How a request ended, or that it never left: the record no longer allowed it at the last look (not a failure). */
type Asked = (BeatOutcome | { kind: 'not-sent'; why: RequestRefusal }) & { via?: Via };

/** Where a request goes: the chat provider, read at the last look, and Coach's model for it (FR-004, decision 130). */
interface Via {
  provider: ChatProviderId;
  model: string;
}

interface Live {
  controller: AbortController;
  token: string;
  /** Why it was aborted: Coach switched off or the meeting stopped (nothing is written), or the time limit (a failure). */
  reason: 'abandoned' | 'timeout' | null;
}

export function createCoachSession(deps: CoachSessionDeps): CoachSession {
  const timers = deps.timers ?? defaultTimers;
  const newToken = deps.newToken ?? (() => crypto.randomUUID());
  const live = new Map<string, Live>();
  /** Meetings whose Stop flow this worker is running, with when it began. */
  const finishing = new Map<string, number>();

  const brief = (record: MeetingContextRecord | undefined): CoachBrief | null =>
    record?.notes ? { version: record.version, text: record.notes.text } : null;

  async function read(meetingId: string): Promise<{
    meeting: Meeting;
    segments: TranscriptSegment[];
    notes: CoachBrief | null;
  } | null> {
    const meeting = await deps.meetings.getMeeting(meetingId);
    if (!meeting) return null;
    const [segments, notes] = await Promise.all([deps.meetings.listSegments(meetingId), deps.contexts.get(meetingId)]);
    return { meeting, segments, notes: brief(notes) };
  }

  /** Coach's setting, the chat provider and whether it has a key, now (FR-062). A read that fails is read as off. */
  async function sendable(
    known?: ChatProviderId,
  ): Promise<{ settingOn: boolean; keyPresent: boolean; chat: ChatProviderId | null }> {
    const chat = known ?? (await deps.chatProvider().catch(() => null));
    const [settings, key] = await Promise.all([
      deps.coachSettings().catch(() => ({ enabled: false })),
      chat ? deps.credentials.status(chat).catch(() => ({ configured: false })) : { configured: false },
    ]);
    return { settingOn: settings.enabled, keyPresent: key.configured, chat };
  }

  /** The record as it was when the request went: with the provider and model it was sent to. */
  const sentVia = (record: CoachRecord, via: Via | undefined): CoachRecord =>
    via ? { ...record, provider: via.provider, model: via.model } : record;

  /** The record as the beat prepares its request: addressed to the chat provider as it is now. */
  const addressed = (record: CoachRecord, chat: ChatProviderId | null): CoachRecord =>
    chat ? { ...record, provider: chat, model: coachDefaultModel(chat) } : record;

  /** Only the e2e build names a settle time; a failing read is the default. */
  const settle = (): Promise<number | undefined> =>
    (deps.settleMs?.() ?? Promise.resolve(undefined)).catch(() => undefined);

  const nowMsOf = (meeting: Pick<Meeting, 'startedAt'>) => Math.max(0, deps.now() - meeting.startedAt);

  const kindOf = (error: unknown): Exclude<RunKind, 'unreadable'> =>
    error instanceof ChatError && isChatErrorKind(error.kind) ? error.kind : 'unknown';

  async function viewOf(meetingId: string): Promise<CoachView | null> {
    try {
      const record = await deps.records.get(meetingId);
      if (!record) return null;
      const stored = await read(meetingId);
      if (!stored) return null;
      return coachView(record, {
        nowMs: nowMsOf(stored.meeting),
        meeting: stored.meeting,
        segments: stored.segments,
        namesWorking: true,
        settleMs: await settle(),
      });
    } catch {
      return null;
    }
  }

  /**
   * The last look before a request leaves (FR-062): first the wait for the write queue, so that every update asked before
   * it has landed; then the provider built from the key, then Coach's setting and whether a key is saved, so that a switch-off in Settings or a key
   * that changed while the beat waited is seen; then the stored record as it now is. Phase, switch, consent, the token
   * and the limits are all checked on that record and not on any copy the caller holds.
   */
  async function mayStillSend(
    meetingId: string,
    token: string,
    final: boolean,
    nowMs: number,
  ): Promise<
    | { ok: true; provider: ChatProvider | null; via: Via }
    | { ok: false; why: RequestRefusal; provider: ChatProvider | null; via: Via | null }
  > {
    // The wait for the queue: every update asked before this point has landed. Nothing below is read before it.
    await deps.records.update(meetingId, { owner: 'beat', apply: () => null });
    // The chat provider is read here, once, and everything below is for that provider: the provider built from its key, its
    // key's status and the model (decision 130). A read that throws sends nothing.
    const chat = await deps.chatProvider();
    const via: Via = { provider: chat, model: coachDefaultModel(chat) };
    const provider = await deps.credentials.providerFor(chat);
    const now = await sendable(chat);
    // The record is the very last read: whatever changed it while the setting and the key were read is seen here.
    const seen = await deps.records.get(meetingId);
    if (!seen) return { ok: false, why: 'closed', provider, via };
    const may = mayRequest(
      { ...seen, inFlight: null },
      { settingOn: now.settingOn, keyPresent: now.keyPresent, final, nowMs },
    );
    if (!may.ok) return { ...may, provider, via };
    // The request must still be the record's own, and a last check must be the Stop flow's.
    if (seen.inFlight?.token !== token) return { ok: false, why: 'in-flight', provider, via };
    if (final && seen.phase !== 'closing') return { ok: false, why: 'closed', provider, via };
    return { ok: true, provider, via };
  }

  /**
   * Makes the request and says how it ended. `limitMs` is its own time; Coach turned off or Stop aborts it as `abandoned`.
   * The request is registered in `live` before anything is awaited, so that turning Coach off or stopping the meeting can
   * abort it from the moment it was decided on; the record is read again after the last await and nothing but a
   * synchronous check lies between that read and the provider call.
   */
  async function ask(meetingId: string, request: BeatRequest, limitMs: number, nowMs: number): Promise<Asked> {
    const entry: Live = { controller: new AbortController(), token: request.token, reason: null };
    live.set(meetingId, entry);
    let timer: unknown = null;
    try {
      // A look that throws (the key store, the queue's barrier) has sent nothing: not a request, so not a failure either.
      const may = await mayStillSend(meetingId, request.token, request.final, nowMs).catch((error: unknown) => {
        deps.logger.warn('coach look failed', { kind: kindOf(error) });
        return { ok: false, why: 'look-failed', provider: null, via: null } as const;
      });
      const { provider, via } = may;
      if (entry.controller.signal.aborted) return { kind: 'aborted' };
      if (!may.ok) return { kind: 'not-sent', why: may.why };
      // No provider for a key that the status read found: the key went. Not sent, and said so (never a failure). The record's
      // own reasons come first (data-model.md order), so this is the reason only when nothing else refused.
      if (!provider || !via) return { kind: 'not-sent', why: 'no-key' };
      // The request is addressed to the chat provider as read at the last look, whatever it was prepared for.
      const outgoing =
        via.model === request.built.request.model
          ? request.built.request
          : { ...request.built.request, model: via.model };
      timer = timers.set(() => {
        if (entry.reason === null) entry.reason = 'timeout';
        entry.controller.abort();
      }, limitMs);
      const aborted = new Promise<'aborted'>((resolve) => {
        if (entry.controller.signal.aborted) return resolve('aborted');
        entry.controller.signal.addEventListener('abort', () => resolve('aborted'), { once: true });
      });
      const collect = (async (): Promise<BeatOutcome> => {
        let text = '';
        let usage: ChatUsage | null = null;
        let done = false;
        try {
          for await (const event of provider.stream(outgoing, entry.controller.signal)) {
            if (event.type === 'text') text += event.text;
            else if (event.type === 'done') {
              usage = event.usage;
              done = true;
            }
          }
        } catch (error) {
          return entry.controller.signal.aborted ? { kind: 'aborted' } : { kind: 'failed', error: kindOf(error) };
        }
        if (entry.controller.signal.aborted) return { kind: 'aborted' };
        return done ? { kind: 'answer', text, usage } : { kind: 'failed', error: 'unknown' };
      })();
      void collect.catch(() => undefined);
      const first = await Promise.race([collect, aborted]);
      if (first !== 'aborted') return { ...first, via };
      return entry.reason === 'timeout' ? { kind: 'failed', error: 'timeout', via } : { kind: 'aborted', via };
    } finally {
      if (timer !== null) timers.clear(timer);
      if (live.get(meetingId) === entry) live.delete(meetingId);
    }
  }

  /** Counts, kinds, model ids and timings: never a line, a checklist text, the notes, an answer or a key (FR-054). */
  function log(
    what: 'beat' | 'last check',
    before: CoachRecord,
    after: CoachRecord | undefined,
    outcome: BeatOutcome | null,
    ms: number,
  ) {
    deps.logger.info(`coach ${what}`, {
      requested: outcome !== null,
      outcome: outcome?.kind ?? null,
      kind: outcome?.kind === 'failed' ? outcome.error : (after?.run.lastKind ?? null),
      model: after?.model ?? before.model,
      ms,
      readable: after?.counts.readable ?? null,
      unreadable: after?.counts.unreadable ?? null,
      failures: after?.counts.failures ?? null,
      dropped: after?.counts.dropped ?? null,
      ignored: after?.counts.ignored ?? null,
      usage: after && {
        input: after.usage.inputTokens,
        output: after.usage.outputTokens,
        cacheRead: after.usage.cacheReadTokens,
        cacheWrite: after.usage.cacheWriteTokens,
      },
    });
  }

  /**
   * Closes the record: the final state is written once, the conversation goes (FR-039). `why` is the reason the call was not
   * checked to its end, null when it was. A record already ended is left alone.
   */
  async function close(meetingId: string, why: UncheckedWhy | null, lastCheck: boolean): Promise<void> {
    const stored = await read(meetingId);
    const lines = stored ? coachLines(stored.meeting, stored.segments, Number.POSITIVE_INFINITY) : [];
    const endMs = lines.reduce((end, l) => Math.max(end, l.endMs), 0);
    await deps.records.update(
      meetingId,
      stopChange((r) => (r.phase === 'ended' ? null : stopPatchOf(closeRecord(r, { endMs, why, lines, lastCheck })))),
    );
  }

  /** A `closing` record that no live last check here is running: stale at once, or after 30 seconds if this worker is. */
  const closingIsStale = (record: CoachRecord): boolean => {
    const began = finishing.get(record.meetingId);
    if (began === undefined) return true;
    return deps.now() - began >= CLOSING_STALE_MS;
  };

  async function closeStale(meetingId: string): Promise<void> {
    try {
      const record = await deps.records.get(meetingId);
      if (!record || record.phase === 'ended') return;
      if (record.phase === 'closing') {
        if (closingIsStale(record)) await close(meetingId, 'interrupted', false);
        return;
      }
      // Running: the running meeting's record is never closed for the worker having restarted; a meeting that is not the
      // running one and whose Stop flow is not here was cut off (a crash).
      if (finishing.has(meetingId) || (await deps.isRunning(meetingId))) return;
      await close(meetingId, 'interrupted', false);
    } catch {
      deps.logger.warn('coach close failed', { kind: 'unknown' });
    }
  }

  /** The view and whether the beat is over for this meeting: no record, no longer running, or declined (the contract's `stop`). */
  async function replyFor(meetingId: string): Promise<CoachBeatReply> {
    // A store that fails to answer is not an ended meeting: this beat is skipped and the clock goes on. `stop` is only for a
    // record that is not there, has ended or is closing, or was declined.
    let record: CoachRecord | undefined;
    try {
      record = await deps.records.get(meetingId);
    } catch {
      return { view: null, stop: false };
    }
    if (!record) return { view: null, stop: !deps.isStarting?.(meetingId) };
    return { view: await viewOf(meetingId), stop: record.phase !== 'running' || record.consent.state === 'declined' };
  }

  async function beat(meetingId: string, matches: LineMatches): Promise<CoachBeatReply> {
    const began = deps.now();
    let before: CoachRecord | undefined;
    let request: BeatRequest | null = null;
    let token: string | null = null;
    let meeting: Meeting | undefined;
    try {
      const first = await deps.records.get(meetingId);
      // No record yet for a meeting whose Start is still under way: this beat is skipped and the clock goes on.
      if (!first) return { view: null, stop: !deps.isStarting?.(meetingId) };
      before = first;
      if (first.phase !== 'running') {
        await closeStale(meetingId);
        return { view: await viewOf(meetingId), stop: true };
      }
      if (first.consent.state === 'declined') return replyFor(meetingId);

      const stored = await read(meetingId);
      if (!stored) return { view: null, stop: true };
      meeting = stored.meeting;
      const nowMs = nowMsOf(stored.meeting);
      const { settingOn, keyPresent, chat } = await sendable();
      const settleMs = await settle();
      const mine = newToken();

      // Update 1: the beat's local checks and, if a request is to be made, its token.
      const updated = await deps.records.update(
        meetingId,
        beatChange((r) => {
          if (r.phase !== 'running') return null;
          // A request older than 40 s that no live call here stands behind was lost with a stopped worker: not a failure.
          const lost = r.inFlight !== null && !live.has(meetingId) && nowMs - r.inFlight.since > IN_FLIGHT_STALE_MS;
          const base = lost ? { ...r, inFlight: null } : r;
          const prepared = prepareBeat(addressed(base, chat), {
            meeting: stored.meeting,
            segments: stored.segments,
            notes: stored.notes,
            matches,
            nowMs,
            final: false,
            settleMs,
            settingOn,
            keyPresent,
            token: mine,
          });
          request = prepared.request;
          // The record says where the latest request went: a beat that sends nothing leaves it as it was.
          return beatPatchOf(
            prepared.request ? prepared.record : { ...prepared.record, provider: base.provider, model: base.model },
          );
        }),
      );
      if (!updated) return { view: null, stop: true };
      if (!request) return replyFor(meetingId);
      const sending: BeatRequest = request;
      token = sending.token;

      // The last look (FR-062) is inside `ask`, after its last await: the stored record, the setting and the key, all read then.
      const outcome = await ask(meetingId, sending, REQUEST_LIMIT_MS, nowMs);
      if (outcome.kind === 'not-sent') {
        // Never left: the request's token is cleared through the normal path, with no failure and nothing counted.
        await deps.records.update(
          meetingId,
          beatChange((r) => (r.inFlight?.token === sending.token ? { inFlight: null } : null)),
        );
        return replyFor(meetingId);
      }
      // Update 2: applied only if this request is still the record's current one (completeBeat checks the token, the switch
      // and the phase). An abandoned request writes nothing at all.
      if (outcome.kind === 'aborted') {
        // Nothing of the answer is written, but the beat's own request is no longer in flight: its token goes, and only its own.
        await deps.records.update(
          meetingId,
          beatChange((r) => (r.inFlight?.token === sending.token ? { inFlight: null } : null)),
        );
      } else {
        const result = outcome;
        await deps.records.update(
          meetingId,
          beatChange((r) =>
            beatPatchOf(completeBeat(sentVia(r, result.via), sending, result, nowMsOf(stored.meeting))),
          ),
        );
      }
      log('beat', before, await deps.records.get(meetingId), outcome, deps.now() - began);
      return replyFor(meetingId);
    } catch (error) {
      // Never into the meeting's capture: a failed outcome of kind unknown, stored through the one write path.
      deps.logger.warn('coach beat failed', { kind: kindOf(error), model: before?.model ?? null });
      try {
        const at = meeting ? nowMsOf(meeting) : 0;
        const mine = token;
        await deps.records.update(
          meetingId,
          beatChange((r) =>
            mine === null
              ? r.inFlight === null
                ? beatPatchOf(failBeat(r, 'unknown', at))
                : null
              : r.inFlight?.token === mine
                ? beatPatchOf(failBeat(r, 'unknown', at))
                : null,
          ),
        );
      } catch {
        // The store itself is failing: nothing more can be written, and nothing more may be thrown.
      }
      return replyFor(meetingId);
    }
  }

  async function finish(meetingId: string, matches: LineMatches | undefined): Promise<void> {
    // Synchronously first, so nothing that arrives while the writes below are pending sees a meeting no one is closing.
    if (finishing.has(meetingId)) return;
    finishing.set(meetingId, deps.now());
    try {
      const stored = await read(meetingId);
      const nowAt = stored ? nowMsOf(stored.meeting) : 0;

      // Update 1: Stop wins. The phase moves to closing and any request in flight is gone (FR-061).
      let began = false;
      await deps.records.update(
        meetingId,
        stopChange((r) => {
          if (r.phase !== 'running') return null;
          began = true;
          return { phase: 'closing', closingAt: nowAt, inFlight: null };
        }),
      );
      abandon(meetingId);
      if (!began || !stored) return;

      const lines = coachLines(stored.meeting, stored.segments, Number.POSITIVE_INFINITY);
      const endMs = lines.reduce((end, l) => Math.max(end, l.endMs), 0);
      const callNow = Math.max(endMs, nowMsOf(stored.meeting));
      const { settingOn, keyPresent, chat } = await sendable();
      const mine = newToken();
      let request: BeatRequest | null = null;
      let why: UncheckedWhy | null = null;

      // Update 2: the decision and, if a last check is allowed, its request, on the record as it now is.
      await deps.records.update(
        meetingId,
        beatChange((r) => {
          const may = mayRequest(r, { settingOn, keyPresent, final: true, nowMs: callNow });
          if (!may.ok) {
            why = uncheckedWhyOf(may.why);
            return null;
          }
          const prepared = prepareBeat(addressed(r, chat), {
            meeting: stored.meeting,
            segments: stored.segments,
            notes: stored.notes,
            matches: matches ?? matchesOfRecord(r),
            nowMs: callNow,
            final: true,
            settingOn,
            keyPresent,
            token: mine,
          });
          request = prepared.request;
          why = prepared.request ? null : uncheckedWhyOf(prepared.refusal);
          return beatPatchOf(
            prepared.request ? prepared.record : { ...prepared.record, provider: r.provider, model: r.model },
          );
        }),
      );

      let lastCheck = false;
      const last: BeatRequest | null = request;
      if (last) {
        const limit = (await deps.lastCheckLimitMs?.().catch(() => LAST_CHECK_LIMIT_MS)) ?? LAST_CHECK_LIMIT_MS;
        const record = (await deps.records.get(meetingId))!;
        const startedAt = deps.now();
        const outcome = await ask(meetingId, last, limit, callNow);
        if (outcome.kind === 'not-sent') {
          why = uncheckedWhyOf(outcome.why);
        } else {
          let before = 0;
          let after = 0;
          await deps.records.update(
            meetingId,
            beatChange((r) => {
              before = r.counts.readable;
              const done = completeBeat(sentVia(r, outcome.via), last, outcome, callNow);
              after = done.counts.readable;
              return beatPatchOf(done);
            }),
          );
          lastCheck = after > before;
          // An abandoned request is never a failure (FR-061): its lines stay unchecked, and the call was not read to its end.
          why = lastCheck ? null : outcome.kind === 'aborted' ? 'interrupted' : 'failed';
          log('last check', record, await deps.records.get(meetingId), outcome, deps.now() - startedAt);
        }
      }
      await close(meetingId, why, lastCheck);
    } catch (error) {
      deps.logger.warn('coach stop failed', { kind: kindOf(error) });
      try {
        await close(meetingId, 'failed', false);
      } catch {
        // Left closing: the next thing that touches this meeting closes it as interrupted, sending nothing.
      }
    } finally {
      finishing.delete(meetingId);
    }
  }

  function abandon(meetingId: string, token?: string): void {
    const entry = live.get(meetingId);
    if (!entry || (token !== undefined && entry.token !== token)) return;
    if (entry.reason === null) entry.reason = 'abandoned';
    entry.controller.abort();
  }

  async function closeOpen(): Promise<void> {
    try {
      for (const record of await deps.records.listOpen()) {
        if (finishing.has(record.meetingId)) continue;
        await close(record.meetingId, 'interrupted', false);
      }
    } catch {
      deps.logger.warn('coach close failed', { kind: 'unknown' });
    }
  }

  return { beat, finish, abandon, closeStale, closeOpen, view: viewOf };
}

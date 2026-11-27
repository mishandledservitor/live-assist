// The coach record of one meeting (023 data-model.md "Coach record") and the one place that decides whether a request
// may be made (FR-062). Pure types and rules: the stores and the provider call are the service worker's. There is no
// stored status: what the user sees is worked out from these fields (view.ts), and each field has one owner, so that
// the beat, the commands and Stop never write the same thing (FR-060, research R15).
import type { ChatErrorKind, ChatUsage } from '../chat/provider';
import type { Checklist } from './checklist';
import type { PairRuling } from './consent';
import type { CallSignals } from './signals';
import type { CoachTurn } from './request';
import { EMPTY_TICKS, type TickState } from './ticks';

/** Readable answers per meeting (FR-026). Provisional until the rate on a long real call is measured (T037). */
export const READABLE_LIMIT = 360;
/** The beat, the time a line takes to settle, and the longest one entry's patterns may take (contracts/coach-messages.md). */
export const BEAT_MS = 15_000;
export const SETTLE_MS = 10_000;
export const MATCH_LIMIT_MS = 100;
/** An ordinary request is abandoned and counted as failed after this long (FR-027). */
export const REQUEST_LIMIT_MS = 30_000;
/** The one last check in the Stop flow (FR-020). */
export const LAST_CHECK_LIMIT_MS = 20_000;
/** An `inFlight` older than this with no live request behind it is a lost request, cleared without a failure. */
export const IN_FLIGHT_STALE_MS = 40_000;
/** After the first, second, third and later failed or unreadable request, the next try comes this much later (FR-046). */
export const RETRY_SPACING_MS = [15_000, 30_000, 60_000, 120_000] as const;
/** Requests in a row that were failed or unreadable, in any mix, after which the user must press Try again (FR-046). */
export const NOT_READABLE_WAIT = 10;
/** Unreadable answers with no readable one between them, failures between them not counted out (FR-048). */
export const UNREADABLE_WAIT = 5;
/** A shown suggestion is not replaced or cleared before this has passed (FR-035). */
export const SUGGESTION_HOLD_MS = 30_000;

export type RunKind = ChatErrorKind | 'unreadable' | 'timeout';

/** The key, the account, the billing or the model refused the request: nothing more is sent until the user acts. */
const REFUSALS: readonly RunKind[] = ['missing-key', 'invalid-key', 'forbidden', 'billing', 'model-unavailable'];
export const isRefusal = (kind: RunKind | null): boolean => kind !== null && REFUSALS.includes(kind);

export interface Run {
  /** Requests in a row that were failed or unreadable. */
  notReadable: number;
  /** Unreadable answers since the last readable one. */
  unreadable: number;
  lastKind: RunKind | null;
  /** No request before this (meeting clock); null: none pending. */
  nextTryAtMs: number | null;
  /** When the last request ended, on the clock `retryAskedAt` is on. */
  lastOutcomeAt: number;
}

export type UncheckedWhy = 'off' | 'no-key' | 'held' | 'declined' | 'failed' | 'interrupted';

export interface RecordConsent {
  state: 'yes' | 'hold' | 'declined';
  /** The time of the plain no that started the hold or the decline (meeting clock); null while yes. */
  sinceMs: number | null;
  hostLine: string | null;
  answerLine: string | null;
}

export interface StoredSuggestion {
  text: string;
  /** The line it rests on, or null for a suggestion from the notes. */
  lineId: string | null;
  /** The line as it was when the suggestion appeared: a change to it takes the suggestion away. Never shown. */
  lineText: string | null;
  fromNotes: boolean;
  shownAtMs: number;
}

export interface FinalItem {
  id: string;
  state: 'done' | 'not-done' | 'not-checked';
  /** Null for the point ticked by the confirmation at Start, and for every point that is not done. */
  lineId: string | null;
  /** The cited line's start on the meeting clock; null with no line. */
  atMs: number | null;
  /** The due minute at which the item went overdue, when it did. */
  overdueMinute: number | null;
}

export interface FinalState {
  /** The end of the call: the end of its last line. */
  at: number;
  /** A last check was made and read. */
  lastCheck: boolean;
  items: FinalItem[];
  slips: { entry: string; lineId: string; atMs: number; by: 'pattern' | 'model' }[];
  /** The doubts and the times of their lines. The flags stay with `ticks.doubts`, where a command can still change them. */
  doubts: { key: string; text: string; lineId: string; atMs: number }[];
  signals: CallSignals;
}

export interface CoachRecord {
  meetingId: string;
  /** As it was at Start. */
  checklist: Checklist;
  provider: string;
  model: string;
  /** Epoch ms of the moment Start went ahead, after the ordinary reminder when it is on (FR-012, decision 133). */
  confirmedAt: number;

  // Stop owns
  phase: 'running' | 'closing' | 'ended';
  closingAt: number | null;
  unchecked: { fromMs: number; why: UncheckedWhy } | null;
  final: FinalState | null;

  // The commands own
  switch: 'on' | 'off';
  switchedOffAtMs: number | null;
  retryAskedAt: number | null;
  hostRuling: PairRuling | null;
  dismissedSlip: { entry: string; lineId: string } | null;

  // The beat owns. A doubt's `dealtWith` inside `ticks` is the one part of it a command writes.
  ticks: TickState;
  patternSlips: { entry: string; lineId: string; atMs: number }[];
  suggestion: StoredSuggestion | null;
  /** Item id → the due minute at which it was first seen overdue. */
  overdue: Record<string, number>;
  counts: {
    readable: number;
    unreadable: number;
    failures: number;
    dropped: number;
    ignored: number;
    withdrawn: number;
  };
  usage: ChatUsage;
  run: Run;
  consent: RecordConsent;
  /** The end of the latest line an answered request covered. */
  checkedUntilMs: number;
  /** Never-say entries switched off for overrunning (FR-059), each with the meeting-clock time of the beat that saw it. */
  patternsOff: { id: string; sinceMs: number }[];
  consentOff: boolean;
  inFlight: { token: string; since: number } | null;
  /** The coach's conversation, while the meeting runs. Removed when the record is closed. */
  turns: CoachTurn[];
}

export const NO_USAGE: ChatUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

export const NEW_RUN: Run = Object.freeze({
  notReadable: 0,
  unreadable: 0,
  lastKind: null,
  nextTryAtMs: null,
  lastOutcomeAt: 0,
});

export function newRecord(input: {
  meetingId: string;
  checklist: Checklist;
  provider: string;
  model: string;
  confirmedAt: number;
}): CoachRecord {
  return {
    ...input,
    phase: 'running',
    closingAt: null,
    unchecked: null,
    final: null,
    switch: 'on',
    switchedOffAtMs: null,
    retryAskedAt: null,
    hostRuling: null,
    dismissedSlip: null,
    ticks: EMPTY_TICKS,
    patternSlips: [],
    suggestion: null,
    overdue: {},
    counts: { readable: 0, unreadable: 0, failures: 0, dropped: 0, ignored: 0, withdrawn: 0 },
    usage: { ...NO_USAGE },
    run: { ...NEW_RUN },
    consent: { state: 'yes', sinceMs: null, hostLine: null, answerLine: null },
    checkedUntilMs: 0,
    patternsOff: [],
    consentOff: false,
    inFlight: null,
    turns: [],
  };
}

/** The run is waiting for the user: ten not readable, five unreadable, or a refusal of the key, account, billing or model. */
export function runWaitsForUser(run: Run): boolean {
  return run.notReadable >= NOT_READABLE_WAIT || run.unreadable >= UNREADABLE_WAIT || isRefusal(run.lastKind);
}

export type RequestRefusal =
  | 'unconfirmed'
  | 'closed'
  | 'switch-off'
  | 'setting-off'
  | 'no-key'
  | 'held'
  | 'declined'
  | 'in-flight'
  | 'limit'
  | 'retry-spacing'
  | 'waiting-for-you'
  /** The last look itself failed, before anything was sent: not a refusal of the record, and never a failed request. */
  | 'look-failed';

/**
 * The one place FR-062 is decided: whether a request may be made now, read at the moment of sending. All of these hold
 * for every request, the last check included: the meeting was confirmed at Start, the phase is running (or the Stop flow's last check, which comes once the
 * phase is closing), Coach is switched on for the meeting, consent is yes, Coach's setting is on and a key is present.
 * An ordinary request also needs nothing in flight, the limit not reached, the retry spacing past and the run not
 * waiting for the user; the last check ignores those four and nothing else.
 */
export function mayRequest(
  record: Pick<CoachRecord, 'confirmedAt' | 'phase' | 'switch' | 'consent' | 'inFlight' | 'counts' | 'run'>,
  now: { settingOn: boolean; keyPresent: boolean; final: boolean; nowMs: number; limit?: number | undefined },
): { ok: true } | { ok: false; why: RequestRefusal } {
  const refuse = (why: RequestRefusal) => ({ ok: false, why }) as const;
  if (!(record.confirmedAt > 0)) return refuse('unconfirmed');
  if (record.phase === 'ended' || (record.phase === 'closing' && !now.final)) return refuse('closed');
  if (record.switch !== 'on') return refuse('switch-off');
  // The order of the data model's list: the meeting's own state first, then the setting, then the key. So with no key and the
  // switch off or consent held at once, the switch or the hold is the reason given.
  if (record.consent.state === 'hold') return refuse('held');
  if (record.consent.state === 'declined') return refuse('declined');
  if (!now.settingOn) return refuse('setting-off');
  if (!now.keyPresent) return refuse('no-key');
  if (now.final) return { ok: true };
  if (record.inFlight) return refuse('in-flight');
  if (record.counts.readable >= (now.limit ?? READABLE_LIMIT)) return refuse('limit');
  if (runWaitsForUser(record.run)) return refuse('waiting-for-you');
  if (record.run.nextTryAtMs !== null && now.nowMs < record.run.nextTryAtMs) return refuse('retry-spacing');
  return { ok: true };
}

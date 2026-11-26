// One beat of the coach, as a pure step shared by the replay harness and the extension (023 FR-025, research R2). The
// service worker (or the harness) reads the record, calls `prepareBeat`, makes the request the step returns, and calls
// `completeBeat` with how it ended. Neither function touches a field that a command or Stop owns (data-model.md "Who
// owns what"), and neither runs a checklist pattern: the matches arrive from the pattern worker (research R11).
import type { ChatUsage } from '../chat/provider';
import type { Meeting, TranscriptSegment } from '../transcript/model';
import { parseCoachAnswer } from './answer';
import { checkConsent, type ConsentState, type HostRuling } from './consent';
import { dueStates } from './due';
import { coachLines, type CoachLine } from './lines';
import type { LineMatches } from './match';
import { findSlips } from './never-say';
import {
  mayRequest,
  NEW_RUN,
  RETRY_SPACING_MS,
  SUGGESTION_HOLD_MS,
  type CoachRecord,
  type FinalState,
  type RecordConsent,
  type RequestRefusal,
  type RunKind,
  type StoredSuggestion,
  type UncheckedWhy,
} from './record';
import { buildCoachRequest, sentRefs, type BuiltCoachRequest, type CoachBrief } from './request';
import { callSignals } from './signals';
import { applyAnswer, applyConsent, rejudge } from './ticks';

export interface BeatInput {
  meeting: Pick<Meeting, 'userName' | 'speakerRenames'>;
  segments: readonly TranscriptSegment[];
  notes: CoachBrief | null;
  /** The totals the pattern worker has found over the user's lines (ids only). */
  matches: LineMatches;
  /** The meeting clock now; every time in the record is on it. */
  nowMs: number;
  /** The Stop flow's one last check: every line that is not pending counts as settled, and the limit and the run are ignored. */
  final: boolean;
  /** Coach's setting and the key, read by the caller at this moment (FR-062). */
  settingOn: boolean;
  keyPresent: boolean;
  /** A fresh token for the request, if one is made; the result is applied only while it is still the record's own. */
  token: string;
  /** The time a line takes to settle, when it is not the 10 seconds: only the e2e build sets it (research R13). */
  settleMs?: number | undefined;
  /** Readable answers allowed; the extension never sets it (360). The replay harness's `--limit`. */
  limit?: number | undefined;
  /**
   * The replay harness on a call held before the confirmation existed: consent is 022's rule (the notice sentence, then
   * a yes) and not the confirmation at Start. Absent in the extension, where the confirmation always exists.
   */
  lineMode?: { assumeConsent: boolean; hostSays?: HostRuling | undefined } | undefined;
}

/** A request the step wants made, with what `completeBeat` needs to apply its answer. Held in memory, never stored. */
export interface BeatRequest {
  built: BuiltCoachRequest;
  token: string;
  /** The items the request asks the model to judge again. */
  asked: string[];
  /** The settled lines the request was made from. */
  lines: CoachLine[];
  final: boolean;
}

export interface PreparedBeat {
  record: CoachRecord;
  request: BeatRequest | null;
  /** Why there is no request: a refusal of `mayRequest`, or `nothing-new`. Null when there is one. */
  refusal: RequestRefusal | 'nothing-new' | null;
  /** The consent state this beat read, as the check gave it (the harness reports it). */
  consentState: ConsentState;
  /** The state was assumed as a yes because the harness was told to (`lineMode.assumeConsent`). */
  consentAssumed: boolean;
}

const YES_AT_START: ConsentState = { status: 'yes', hostLine: null, answerLine: null, by: 'start' };

const YES_NONE: ConsentState = { status: 'yes', hostLine: null, answerLine: null, by: 'none' };

function recordConsent(state: ConsentState): RecordConsent {
  if (state.status === 'hold' || state.status === 'declined')
    return { state: state.status, sinceMs: state.sinceMs, hostLine: state.hostLine, answerLine: state.answerLine };
  return { state: 'yes', sinceMs: null, hostLine: null, answerLine: null };
}

/** 022's states as the record holds them: a no is a decline, and everything short of a yes holds the requests. */
function recordConsentOfLines(state: ConsentState): RecordConsent {
  if (state.status === 'yes') return recordConsent(state);
  if (state.status === 'no')
    return { state: 'declined', sinceMs: null, hostLine: state.hostLine, answerLine: state.answerLine };
  if (state.status === 'waiting') return { state: 'hold', sinceMs: null, hostLine: null, answerLine: null };
  const answerLine = state.status === 'unclear' ? state.answerLine : null;
  return { state: 'hold', sinceMs: null, hostLine: state.hostLine, answerLine };
}

/**
 * The local checks of a beat, then the decision whether to ask the model. Changes only the fields the beat owns:
 * ticks, pattern slips, the suggestion, overdue points, counts, the run, consent, the entries switched off and `inFlight`.
 */
export function prepareBeat(record: CoachRecord, input: BeatInput): PreparedBeat {
  const { checklist } = record;
  const lines = coachLines(
    input.meeting,
    input.segments,
    input.final ? Number.POSITIVE_INFINITY : input.nowMs,
    input.settleMs,
  );

  const consentOff = record.consentOff || input.matches.consentOff;
  const patternsOff = [
    ...record.patternsOff,
    ...input.matches.off
      .filter((id) => !record.patternsOff.some((p) => p.id === id))
      .map((id) => ({ id, sinceMs: input.nowMs })),
  ];

  // Consent: declined is final; otherwise it follows the lines and the user's ruling on the pair (FR-014).
  // With the consent pattern switched off no new question is heard, but a hold already in place is not lifted by that: it
  // goes on resting on the question line it names, so that only the user's ruling (or the lines changing) can end it (FR-014).
  const held = record.consent.state === 'hold' && !input.lineMode ? record.consent.hostLine : null;
  const asked = consentOff ? (held !== null ? [held] : []) : input.matches.asked;
  let gate: ConsentState;
  let consentAssumed = false;
  let consent: RecordConsent = record.consent;
  if (input.lineMode) {
    const checked = checkConsent(checklist, lines, { asked, hostRuling: input.lineMode.hostSays });
    consentAssumed =
      input.lineMode.assumeConsent && checked.status === 'waiting' && lines.some((l) => l.role === 'other');
    gate = consentAssumed ? YES_NONE : checked;
    if (record.consent.state !== 'declined') consent = recordConsentOfLines(gate);
  } else if (record.consent.state === 'declined') {
    // Final: whatever the lines say now.
    const { hostLine, answerLine, sinceMs } = record.consent;
    gate = { status: 'declined', hostLine: hostLine ?? '', answerLine: answerLine ?? '', sinceMs: sinceMs ?? 0 };
  } else {
    gate = checkConsent(checklist, lines, { asked, confirmedAtStart: true, hostRuling: record.hostRuling });
    consent = recordConsent(gate);
  }

  let ticks = applyConsent(record.ticks, checklist, gate, lines, input.lineMode ? input.nowMs : 0, !input.lineMode);
  const before = Object.keys(ticks.ticks).length;
  ticks = rejudge(ticks, lines);
  const withdrawn = before - Object.keys(ticks.ticks).length;

  const known = new Map(record.patternSlips.map((s) => [`${s.entry} ${s.lineId}`, s.atMs]));
  const patternSlips = findSlips(checklist, lines, input.matches).map((s) => ({
    entry: s.entry,
    lineId: s.lineId,
    atMs: known.get(`${s.entry} ${s.lineId}`) ?? input.nowMs,
  }));

  const overdue = { ...record.overdue };
  for (const due of dueStates(checklist, ticks, lines, input.nowMs, false))
    if (due.state === 'overdue' && due.dueMinute !== 'end' && overdue[due.item] === undefined)
      overdue[due.item] = due.dueMinute;

  // The suggestion goes at once when the line it rests on changes (FR-035).
  const resting = record.suggestion?.lineId ?? null;
  const suggestion =
    record.suggestion && resting !== null && lines.find((l) => l.id === resting)?.text !== record.suggestion.lineText
      ? null
      : record.suggestion;

  // `Try again` pressed after the last outcome clears the run (FR-046 to FR-048).
  const retried = record.retryAskedAt !== null && record.retryAskedAt > record.run.lastOutcomeAt;
  const run = retried ? { ...NEW_RUN, lastOutcomeAt: record.run.lastOutcomeAt } : record.run;

  const next: CoachRecord = {
    ...record,
    ticks,
    patternSlips,
    suggestion,
    overdue,
    counts: { ...record.counts, withdrawn: record.counts.withdrawn + withdrawn },
    run,
    consent,
    patternsOff,
    consentOff,
  };

  const may = mayRequest(next, {
    settingOn: input.settingOn,
    keyPresent: input.keyPresent,
    final: input.final,
    nowMs: input.nowMs,
    limit: input.limit,
  });
  const read = { consentState: gate, consentAssumed };
  if (!may.ok) return { record: next, request: null, refusal: may.why, ...read };

  const toJudge = [...ticks.rejudge];
  const built = buildCoachRequest({
    model: record.model,
    hostName: input.meeting.userName,
    checklist,
    lines,
    earlier: next.turns,
    consent: gate.status === 'yes' ? gate : YES_AT_START,
    rejudge: toJudge,
    brief: input.notes ?? undefined,
  });
  if (!built) return { record: next, request: null, refusal: 'nothing-new', ...read };
  return {
    record: { ...next, inFlight: { token: input.token, since: input.nowMs } },
    request: { built, token: input.token, asked: toJudge, lines, final: input.final },
    refusal: null,
    ...read,
  };
}

/**
 * Why a last check was not made, in the words of the record's `unchecked.why` (data-model.md). `nothing-new` is no
 * refusal at all: every line was already checked, so the call counts as checked to its end and the answer is null. A
 * refusal that should not arise in the Stop flow reads as `interrupted`, never as a call checked to its end.
 */
export function uncheckedWhyOf(refusal: RequestRefusal | 'nothing-new' | null): UncheckedWhy | null {
  switch (refusal) {
    case 'nothing-new':
    case null:
      return null;
    case 'switch-off':
    case 'setting-off':
      return 'off';
    case 'no-key':
      return 'no-key';
    case 'held':
      return 'held';
    case 'declined':
      return 'declined';
    default:
      return 'interrupted';
  }
}

/** How a request ended. `aborted` is Coach turned off or the meeting stopped: it changes nothing (FR-061). */
export type BeatOutcome =
  | { kind: 'answer'; text: string; usage: ChatUsage | null }
  | { kind: 'failed'; error: Exclude<RunKind, 'unreadable'> }
  | { kind: 'aborted' };

const addUsage = (a: ChatUsage, b: ChatUsage | null): ChatUsage =>
  b === null
    ? a
    : {
        inputTokens: a.inputTokens + b.inputTokens,
        outputTokens: a.outputTokens + b.outputTokens,
        cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
        cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
      };

/**
 * A failure that belongs to no request, such as an error in the beat's own work (the service worker's reads or its own
 * code): the beat's run grows and the next try is spaced, as for a failed request (FR-046). Changes only the beat's
 * fields, only while the meeting runs and Coach is on; an abandoned meeting is never marked failed.
 */
export function failBeat(record: CoachRecord, kind: Exclude<RunKind, 'unreadable'>, nowMs: number): CoachRecord {
  if (record.phase !== 'running' || record.switch !== 'on') return record;
  const count = record.run.notReadable + 1;
  return {
    ...record,
    counts: { ...record.counts, failures: record.counts.failures + 1 },
    run: {
      notReadable: count,
      unreadable: record.run.unreadable,
      lastKind: kind,
      nextTryAtMs: nowMs + RETRY_SPACING_MS[Math.min(count, RETRY_SPACING_MS.length) - 1]!,
      lastOutcomeAt: nowMs,
    },
    inFlight: null,
  };
}

/**
 * Applies how a request ended, on the record as it now is. A result for a request that is no longer the record's current
 * one (a different token, Coach switched off, the meeting no longer running) is discarded: the record comes back as it
 * was (FR-060). Changes only the fields the beat owns.
 */
export function completeBeat(
  record: CoachRecord,
  request: BeatRequest,
  outcome: BeatOutcome,
  nowMs: number,
): CoachRecord {
  if (outcome.kind === 'aborted') return record;
  const current =
    record.inFlight?.token === request.token &&
    record.switch === 'on' &&
    (request.final ? record.phase !== 'ended' : record.phase === 'running');
  if (!current) return record;

  const notReadable = (kind: RunKind, usage: ChatUsage | null, unreadable: boolean): CoachRecord => {
    const count = record.run.notReadable + 1;
    return {
      ...record,
      counts: {
        ...record.counts,
        failures: record.counts.failures + (unreadable ? 0 : 1),
        unreadable: record.counts.unreadable + (unreadable ? 1 : 0),
      },
      usage: addUsage(record.usage, usage),
      run: {
        notReadable: count,
        unreadable: record.run.unreadable + (unreadable ? 1 : 0),
        lastKind: kind,
        nextTryAtMs: nowMs + RETRY_SPACING_MS[Math.min(count, RETRY_SPACING_MS.length) - 1]!,
        lastOutcomeAt: nowMs,
      },
      inFlight: null,
    };
  };

  if (outcome.kind === 'failed') return notReadable(outcome.error, null, false);
  const answer = parseCoachAnswer(outcome.text);
  if (!answer) return notReadable('unreadable', outcome.usage, true);

  const turns = [...record.turns, { ...request.built.turn, answer: outcome.text }];
  const sent = sentRefs(turns);
  const applied = applyAnswer(record.ticks, answer, {
    checklist: record.checklist,
    lines: request.lines,
    sent,
    nowMs,
    asked: request.asked,
  });
  const sentIds = new Set(Object.keys(request.built.turn.sentLines));
  const covered = request.lines.filter((l) => sentIds.has(l.id)).reduce((end, l) => Math.max(end, l.endMs), 0);

  return {
    ...record,
    ticks: applied.state,
    turns,
    suggestion: nextSuggestion(record.suggestion, answer.suggestion, request.lines, sent, turns, nowMs),
    counts: {
      ...record.counts,
      readable: record.counts.readable + 1,
      dropped: record.counts.dropped + answer.dropped,
      ignored: record.counts.ignored + applied.ignored,
    },
    usage: addUsage(record.usage, outcome.usage),
    run: { ...NEW_RUN, lastOutcomeAt: nowMs },
    checkedUntilMs: Math.max(record.checkedUntilMs, covered),
    inFlight: null,
  };
}

/**
 * At most one suggestion, shown only when it rests on a line that was sent or on the notes, and not replaced or cleared
 * within 30 seconds of appearing (FR-035).
 */
function nextSuggestion(
  shown: StoredSuggestion | null,
  proposed: { text: string; ref: string | null; fromNotes: boolean } | null,
  lines: readonly CoachLine[],
  sent: ReadonlyMap<string, string>,
  turns: readonly { brief: unknown }[],
  nowMs: number,
): StoredSuggestion | null {
  if (shown && nowMs - shown.shownAtMs < SUGGESTION_HOLD_MS) return shown;
  if (!proposed) return null;
  const line = proposed.ref === null ? undefined : lines.find((l) => l.id === sent.get(proposed.ref!));
  if (line)
    return shown?.text === proposed.text && shown.lineId === line.id
      ? shown
      : { text: proposed.text, lineId: line.id, lineText: line.text, fromNotes: false, shownAtMs: nowMs };
  if (proposed.ref === null && proposed.fromNotes && turns.some((t) => t.brief !== null))
    return shown?.fromNotes && shown.text === proposed.text
      ? shown
      : { text: proposed.text, lineId: null, lineText: null, fromNotes: true, shownAtMs: nowMs };
  return null;
}

/**
 * Closes the record: the final state is written once, the conversation goes (FR-039), and an open point is recorded as not
 * done only when the call was checked to its end. `endMs` is the end of the call's last line and `lines` its settled lines.
 * `why` is the reason nothing more was checked, or null when the last check read to the end; a null `why` with lines left
 * unchecked is read as `interrupted`, never as not done.
 */
export function closeRecord(
  record: CoachRecord,
  end: { endMs: number; why: UncheckedWhy | null; lines: readonly CoachLine[]; lastCheck?: boolean },
): CoachRecord {
  const { endMs, lines } = end;
  const why = end.why ?? (record.checkedUntilMs >= endMs ? null : 'interrupted');
  const heldFrom = record.consent.sinceMs ?? record.checkedUntilMs;
  const fromMs =
    why === 'held' || why === 'declined'
      ? heldFrom
      : why === 'off'
        ? (record.switchedOffAtMs ?? record.checkedUntilMs)
        : record.checkedUntilMs;
  const startOf = (lineId: string, fallback: number) => lines.find((l) => l.id === lineId)?.startMs ?? fallback;

  const final: FinalState = {
    at: endMs,
    lastCheck: end.lastCheck ?? false,
    items: record.checklist.items.map((item) => {
      const tick = record.ticks.ticks[item.id];
      const overdueMinute = record.overdue[item.id] ?? null;
      if (tick)
        return {
          id: item.id,
          state: 'done',
          lineId: tick.lineId,
          atMs: tick.lineId === null ? null : startOf(tick.lineId, tick.atMs),
          overdueMinute,
        };
      return { id: item.id, state: why === null ? 'not-done' : 'not-checked', lineId: null, atMs: null, overdueMinute };
    }),
    slips: [
      ...record.patternSlips.map((s) => ({ ...s, atMs: startOf(s.lineId, s.atMs), by: 'pattern' as const })),
      ...record.ticks.judgedSlips.map((s) => ({
        entry: s.entry,
        lineId: s.lineId,
        atMs: startOf(s.lineId, endMs),
        by: 'model' as const,
      })),
    ],
    doubts: record.ticks.doubts.map((d) => ({
      key: d.key,
      text: d.text,
      lineId: d.lineId,
      atMs: startOf(d.lineId, d.atMs),
    })),
    signals: callSignals(lines),
  };

  return {
    ...record,
    phase: 'ended',
    unchecked: why === null ? null : { fromMs, why },
    final,
    turns: [],
    inFlight: null,
  };
}

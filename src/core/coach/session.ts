// One beat of the coach, as a pure step shared by the replay harness and the extension (023 FR-025, research R2). The
// service worker (or the harness) reads the record, calls `prepareBeat`, makes the request the step returns, and calls
// `completeBeat` with how it ended. Neither function touches a field that a command or Stop owns (data-model.md "Who
// owns what"), and neither runs a checklist pattern: the matches arrive from the pattern worker (research R11).
import type { ChatUsage } from '../chat/provider';
import type { Meeting, TranscriptSegment } from '../transcript/model';
import { parseCoachAnswer } from './answer';
import { checkConsent, type ConsentState } from './consent';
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
}

const YES_AT_START: ConsentState = { status: 'yes', hostLine: null, answerLine: null, by: 'start' };

function recordConsent(state: ConsentState): RecordConsent {
  if (state.status === 'hold' || state.status === 'declined')
    return { state: state.status, sinceMs: state.sinceMs, hostLine: state.hostLine, answerLine: state.answerLine };
  return { state: 'yes', sinceMs: null, hostLine: null, answerLine: null };
}

/**
 * The local checks of a beat, then the decision whether to ask the model. Changes only the fields the beat owns:
 * ticks, pattern slips, the suggestion, overdue points, counts, the run, consent, the entries switched off and `inFlight`.
 */
export function prepareBeat(record: CoachRecord, input: BeatInput): PreparedBeat {
  const { checklist } = record;
  const lines = coachLines(input.meeting, input.segments, input.final ? Number.POSITIVE_INFINITY : input.nowMs);

  const consentOff = record.consentOff || input.matches.consentOff;
  const patternsOff = [...new Set([...record.patternsOff, ...input.matches.off])];

  // Consent: declined is final; otherwise it follows the lines and the user's ruling on the pair (FR-014).
  const consent: RecordConsent =
    record.consent.state === 'declined'
      ? record.consent
      : recordConsent(
          checkConsent(checklist, lines, {
            asked: consentOff ? [] : input.matches.asked,
            confirmedAtStart: true,
            hostRuling: record.hostRuling,
          }),
        );

  let ticks = applyConsent(record.ticks, checklist, YES_AT_START, lines, 0, true);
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
  });
  if (!may.ok) return { record: next, request: null, refusal: may.why };

  const asked = [...ticks.rejudge];
  const built = buildCoachRequest({
    model: record.model,
    hostName: input.meeting.userName,
    checklist,
    lines,
    earlier: next.turns,
    consent: YES_AT_START,
    rejudge: asked,
    brief: input.notes ?? undefined,
  });
  if (!built) return { record: next, request: null, refusal: 'nothing-new' };
  return {
    record: { ...next, inFlight: { token: input.token, since: input.nowMs } },
    request: { built, token: input.token, asked, lines, final: input.final },
    refusal: null,
  };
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

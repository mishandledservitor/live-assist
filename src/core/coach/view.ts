// What the strip draws (023 FR-026, FR-029, FR-030, FR-032 to FR-034, FR-038, FR-041, FR-059, data-model.md "Coach view").
// Pure: the view is worked out from the record's fields and the clock every time, in a fixed order, and never read from a
// stored status (FR-060). It holds no transcript text beyond the doubts' and the suggestion's own words.
import type { Meeting, TranscriptSegment } from '../transcript/model';
import { dueStates } from './due';
import { coachLines } from './lines';
import {
  isRefusal,
  READABLE_LIMIT,
  runWaitsForUser,
  UNREADABLE_WAIT,
  type CoachRecord,
  type FinalState,
  type UncheckedWhy,
} from './record';

/** First match wins, in this order (data-model.md "Who owns what"). */
export type ViewStatus =
  'ended' | 'closing' | 'declined' | 'off' | 'hold' | 'waiting-for-you' | 'paused' | 'at-limit' | 'on';

export type ItemState = 'open' | 'done' | 'overdue' | 'still-to-do' | 'not-done' | 'not-checked';

export interface ViewItem {
  id: string;
  label: string;
  state: ItemState;
  /** Exactly one open point is the next one while Coach is on (FR-030): the first, in the file's order. */
  next: boolean;
  /** The start of the cited line; null for a point that is not done and for the one ticked by the confirmation. */
  atMs: number | null;
  lineId: string | null;
  /** The due minute at which it went overdue, kept even when it was done later. */
  overdueMinute: number | null;
}

export type PauseReason = 'unreachable' | 'rate-limited' | 'key' | 'billing' | 'model' | 'unreadable';

export interface CoachView {
  meetingId: string;
  status: ViewStatus;
  provider: string;
  /** Readable answers so far, and the limit they count against. */
  answered: number;
  limit: number;
  /** At the limit: the time from which lines wait for the end of the call. */
  waitingFromMs: number | null;
  /** The call was not checked to its end: from when, and why. */
  unchecked: { fromMs: number; why: UncheckedWhy } | null;
  /** Never-say entries switched off for the meeting, and whether the transcript question is no longer listened for. */
  patternsOff: { id: string; label: string; sinceMs: number }[];
  consentOff: boolean;
  groups: { name: string | null; items: ViewItem[] }[];
  /** The latest slip that was not dismissed. */
  slip: { entry: string; label: string; correct: string | null; lineId: string; atMs: number } | null;
  slipCount: number;
  doubts: { key: string; text: string; lineId: string; atMs: number; dealtWith: boolean }[];
  /** The open doubts are listed without asking: from the closing minute, and after the call. */
  doubtsListed: boolean;
  suggestion: { text: string; lineId: string | null; atMs: number | null; fromNotes: boolean } | null;
  /** Why Coach is paused, and whether the user must press `Try again` (false: it tries again by itself). */
  paused: { reason: PauseReason; retry: boolean } | null;
  namesWorking: boolean;
  final: FinalState | null;
}

export interface ViewInput {
  /** The meeting clock now. */
  nowMs: number;
  meeting: Pick<Meeting, 'userName' | 'speakerRenames'>;
  segments: readonly TranscriptSegment[];
  /** Speaker names are working (002): without them Coach cannot tell who is speaking (FR-038). */
  namesWorking: boolean;
  /** The time a line takes to settle, when it is not the 10 seconds (the e2e build only). */
  settleMs?: number | undefined;
}

type StatusFields = Pick<CoachRecord, 'phase' | 'consent' | 'switch' | 'run' | 'counts'>;

/** What the user sees as Coach's state: worked out from the owners' fields, never stored (FR-060). */
export function viewStatus(record: StatusFields): ViewStatus {
  const { run } = record;
  if (record.phase === 'ended') return 'ended';
  if (record.phase === 'closing') return 'closing';
  if (record.consent.state === 'declined') return 'declined';
  if (record.switch === 'off') return 'off';
  if (record.consent.state === 'hold') return 'hold';
  if (runWaitsForUser(run)) return 'waiting-for-you';
  if (run.lastKind === 'unreadable' ? run.notReadable >= 2 : run.notReadable >= 1) return 'paused';
  if (record.counts.readable >= READABLE_LIMIT) return 'at-limit';
  return 'on';
}

function pauseOf(record: Pick<CoachRecord, 'run'>): CoachView['paused'] {
  const kind = record.run.lastKind;
  if (kind === null) return null;
  const reason: PauseReason =
    kind === 'unreadable'
      ? // Ten in a row in any mix that end on an unreadable answer, with fewer than five unreadable, are P1b: the pause is
        // for the run as a whole, and only five unreadable answers are P6b (contracts/coach-ui.md).
        runWaitsForUser(record.run) && record.run.unreadable < UNREADABLE_WAIT
        ? 'unreachable'
        : 'unreadable'
      : kind === 'rate-limited'
        ? // Five unreadable answers are P6b whatever request came last, rate-limited included: P1b's text does not name
          // rate limiting (owner's ruling, 2026-11-27).
          record.run.unreadable >= UNREADABLE_WAIT
          ? 'unreadable'
          : 'rate-limited'
        : kind === 'billing'
          ? 'billing'
          : kind === 'model-unavailable'
            ? 'model'
            : isRefusal(kind)
              ? 'key'
              : // Five unreadable answers with no readable one between them are P6b whatever request came last; P1b is
                // ten in a row in any mix (contracts/coach-ui.md).
                record.run.unreadable >= UNREADABLE_WAIT
                ? 'unreadable'
                : 'unreachable';
  return { reason, retry: runWaitsForUser(record.run) };
}

export function coachView(record: CoachRecord, input: ViewInput): CoachView {
  const status = viewStatus(record);
  const { checklist, final } = record;
  const starts = new Map(input.segments.map((s) => [s.id, s.startMs]));
  const startOf = (lineId: string, fallback: number) => starts.get(lineId) ?? fallback;
  const running = record.phase === 'running';
  const on = running && record.switch === 'on' && record.consent.state !== 'declined';

  // The conversation clock for "still to do" (FR-023): the other party's first named line.
  const lines = final ? [] : coachLines(input.meeting, input.segments, input.nowMs, input.settleMs);
  const due = new Map(dueStates(checklist, record.ticks, lines, input.nowMs, false).map((d) => [d.item, d.state]));
  const closing = (() => {
    const first = lines.find((l) => l.role === 'other');
    return (
      final !== null ||
      (checklist.closingMinute !== null &&
        first !== undefined &&
        input.nowMs - first.startMs >= checklist.closingMinute * 60_000)
    );
  })();

  let nextTaken = false;
  const groups: CoachView['groups'] = [];
  for (const item of checklist.items) {
    const tick = record.ticks.ticks[item.id];
    const finished = final?.items.find((i) => i.id === item.id);
    const state: ItemState = tick
      ? 'done'
      : finished
        ? finished.state
        : due.get(item.id) === 'overdue'
          ? 'overdue'
          : due.get(item.id) === 'still-to-do'
            ? 'still-to-do'
            : 'open';
    const isOpen = state === 'open' || state === 'overdue' || state === 'still-to-do';
    const next = on && isOpen && !nextTaken;
    if (next) nextTaken = true;
    const lineId = tick?.lineId ?? null;
    const viewItem: ViewItem = {
      id: item.id,
      label: item.label,
      state,
      next,
      lineId,
      atMs: tick && lineId !== null ? startOf(lineId, finished?.atMs ?? tick.atMs) : null,
      overdueMinute: record.overdue[item.id] ?? finished?.overdueMinute ?? null,
    };
    let group = groups.find((g) => g.name === item.group);
    if (!group) {
      group = { name: item.group, items: [] };
      groups.push(group);
    }
    group.items.push(viewItem);
  }
  // Points without a group come first, with no heading; the groups keep the order they first appear in.
  groups.sort((a, b) => Number(b.name === null) - Number(a.name === null));

  const labelOf = (entry: string) => checklist.neverSay.find((e) => e.id === entry);
  const slips = [
    ...record.patternSlips.map((s) => ({ entry: s.entry, lineId: s.lineId, atMs: startOf(s.lineId, s.atMs) })),
    ...record.ticks.judgedSlips.map((s) => ({
      entry: s.entry,
      lineId: s.lineId,
      atMs: startOf(s.lineId, final?.slips.find((f) => f.entry === s.entry && f.lineId === s.lineId)?.atMs ?? 0),
    })),
  ].filter((s, i, all) => all.findIndex((o) => o.entry === s.entry && o.lineId === s.lineId) === i);
  const latest = slips.reduce<(typeof slips)[number] | null>(
    (last, s) => (last === null || s.atMs >= last.atMs ? s : last),
    null,
  );
  const shown =
    latest && !(record.dismissedSlip?.entry === latest.entry && record.dismissedSlip.lineId === latest.lineId)
      ? latest
      : null;
  const entry = shown ? labelOf(shown.entry) : undefined;

  const suggestion = record.suggestion;
  return {
    meetingId: record.meetingId,
    status,
    provider: record.provider,
    answered: record.counts.readable,
    limit: READABLE_LIMIT,
    waitingFromMs: status === 'at-limit' ? record.checkedUntilMs : null,
    unchecked: record.unchecked,
    patternsOff: record.patternsOff.flatMap(({ id, sinceMs }) => {
      const e = labelOf(id);
      return e ? [{ id, label: e.label, sinceMs }] : [];
    }),
    consentOff: record.consentOff,
    groups,
    slip:
      shown && entry
        ? { entry: entry.id, label: entry.label, correct: entry.correct, lineId: shown.lineId, atMs: shown.atMs }
        : null,
    slipCount: slips.length,
    doubts: record.ticks.doubts.map((d) => ({
      key: d.key,
      text: d.text,
      lineId: d.lineId,
      atMs: startOf(d.lineId, final?.doubts.find((f) => f.key === d.key)?.atMs ?? d.atMs),
      dealtWith: d.dealtWith,
    })),
    doubtsListed: !running || closing,
    suggestion:
      on && suggestion
        ? {
            text: suggestion.text,
            lineId: suggestion.lineId,
            atMs: suggestion.lineId === null ? null : startOf(suggestion.lineId, suggestion.shownAtMs),
            fromNotes: suggestion.fromNotes,
          }
        : null,
    paused: status === 'paused' || status === 'waiting-for-you' ? pauseOf(record) : null,
    namesWorking: input.namesWorking,
    final,
  };
}

// The tick rules (022 FR-005, FR-006, FR-008, FR-014, FR-015). Pure. A tick is tied to a line id and to the party the
// item names; it is withdrawn and the item judged again when that line's speaker or text changes or the line is gone
// (a split shortens the line that keeps the id); for no other reason does a tick come off, so the list never flickers.
import type { CoachAnswer } from './answer';
import type { Checklist } from './checklist';
import type { ConsentState } from './consent';
import { dueStates } from './due';
import type { CoachLine, SpeakerRole } from './lines';

export interface Tick {
  item: string;
  /** The line the tick rests on. For the consent item: the host's question. Null for the confirmation at Start. */
  lineId: string | null;
  /** The consent item only: the other party's answer (null when the host stated it). */
  answerLineId: string | null;
  /** The line's speaker and text when it was ticked: what re-judging compares against. */
  role: SpeakerRole;
  text: string;
  /** Meeting-clock time of the tick. */
  atMs: number;
  /** `start`: the user's confirmation before Start (023 FR-012); it rests on no line and is never withdrawn. */
  by: 'model' | 'consent' | 'start';
}

export interface JudgedSlip {
  entry: string;
  lineId: string;
  text: string;
}

/**
 * Something the other party raised that the host should keep in mind (023 FR-034, research R6). It rests on one line of a
 * named other party and goes when that line changes. `dealtWith` is the user's flag: the model is never asked.
 */
export interface Doubt {
  /** The line id and the words together: how the panel and the commands name one doubt. */
  key: string;
  /** The coach's words, not a quote. */
  text: string;
  lineId: string;
  /** The line's text when the doubt was logged: what re-judging compares against. */
  lineText: string;
  atMs: number;
  dealtWith: boolean;
}

export interface TickState {
  ticks: Record<string, Tick>;
  /** Items whose tick was withdrawn and that the next request must put to the model again. */
  rejudge: string[];
  /** Never-say slips the model reported on a line spoken by the host (FR-008). */
  judgedSlips: JudgedSlip[];
  /** What the other party raised (023 FR-034). */
  doubts: Doubt[];
}

export const EMPTY_TICKS: TickState = Object.freeze({ ticks: {}, rejudge: [], judgedSlips: [], doubts: [] });

export interface ApplyContext {
  checklist: Checklist;
  /** The settled lines now. */
  lines: readonly CoachLine[];
  /** Reference → line id for every line sent so far, this request's included (request.ts sentRefs). */
  sent: ReadonlyMap<string, string>;
  /** Meeting-clock time the answer arrived. */
  nowMs: number;
  /** The items the request asked the model to re-judge. */
  asked: readonly string[];
}

/** Applies one answer. `ignored` counts what the answer claimed and the rules refused. */
export function applyAnswer(
  state: TickState,
  answer: CoachAnswer,
  ctx: ApplyContext,
): { state: TickState; ignored: number } {
  const byId = new Map(ctx.lines.map((line) => [line.id, line]));
  /** The current settled line a cited reference stands for, if it was sent. */
  const cited = (ref: string): CoachLine | undefined => {
    const id = ctx.sent.get(ref);
    return id === undefined ? undefined : byId.get(id);
  };
  const ticks = { ...state.ticks };
  const judgedSlips = [...state.judgedSlips];
  const doubts = [...state.doubts];
  let ignored = 0;

  for (const { item: itemId, ref } of answer.done) {
    const item = ctx.checklist.items.find((i) => i.id === itemId);
    const line = cited(ref);
    // The consent item belongs to the local check alone; a line counts only from the party the item names.
    if (!item || item.id === ctx.checklist.consent?.item || !line || line.role !== item.who) ignored += 1;
    else if (!ticks[item.id])
      ticks[item.id] = {
        item: item.id,
        lineId: line.id,
        answerLineId: null,
        role: line.role,
        text: line.text,
        atMs: ctx.nowMs,
        by: 'model',
      };
  }

  for (const { entry: entryId, ref } of answer.slips) {
    const entry = ctx.checklist.neverSay.find((e) => e.id === entryId);
    const line = cited(ref);
    if (!entry || entry.kind !== 'described' || !line || line.role !== 'host') ignored += 1;
    else if (!judgedSlips.some((s) => s.entry === entry.id && s.lineId === line.id))
      judgedSlips.push({ entry: entry.id, lineId: line.id, text: line.text });
  }

  // A doubt rests on a line that was sent, is current and settled and was spoken by a named other party (FR-034).
  for (const { text, ref } of answer.risks) {
    const line = cited(ref);
    if (!line || line.role !== 'other') ignored += 1;
    else if (!doubts.some((d) => d.lineId === line.id && d.text === text))
      doubts.push({
        key: `${line.id} ${text}`,
        text,
        lineId: line.id,
        lineText: line.text,
        atMs: ctx.nowMs,
        dealtWith: false,
      });
  }

  return {
    state: { ticks, rejudge: state.rejudge.filter((id) => !ctx.asked.includes(id)), judgedSlips, doubts },
    ignored,
  };
}

/** Withdraws every model tick, judged slip and doubt whose line changed or is gone, and queues the ticked items (FR-015). */
export function rejudge(state: TickState, lines: readonly CoachLine[]): TickState {
  const byId = new Map(lines.map((line) => [line.id, line]));
  const unchanged = (lineId: string, role: SpeakerRole, text: string) => {
    const line = byId.get(lineId);
    return line !== undefined && line.role === role && line.text === text;
  };
  const ticks: Record<string, Tick> = {};
  const queue = [...state.rejudge];
  for (const tick of Object.values(state.ticks)) {
    if (tick.by !== 'model' || (tick.lineId !== null && unchanged(tick.lineId, tick.role, tick.text)))
      ticks[tick.item] = tick;
    else if (!queue.includes(tick.item)) queue.push(tick.item);
  }
  const judgedSlips = state.judgedSlips.filter((s) => unchanged(s.lineId, 'host', s.text));
  const doubts = state.doubts.filter((d) => unchanged(d.lineId, 'other', d.lineText));
  return { ticks, rejudge: queue, judgedSlips, doubts };
}

/** The user's flag on one doubt (023 FR-034). An unknown key, or a flag already as asked, changes nothing. */
export function setDoubt(state: TickState, key: string, dealtWith: boolean): TickState {
  if (!state.doubts.some((d) => d.key === key && d.dealtWith !== dealtWith)) return state;
  return { ...state, doubts: state.doubts.map((d) => (d.key === key ? { ...d, dealtWith } : d)) };
}

/**
 * The consent item follows the local check and nothing else: ticked on a yes, not ticked otherwise (FR-005). With the
 * confirmation at Start (023 FR-012) it is ticked by the confirmation, at `nowMs` the first time, and by nothing else;
 * a hold or a decline later does not take it away, since the user did confirm.
 */
export function applyConsent(
  state: TickState,
  checklist: Pick<Checklist, 'consent'>,
  consent: ConsentState,
  lines: readonly CoachLine[],
  nowMs: number,
  confirmedAtStart = consent.status === 'yes' && consent.by === 'start',
): TickState {
  const item = checklist.consent?.item;
  if (item === undefined) return state;
  const ticks = { ...state.ticks };
  const before = ticks[item];
  if (confirmedAtStart) {
    if (before?.by === 'start') return state;
    ticks[item] = { item, lineId: null, answerLineId: null, role: 'host', text: '', atMs: nowMs, by: 'start' };
    return { ...state, ticks };
  }
  delete ticks[item];
  if (consent.status === 'yes' && consent.hostLine !== null) {
    const same = before?.lineId === consent.hostLine && before.answerLineId === consent.answerLine;
    ticks[item] = same
      ? before
      : {
          item,
          lineId: consent.hostLine,
          answerLineId: consent.answerLine,
          role: 'host',
          text: lines.find((line) => line.id === consent.hostLine)?.text ?? '',
          atMs: nowMs,
          by: 'consent',
        };
  }
  return { ...state, ticks };
}

/**
 * Must-hit items that are overdue: still open at their own due point on the conversation's clock (due.ts). The clock
 * never runs while every line is unidentified, and never from Start: a host waiting alone in the call is not late.
 */
export function mustHitOverdue(
  checklist: Pick<Checklist, 'items' | 'closingMinute'>,
  state: TickState,
  lines: readonly CoachLine[],
  nowMs: number,
): string[] {
  return dueStates(checklist, state, lines, nowMs, false)
    .filter((due) => due.state === 'overdue')
    .map((due) => due.item);
}

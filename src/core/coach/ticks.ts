// The tick rules (022 FR-005, FR-006, FR-008, FR-014, FR-015). Pure. A tick is tied to a line id and to the party the
// item names; it is withdrawn and the item judged again when that line's speaker or text changes or the line is gone
// (a split shortens the line that keeps the id); for no other reason does a tick come off, so the list never flickers.
import type { CoachAnswer } from './answer';
import type { Checklist } from './checklist';
import type { ConsentState } from './consent';
import type { CoachLine, SpeakerRole } from './lines';

export interface Tick {
  item: string;
  /** The line the tick rests on. For the consent item: the host's question. */
  lineId: string;
  /** The consent item only: the other party's answer (null when the host stated it). */
  answerLineId: string | null;
  /** The line's speaker and text when it was ticked: what re-judging compares against. */
  role: SpeakerRole;
  text: string;
  /** Meeting-clock time of the tick. */
  atMs: number;
  by: 'model' | 'consent';
}

export interface JudgedSlip {
  entry: string;
  lineId: string;
  text: string;
}

export interface TickState {
  ticks: Record<string, Tick>;
  /** Items whose tick was withdrawn and that the next request must put to the model again. */
  rejudge: string[];
  /** Never-say slips the model reported on a line spoken by the host (FR-008). */
  judgedSlips: JudgedSlip[];
}

export const EMPTY_TICKS: TickState = Object.freeze({ ticks: {}, rejudge: [], judgedSlips: [] });

/** A must-hit item still open this long after the conversation began is overdue (FR-006). */
export const MUST_HIT_AFTER_MS = 120_000;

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

  return { state: { ticks, rejudge: state.rejudge.filter((id) => !ctx.asked.includes(id)), judgedSlips }, ignored };
}

/** Withdraws every model tick and judged slip whose line changed or is gone, and queues those items (FR-015). */
export function rejudge(state: TickState, lines: readonly CoachLine[]): TickState {
  const byId = new Map(lines.map((line) => [line.id, line]));
  const unchanged = (lineId: string, role: SpeakerRole, text: string) => {
    const line = byId.get(lineId);
    return line !== undefined && line.role === role && line.text === text;
  };
  const ticks: Record<string, Tick> = {};
  const queue = [...state.rejudge];
  for (const tick of Object.values(state.ticks)) {
    if (tick.by === 'consent' || unchanged(tick.lineId, tick.role, tick.text)) ticks[tick.item] = tick;
    else if (!queue.includes(tick.item)) queue.push(tick.item);
  }
  const judgedSlips = state.judgedSlips.filter((s) => unchanged(s.lineId, 'host', s.text));
  return { ticks, rejudge: queue, judgedSlips };
}

/** The consent item follows the local check and nothing else: ticked on a yes, not ticked otherwise (FR-005). */
export function applyConsent(
  state: TickState,
  checklist: Pick<Checklist, 'consent'>,
  consent: ConsentState,
  lines: readonly CoachLine[],
  nowMs: number,
): TickState {
  const item = checklist.consent?.item;
  if (item === undefined) return state;
  const ticks = { ...state.ticks };
  const before = ticks[item];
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
 * Must-hit items still open two minutes after the first settled line from a named other party. The clock never runs
 * while every line is unidentified, and never from Start: a host waiting alone in the call is not late.
 */
export function mustHitOverdue(
  checklist: Pick<Checklist, 'items'>,
  state: TickState,
  lines: readonly CoachLine[],
  nowMs: number,
): string[] {
  const first = lines.find((line) => line.role === 'other');
  if (!first || nowMs - first.startMs < MUST_HIT_AFTER_MS) return [];
  return checklist.items.filter((item) => item.mustHit && !state.ticks[item.id]).map((item) => item.id);
}

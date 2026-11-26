// When a must-hit item is late (023 FR-023, research R4). Pure. Minutes run on the conversation's clock: from the start
// of the first settled line of a named other party, never from Start, and not at all while every line is unidentified.
import type { Checklist } from './checklist';
import type { CoachLine } from './lines';
import type { TickState } from './ticks';

/** A must-hit item still open this long after the conversation began is overdue when the file gives no `dueBy` (022 FR-006). */
export const MUST_HIT_AFTER_MS = 120_000;

export type DueState =
  /** Nothing is owed yet, or the item has a tick, or no clock is running. */
  | 'not-due'
  | 'overdue'
  /** Due by the end of the call, and the call has reached the checklist's closing minute. */
  | 'still-to-do'
  /** Open when the call ended. */
  | 'not-done';

export interface DueItem {
  item: string;
  /** The effective due point: the item's `dueBy`, or 2 when it has none. */
  dueMinute: number | 'end';
  state: DueState;
}

/** The state of every must-hit item, in the file's order. An item with a tick is owed nothing. */
export function dueStates(
  checklist: Pick<Checklist, 'items' | 'closingMinute'>,
  state: Pick<TickState, 'ticks'>,
  lines: readonly CoachLine[],
  nowMs: number,
  ended: boolean,
): DueItem[] {
  const first = lines.find((line) => line.role === 'other');
  const elapsedMs = first ? nowMs - first.startMs : null;
  return checklist.items
    .filter((item) => item.mustHit)
    .map(({ id, dueBy }): DueItem => {
      const dueMinute = dueBy ?? MUST_HIT_AFTER_MS / 60_000;
      if (state.ticks[id]) return { item: id, dueMinute, state: 'not-due' };
      if (ended) return { item: id, dueMinute, state: 'not-done' };
      if (elapsedMs === null) return { item: id, dueMinute, state: 'not-due' };
      if (dueMinute === 'end') {
        const closing = checklist.closingMinute !== null && elapsedMs >= checklist.closingMinute * 60_000;
        return { item: id, dueMinute, state: closing ? 'still-to-do' : 'not-due' };
      }
      return { item: id, dueMinute, state: elapsedMs >= dueMinute * 60_000 ? 'overdue' : 'not-due' };
    });
}

// 023 T005 (FR-023, research R4): the due state of every must-hit item, on the conversation's clock.
import { describe, expect, it } from 'vitest';
import { dueStates, type DueItem } from '@/core/coach/due';
import { coachLines } from '@/core/coach/lines';
import { EMPTY_TICKS, type Tick, type TickState } from '@/core/coach/ticks';
import type { TranscriptSegment } from '@/core/transcript/model';
import { RAW_CHECKLIST, RAW_CHECKLIST_V2, parsed, seg } from './support';

const MIN = 60_000;
const v1 = parsed();
const v2 = parsed(RAW_CHECKLIST_V2);
const linesOf = (segments: TranscriptSegment[]) =>
  coachLines({ userName: 'Dana Whitlock', speakerRenames: {} }, segments, 1e9);
/** The other party's first line starts at 5:00; the host spoke alone before it. */
const call = [seg(1, 'host', 'Hello?', 0), seg(2, 'lead', 'Hello.', 5 * MIN, 5 * MIN + 1000)];
const lines = linesOf(call);
const T0 = 5 * MIN;
const ticked = (item: string): TickState => ({
  ...EMPTY_TICKS,
  ticks: {
    [item]: { item, lineId: 'x', answerLineId: null, role: 'host', text: '', atMs: 0, by: 'model' } satisfies Tick,
  },
});
const stateOf = (items: DueItem[], id: string) => items.find((i) => i.item === id)!.state;

describe('dueStates', () => {
  it('lists the must-hit items only, in the file order, with the effective due minute', () => {
    expect(dueStates(v1, EMPTY_TICKS, lines, T0, false)).toEqual([{ item: 'notice', dueMinute: 2, state: 'not-due' }]);
    expect(dueStates(v2, EMPTY_TICKS, lines, T0, false)).toEqual([
      { item: 'price', dueMinute: 10, state: 'not-due' },
      { item: 'next-step', dueMinute: 'end', state: 'not-due' },
    ]);
  });

  it('an item with no dueBy is overdue at two minutes and not at 1:59', () => {
    expect(stateOf(dueStates(v1, EMPTY_TICKS, lines, T0 + 2 * MIN - 1, false), 'notice')).toBe('not-due');
    expect(stateOf(dueStates(v1, EMPTY_TICKS, lines, T0 + 2 * MIN, false), 'notice')).toBe('overdue');
  });

  it('a number is overdue at its minute and not just before', () => {
    expect(stateOf(dueStates(v2, EMPTY_TICKS, lines, T0 + 10 * MIN - 1, false), 'price')).toBe('not-due');
    expect(stateOf(dueStates(v2, EMPTY_TICKS, lines, T0 + 10 * MIN, false), 'price')).toBe('overdue');
    expect(stateOf(dueStates(v2, EMPTY_TICKS, lines, T0 + 300 * MIN, false), 'price')).toBe('overdue');
  });

  it('"end" is never overdue; still to do from closingMinute; not done when the call ended', () => {
    const at = (minutes: number, ended = false) =>
      stateOf(dueStates(v2, EMPTY_TICKS, lines, T0 + minutes * MIN, ended), 'next-step');
    expect(at(0)).toBe('not-due');
    expect(at(11.99)).toBe('not-due');
    expect(at(12)).toBe('still-to-do');
    expect(at(200)).toBe('still-to-do');
    expect(at(200, true)).toBe('not-done');
    expect(at(0, true)).toBe('not-done');
  });

  it('"end" with no closingMinute is never still to do while the call runs', () => {
    const noClosing = { ...v2, closingMinute: null };
    expect(stateOf(dueStates(noClosing, EMPTY_TICKS, lines, T0 + 500 * MIN, false), 'next-step')).toBe('not-due');
    expect(stateOf(dueStates(noClosing, EMPTY_TICKS, lines, T0 + 500 * MIN, true), 'next-step')).toBe('not-done');
  });

  it('the clock does not run with no named other party, and nothing is overdue or still to do on it', () => {
    const alone = linesOf([seg(1, 'host', 'Hello?', 0), seg(2, 'others', 'Hi.', 5000)]);
    for (const state of dueStates(v2, EMPTY_TICKS, alone, 1e9, false)) expect(state.state).toBe('not-due');
    expect(dueStates(v1, EMPTY_TICKS, [], 1e9, false)[0]!.state).toBe('not-due');
  });

  it('an open must-hit item is not done once the call ended, with or without a clock', () => {
    const alone = linesOf([seg(1, 'host', 'Hello?', 0)]);
    expect(dueStates(v1, EMPTY_TICKS, alone, 1000, true)[0]!.state).toBe('not-done');
    expect(stateOf(dueStates(v2, EMPTY_TICKS, lines, T0 + MIN, true), 'price')).toBe('not-done');
  });

  it('an item with a tick is owed nothing, at any time and after the end', () => {
    expect(stateOf(dueStates(v1, ticked('notice'), lines, T0 + 99 * MIN, false), 'notice')).toBe('not-due');
    expect(stateOf(dueStates(v1, ticked('notice'), lines, T0 + 99 * MIN, true), 'notice')).toBe('not-due');
    expect(stateOf(dueStates(v2, ticked('next-step'), lines, T0 + 99 * MIN, true), 'next-step')).toBe('not-due');
  });

  it('the item that is not must-hit is never listed', () => {
    expect(dueStates(v2, EMPTY_TICKS, lines, T0 + 99 * MIN, true).map((i) => i.item)).not.toContain('kite-size');
    expect(RAW_CHECKLIST.items[1]).not.toHaveProperty('mustHit');
  });
});

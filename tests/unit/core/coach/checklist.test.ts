// 022 T005, T013 (contracts/checklist-format.md): a checklist file is returned whole or refused with every problem.
import { describe, expect, it } from 'vitest';
import { parseChecklist } from '@/core/coach/checklist';
import { RAW_CHECKLIST } from './support';

const clone = () =>
  structuredClone(RAW_CHECKLIST) as unknown as Record<string, unknown> & {
    items: Record<string, unknown>[];
    neverSay: Record<string, unknown>[];
    consent: Record<string, unknown>;
    approvedLines: string[];
  };

function errorsOf(value: unknown): string[] {
  const result = parseChecklist(value);
  return result.ok ? [] : result.errors;
}

describe('parseChecklist', () => {
  it('returns a valid file whole', () => {
    const result = parseChecklist(clone());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.checklist.name).toBe('Kite club sales call');
    expect(result.checklist.items.map((i) => i.id)).toEqual(['notice', 'plan-yes', 'price']);
    expect(result.checklist.items[0]).toMatchObject({ who: 'host', mustHit: true, group: 'Opening' });
    expect(result.checklist.items[1]).toMatchObject({ who: 'other', mustHit: false, group: null });
    expect(result.checklist.consent).toEqual({ item: 'notice', host: RAW_CHECKLIST.consent.host });
    expect(result.checklist.neverSay[0]).toMatchObject({
      id: 'refund-window',
      kind: 'pattern',
      correct: '30 days from the first payment',
    });
    expect(result.checklist.neverSay[2]).toMatchObject({ id: 'member-name', kind: 'described', correct: null });
  });

  it('accepts a file with no consent entry, never-say list or approved lines', () => {
    const result = parseChecklist({ version: 1, name: 'Short', items: [RAW_CHECKLIST.items[1]] });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.checklist).toMatchObject({ consent: null, neverSay: [], approvedLines: [] });
  });

  it.each([null, 'text', 7, []])('refuses %j', (value) => {
    expect(errorsOf(value)).toHaveLength(1);
  });

  it('refuses another version', () => {
    expect(errorsOf({ ...clone(), version: 2 })).toEqual([expect.stringContaining('version')]);
  });

  it('refuses an empty item list', () => {
    expect(errorsOf({ ...clone(), items: [], consent: undefined })).toEqual([
      expect.stringContaining('at least one item'),
    ]);
  });

  it('refuses a duplicate item id', () => {
    const raw = clone();
    raw.items[2]!.id = 'plan-yes';
    expect(errorsOf(raw)).toEqual([expect.stringContaining('plan-yes')]);
  });

  it('refuses an unknown speaker value', () => {
    const raw = clone();
    raw.items[1]!.who = 'anyone';
    expect(errorsOf(raw)).toEqual([expect.stringMatching(/plan-yes.*who/)]);
  });

  it('refuses an id with other characters and a missing description', () => {
    const raw = clone();
    raw.items[1]!.id = 'plan yes';
    delete raw.items[2]!.description;
    expect(errorsOf(raw)).toHaveLength(2);
  });

  it('refuses a consent entry naming no item, an item the other party says, or no pattern', () => {
    const none = clone();
    none.consent.item = 'gone';
    expect(errorsOf(none)).toEqual([expect.stringContaining('gone')]);
    const other = clone();
    other.consent.item = 'plan-yes';
    expect(errorsOf(other)).toEqual([expect.stringContaining('host')]);
    const empty = clone();
    empty.consent.host = [];
    expect(errorsOf(empty)).toEqual([expect.stringContaining('pattern')]);
  });

  it('refuses a pattern that does not compile, in consent and in never-say', () => {
    const raw = clone();
    raw.consent.host = ['(unclosed'];
    raw.neverSay[1]!.pattern = '[z-a]';
    const errors = errorsOf(raw);
    expect(errors).toHaveLength(2);
    expect(errors[1]).toContain('trial');
  });

  it('refuses a never-say entry with both a pattern and a description, or neither', () => {
    const raw = clone();
    raw.neverSay[1]!.description = 'Also words';
    delete raw.neverSay[2]!.description;
    expect(errorsOf(raw)).toHaveLength(2);
  });

  it('refuses a duplicate never-say id', () => {
    const raw = clone();
    raw.neverSay[1]!.id = 'refund-window';
    expect(errorsOf(raw)).toEqual([expect.stringContaining('refund-window')]);
  });

  it("refuses a pattern that matches one of the file's own approved lines, naming both", () => {
    const raw = clone();
    raw.approvedLines.push('The first fourteen days are a trial of the kite, so a refund is simple.');
    const errors = errorsOf(raw);
    expect(errors).toHaveLength(2);
    expect(errors[0]).toMatch(/refund-window.*fourteen days are a trial/);
    expect(errors[1]).toMatch(/trial.*fourteen days are a trial/);
  });

  it('reports every problem at once and accepts nothing in part', () => {
    const raw = clone();
    raw.version = 3;
    raw.items[0]!.who = 'nobody';
    raw.neverSay[1]!.pattern = '(';
    const result = parseChecklist(raw);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.length).toBeGreaterThanOrEqual(3);
    expect('checklist' in result).toBe(false);
  });
});

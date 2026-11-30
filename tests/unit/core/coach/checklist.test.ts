// 022 T005, T013 (contracts/checklist-format.md): a checklist file is returned whole or refused with every problem.
import { describe, expect, it, vi } from 'vitest';
import { approvedLineClashes, parseChecklist, parseChecklistShape } from '@/core/coach/checklist';
import { readFileSync } from 'node:fs';
import { RAW_CHECKLIST, RAW_CHECKLIST_V2 } from './support';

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

  it.each([0, 3, '2', null])('refuses the version %j', (version) => {
    expect(errorsOf({ ...clone(), version })).toEqual([expect.stringContaining('version')]);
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

// 023 T003 (contracts/checklist-format.md "New in version 2", FR-022, SC-004).
const cloneV2 = () =>
  structuredClone(RAW_CHECKLIST_V2) as unknown as Record<string, unknown> & {
    items: Record<string, unknown>[];
  };

describe('parseChecklist, version 2', () => {
  it('reads a version-2 file with due points and a closing minute', () => {
    const result = parseChecklist(cloneV2());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.checklist.version).toBe(2);
    expect(result.checklist.closingMinute).toBe(12);
    expect(result.checklist.items.map((i) => i.dueBy)).toEqual([null, 10, 'end', null]);
  });

  it('accepts a version-2 file with neither field, and the limits of both fields', () => {
    const raw = cloneV2();
    for (const item of raw.items) delete item.dueBy;
    delete raw.closingMinute;
    expect(errorsOf(raw)).toEqual([]);
    const edges = cloneV2();
    edges.closingMinute = 240;
    edges.items[1]!.dueBy = 1;
    edges.items[2]!.dueBy = 240;
    expect(errorsOf(edges)).toEqual([]);
    edges.closingMinute = 1;
    expect(errorsOf(edges)).toEqual([]);
  });

  it('reads a version-1 file as before, with no due point and no closing minute', () => {
    const result = parseChecklist(clone());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.checklist.version).toBe(1);
    expect(result.checklist.closingMinute).toBeNull();
    expect(result.checklist.items.every((i) => i.dueBy === null)).toBe(true);
  });

  it('reads the version-1 fixture of 022 to the same value plus dueBy and closingMinute null (SC-004)', () => {
    const text = readFileSync(new URL('../../../fixtures/coach/checklist.json', import.meta.url), 'utf8');
    const raw = JSON.parse(text) as { items: Record<string, unknown>[] };
    const result = parseChecklist(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { closingMinute, items, ...rest } = result.checklist;
    expect(closingMinute).toBeNull();
    expect(items).toHaveLength(raw.items.length);
    for (const item of items) {
      const { dueBy, ...fields } = item;
      expect(dueBy).toBeNull();
      const source = raw.items.find((r) => r.id === item.id)!;
      expect(fields).toEqual({ ...source, group: source.group ?? null, mustHit: source.mustHit === true });
    }
    expect(rest.version).toBe(1);
  });

  it('refuses dueBy under version 1, naming the field and the point', () => {
    const raw = clone();
    raw.items[0]!.dueBy = 5;
    expect(errorsOf(raw)).toEqual(['items[0] (notice): dueBy needs version 2.']);
  });

  it('refuses closingMinute under version 1', () => {
    const raw = { ...clone(), closingMinute: 10 };
    expect(errorsOf(raw)).toEqual(['closingMinute needs version 2.']);
  });

  it('refuses dueBy on a point that is not must-hit', () => {
    const raw = cloneV2();
    raw.items[3]!.dueBy = 5;
    expect(errorsOf(raw)).toEqual(['items[3] (kite-size): dueBy needs mustHit to be true.']);
    delete raw.items[3]!.dueBy;
    raw.items[1]!.mustHit = false;
    expect(errorsOf(raw)).toEqual(['items[1] (price): dueBy needs mustHit to be true.']);
    delete raw.items[1]!.mustHit;
    expect(errorsOf(raw)).toEqual(['items[1] (price): dueBy needs mustHit to be true.']);
  });

  it.each([0, 241, 1.5, -3, '10', 'End', null, true])('refuses the dueBy %j', (dueBy) => {
    const raw = cloneV2();
    raw.items[1]!.dueBy = dueBy;
    expect(errorsOf(raw)).toEqual([
      'items[1] (price): dueBy must be a whole number of minutes from 1 to 240, or "end".',
    ]);
  });

  it.each([0, 241, 1.5, '12', null])('refuses the closingMinute %j', (closingMinute) => {
    expect(errorsOf({ ...cloneV2(), closingMinute })).toEqual([
      'closingMinute must be a whole number of minutes from 1 to 240.',
    ]);
  });

  it('reports a wrong dueBy together with the other problems of the file', () => {
    const raw = cloneV2();
    raw.items[1]!.dueBy = 0;
    raw.items[0]!.label = '';
    expect(errorsOf(raw)).toHaveLength(2);
  });
});

// 023 T032 (FR-058, research R11): the shape check compiles patterns and runs none; the approved-lines rule runs them.
describe('parseChecklist split', () => {
  const clashing = () => {
    const raw = clone();
    raw.approvedLines.push('The first fourteen days are a trial of the kite, so a refund is simple.');
    return raw;
  };
  const shapeOf = (raw: unknown) => {
    const result = parseChecklistShape(raw);
    if (!result.ok) throw new Error(result.errors.join('; '));
    return result.checklist;
  };

  it('parseChecklistShape accepts a file whose pattern matches an approved line, and runs no checklist pattern', () => {
    const sources = new Set<string>(RAW_CHECKLIST.neverSay.flatMap((e) => ('pattern' in e ? [e.pattern] : [])));
    const test = vi.spyOn(RegExp.prototype, 'test');
    const exec = vi.spyOn(RegExp.prototype, 'exec');
    expect(parseChecklistShape(clashing()).ok).toBe(true);
    const ran = [...test.mock.contexts, ...exec.mock.contexts].filter((re) => sources.has((re as RegExp).source));
    test.mockRestore();
    exec.mockRestore();
    expect(ran).toEqual([]);
  });

  it('parseChecklistShape refuses a pattern that does not compile and every other shape error', () => {
    const raw = clone();
    raw.neverSay[1]!.pattern = '(';
    raw.items[0]!.label = '';
    const result = parseChecklistShape(raw);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toHaveLength(2);
    expect(parseChecklistShape(null)).toEqual({ ok: false, errors: ['The checklist must be a JSON object.'] });
  });

  it('approvedLineClashes names the entry and the line, one error for each pair', () => {
    const errors = approvedLineClashes(shapeOf(clashing()));
    expect(errors).toHaveLength(2);
    expect(errors[0]).toMatch(/refund-window.*fourteen days are a trial/);
    expect(errors[1]).toMatch(/trial.*fourteen days are a trial/);
    expect(approvedLineClashes(shapeOf(clone()))).toEqual([]);
  });

  it('parseChecklist is the two together: shape errors first, then clashes', () => {
    const result = parseChecklist(clashing());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toEqual(approvedLineClashes(shapeOf(clashing())));
    const mixed = clashing();
    mixed.items[0]!.label = '';
    const errors = errorsOf(mixed);
    expect(errors).toHaveLength(3);
    expect(errors[0]).toMatch(/items\[0\]/);
    expect(errors.slice(1).every((e) => e.startsWith('neverSay'))).toBe(true);
  });
});

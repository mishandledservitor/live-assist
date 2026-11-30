// 023 T013 (FR-005, FR-058, research R11): the limits on a checklist file, checked without running any pattern, and the
// stress inputs a worker runs each pattern over. Every name and sentence here is invented.
import { describe, expect, it } from 'vitest';
import {
  MAX_FILE_CHARS,
  MAX_ITEMS,
  MAX_NEVER_SAY,
  MAX_PATTERN_CHARS,
  importLimits,
  stressCheck,
  STRESS_INPUTS,
} from '@/core/coach/import';
import { parseChecklistShape } from '@/core/coach/checklist';
import { parsed, RAW_CHECKLIST, RAW_CHECKLIST_V2 } from './support';

const text = (value: unknown) => JSON.stringify(value);
const clone = () =>
  structuredClone(RAW_CHECKLIST) as unknown as Record<string, unknown> & {
    items: Record<string, unknown>[];
    neverSay: Record<string, unknown>[];
  };

describe('importLimits', () => {
  it('accepts a good .json file and returns the checklist', () => {
    const result = importLimits('kite.json', text(RAW_CHECKLIST));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.checklist.name).toBe('Kite club sales call');
  });

  it('accepts version 2 and keeps its due points', () => {
    const result = importLimits('kite-2.JSON', text(RAW_CHECKLIST_V2));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.checklist.closingMinute).toBe(12);
  });

  it('refuses a file that is not .json, naming it', () => {
    const result = importLimits('kite.txt', text(RAW_CHECKLIST));
    expect(result).toEqual({ ok: false, errors: [expect.stringContaining('.json')] });
  });

  it('refuses a file over 100,000 characters without parsing it', () => {
    const big = `{"version":1,"pad":"${'x'.repeat(MAX_FILE_CHARS)}"}`;
    const result = importLimits('big.json', big);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toContain('100,000');
  });

  it('accepts a file of exactly 100,000 characters', () => {
    const base = clone();
    const filler = MAX_FILE_CHARS - text(base).length;
    // Spaces are JSON white space: the file is exactly at the limit and otherwise unchanged.
    const result = importLimits('edge.json', `${text(base)}${' '.repeat(filler)}`);
    expect(result.ok).toBe(true);
  });

  it('refuses text that is not JSON', () => {
    const result = importLimits('x.json', '{ nope');
    expect(result).toEqual({ ok: false, errors: [expect.stringMatching(/JSON/i)] });
  });

  it('refuses more than 100 items, naming the limit', () => {
    const raw = clone();
    raw.items = Array.from({ length: MAX_ITEMS + 1 }, (_, i) => ({
      id: `i${i}`,
      label: `Item ${i}`,
      who: 'other',
      description: 'The other party says something.',
    }));
    raw.consent = undefined;
    const result = importLimits('many.json', text(raw));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toContain('items: use at most 100 points.');
  });

  it('accepts exactly 100 items', () => {
    const raw = clone();
    raw.items = Array.from({ length: MAX_ITEMS }, (_, i) => ({
      id: `i${i}`,
      label: `Item ${i}`,
      who: 'other',
      description: 'The other party says something.',
    }));
    raw.consent = undefined;
    expect(importLimits('hundred.json', text(raw)).ok).toBe(true);
  });

  it('refuses more than 100 never-say entries', () => {
    const raw = clone();
    raw.neverSay = Array.from({ length: MAX_NEVER_SAY + 1 }, (_, i) => ({
      id: `n${i}`,
      label: `Entry ${i}`,
      description: 'The host says something wrong.',
    }));
    const result = importLimits('never.json', text(raw));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toContain('neverSay: use at most 100 never-say entries.');
  });

  it('refuses a pattern over 200 characters, naming its entry; 200 is allowed', () => {
    const at200 = clone();
    at200.neverSay = [{ id: 'long', label: 'Long', pattern: `a${'b'.repeat(MAX_PATTERN_CHARS - 1)}` }];
    expect(importLimits('ok.json', text(at200)).ok).toBe(true);

    const over = clone();
    over.neverSay = [{ id: 'long', label: 'Long', pattern: 'b'.repeat(MAX_PATTERN_CHARS + 1) }];
    const result = importLimits('over.json', text(over));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/long.*200/);
  });

  it('refuses a consent pattern over 200 characters', () => {
    const raw = clone();
    raw.consent = { item: 'notice', host: ['x'.repeat(MAX_PATTERN_CHARS + 1)] };
    const result = importLimits('consent.json', text(raw));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toMatch(/consent.*200/);
  });

  it('lists every problem it finds, the format rules included, and stores nothing of a refused file', () => {
    const raw = clone();
    raw.neverSay = [
      { id: 'a', label: 'A', pattern: 'b'.repeat(MAX_PATTERN_CHARS + 1) },
      { id: 'b', label: 'B', pattern: '(' },
    ];
    const result = importLimits('two.json', text(raw));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.length).toBeGreaterThanOrEqual(2);
  });

  it('runs no pattern: a catastrophic pattern passes the limits quickly', () => {
    const raw = clone();
    raw.neverSay = [{ id: 'slow', label: 'Slow', pattern: '(\\w+\\s?)+$' }];
    const started = performance.now();
    const result = importLimits('slow.json', text(raw));
    expect(result.ok).toBe(true);
    expect(performance.now() - started).toBeLessThan(100);
  });
});

describe('STRESS_INPUTS', () => {
  it('are the four shapes of 2,000 characters, plus the approved lines repeated to 2,000', () => {
    expect(STRESS_INPUTS.length).toBe(4);
    for (const input of STRESS_INPUTS) expect(input.length).toBe(2000);
    expect(STRESS_INPUTS[0]!.startsWith('a a a')).toBe(true);
    expect(STRESS_INPUTS[0]!.endsWith('!')).toBe(true);
    expect(STRESS_INPUTS[1]!).toMatch(/^a+!$/);
    expect(STRESS_INPUTS[2]!.startsWith('1 2 3')).toBe(true);
    expect(STRESS_INPUTS[2]!.endsWith('x')).toBe(true);
    expect(STRESS_INPUTS[3]!.startsWith('twenty one twenty one')).toBe(true);
    expect(STRESS_INPUTS[3]!.endsWith('!')).toBe(true);
  });
});

describe('stressCheck', () => {
  it('passes a checklist whose patterns are quick, and announces each entry before it runs it', () => {
    const started: string[] = [];
    const errors = stressCheck(parsed(), { onStart: (id) => started.push(id) });
    expect(errors).toEqual([]);
    // Before each stress input, so the panel can time every pair alone.
    expect([...new Set(started)]).toEqual(['refund-window', 'trial']);
    expect(started.filter((e) => e === 'trial').length).toBeGreaterThanOrEqual(STRESS_INPUTS.length);
  });

  it('names an entry that is slower than the limit on an input, using the clock it is given', () => {
    let t = 0;
    // Every reading moves the clock on 150 ms, so every pattern looks slow.
    const now = () => (t += 150);
    const errors = stressCheck(parsed(), { now });
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join(' ')).toContain('refund-window');
    expect(errors).toContain('refund-window: the pattern is too slow on a long line. Make it simpler.');
  });

  it('refuses a pattern that matches an approved line, as parseChecklist does', () => {
    const raw = structuredClone(RAW_CHECKLIST) as unknown as { approvedLines: string[] };
    raw.approvedLines = ['The trial is free.'];
    const shape = parseChecklistShape(raw);
    if (!shape.ok) throw new Error('fixture does not parse');
    const errors = stressCheck(shape.checklist, {});
    expect(errors.join(' ')).toMatch(/trial.*approved line/);
  });

  it('checks the consent patterns too', () => {
    const started: string[] = [];
    stressCheck(parsed(), { onStart: (id) => started.push(id) });
    expect(started.some((e) => e.startsWith('consent'))).toBe(false);
    const withConsent: string[] = [];
    stressCheck(parsed(), { onStart: (id) => withConsent.push(id), includeConsent: true });
    expect(withConsent.some((e) => e.startsWith('consent'))).toBe(true);
  });
});

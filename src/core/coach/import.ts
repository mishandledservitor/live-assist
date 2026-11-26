// The extension's limits on a checklist file, and the stress inputs its patterns must survive (023 FR-005, FR-058,
// research R11). Pure. `importLimits` checks size, count and shape and RUNS NO PATTERN, so it is safe on any thread;
// `stressCheck` runs patterns and belongs only in the side panel's import worker (a lint rule enforces it).
import { approvedLineClashes, compilePattern, parseChecklistShape, patternMatches, type Checklist } from './checklist';

export const MAX_FILE_CHARS = 100_000;
export const MAX_ITEMS = 100;
export const MAX_NEVER_SAY = 100;
export const MAX_PATTERN_CHARS = 200;
/** Each pattern must finish within this on every stress input (FR-058). */
export const STRESS_LIMIT_MS = 100;
/** The length of every stress input. */
export const STRESS_INPUT_CHARS = 2_000;

const repeatTo = (unit: string, tail: string): string =>
  `${unit.repeat(Math.ceil(STRESS_INPUT_CHARS / unit.length)).slice(0, STRESS_INPUT_CHARS - tail.length)}${tail}`;

/**
 * 2,000 characters each of: words of one letter ending in `!`, one long word ending in `!`, numbers ending in `x`, and a
 * number word repeated ending in `!`. They catch the common nested-quantifier forms; they cannot catch every slow
 * pattern, which is why the limit during a call exists as well (research R11).
 */
export const STRESS_INPUTS: readonly string[] = Object.freeze([
  repeatTo('a ', '!'),
  repeatTo('a', '!'),
  repeatTo('1 2 3 4 5 6 7 8 9 ', 'x'),
  repeatTo('twenty one ', '!'),
]);

export type ImportCheck = { ok: true; checklist: Checklist } | { ok: false; errors: string[] };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The file's size, its counts, its pattern lengths and the format's rules, with every problem listed. Compiles each
 * pattern (a source that does not compile is a problem) and runs none.
 */
export function importLimits(fileName: string, text: string): ImportCheck {
  if (!/\.json$/i.test(fileName.trim())) return { ok: false, errors: [`${fileName}: a checklist is a .json file.`] };
  if (text.length > MAX_FILE_CHARS)
    return {
      ok: false,
      errors: [`${fileName}: the file is over ${MAX_FILE_CHARS.toLocaleString('en-US')} characters.`],
    };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, errors: [`${fileName}: this is not JSON.`] };
  }

  const errors: string[] = [];
  if (isRecord(value)) {
    if (Array.isArray(value.items) && value.items.length > MAX_ITEMS)
      errors.push(`items: more than ${MAX_ITEMS} points.`);
    if (Array.isArray(value.neverSay) && value.neverSay.length > MAX_NEVER_SAY)
      errors.push(`neverSay: more than ${MAX_NEVER_SAY} never-say entries.`);
    if (Array.isArray(value.neverSay))
      value.neverSay.forEach((raw: unknown, i) => {
        if (isRecord(raw) && typeof raw.pattern === 'string' && raw.pattern.length > MAX_PATTERN_CHARS)
          errors.push(
            `neverSay (${typeof raw.id === 'string' ? raw.id : i}): the pattern is over ${MAX_PATTERN_CHARS} characters.`,
          );
      });
    if (isRecord(value.consent) && Array.isArray(value.consent.host))
      value.consent.host.forEach((source: unknown, i) => {
        if (typeof source === 'string' && source.length > MAX_PATTERN_CHARS)
          errors.push(`consent: host[${i}] is over ${MAX_PATTERN_CHARS} characters.`);
      });
  }

  const shape = parseChecklistShape(value);
  if (!shape.ok) errors.push(...shape.errors);
  if (errors.length > 0 || !shape.ok) return { ok: false, errors };
  return { ok: true, checklist: shape.checklist };
}

export interface StressHooks {
  /** Called before each entry's patterns run, with its id (`consent` for the consent patterns): the panel times it. */
  onStart?: (entry: string) => void;
  /** The clock, in ms. Defaults to `performance.now`. */
  now?: () => number;
  /** Also run the consent patterns (they are matched during a call like the never-say ones). */
  includeConsent?: boolean;
}

/**
 * Runs every pattern over every stress input and every approved line repeated to 2,000 characters, and the approved-lines
 * rule of 022 (research R7). Returns each problem found, naming the entry. THIS RUNS PATTERNS: a pattern that never
 * finishes never returns, which is why it runs in a worker the panel can stop, told apart by `onStart`.
 */
export function stressCheck(checklist: Checklist, hooks: StressHooks = {}): string[] {
  const now = hooks.now ?? (() => performance.now());
  const errors: string[] = [];
  const inputs = [...STRESS_INPUTS, ...checklist.approvedLines.map((line) => repeatTo(`${line} `, '!'))];

  const time = (entry: string, source: string) => {
    const pattern = compilePattern(source);
    for (const input of inputs) {
      // Announced before each input, so the panel can time every pair of pattern and input alone.
      hooks.onStart?.(entry);
      const started = now();
      patternMatches(pattern, input);
      if (now() - started > STRESS_LIMIT_MS) {
        errors.push(`${entry}: the pattern takes longer than ${STRESS_LIMIT_MS} ms on a long line.`);
        return;
      }
    }
  };

  for (const entry of checklist.neverSay) {
    if (entry.kind !== 'pattern') continue;
    time(entry.id, entry.pattern);
    // The approved-lines rule runs this entry's pattern over each approved line, so it is announced under the same id.
    hooks.onStart?.(entry.id);
    errors.push(...approvedLineClashes({ neverSay: [entry], approvedLines: checklist.approvedLines }));
  }
  if (hooks.includeConsent && checklist.consent) {
    checklist.consent.host.forEach((source, i) => time(`consent: host[${i}]`, source));
  }
  return errors;
}

/** What the panel sends its import worker. */
export interface CheckRequest {
  type: 'check';
  fileName: string;
  text: string;
}

/** What the worker sends back: the entry about to run (before every input), then the result. */
export type CheckEvent = { type: 'started'; entry: string } | { type: 'done'; result: ImportCheck };

/**
 * The whole behaviour of the side panel's import worker, free of any worker API so the worker file is three lines and a
 * test can drive it: the limits and the format's rules, then every pattern on the stress inputs and the approved-lines
 * rule, each entry announced before it runs (023 T033).
 */
export function createCheckWorker(post: (event: CheckEvent) => void): (request: CheckRequest) => void {
  return ({ fileName, text }) => {
    const limits = importLimits(fileName, text);
    if (!limits.ok) return post({ type: 'done', result: limits });
    const errors = stressCheck(limits.checklist, {
      onStart: (entry) => post({ type: 'started', entry }),
      includeConsent: true,
    });
    post({ type: 'done', result: errors.length > 0 ? { ok: false, errors } : limits });
  };
}

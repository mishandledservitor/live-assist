// The checklist's patterns, compiled once and run over lines (023 FR-058, research R11). Pure. THIS RUNS PATTERNS: a badly
// backtracking pattern holds the thread it runs on, so the extension runs this module only in workers it can stop
// (the offscreen document's matcher worker, the side panel's import check) and the replay harness in Node. A lint rule
// keeps it out of the service worker, the offscreen document's own thread and the panel's own thread.
import { compilePattern, patternMatches } from './checklist';

/** The pattern sources that travel to the matcher: never-say patterns and the consent patterns, nothing else. */
export interface MatchPatterns {
  neverSay: { id: string; pattern: string }[];
  /** Every one must match a line for it to hold the consent sentence. Empty: no line ever does. */
  consent: string[];
}

export interface MatchLine {
  id: string;
  text: string;
}

/** What the patterns found, by id only (no text). `off` and `consentOff` are added by the matcher that switches entries off. */
export interface LineMatches {
  slips: { entry: string; lineId: string }[];
  /** Lines that hold the consent sentence (022 FR-003). */
  asked: string[];
  /** Never-say entries that overran their limit and are no longer checked (FR-059). */
  off: string[];
  /** The consent patterns overran their limit: the question asked again can no longer be recognised. */
  consentOff: boolean;
}

export interface Matchers {
  neverSay: { id: string; regex: RegExp }[];
  consent: RegExp[];
}

/** Compiles every pattern once. Throws on a source that does not compile (a stored checklist is checked at import). */
export function compileMatchers(patterns: MatchPatterns): Matchers {
  return {
    neverSay: patterns.neverSay.map(({ id, pattern }) => ({ id, regex: compilePattern(pattern) })),
    consent: patterns.consent.map(compilePattern),
  };
}

/**
 * Runs the patterns over the lines it is given (the callers pass the user's lines only). `onStart` is called before each
 * entry begins, with the entry's id, or null before the consent check, so a timer outside can time each entry alone.
 * Slips come out in line order, then entry order.
 */
export function matchLines(
  matchers: Matchers,
  lines: readonly MatchLine[],
  onStart: (entry: string | null) => void = () => undefined,
): LineMatches {
  const hits: { line: number; entry: number; slip: { entry: string; lineId: string } }[] = [];
  matchers.neverSay.forEach(({ id, regex }, entry) => {
    onStart(id);
    lines.forEach((line, i) => {
      if (patternMatches(regex, line.text)) hits.push({ line: i, entry, slip: { entry: id, lineId: line.id } });
    });
  });
  const asked: string[] = [];
  if (matchers.consent.length > 0) {
    onStart(null);
    for (const line of lines) if (matchers.consent.every((p) => patternMatches(p, line.text))) asked.push(line.id);
  }
  hits.sort((a, b) => a.line - b.line || a.entry - b.entry);
  return { slips: hits.map((h) => h.slip), asked, off: [], consentOff: false };
}

/** What the matcher sends its worker. */
export type MatcherRequest =
  { type: 'init'; patterns: MatchPatterns } | { type: 'match'; batch: number; lines: MatchLine[] };

/** What the worker sends back. `started` names the entry about to run (null: the consent check). */
export type MatcherEvent =
  | { type: 'started'; batch: number; entry: string | null }
  | { type: 'done'; batch: number; slips: LineMatches['slips']; asked: string[] };

/** The worker's whole behaviour, free of any worker API so a worker file is three lines and a test can drive it. */
export function createMatchWorker(post: (event: MatcherEvent) => void): (request: MatcherRequest) => void {
  let matchers: Matchers | null = null;
  return (request) => {
    if (request.type === 'init') {
      matchers = compileMatchers(request.patterns);
      return;
    }
    if (!matchers) return;
    const { batch } = request;
    const { slips, asked } = matchLines(matchers, request.lines, (entry) => post({ type: 'started', batch, entry }));
    post({ type: 'done', batch, slips, asked });
  };
}

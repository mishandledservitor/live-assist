// The local never-say check (022 FR-007): only what a pattern can decide, only on settled lines spoken by the host, no
// model and no network. Entries a pattern cannot decide carry a description and go to the model instead (FR-008).
import { compilePattern, patternMatches, type Checklist } from './checklist';
import type { CoachLine } from './lines';

export interface Slip {
  entry: string;
  label: string;
  lineId: string;
  /** The right figure, where the checklist gives one. */
  correct: string | null;
}

/** One slip per entry per line, in line order then entry order. */
export function findSlips(checklist: Pick<Checklist, 'neverSay'>, lines: readonly CoachLine[]): Slip[] {
  const patterns = checklist.neverSay.flatMap((entry) =>
    entry.kind === 'pattern' ? [{ entry, pattern: compilePattern(entry.pattern) }] : [],
  );
  const slips: Slip[] = [];
  for (const line of lines) {
    if (line.role !== 'host') continue;
    for (const { entry, pattern } of patterns)
      if (patternMatches(pattern, line.text))
        slips.push({ entry: entry.id, label: entry.label, lineId: line.id, correct: entry.correct });
  }
  return slips;
}

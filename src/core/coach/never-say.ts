// The local never-say check (022 FR-007): only what a pattern can decide, only on settled lines spoken by the host, no
// model and no network. Entries a pattern cannot decide carry a description and go to the model instead (FR-008).
import type { Checklist } from './checklist';
import type { CoachLine } from './lines';
import type { LineMatches } from './match';

export interface Slip {
  entry: string;
  label: string;
  lineId: string;
  /** The right figure, where the checklist gives one. */
  correct: string | null;
}

/**
 * One slip per entry per line, in line order then entry order. It reads the matches the pattern worker found and runs no
 * pattern itself (023 R11); a match counts only on a line that is a settled line of the user now.
 */
export function findSlips(
  checklist: Pick<Checklist, 'neverSay'>,
  lines: readonly CoachLine[],
  matches: Pick<LineMatches, 'slips'>,
): Slip[] {
  const found = new Set(matches.slips.map((s) => `${s.lineId} ${s.entry}`));
  const slips: Slip[] = [];
  for (const line of lines) {
    if (line.role !== 'host') continue;
    for (const entry of checklist.neverSay)
      if (entry.kind === 'pattern' && found.has(`${line.id} ${entry.id}`))
        slips.push({ entry: entry.id, label: entry.label, lineId: line.id, correct: entry.correct });
  }
  return slips;
}

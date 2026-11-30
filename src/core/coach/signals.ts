// The two observations shown after a call (023 FR-042, FR-043, research R12). Pure, no model, no network. They are
// computed on the settled lines at the end of the call and shown only after it; nothing here runs during a meeting.
import type { CoachLine } from './lines';

export interface CallSignals {
  /**
   * The whole percentage of the words on lines with a known speaker that the host spoke. Null unless lines with a known
   * speaker hold at least 80% of all words and the host's share is more than 60%.
   */
  hostShare: number | null;
  /** The host asked six or more questions and more than half of them came in the first third of the other party's time. */
  questionsBunched: boolean;
}

const MIN_IDENTIFIED = 0.8;
const MIN_SHARE = 0.6;
const MIN_QUESTIONS = 6;

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;
/** A sentence ends in a question mark when the mark (or a run of them) is followed by a space, a closing quote or the end. */
const questionCount = (text: string) => (text.match(/\?+["')\]]*(?=\s|$)/g) ?? []).length;

export function callSignals(lines: readonly CoachLine[]): CallSignals {
  return { hostShare: hostShare(lines), questionsBunched: questionsBunched(lines) };
}

function hostShare(lines: readonly CoachLine[]): number | null {
  let host = 0;
  let other = 0;
  let unknown = 0;
  let named = false;
  for (const line of lines) {
    const n = wordCount(line.text);
    if (line.role === 'host') host += n;
    else if (line.role === 'other') {
      other += n;
      named = true;
    } else unknown += n;
  }
  const identified = host + other;
  const total = identified + unknown;
  if (!named || total === 0 || identified < MIN_IDENTIFIED * total || host <= MIN_SHARE * identified) return null;
  return Math.round((host / identified) * 100);
}

/** The span runs from the start of the first line of a named other party to the end of the last one. */
function questionsBunched(lines: readonly CoachLine[]): boolean {
  const others = lines.filter((line) => line.role === 'other');
  if (others.length === 0) return false;
  const from = Math.min(...others.map((line) => line.startMs));
  const to = Math.max(...others.map((line) => line.endMs));
  const questions = lines
    .filter((line) => line.role === 'host')
    .flatMap((line) => Array<number>(questionCount(line.text)).fill(line.startMs));
  if (questions.length < MIN_QUESTIONS) return false;
  const early = questions.filter((startMs) => startMs < from + (to - from) / 3).length;
  return early * 2 > questions.length;
}

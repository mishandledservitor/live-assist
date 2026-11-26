// The consent check (022 FR-003 to FR-005, research R8, decision 117). Pure, no model, no network: the host's
// question and the other party's answer are both recognised here, and nothing goes to a provider before a yes.
// The state is recomputed from the settled lines each time, so a corrected label cannot leave a stale yes behind.
import { compilePattern, patternMatches, type Checklist } from './checklist';
import type { CoachLine } from './lines';
import { plainForMatching } from './numbers';

export type ConsentState =
  /** The host has not asked yet. */
  | { status: 'waiting' }
  | { status: 'asked'; hostLine: string }
  /** `by`: the other party's own line, the host stating the answer, or a checklist with no consent entry. */
  | { status: 'yes'; hostLine: string | null; answerLine: string | null; by: 'line' | 'host' | 'none' }
  | { status: 'no'; hostLine: string; answerLine: string | null; by: 'line' | 'host' }
  | { status: 'unclear'; hostLine: string; answerLine: string };

/** What the host says the answer was, when it was unclear (the later `They agreed` / `They declined`). */
export type HostRuling = 'agreed' | 'declined';

// Phrases that hold a "no" or a "don't" and agree.
const AGREES_WITH_NO =
  /\b(?:no problem|no worries|not a problem|no issue|no objection|(?:i )?(?:don't|do not) mind)\b/g;
const NO =
  /\b(?:no|nope|nah|not comfortable|not happy|not ok(?:ay)?|rather (?:you )?(?:didn't|did not|not)|prefer (?:you )?(?:didn't|did not|not)|(?:don't|do not) want|please (?:don't|do not))\b/g;
const YES =
  /\b(?:yes|yeah|yep|yup|sure|of course|absolutely|certainly|definitely|ok|okay|fine|go ahead|go for it|sounds good|all good|please do)\b/;

/** A plain yes, a plain no, or neither. Anything short of a plain yes is not one. */
export function readAnswer(text: string): 'yes' | 'no' | 'unclear' {
  const plain = plainForMatching(text);
  const withoutAgreeing = plain.replace(AGREES_WITH_NO, ' ');
  const withoutNo = withoutAgreeing.replace(NO, ' ');
  const no = withoutNo !== withoutAgreeing;
  const yes = withoutAgreeing !== plain || YES.test(withoutNo);
  if (yes && !no) return 'yes';
  if (no && !yes) return 'no';
  return 'unclear';
}

export function checkConsent(
  checklist: Pick<Checklist, 'consent'>,
  lines: readonly CoachLine[],
  hostSays?: HostRuling,
): ConsentState {
  if (!checklist.consent) return { status: 'yes', hostLine: null, answerLine: null, by: 'none' };
  const patterns = checklist.consent.host.map(compilePattern);
  let state: ConsentState = { status: 'waiting' };
  for (const line of lines) {
    if (line.role === 'host') {
      // Asking again starts over: the answer after the latest question decides.
      if (patterns.every((p) => patternMatches(p, line.text))) state = { status: 'asked', hostLine: line.id };
    } else if (line.role === 'other' && state.status === 'asked') {
      const answer = readAnswer(line.text);
      state =
        answer === 'unclear'
          ? { status: 'unclear', hostLine: state.hostLine, answerLine: line.id }
          : { status: answer, hostLine: state.hostLine, answerLine: line.id, by: 'line' };
    }
  }
  if (hostSays && (state.status === 'asked' || state.status === 'unclear')) {
    const answerLine = state.status === 'unclear' ? state.answerLine : null;
    return { status: hostSays === 'agreed' ? 'yes' : 'no', hostLine: state.hostLine, answerLine, by: 'host' };
  }
  return state;
}

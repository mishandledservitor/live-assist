// The consent check (022 FR-003 to FR-005, research R8, decision 117). Pure, no model, no network: the host's
// question and the other party's answer are both recognised here, and nothing goes to a provider before a yes.
// The state is recomputed from the settled lines each time, so a corrected label cannot leave a stale yes behind.
import type { Checklist } from './checklist';
import type { CoachLine } from './lines';
import { plainForMatching } from './numbers';

export type ConsentState =
  /** The host has not asked yet. */
  | { status: 'waiting' }
  | { status: 'asked'; hostLine: string }
  /** `by`: the other party's own line, the host stating the answer, or a checklist with no consent entry. */
  | { status: 'yes'; hostLine: string | null; answerLine: string | null; by: 'line' | 'host' | 'none' | 'start' }
  | { status: 'no'; hostLine: string; answerLine: string | null; by: 'line' | 'host' }
  | { status: 'unclear'; hostLine: string; answerLine: string }
  /** 023: the question was asked again and a named other party answered with a plain no. Nothing is sent until the user rules. */
  | { status: 'hold'; hostLine: string; answerLine: string; sinceMs: number }
  /** 023: the user ruled that the other party declined. Final for the meeting. */
  | { status: 'declined'; hostLine: string; answerLine: string; sinceMs: number };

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

/** The user's ruling on one exchange: the question and the answer it names (023 data-model, `hostRuling`). */
export interface PairRuling {
  answer: HostRuling;
  hostLine: string;
  answerLine: string;
}

export interface ConsentInputs {
  /**
   * The ids of the lines the matcher found to hold the consent sentence. This check compiles and runs no pattern: a
   * pattern is run only in a worker that can be stopped (023 R11).
   */
  asked: readonly string[];
  /**
   * The user confirmed at Start that they asked and the other party agreed (023 FR-012). The state is then yes from the
   * first moment, and only the question asked again followed by a plain no changes it. Absent: 022's rule, where the
   * question is asked once and everything waits for the answer.
   */
  confirmedAtStart?: boolean | undefined;
  /** Without the confirmation, the user's word on an unclear answer. With it, the ruling for one pair. */
  hostRuling?: HostRuling | PairRuling | null | undefined;
}

const NONE: ConsentState = { status: 'yes', hostLine: null, answerLine: null, by: 'none' };
const START: ConsentState = { status: 'yes', hostLine: null, answerLine: null, by: 'start' };

export function checkConsent(
  checklist: Pick<Checklist, 'consent'>,
  lines: readonly CoachLine[],
  inputs: ConsentInputs,
): ConsentState {
  if (!checklist.consent) return NONE;
  const asked = new Set(inputs.asked);
  if (inputs.confirmedAtStart) return fromStart(lines, asked, inputs.hostRuling);
  const hostSays = typeof inputs.hostRuling === 'object' ? inputs.hostRuling?.answer : inputs.hostRuling;
  let state: ConsentState = { status: 'waiting' };
  for (const line of lines) {
    if (line.role === 'host') {
      // Asking again starts over: the answer after the latest question decides.
      if (asked.has(line.id)) state = { status: 'asked', hostLine: line.id };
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

/**
 * Research R3. A line of the user that holds the consent sentence, and then the next line of a named other party, which
 * reads as a plain no: Coach holds, until the user rules on that pair. A yes, an unclear line or nothing changes nothing.
 * `declined` is final.
 */
function fromStart(
  lines: readonly CoachLine[],
  asked: ReadonlySet<string>,
  ruling: ConsentInputs['hostRuling'],
): ConsentState {
  const rule = typeof ruling === 'object' ? ruling : null;
  let question: string | null = null;
  let held: ConsentState | null = null;
  for (const line of lines) {
    if (line.role === 'host') {
      if (asked.has(line.id)) question = line.id;
    } else if (line.role === 'other' && question !== null) {
      const pair = { hostLine: question, answerLine: line.id, sinceMs: line.startMs };
      question = null;
      if (readAnswer(line.text) !== 'no') continue;
      if (rule?.hostLine === pair.hostLine && rule.answerLine === pair.answerLine) {
        if (rule.answer === 'declined') return { status: 'declined', ...pair };
        continue;
      }
      held = { status: 'hold', ...pair };
    }
  }
  return held ?? START;
}

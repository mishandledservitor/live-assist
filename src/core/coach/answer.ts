// The model's answer (022 contracts/coach-request.md "Answer", FR-013). Pure. One JSON object is expected; a code
// fence or a stray sentence around it does not lose it, and every entry of the wrong shape is dropped and counted.
// Nothing here decides a tick: that is ticks.ts, which also checks who spoke the cited line.
import { LINE_REF } from './lines';

export interface CoachAnswer {
  done: { item: string; ref: string }[];
  /** Never-say entries a pattern cannot decide, as the model judged them. */
  slips: { entry: string; ref: string }[];
  risks: { text: string; ref: string }[];
  suggestion: { text: string; ref: string | null; fromNotes: boolean } | null;
  /** Entries left out because they were malformed. */
  dropped: number;
}

/** A suggestion is one short question (the design's limit: under 20 words). */
export const SUGGESTION_MAX_WORDS = 19;
const RISK_MAX_CHARS = 200;

/** The first balanced `{…}` in the text, string contents skipped; null when there is none. */
function firstObject(text: string): string | null {
  const start = text.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i += 1) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i += 1;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isRef = (v: unknown): v is string => typeof v === 'string' && LINE_REF.test(v);
const isWords = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

export function parseCoachAnswer(text: string): CoachAnswer | null {
  const source = firstObject(text);
  if (source === null) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(source);
  } catch {
    return null;
  }
  if (!isRecord(raw)) return null;

  const answer: CoachAnswer = { done: [], slips: [], risks: [], suggestion: null, dropped: 0 };
  /** Each entry of an optional array through `read`; a value that is not an array counts as one dropped entry. */
  const each = (value: unknown, read: (entry: Record<string, unknown>) => boolean) => {
    if (value === undefined || value === null) return;
    if (!Array.isArray(value)) return void (answer.dropped += 1);
    for (const entry of value as unknown[]) if (!isRecord(entry) || !read(entry)) answer.dropped += 1;
  };

  each(raw.done, (e) => isWords(e.item) && isRef(e.line) && answer.done.push({ item: e.item, ref: e.line }) > 0);
  each(raw.slips, (e) => isWords(e.entry) && isRef(e.line) && answer.slips.push({ entry: e.entry, ref: e.line }) > 0);
  each(
    raw.risks,
    (e) =>
      isWords(e.text) &&
      e.text.length <= RISK_MAX_CHARS &&
      isRef(e.line) &&
      answer.risks.push({ text: e.text.trim(), ref: e.line }) > 0,
  );

  const s = raw.suggestion;
  if (s !== undefined && s !== null) {
    const ref = isRecord(s) && isRef(s.line) ? s.line : null;
    const fromNotes = isRecord(s) && s.fromNotes === true;
    const ok =
      isRecord(s) &&
      isWords(s.text) &&
      s.text.trim().split(/\s+/).length <= SUGGESTION_MAX_WORDS &&
      (s.line === null || s.line === undefined || isRef(s.line)) &&
      (ref !== null || fromNotes);
    if (ok) answer.suggestion = { text: (s.text as string).trim(), ref, fromNotes };
    else answer.dropped += 1;
  }
  return answer;
}

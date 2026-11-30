// What the coach sends (022 contracts/coach-request.md, FR-004, FR-011, FR-012). Pure. Built like Ask's context
// (src/core/chat/context.ts): its own append-only conversation per meeting, in which each turn adds only the settled
// lines that are new or whose rendering changed, so earlier turns replay byte for byte and the model always has the
// whole call. Nothing is built before the local consent check says yes.
import type { ChatRequest } from '../chat/provider';
import type { Checklist } from './checklist';
import type { ConsentState } from './consent';
import { lineRef, type CoachLine } from './lines';
import {
  ANSWER_INSTRUCTION,
  CHECKLIST_HEADER,
  COACH_MAX_OUTPUT_TOKENS,
  COACH_PROMPT,
  FIRST_LINES_HEADER,
  FIRST_NOTES_HEADER,
  LATER_LINES_HEADER,
  NEVER_SAY_HEADER,
  NO_NEW_LINES_HEADER,
  REJUDGE_INSTRUCTION,
  REPLACED_NOTES_HEADER,
  SUPERSEDED_NOTES,
} from './prompt';

/** The meeting's notes as the coach sees them: a version that changes on every replace, and the text. */
export interface CoachBrief {
  version: number;
  text: string;
}

export interface CoachTurn {
  /** Header and lines, exactly as sent and later replayed. */
  contextBlock: string;
  /** Line id → rendered line, for the lines this turn holds. */
  sentLines: Record<string, string>;
  question: string;
  /** Which notes this turn carried, and how they were announced. Holds no notes text (008 FR-017). */
  brief: { version: number; kind: 'first' | 'replaced' } | null;
  /** null: the request failed, so the turn is not replayed and its lines count as not sent. */
  answer: string | null;
}

export interface BuiltCoachRequest {
  request: ChatRequest;
  /** To be recorded with the answer once it arrives. */
  turn: Omit<CoachTurn, 'answer'> & { answer: null };
}

const answered = (turn: CoachTurn): turn is CoachTurn & { answer: string } => turn.answer !== null;

/** Reference → line id for every line an answered turn sent: the only references an answer may cite. */
export function sentRefs(earlier: readonly CoachTurn[]): Map<string, string> {
  const refs = new Map<string, string>();
  for (const turn of earlier.filter(answered)) for (const id of Object.keys(turn.sentLines)) refs.set(lineRef(id), id);
  return refs;
}

function checklistBlock(checklist: Checklist): string {
  const party = { host: 'the host', other: 'the other party' } as const;
  const lines = [
    CHECKLIST_HEADER,
    ...checklist.items
      // The consent item is decided on the machine (FR-005); the model is never asked about it.
      .filter((item) => item.id !== checklist.consent?.item)
      .map((item) => `- ${item.id} (${party[item.who]} must say it): ${item.description}`),
  ];
  const described = checklist.neverSay.flatMap((e) => (e.kind === 'described' ? [`- ${e.id}: ${e.description}`] : []));
  if (described.length > 0) lines.push('', NEVER_SAY_HEADER, ...described);
  return lines.join('\n');
}

function notesBlock(kind: 'first' | 'replaced', text: string): string {
  return `${kind === 'first' ? FIRST_NOTES_HEADER : REPLACED_NOTES_HEADER}\n${text}`;
}

export function buildCoachRequest(input: {
  model: string;
  /** The user's name as the lines show it. */
  hostName: string;
  checklist: Checklist;
  /** The settled lines now (coachLines). */
  lines: readonly CoachLine[];
  /** This meeting's earlier coach turns; only answered ones are replayed. */
  earlier: readonly CoachTurn[];
  consent: ConsentState;
  /** Items whose tick was withdrawn and must be judged again (ticks.ts). */
  rejudge: readonly string[];
  brief?: CoachBrief | undefined;
}): BuiltCoachRequest | null {
  if (input.consent.status !== 'yes') return null;
  const replayed = input.earlier.filter(answered);
  const known: Record<string, string> = {};
  for (const turn of replayed) Object.assign(known, turn.sentLines);

  const sentLines: Record<string, string> = {};
  for (const line of input.lines) if (known[line.id] !== line.rendered) sentLines[line.id] = line.rendered;
  const fresh = Object.values(sentLines);
  if (fresh.length === 0 && input.rejudge.length === 0) return null;

  const first = replayed.length === 0;
  const header = first
    ? FIRST_LINES_HEADER(input.hostName)
    : fresh.length === 0
      ? NO_NEW_LINES_HEADER
      : LATER_LINES_HEADER;
  const linesBlock = [header, ...fresh].join('\n');
  const contextBlock = first ? `${checklistBlock(input.checklist)}\n\n${linesBlock}` : linesBlock;
  const question =
    input.rejudge.length > 0 ? `${REJUDGE_INSTRUCTION(input.rejudge)} ${ANSWER_INSTRUCTION}` : ANSWER_INSTRUCTION;

  const lastVersion = replayed.reduce<number | null>((v, turn) => turn.brief?.version ?? v, null);
  const brief: CoachTurn['brief'] =
    input.brief && input.brief.version !== lastVersion
      ? { version: input.brief.version, kind: lastVersion === null ? 'first' : 'replaced' }
      : null;

  const user = (notes: string | undefined, context: string, q: string): ChatRequest['turns'][number] =>
    notes === undefined ? { role: 'user', context, question: q } : { role: 'user', notes, context, question: q };
  const notesOf = (carried: CoachTurn['brief']): string | undefined => {
    if (!carried) return undefined;
    return input.brief?.version === carried.version ? notesBlock(carried.kind, input.brief.text) : SUPERSEDED_NOTES;
  };

  const turns: ChatRequest['turns'] = [];
  for (const turn of replayed) {
    turns.push(user(notesOf(turn.brief), turn.contextBlock, turn.question));
    turns.push({ role: 'assistant', text: turn.answer });
  }
  turns.push(user(notesOf(brief), contextBlock, question));

  return {
    request: { model: input.model, system: COACH_PROMPT, turns, maxOutputTokens: COACH_MAX_OUTPUT_TOKENS },
    turn: { contextBlock, sentLines, question, brief, answer: null },
  };
}

// Hand-built lines for the 022 coach tests. Every name and sentence here is invented.
import { parseChecklist, type Checklist } from '@/core/coach/checklist';
import type { CoachLine } from '@/core/coach/lines';
import { compileMatchers, matchLines, type LineMatches } from '@/core/coach/match';
import type { Meeting, TranscriptSegment } from '@/core/transcript/model';

export const HOST = 'Dana Whitlock';
export const LEAD = 'Orla Fennimore';
export const MEETING: Pick<Meeting, 'userName' | 'speakerRenames'> = { userName: HOST, speakerRenames: {} };

type Who = 'host' | 'lead' | 'others' | 'pending';

/** A stored line as 002 leaves it: Meet's self label for the host, a caption name for the lead, "Others" otherwise. */
export function seg(seq: number, who: Who, text: string, startMs: number, endMs = startMs + 2000): TranscriptSegment {
  const named = who === 'host' || who === 'lead';
  return {
    id: `m1:mixed:${seq}`,
    meetingId: 'm1',
    stream: 'mixed',
    seq,
    startMs,
    endMs,
    text,
    language: 'en',
    speakerLabel: who === 'host' ? HOST : who === 'lead' ? LEAD : 'Others',
    labelSource: named ? 'caption' : 'fallback',
    captionName: who === 'host' ? 'You' : who === 'lead' ? LEAD : null,
    captionSelf: who === 'host',
    labelOverride: null,
    textOverride: null,
    words: [],
    timing: 'estimated',
    sessionId: 's1',
    createdAt: 0,
    schemaVersion: 2,
    ...(who === 'pending' ? { labelPending: true } : {}),
  };
}

export const RAW_CHECKLIST = {
  version: 1,
  name: 'Kite club sales call',
  items: [
    {
      id: 'notice',
      label: 'Transcript notice',
      who: 'host',
      description: 'The host says the call is transcribed and read by AI and asks if that is okay.',
      group: 'Opening',
      mustHit: true,
    },
    { id: 'plan-yes', label: 'Yes to the plan', who: 'other', description: 'The other party agrees to the plan.' },
    { id: 'price', label: 'Price as written', who: 'host', description: 'The host states the price as written.' },
  ],
  consent: { item: 'notice', host: ['transcrib', '\\bai\\b', '\\bok(ay)?\\b|all right|alright'] },
  neverSay: [
    {
      id: 'refund-window',
      label: 'Refund window',
      pattern: '\\b(?!30\\b)\\d+[- ]days?\\b[^.?!]*\\brefund|\\brefund[^.?!]*\\b(?!30\\b)\\d+[- ]days?\\b',
      correct: '30 days from the first payment',
    },
    { id: 'trial', label: 'The word "trial"', pattern: '\\btrial\\b' },
    { id: 'member-name', label: "A member's name", description: 'The host names another member.' },
  ],
  approvedLines: ["If you're not happy within 30 days of your first payment, we refund it in full."],
} as const;

/** The version-2 variant: due points, a closing minute and descriptions that say what does not count. */
export const RAW_CHECKLIST_V2 = {
  version: 2,
  name: 'Kite club sales call',
  closingMinute: 12,
  items: [
    {
      id: 'notice',
      label: 'Transcript notice',
      who: 'host',
      description: 'The host says the call is transcribed and read by AI and asks if that is okay.',
      group: 'Opening',
    },
    {
      id: 'price',
      label: 'Price said',
      who: 'host',
      description: 'The host states the monthly price as a figure.',
      group: 'Price',
      mustHit: true,
      dueBy: 10,
    },
    {
      id: 'next-step',
      label: 'Dated next step',
      who: 'other',
      description: "The other party agrees to a next step on a named day. Agreeing to 'talk soon' does not count.",
      group: 'Next step',
      mustHit: true,
      dueBy: 'end',
    },
    {
      id: 'kite-size',
      label: 'Kite size',
      who: 'other',
      description: 'The other party says which size of kite they fly.',
    },
  ],
  consent: { item: 'notice', host: ['transcrib', '\\bai\\b', '\\bok(ay)?\\b|all right|alright'] },
  neverSay: [],
  approvedLines: [],
} as const;

/** The parsed test checklist, or a variant of it. */
export function parsed(raw: unknown = structuredClone(RAW_CHECKLIST)): Checklist {
  const result = parseChecklist(raw);
  if (!result.ok) throw new Error(result.errors.join('; '));
  return result.checklist;
}

/** What the matcher worker gives for these lines: the checklist's patterns run over the user's lines, as in the harness. */
export function matchesOf(checklist: Checklist, lines: readonly CoachLine[]): LineMatches {
  const matchers = compileMatchers({
    neverSay: checklist.neverSay.flatMap((e) => (e.kind === 'pattern' ? [{ id: e.id, pattern: e.pattern }] : [])),
    consent: checklist.consent?.host ?? [],
  });
  return matchLines(
    matchers,
    lines.filter((l) => l.role === 'host').map(({ id, text }) => ({ id, text })),
  );
}

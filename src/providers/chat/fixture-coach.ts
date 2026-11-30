// The coach's scripted answers for the e2e build (023 T019, research R13). Read from the request the way the model would
// read it: the checklist's item ids and who must say each, the host's name, the lines of the latest turn and the items the
// earlier answers already ticked. Never imported by a production build: only the fixture provider, which only the e2e build
// loads.
import type { ChatRequest } from '../../core/chat/provider';

export const COACH_SCENARIOS = ['ticks', 'slip', 'doubt', 'unreadable', 'fail', 'refused', 'slow-first-byte'] as const;
export type CoachScenario = (typeof COACH_SCENARIOS)[number];

export const isCoachScenario = (v: unknown): v is CoachScenario => COACH_SCENARIOS.includes(v as CoachScenario);

type Role = 'host' | 'other' | 'unknown';
interface ReadLine {
  ref: string;
  role: Role;
}

const ITEM = /^- ([A-Za-z0-9-]+) \(the (host|other party) must say it\)/;
const NEVER = /^- ([A-Za-z0-9-]+): /;
const LINE = /^(L\d+(?:\.w\d+)?) \[[^\]]+\] ([^:]+): /;

function contexts(request: ChatRequest): { first: string; last: string; answers: string[] } {
  const users = request.turns.flatMap((t) => (t.role === 'user' ? [t.context] : []));
  const answers = request.turns.flatMap((t) => (t.role === 'assistant' ? [t.text] : []));
  return { first: users[0] ?? '', last: users.at(-1) ?? '', answers };
}

function linesOf(context: string, hostName: string): ReadLine[] {
  return context.split('\n').flatMap((row) => {
    const m = LINE.exec(row);
    if (!m) return [];
    const name = m[2]!;
    const role: Role = name === hostName ? 'host' : name === 'Others' ? 'unknown' : 'other';
    return [{ ref: m[1]!, role }];
  });
}

/** An answer for the scenario, as the model would write it. */
export function coachAnswer(request: ChatRequest, scenario: 'ticks' | 'slip' | 'doubt'): string {
  const { first, last, answers } = contexts(request);
  const hostName = /The host is (.+?)\. Lines so far:/.exec(first)?.[1] ?? '';
  const lines = linesOf(last, hostName);
  const empty = {
    done: [] as { item: string; line: string }[],
    slips: [] as { entry: string; line: string }[],
    risks: [],
    suggestion: null,
  };

  if (scenario === 'doubt') {
    // One doubt, on the first line of a named other party, raised once and then not again: a doubt the earlier answers hold.
    const line = lines.find((l) => l.role === 'other');
    const raised = answers.some((text) => text.includes('"risks":[{'));
    return JSON.stringify(
      line && !raised ? { ...empty, risks: [{ text: 'They may think the price is high.', line: line.ref }] } : empty,
    );
  }

  if (scenario === 'slip') {
    const entry = first
      .split('\n')
      .slice(first.split('\n').findIndex((row) => row.startsWith('Never say')) + 1)
      .map((row) => NEVER.exec(row)?.[1])
      .find((id) => id !== undefined);
    const line = lines.find((l) => l.role === 'host');
    return JSON.stringify(entry && line ? { ...empty, slips: [{ entry, line: line.ref }] } : empty);
  }

  const ticked = new Set<string>();
  for (const text of answers) {
    try {
      for (const d of (JSON.parse(text) as { done?: { item?: string }[] }).done ?? []) if (d.item) ticked.add(d.item);
    } catch {
      // An answer that was not readable ticked nothing.
    }
  }
  const items = first.split('\n').flatMap((row) => {
    const m = ITEM.exec(row);
    return m ? [{ id: m[1]!, who: m[2] === 'host' ? 'host' : 'other' }] : [];
  });
  const done: { item: string; line: string }[] = [];
  for (const line of lines) {
    if (line.role === 'unknown') continue;
    const item = items.find((i) => i.who === line.role && !ticked.has(i.id));
    if (!item) continue;
    ticked.add(item.id);
    done.push({ item: item.id, line: line.ref });
  }
  return JSON.stringify({ ...empty, done });
}

// A fake chat provider for `pnpm eval:coach --dry-run` and the harness's own tests (022 research R11): no key, no
// network. It answers from a call's labels: an item is reported done once its labelled line is among the lines it was
// just given (or it is asked to re-judge it). A label file may script wrong answers, to prove the tick rules refuse
// them. It is not a model of a model: it says nothing about how often a real one is right.
import { ChatError, type ChatEvent, type ChatProvider, type ChatRequest } from '../../src/core/chat/provider';
import type { Checklist } from '../../src/core/coach/checklist';
import type { CallLabels } from './coach-replay';

export interface FakeCoachOptions {
  checklist: Checklist;
  labels: CallLabels;
  /** The reference the replay gives transcript line `n`. */
  refOf: (n: number) => string;
  /** 1-based numbers of the requests that fail as overloaded. */
  failOn: readonly number[];
}

const LINE_START = /^(L\d+(?:\.w\d+)?) \[/gm;

export function createFakeCoachProvider(options: FakeCoachOptions): ChatProvider {
  const { checklist, labels, refOf } = options;
  let count = 0;

  function answer(request: ChatRequest): string {
    const last = request.turns[request.turns.length - 1];
    if (last?.role !== 'user') return '{}';
    const fresh = new Set([...last.context.matchAll(LINE_START)].map((m) => m[1]!));
    const seen = new Set<string>();
    for (const turn of request.turns)
      if (turn.role === 'user') for (const m of turn.context.matchAll(LINE_START)) seen.add(m[1]!);
    const asked = new Set((/Re-judge: ([^.]*)\./.exec(last.question)?.[1] ?? '').split(', ').filter(Boolean));

    const done: { item: string; line: string }[] = [];
    // Scripted mistakes go first, so a rule that let one through would tick on the wrong line.
    for (const mistake of labels.replay.fakeMistakes ?? [])
      if (fresh.has(refOf(mistake.line))) done.push({ item: mistake.item, line: refOf(mistake.line) });
    for (const [item, label] of Object.entries(labels.items)) {
      if (label.line === null || item === checklist.consent?.item) continue;
      const ref = refOf(label.line);
      if (fresh.has(ref) || (asked.has(item) && seen.has(ref))) done.push({ item, line: ref });
    }
    const slips = labels.slips
      .filter(
        (s) => checklist.neverSay.some((e) => e.id === s.entry && e.kind === 'described') && fresh.has(refOf(s.line)),
      )
      .map((s) => ({ entry: s.entry, line: refOf(s.line) }));
    return JSON.stringify({ done, slips, risks: [], suggestion: null });
  }

  async function* stream(request: ChatRequest, signal: AbortSignal): AsyncGenerator<ChatEvent> {
    count += 1;
    await Promise.resolve();
    if (signal.aborted) return;
    if (options.failOn.includes(count)) throw new ChatError('overloaded');
    yield { type: 'model', model: request.model };
    yield { type: 'text', text: answer(request) };
    yield { type: 'done', finish: 'complete', usage: null };
  }

  return { id: 'anthropic', stream, checkKey: () => Promise.resolve({ ok: true }) };
}

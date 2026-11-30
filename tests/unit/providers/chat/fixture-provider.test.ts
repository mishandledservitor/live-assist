// 003 T020: the scripted chat provider (tests and the e2e build) runs the shared contract suite.
import { describe, expect, it } from 'vitest';
import type { ChatRequest } from '@/core/chat/provider';
import { COACH_PROMPT } from '@/core/coach/prompt';
import {
  FIXTURE_ANSWER,
  FIXTURE_FALLBACK_MODEL,
  FIXTURE_USAGE,
  createFixtureChatProvider,
} from '@/providers/chat/fixture-provider';
import { chatProviderContract } from '../../../contract/chat-provider.contract';

chatProviderContract('fixture provider', {
  key: 'no-key-fixture-provider',
  model: 'claude-sonnet-5-5',
  load: (scenario) => ({
    provider: createFixtureChatProvider({ id: 'anthropic', scenario }),
    requests: [],
    expected: {
      answer: scenario === 'complete' ? FIXTURE_ANSWER : undefined,
      model: scenario === 'fallback' ? FIXTURE_FALLBACK_MODEL : 'claude-sonnet-5-5',
      usage: FIXTURE_USAGE,
    },
  }),
  cases: {
    C1: [{ name: 'complete' }],
    C2: [{ name: 'cut-off' }],
    C3: [{ name: 'declined' }],
    C4: [{ name: 'fallback' }],
    C5: [{ name: 'invalid-key' }],
    C6: [{ name: 'forbidden' }],
    C7: [
      { name: 'rate-limited', kind: 'rate-limited' },
      { name: 'billing', kind: 'billing' },
    ],
    C8: [
      { name: 'overloaded', kind: 'overloaded' },
      { name: 'unavailable', kind: 'unavailable' },
    ],
    C9: [{ name: 'too-large' }],
    C10: [{ name: 'network' }],
    C11: [{ name: 'complete' }],
    C12: [{ name: 'mid-stream-error', kind: 'overloaded' }],
  },
  checkKey: {
    ok: 'complete',
    'invalid-key': 'check-key-invalid',
    forbidden: 'check-key-forbidden',
    network: 'check-key-network',
  },
});

describe('fixture provider specifics', () => {
  const request = {
    model: 'gpt-6.1-sol',
    system: 's',
    turns: [{ role: 'user' as const, context: 'c', question: 'q' }],
    maxOutputTokens: 4000,
  };

  it('has the id it was given', () => {
    expect(createFixtureChatProvider({ id: 'openai', scenario: 'complete' }).id).toBe('openai');
  });

  it('answers with the requested model and the standup answer, citing [00:12]', async () => {
    const events = [];
    for await (const e of createFixtureChatProvider({ id: 'openai', scenario: 'complete' }).stream(
      request,
      new AbortController().signal,
    ))
      events.push(e);
    expect(events[0]).toEqual({ type: 'model', model: 'gpt-6.1-sol' });
    expect(FIXTURE_ANSWER).toContain('[00:12]');
  });

  it('reads an unknown scenario as complete', async () => {
    const events = [];
    for await (const e of createFixtureChatProvider({ id: 'anthropic', scenario: 'nonsense' }).stream(
      request,
      new AbortController().signal,
    ))
      events.push(e);
    expect(events.at(-1)).toMatchObject({ type: 'done', finish: 'complete' });
  });

  it('a slow scenario stops promptly when aborted between deltas', async () => {
    const controller = new AbortController();
    const provider = createFixtureChatProvider({ id: 'anthropic', scenario: 'complete', delayMs: 10_000 });
    const started = Date.now();
    const events = [];
    setTimeout(() => controller.abort(), 20);
    for await (const e of provider.stream(request, controller.signal)) events.push(e);
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(events.some((e) => e.type === 'done')).toBe(false);
  });

  it('the silent scenario names the model and then sends nothing until it is aborted (003 T103)', async () => {
    const controller = new AbortController();
    const events: unknown[] = [];
    let ended = false;
    const reading = (async () => {
      for await (const e of createFixtureChatProvider({ id: 'openai', scenario: 'silent' }).stream(
        request,
        controller.signal,
      ))
        events.push(e);
      ended = true;
    })();
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(events).toEqual([{ type: 'model', model: 'gpt-6.1-sol' }]);
    expect(ended).toBe(false);
    controller.abort();
    await reading;
    expect(events).toHaveLength(1);
  });

  it('an already aborted signal yields nothing', async () => {
    const controller = new AbortController();
    controller.abort();
    const events = [];
    for await (const e of createFixtureChatProvider({ id: 'anthropic', scenario: 'complete' }).stream(
      request,
      controller.signal,
    ))
      events.push(e);
    expect(events).toEqual([]);
  });
});

describe('request recording (008 T020, for e2e assertions)', () => {
  it('hands each request it receives to onRequest before answering', async () => {
    const seen: unknown[] = [];
    const provider = createFixtureChatProvider({ id: 'openai', scenario: 'complete', onRequest: (r) => seen.push(r) });
    const request = {
      model: 'gpt-6-luna',
      system: 'S',
      turns: [{ role: 'user' as const, notes: 'N', context: 'C', question: 'Q' }],
      maxOutputTokens: 10,
    };
    for await (const _ of provider.stream(request, new AbortController().signal)) {
      // drain
    }
    expect(seen).toEqual([request]);
  });
});

// 023 T019 (research R13): the coach's scripted answers for the e2e build. A coach request is recognised by its system text;
// Ask's scenarios are untouched.
describe('coach scenarios (023 T019)', () => {
  const host = 'Dana Whitlock';
  const buildRequest = (opts: { later?: { answer: string; lines: string[] } } = {}) => {
    const first = [
      'Checklist:',
      '- price (the host must say it): The host states the monthly price as a figure.',
      '- next-step (the other party must say it): The other party agrees to a dated next step.',
      '- kite-size (the other party must say it): The other party says which size of kite they fly.',
      '',
      'Never say (the host):',
      '- member-name: The host names another member.',
      '',
      `The host is ${host}. Lines so far:`,
      `L1 [00:00] ${host}: Hello, thanks for joining.`,
      'L2 [00:06] Orla Fennimore: Hi, I fly a nine metre kite.',
      'L3 [00:10] Others: Sorry, go on.',
      `L4 [00:14] ${host}: The price is twelve dollars a month.`,
    ].join('\n');
    const turns: ChatRequest['turns'] = [
      { role: 'user', context: first, question: 'Answer with the JSON object only.' },
    ];
    if (opts.later) {
      turns.push({ role: 'assistant', text: opts.later.answer });
      turns.push({
        role: 'user',
        context: [
          'New and changed lines (a changed line replaces the earlier one with the same reference):',
          ...opts.later.lines,
        ].join('\n'),
        question: 'Answer with the JSON object only.',
      });
    }
    return { model: 'gpt-6.1-sol', system: COACH_PROMPT, turns, maxOutputTokens: 600 };
  };
  const run = async (
    scenario: string,
    request: ChatRequest,
    opts: Partial<Parameters<typeof createFixtureChatProvider>[0]> = {},
  ) => {
    const events: { type: string; text?: string }[] = [];
    for await (const e of createFixtureChatProvider({
      id: 'openai',
      scenario: 'complete',
      coachScenario: scenario,
      ...opts,
    }).stream(request, new AbortController().signal))
      events.push(e);
    return events;
  };
  const answerOf = (events: { type: string; text?: string }[]) =>
    events
      .filter((e) => e.type === 'text')
      .map((e) => e.text)
      .join('');

  it('ticks: ticks the first open item each named line can show, by the party the item names, and nothing from "Others"', async () => {
    const events = await run('ticks', buildRequest());
    expect(events.at(-1)).toMatchObject({ type: 'done', finish: 'complete' });
    expect(JSON.parse(answerOf(events))).toEqual({
      done: [
        { item: 'price', line: 'L1' },
        { item: 'next-step', line: 'L2' },
      ],
      slips: [],
      risks: [],
      suggestion: null,
    });
  });

  it('ticks: an item already ticked in an earlier answer is not ticked again', async () => {
    const earlier = JSON.stringify({ done: [{ item: 'price', line: 'L1' }], slips: [], risks: [] });
    const request = buildRequest({
      later: {
        answer: earlier,
        lines: [`L5 [00:20] ${host}: And the price again.`, 'L6 [00:25] Orla Fennimore: Next Friday suits me.'],
      },
    });
    const answer = JSON.parse(answerOf(await run('ticks', request))) as { done: { item: string; line: string }[] };
    expect(answer.done).toEqual([{ item: 'next-step', line: 'L6' }]);
  });

  it('slip: reports the described never-say entry on the first line of the host', async () => {
    expect(JSON.parse(answerOf(await run('slip', buildRequest())))).toEqual({
      done: [],
      slips: [{ entry: 'member-name', line: 'L1' }],
      risks: [],
      suggestion: null,
    });
  });

  it('unreadable: an answer that holds no object', async () => {
    expect(answerOf(await run('unreadable', buildRequest()))).not.toContain('{');
  });

  it('fail and refused: the provider fails before any output, as a passing and a refused request', async () => {
    await expect(run('fail', buildRequest())).rejects.toMatchObject({ kind: 'unavailable' });
    await expect(run('refused', buildRequest())).rejects.toMatchObject({ kind: 'invalid-key' });
  });

  it('slow-first-byte: sends nothing until the first-byte time has passed, and stops at once when aborted', async () => {
    const controller = new AbortController();
    const events: unknown[] = [];
    const started = Date.now();
    const reading = (async () => {
      for await (const e of createFixtureChatProvider({
        id: 'openai',
        scenario: 'complete',
        coachScenario: 'slow-first-byte',
      }).stream(buildRequest(), controller.signal))
        events.push(e);
    })();
    await new Promise((r) => setTimeout(r, 40));
    expect(events).toEqual([]);
    controller.abort();
    await reading;
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(events).toEqual([]);
  });

  it('slow-first-byte: answers like ticks once the (short, for a test) first-byte time has passed', async () => {
    const events = await run('slow-first-byte', buildRequest(), { coachFirstByteMs: 20 });
    expect(JSON.parse(answerOf(events))).toMatchObject({
      done: expect.arrayContaining([{ item: 'price', line: 'L1' }]) as unknown,
    });
  });

  it('Ask is untouched: a request with another system text gets Ask’s scenario whatever the coach scenario is', async () => {
    const events = await run('fail', { ...buildRequest(), system: 'GROUNDING' });
    expect(answerOf(events)).toBe(FIXTURE_ANSWER);
  });

  it('with no coach scenario named, a coach request is ticked', async () => {
    const events: { type: string; text?: string }[] = [];
    for await (const e of createFixtureChatProvider({ id: 'openai', scenario: 'complete' }).stream(
      buildRequest(),
      new AbortController().signal,
    ))
      events.push(e);
    expect(JSON.parse(answerOf(events))).toMatchObject({ done: expect.any(Array) as unknown });
  });
});

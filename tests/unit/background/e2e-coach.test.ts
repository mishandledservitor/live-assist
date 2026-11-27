// 023 T019 (research R13): the e2e build's coach answers and timings. Read from storage by the service worker in the e2e
// build only; production sends the constants and holds none of this code.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COACH_PROMPT } from '@/core/coach/prompt';
import { BEAT_MS, LAST_CHECK_LIMIT_MS, MATCH_LIMIT_MS, SETTLE_MS } from '@/core/coach/record';
import type { ChatRequest } from '@/core/chat/provider';
import {
  e2eChatSource,
  e2eCoachLastCheckMs,
  e2eCoachSettleMs,
  e2eCoachTiming,
} from '@/entrypoints/background/e2e-chat-source';
import { SettingsStore } from '@/storage/settings-store';
import { FakeStorageArea } from '../../support/fake-chrome-storage';

describe('the e2e build’s coach timings', () => {
  it('are the constants when the test stored none', async () => {
    const area = new FakeStorageArea();
    expect(await e2eCoachTiming(area)).toEqual({ beatMs: BEAT_MS, settleMs: SETTLE_MS, matchLimitMs: MATCH_LIMIT_MS });
    expect(await e2eCoachLastCheckMs(area, LAST_CHECK_LIMIT_MS)).toBe(LAST_CHECK_LIMIT_MS);
    expect(await e2eCoachSettleMs(area, SETTLE_MS)).toBe(SETTLE_MS);
  });

  it('are the test’s stored values: e2eCoachBeatMs, e2eCoachSettleMs, e2eCoachMatchLimitMs and e2eCoachLastCheckMs', async () => {
    const area = new FakeStorageArea();
    area.data.set('e2eCoachBeatMs', 500);
    area.data.set('e2eCoachSettleMs', 1_000);
    area.data.set('e2eCoachMatchLimitMs', 50);
    area.data.set('e2eCoachLastCheckMs', 2_000);
    expect(await e2eCoachTiming(area)).toEqual({ beatMs: 500, settleMs: 1_000, matchLimitMs: 50 });
    expect(await e2eCoachLastCheckMs(area, LAST_CHECK_LIMIT_MS)).toBe(2_000);
    expect(await e2eCoachSettleMs(area, SETTLE_MS)).toBe(1_000);
  });

  it('ignore a value that is not a positive number', async () => {
    const area = new FakeStorageArea();
    for (const bad of ['500', 0, -5, Number.NaN, null]) {
      area.data.set('e2eCoachBeatMs', bad);
      area.data.set('e2eCoachLastCheckMs', bad);
      expect((await e2eCoachTiming(area)).beatMs).toBe(BEAT_MS);
      expect(await e2eCoachLastCheckMs(area, LAST_CHECK_LIMIT_MS)).toBe(LAST_CHECK_LIMIT_MS);
    }
  });
});

describe('the e2e chat source and the coach', () => {
  const coachRequest: ChatRequest = {
    model: 'gpt-6.1-sol',
    system: COACH_PROMPT,
    turns: [
      {
        role: 'user',
        context: [
          'Checklist:',
          '- price (the host must say it): The price.',
          '',
          'The host is Dana. Lines so far:',
          'L1 [00:00] Dana: The price is ten.',
        ].join('\n'),
        question: 'Answer with the JSON object only.',
      },
    ],
    maxOutputTokens: 600,
  };
  const drain = async (
    provider: { stream: (r: ChatRequest, s: AbortSignal) => AsyncIterable<unknown> },
    request: ChatRequest,
  ) => {
    const events: unknown[] = [];
    for await (const e of provider.stream(request, new AbortController().signal)) events.push(e);
    return events;
  };

  function source(area: FakeStorageArea) {
    area.data.set('openaiCredential', 'sk_test_fixture_openai_9f2e');
    const store = new SettingsStore(area);
    return e2eChatSource(store, area as never);
  }

  it('answers a coach request by e2eCoachScenario, ticks when none is named, and leaves Ask’s scenario alone', async () => {
    const area = new FakeStorageArea();
    area.data.set('e2eScenario', 'network');
    const chat = source(area);
    const provider = (await chat.providerFor('openai'))!;
    const events = await drain(provider, coachRequest);
    expect(JSON.stringify(events)).toContain('price');
    area.data.set('e2eCoachScenario', 'refused');
    const refused = (await chat.providerFor('openai'))!;
    await expect(drain(refused, coachRequest)).rejects.toMatchObject({ kind: 'invalid-key' });
    // Ask still fails with its own scenario.
    await expect(drain(refused, { ...coachRequest, system: 'GROUNDING' })).rejects.toMatchObject({ kind: 'network' });
  });

  it('the doubt scenario raises one doubt on the first line of the other party, and ticks nothing', async () => {
    const area = new FakeStorageArea();
    area.data.set('e2eCoachScenario', 'doubt');
    const provider = (await source(area).providerFor('openai'))!;
    const withOther: ChatRequest = {
      ...coachRequest,
      turns: [
        {
          role: 'user',
          context: [
            'Checklist:',
            '- price (the host must say it): The price.',
            '',
            'The host is Dana. Lines so far:',
            'L1 [00:00] Dana: The price is ten.',
            'L2 [00:05] Pat: That is more than I expected.',
          ].join('\n'),
          question: 'Answer with the JSON object only.',
        },
      ],
    };
    const text = (await drain(provider, withOther))
      .flatMap((e) => (typeof e === 'object' && e !== null && 'text' in e ? [String(e.text)] : []))
      .join('');
    expect(JSON.parse(text)).toMatchObject({
      done: [],
      slips: [],
      risks: [{ text: 'They may think the price is high.', line: 'L2' }],
    });
  });

  it('records a coach request under its own keys, so Ask’s last-request key is never overwritten', async () => {
    const area = new FakeStorageArea();
    const chat = source(area);
    const provider = (await chat.providerFor('openai'))!;
    await drain(provider, {
      ...coachRequest,
      system: 'GROUNDING',
      turns: [{ role: 'user', context: 'ask context', question: 'q' }],
    });
    await drain(provider, coachRequest);
    await drain(provider, coachRequest);
    await new Promise((r) => setTimeout(r, 0));
    expect(JSON.stringify(area.data.get('e2eLastChatRequest'))).toContain('ask context');
    expect(JSON.stringify(area.data.get('e2eLastCoachRequest'))).toContain('The price is ten.');
    expect(area.data.get('e2eCoachRequestCount')).toBe(2);
  });
});

describe('the production bundle holds none of the e2e code', () => {
  const root = join(import.meta.dirname, '../../../src');
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
    });
  // The chat fixture and the coach's scripted answers, and the e2e chat source (not the transcription fixture).
  const E2E_MODULE =
    /(background\/e2e-chat-source|chat\/fixture-provider|chat\/fixture-coach|\.\/fixture-coach|\.\/e2e-chat-source)/;
  const OWN = [
    'providers/chat/fixture-provider.ts',
    'providers/chat/fixture-coach.ts',
    'entrypoints/background/e2e-chat-source.ts',
  ];

  it('only e2e-only files import the chat fixture, its coach scenarios or the e2e chat source statically', () => {
    for (const path of files(root)) {
      const name = relative(root, path);
      const source = readFileSync(path, 'utf8');
      const statics = source.match(/^import[^;]*from\s+['"][^'"]+['"]/gm) ?? [];
      const importsE2e = statics.some((line) => E2E_MODULE.test(line) && !/transcription/.test(line));
      if (importsE2e) expect(OWN, `${name} imports e2e code statically`).toContain(name);
    }
  });

  it('the service worker loads the e2e chat source only by a dynamic import under an e2e check', () => {
    for (const path of files(join(root, 'entrypoints'))) {
      const name = relative(root, path);
      const source = readFileSync(path, 'utf8');
      for (const match of source.matchAll(/import\(\s*['"][^'"]*e2e-chat-source['"]\s*\)/g)) {
        const before = source.slice(Math.max(0, match.index - 700), match.index);
        expect(before, `${name}: a dynamic import of e2e code outside an e2e branch`).toMatch(
          /import\.meta\.env\.MODE === 'e2e'/,
        );
      }
    }
  });

  it('nothing outside e2e-chat-source.ts and the e2e branches of index.ts names an e2eCoach key or reader', () => {
    for (const path of files(root)) {
      const name = relative(root, path);
      if (name === 'entrypoints/background/e2e-chat-source.ts') continue;
      const source = readFileSync(path, 'utf8');
      for (const match of source.matchAll(/\be2eCoach[A-Za-z]*\b/g)) {
        expect(name, `${name} names ${match[0]}`).toBe('entrypoints/background/index.ts');
        const before = source.slice(Math.max(0, match.index - 400), match.index);
        expect(before, `${name}: ${match[0]} outside an e2e branch`).toMatch(/import\.meta\.env\.MODE === 'e2e'/);
      }
    }
  });
});

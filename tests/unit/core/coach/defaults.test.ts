import { describe, expect, it } from 'vitest';
import { DEFAULT_CHAT_PROVIDER, defaultModel, isModelOf } from '@/core/chat/models';
import { COACH_DEFAULT_MODEL, COACH_DEFAULT_PROVIDER, coachDefaultModel } from '@/core/coach/defaults';

describe('the coach default model', () => {
  it('is GPT-6.1 Sol on OpenAI, and a listed model', () => {
    expect(COACH_DEFAULT_PROVIDER).toBe('openai');
    expect(coachDefaultModel('openai')).toBe('gpt-6.1-sol');
    expect(isModelOf('openai', COACH_DEFAULT_MODEL)).toBe(true);
  });

  it('is the chat default for the other provider', () => {
    expect(coachDefaultModel('anthropic')).toBe(defaultModel('anthropic'));
  });

  it('leaves the Ask default as it was', () => {
    expect(DEFAULT_CHAT_PROVIDER).toBe('openai');
    expect(defaultModel('openai')).toBe('gpt-6-luna');
  });
});

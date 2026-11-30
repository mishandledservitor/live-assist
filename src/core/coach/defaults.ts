import { defaultModel, type ChatProviderId } from '../chat/models';

// The coach's own default (owner's ruling, 26 Nov 2026): accuracy over cost; Ask keeps its default.
export const COACH_DEFAULT_PROVIDER: ChatProviderId = 'openai';
export const COACH_DEFAULT_MODEL = 'gpt-6.1-sol';

/** The coach's default model for a provider: GPT-6.1 Sol on OpenAI, the chat default for any other. */
export function coachDefaultModel(provider: ChatProviderId): string {
  return provider === COACH_DEFAULT_PROVIDER ? COACH_DEFAULT_MODEL : defaultModel(provider);
}

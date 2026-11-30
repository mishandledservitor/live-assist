// e2e builds only (003 T033): chat answers come from the scripted fixture provider, never the network. A provider
// counts as configured when the test seeded a key for it; the scenario is the test's `e2eScenario` storage value and
// `e2eChatDelayMs` paces the deltas so a test can press Stop mid-answer. Imported dynamically under MODE === 'e2e',
// so production bundles do not contain it.
import type { ChatCredentialSource, ChatProvider, ChatProviderId } from '../../core/chat/provider';
import { COACH_PROMPT } from '../../core/coach/prompt';
import { BEAT_MS, MATCH_LIMIT_MS, SETTLE_MS } from '../../core/coach/record';
import type { CoachBegin } from '../../core/messaging/protocol';
import { createFixtureChatProvider } from '../../providers/chat/fixture-provider';
import type { StorageAreaLike } from '../../storage/preferences-store';
import type { SettingsStore } from '../../storage/settings-store';

/** The key check in e2e builds: the fixture provider's `checkKey` for the stored scenario (default: the key works). */
export async function e2eChatKeyChecker(
  area: chrome.storage.StorageArea,
): Promise<(provider: ChatProviderId) => ChatProvider> {
  const { e2eKeyScenario } = await area.get('e2eKeyScenario');
  const scenario = typeof e2eKeyScenario === 'string' ? e2eKeyScenario : 'complete';
  return (provider) => createFixtureChatProvider({ id: provider, scenario });
}

/**
 * 003 FR-018a: the first-text limit in e2e builds is the test's `e2eChatFirstTextMs`, so a test of a question that
 * gets no answer does not wait 45 s; without that value it is the real limit.
 */
export async function e2eFirstTextLimitMs(area: chrome.storage.StorageArea, fallback: number): Promise<number> {
  const { e2eChatFirstTextMs } = await area.get('e2eChatFirstTextMs');
  return typeof e2eChatFirstTextMs === 'number' ? e2eChatFirstTextMs : fallback;
}

/** What the timing readers need of a storage area. */
type AreaReader = Pick<StorageAreaLike, 'get'>;

/** A stored value that is a positive finite number, else the fallback. */
async function positive(area: AreaReader, key: string, fallback: number): Promise<number> {
  const value = (await area.get(key))[key];
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * 023 research R13: the coach's beat, settle time and per-entry limit in the e2e build are the test's stored values
 * (`e2eCoachBeatMs`, `e2eCoachSettleMs`, `e2eCoachMatchLimitMs`). They travel to the offscreen document in
 * `offscreen/begin`, which cannot read storage; production sends the constants and never loads this file.
 */
export async function e2eCoachTiming(area: AreaReader): Promise<CoachBegin['timing']> {
  return {
    beatMs: await positive(area, 'e2eCoachBeatMs', BEAT_MS),
    settleMs: await positive(area, 'e2eCoachSettleMs', SETTLE_MS),
    matchLimitMs: await positive(area, 'e2eCoachMatchLimitMs', MATCH_LIMIT_MS),
  };
}

/** The settle time the service worker itself uses in the e2e build. */
export const e2eCoachSettleMs = (area: AreaReader, fallback: number): Promise<number> =>
  positive(area, 'e2eCoachSettleMs', fallback);

/** The last check's time limit in the e2e build (`e2eCoachLastCheckMs`), so a test of SC-014 need not wait 20 s. */
export const e2eCoachLastCheckMs = (area: AreaReader, fallback: number): Promise<number> =>
  positive(area, 'e2eCoachLastCheckMs', fallback);

export function e2eChatSource(store: SettingsStore, area: chrome.storage.StorageArea): ChatCredentialSource {
  const configured = async (provider: ChatProviderId) => (await store.readChatKey(provider)) !== null;
  return {
    id: 'local-key',
    async status(provider) {
      const key = await store.readChatKey(provider);
      return key ? { configured: true, hint: key.slice(-4) } : { configured: false };
    },
    async providerFor(provider) {
      if (!(await configured(provider))) return null;
      const { e2eScenario, e2eChatDelayMs, e2eCoachScenario } = await area.get([
        'e2eScenario',
        'e2eChatDelayMs',
        'e2eCoachScenario',
      ]);
      return createFixtureChatProvider({
        id: provider,
        scenario: typeof e2eScenario === 'string' ? e2eScenario : 'complete',
        delayMs: typeof e2eChatDelayMs === 'number' ? e2eChatDelayMs : 0,
        // 023: a coach request is answered by its own scenario, `ticks` when the test names none.
        ...(typeof e2eCoachScenario === 'string' ? { coachScenario: e2eCoachScenario } : {}),
        // 008: what each request carried, for e2e assertions (notes block per user turn, then the transcript block).
        // 023: a coach request is recorded under its own keys, so Ask's is never overwritten.
        onRequest: (request) => {
          const turns = request.turns
            .filter((t) => t.role === 'user')
            .map((t) => ({ notes: t.notes ?? null, context: t.context }));
          if (request.system !== COACH_PROMPT) return void area.set({ e2eLastChatRequest: turns });
          void area.get('e2eCoachRequestCount').then(({ e2eCoachRequestCount }) =>
            area.set({
              e2eLastCoachRequest: turns,
              e2eCoachRequestCount: (typeof e2eCoachRequestCount === 'number' ? e2eCoachRequestCount : 0) + 1,
            }),
          );
        },
      });
    },
  };
}

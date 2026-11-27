// The words Coach adds to the main view, kept in one place so the strip and the status line say the same thing
// (023 contracts/coach-ui.md: P1 to P6b and the status line's table). Every string is the contract's, word for word.
import type { CoachView } from '../../core/coach/view';

/** `{provider}` in the contract: `OpenAI` or `Anthropic`. */
export function providerName(provider: string): string {
  return provider === 'anthropic' ? 'Anthropic' : 'OpenAI';
}

/** S9 and S10 (contracts/coach-ui.md): what Coach is missing, in the words of the Settings group; null when nothing is. */
export function coachNeedsLine(missing: 'checklist' | 'key' | null, provider: string): string | null {
  if (missing === 'checklist') return 'Add a checklist to use Coach.';
  if (missing === 'key') return `Add an ${providerName(provider)} key to use Coach.`;
  return null;
}

export interface PauseLine {
  text: string;
  /** The line has a `Try again` button. */
  tryAgain: boolean;
}

/** P1 to P6b: why Coach is paused, or null when it is not. The button shows where the contract gives it. */
export function pauseLine(view: Pick<CoachView, 'provider' | 'paused'>): PauseLine | null {
  const { paused } = view;
  if (paused === null) return null;
  const p = providerName(view.provider);
  switch (paused.reason) {
    case 'unreachable':
      return paused.retry
        ? { text: `Coach paused: couldn't reach ${p}.`, tryAgain: true }
        : { text: `Coach paused: couldn't reach ${p}. Trying again.`, tryAgain: false };
    case 'rate-limited':
      // Ten in a row, in any mix, wait for the user (P1b); until then the provider is limiting requests (P2).
      return paused.retry
        ? { text: `Coach paused: couldn't reach ${p}.`, tryAgain: true }
        : { text: `Coach paused: ${p} is limiting requests. Trying again.`, tryAgain: false };
    case 'key':
      return { text: `Coach paused: ${p} refused the key. Check it in Settings.`, tryAgain: true };
    case 'billing':
      return { text: `Coach paused: check billing for your ${p} account.`, tryAgain: true };
    case 'model':
      return { text: `Coach paused: ${p} can't use this model right now.`, tryAgain: true };
    case 'unreadable':
      return paused.retry
        ? { text: "Coach paused: the answers couldn't be read.", tryAgain: true }
        : { text: "Coach paused: the last answers couldn't be read. Trying again.", tryAgain: false };
  }
}

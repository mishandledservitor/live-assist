// 023 T021, T023 (decision 131; owner 2026-11-27, "(a) Two switches"): with Coach's setting off, the panel and Settings
// are exactly as before the feature, character for character. The baselines in `baselines/` were taken from the code
// before any Coach screen existed (the T036 commits' parent); the one thing Coach's setting adds when it is off is its
// own group in Settings (one heading and one tick box), which is cut out here before the comparison and is tested on its
// own in coach-settings.test.tsx. The panel is rendered with a CoachApi present, as production has it.
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/entrypoints/sidepanel/App';
import { fakeChatApi } from './fake-chat-api';
import { fakeCoachApi } from './fake-coach-api';
import { fakeMeetingApi } from './fake-meeting-api';
import { fakeNotesApi } from './fake-notes-api';
import { fakeSettingsApi } from './fake-settings-api';
import { fakeTranscriptsApi } from './fake-transcripts-api';

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

/** React's generated ids are numbered by mount order: name them by first appearance, so a later group cannot move them. */
function normalised(html: string): string {
  const seen = new Map<string, string>();
  return html.replace(/(?:[:«»]r[0-9a-z]+[:«»]|_r_[0-9a-z]+_)/g, (id) => {
    if (!seen.has(id)) seen.set(id, `[id${seen.size}]`);
    return seen.get(id)!;
  });
}

async function panel(askEnabled: boolean, withCoach: boolean) {
  const s = fakeSettingsApi({ userName: 'Alex', firstRunComplete: true, consentReminder: false, askEnabled }, 'a1b2');
  const meetings = fakeMeetingApi(null);
  const { container } = render(
    <App
      api={s.api}
      meetings={meetings.api}
      chat={fakeChatApi({}).api}
      notes={fakeNotesApi({}).api}
      transcripts={fakeTranscriptsApi([]).api}
      {...(withCoach ? { coach: fakeCoachApi().api } : {})}
    />,
  );
  await screen.findByRole('button', { name: 'Settings' });
  await waitFor(() => expect(meetings.api.latestStored).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 0));
  const main = container.querySelector('.main-view')!.outerHTML;
  const settingsScreen = container.querySelector('.settings-screen')!.cloneNode(true) as HTMLElement;
  // The Coach group's own tick box is the one addition (FR-001); nothing else of Coach is on Settings with it off.
  for (const g of settingsScreen.querySelectorAll('section.settings-group'))
    if (g.querySelector('h3')?.textContent === 'Coach') g.remove();
  return { main: normalised(main), settings: normalised(settingsScreen.outerHTML) };
}

describe('Coach off: the panel and Settings are as before the feature', () => {
  for (const [name, ask] of [
    ['Ask on', true],
    ['Ask off', false],
  ] as const) {
    it(`Settings, ${name}, with a CoachApi present`, async () => {
      const { settings } = await panel(ask, true);
      await expect(settings).toMatchFileSnapshot(`./baselines/settings-${ask ? 'ask-on' : 'ask-off'}.html`);
    });

    it(`the main view, ${name}, with a CoachApi present and without one`, async () => {
      const withApi = (await panel(ask, true)).main;
      cleanup();
      const without = (await panel(ask, false)).main;
      expect(withApi).toBe(without);
      await expect(withApi).toMatchFileSnapshot(`./baselines/main-${ask ? 'ask-on' : 'ask-off'}.html`);
    });
  }
});

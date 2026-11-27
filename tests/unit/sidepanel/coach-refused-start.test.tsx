// 023 (contracts/coach-ui.md S9, S10; owner's ruling 2026-11-27): when the service worker refuses Start with
// `coach-unavailable` it does not say what is missing, so the panel reads the checklist and the key status again, then
// says S9 or S10 if it now knows and the general Start-failure text if it still cannot tell.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/entrypoints/sidepanel/App';
import { startErrorMessage } from '@/entrypoints/sidepanel/start-messages';
import { fakeCoachApi } from './fake-coach-api';
import { fakeMeetingApi } from './fake-meeting-api';
import { fakeSettingsApi } from './fake-settings-api';

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

const CHECKLIST = { name: 'Discovery call', items: 12, importedAt: 1_780_000_000_000 };

async function refusedStart(stored: { key: boolean; checklist: boolean }) {
  // The panel was opened with a key and a checklist, so it offers the box; by Start, what is stored has changed.
  const s = fakeSettingsApi(
    { userName: 'Alex', firstRunComplete: true, consentReminder: false, coach: { enabled: true } },
    'a1b2',
    { anthropic: 'wxyz', openai: 'abcd' },
  );
  const coach = fakeCoachApi({ checklist: CHECKLIST });
  const meetings = fakeMeetingApi(null);
  meetings.setTabUrl('https://meet.google.com/abc-defg-hij');
  meetings.failNextStart({ ok: false, error: 'coach-unavailable' });
  render(<App api={s.api} meetings={meetings.api} coach={coach.api} />);
  const box = await screen.findByRole('checkbox', { name: 'Coach this call' });
  await waitFor(() => expect(box).toHaveProperty('disabled', false));
  if (!stored.key) await s.api.removeChatKey('openai');
  if (!stored.checklist) await coach.api.removeChecklist();
  fireEvent.click(box);
  fireEvent.click(screen.getByRole('button', { name: 'Start' }));
  const dialog = await screen.findByRole('alertdialog');
  fireEvent.click(within(dialog).getByRole('checkbox', { name: 'I asked, and they agreed' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Start' }));
  return (await screen.findByRole('alert')).textContent;
}

describe('a Start refused with coach-unavailable', () => {
  it('says S10 when the key status read again shows the key gone', async () => {
    expect(await refusedStart({ key: false, checklist: true })).toBe('Add an OpenAI key to use Coach.');
  });

  it('says S9 when the checklist read again shows it gone', async () => {
    expect(await refusedStart({ key: true, checklist: false })).toBe('Add a checklist to use Coach.');
  });

  it('says the general Start-failure text when the panel still cannot tell what is missing', async () => {
    expect(await refusedStart({ key: true, checklist: true })).toBe(startErrorMessage('offscreen-failed'));
  });
});

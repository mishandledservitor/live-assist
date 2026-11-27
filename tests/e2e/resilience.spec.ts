// US3 independent test (T077): the fixture provider is scripted (e2e builds only, see seedSettings) to drop
// the (one) session mid-utterance, to hit the session time limit, and to reject the key. Drops and limits reconnect by
// themselves and the transcript continues without duplicates; an auth error stops the meeting with a plain reason.
import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { expect, test } from './fixtures';
import {
  LINE_TIMEOUT,
  coachCall,
  coachStrip,
  line,
  openMeetingTab,
  openPanel,
  seedSettings,
  speakCoachCall,
  startWithCoach,
  statusDot,
  statusProblems,
} from './helpers';

/** Records every transcription status the panel shows from now on; the reconnecting state can be brief. */
async function recordTranscriptionStates(panel: Page): Promise<() => Promise<string[]>> {
  await panel.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __seen: string[] }).__seen = seen;
    const note = () => {
      const title = document.querySelector('.status-dot[title^="Transcription: "]')?.getAttribute('title');
      if (title && seen.at(-1) !== title) seen.push(title);
    };
    new MutationObserver(note).observe(document.body, { subtree: true, attributes: true, childList: true });
    note();
  });
  return () => panel.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
}

test('a dropped session reconnects by itself and the transcript continues', async ({ context, extensionId }) => {
  const meetingTab = await openMeetingTab(context, extensionId);
  const panel = await openPanel(context, extensionId, meetingTab);
  await seedSettings(panel, { scenario: 'drop' });
  const seen = await recordTranscriptionStates(panel);
  await panel.getByRole('button', { name: 'Start' }).click();

  await expect(line(panel, 'Hello everyone.')).toBeVisible({ timeout: LINE_TIMEOUT });
  // Reconnecting, then transcribing again (006: no reconnect counter, D2).
  await expect(statusDot(panel, 'Transcription')).toHaveAttribute('title', 'Transcription: Transcribing');
  const states = await seen();
  const reconnect = states.indexOf('Transcription: Reconnecting… — Connection to ElevenLabs lost');
  expect(reconnect).toBeGreaterThanOrEqual(0);
  expect(states.slice(reconnect)).toContain('Transcription: Transcribing');
  await expect(line(panel, 'Καλημέρα σε όλους.')).toBeVisible({ timeout: LINE_TIMEOUT });
  await expect(line(panel, 'Hello everyone.')).toHaveCount(1);
  await panel.getByRole('button', { name: 'Stop' }).click();
});

test('the session time limit starts a new session without losing or repeating a line', async ({
  context,
  extensionId,
}) => {
  const meetingTab = await openMeetingTab(context, extensionId);
  const panel = await openPanel(context, extensionId, meetingTab);
  await seedSettings(panel, { scenario: 'time-limit' });
  await panel.getByRole('button', { name: 'Start' }).click();

  // "Hello everyone." comes from the replacement session: the limit was crossed without the user doing anything. The
  // reconnect is immediate and has no reason to show (006 D5), so the panel may never paint it.
  await expect(line(panel, 'Last line before the limit.')).toBeVisible({ timeout: LINE_TIMEOUT });
  await expect(line(panel, 'Hello everyone.')).toBeVisible({ timeout: LINE_TIMEOUT });
  await expect(statusDot(panel, 'Transcription')).toHaveAttribute('title', 'Transcription: Transcribing');
  await expect(statusProblems(panel).filter({ hasText: 'Transcription' })).toHaveCount(0);
  await expect(line(panel, 'Last line before the limit.')).toHaveCount(1);
  await panel.getByRole('button', { name: 'Stop' }).click();
});

test('an auth error stops the meeting and says why, keeping the transcript', async ({ context, extensionId }) => {
  const meetingTab = await openMeetingTab(context, extensionId);
  const panel = await openPanel(context, extensionId, meetingTab);
  await seedSettings(panel, { scenario: 'auth-error' });
  await panel.getByRole('button', { name: 'Start' }).click();

  await expect(statusDot(panel, 'Transcription')).toHaveAttribute(
    'title',
    'Transcription: Stopped working — ElevenLabs rejected the API key — check or replace it in Settings, then press Start again.',
    { timeout: LINE_TIMEOUT },
  );
  await expect(statusProblems(panel).filter({ hasText: 'Stopped working' })).toContainText(
    'ElevenLabs rejected the API key',
  );
  await expect(statusDot(panel, 'Capture')).toHaveAttribute('title', /^Capture: Failed/);
  // The meeting is over: Start is offered again.
  await expect(panel.getByRole('button', { name: 'Start' })).toBeVisible({ timeout: LINE_TIMEOUT });
});

// 023 T029 (SC-006, SC-011, FR-046, FR-058): Coach's failures never cost a transcript line, and a pattern that is too slow is
// switched off for the meeting while lines keep arriving and Stop answers at once.
test('Coach: a chat provider that fails pauses the strip and every transcript line is still stored', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(90_000);
  const { panel, meet } = await coachCall(context, extensionId, { scenario: 'fail' });
  await startWithCoach(panel);
  void speakCoachCall(meet);
  await expect(coachStrip(panel)).toContainText("Coach paused: couldn't reach OpenAI. Trying again.", {
    timeout: 30_000,
  });
  await expect(line(panel, 'Emma speaks first.')).toBeVisible({ timeout: 30_000 });
  await expect(line(panel, 'This is me speaking.')).toBeVisible({ timeout: 30_000 });
  await panel.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Start', exact: true })).toBeVisible();

  // Both lines are in the stored transcript, whatever the coach did.
  const [download] = await Promise.all([
    panel.waitForEvent('download'),
    panel.getByRole('button', { name: 'Download transcript' }).click(),
  ]);
  const body = await readFile(await download.path(), 'utf8');
  expect(body).toContain('Emma speaks first.');
  expect(body).toContain('This is me speaking.');
});

test('Coach: a slow pattern forced past import is switched off for the meeting, lines keep arriving and Stop answers at once', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(90_000);
  const { panel, meet } = await coachCall(context, extensionId);
  // The import refuses such a file (coach.spec.ts); written straight into storage it reaches the matcher, whose own limit
  // is the last defence. The limit is 300 ms in this test (e2e builds only).
  await panel.evaluate(async () => {
    const { coachChecklist } = await chrome.storage.local.get<{
      coachChecklist: { checklist: { neverSay: unknown[] } };
    }>('coachChecklist');
    coachChecklist.checklist.neverSay = [
      { id: 'backtracks', label: 'Backtracks', correct: null, kind: 'pattern', pattern: '(((\\w|\\s)+)+)+$' },
    ];
    await chrome.storage.local.set({ coachChecklist, e2eCoachMatchLimitMs: 300 });
  });
  await startWithCoach(panel);
  void speakCoachCall(meet);
  await expect(coachStrip(panel)).toContainText('No longer checking: Backtracks.', { timeout: 45_000 });
  await expect(line(panel, 'Emma speaks first.')).toBeVisible({ timeout: 30_000 });
  await expect(line(panel, 'This is me speaking.')).toBeVisible({ timeout: 30_000 });
  const stopped = Date.now();
  await panel.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Start', exact: true })).toBeVisible({ timeout: 5000 });
  expect(Date.now() - stopped).toBeLessThan(5000);
});

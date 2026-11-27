// 023 T029 in the real extension (SC-001, SC-002, SC-005, SC-006, SC-009, SC-011, SC-012, SC-014, SC-015): Settings with an
// invented checklist, a call on a routed Meet page, the fixture provider's coach scenarios. Nothing reaches the network;
// nothing here comes from a real call. The beat is one second and a line settles after one second (e2e builds only).
import { readFile } from 'node:fs/promises';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, extensionIdOf, launchExtension, test } from './fixtures';
import {
  COACH_CHECKLIST,
  CONSENT_CHECKLIST,
  SLOW_CHECKLIST,
  coachCall,
  coachItem as item,
  coachRequestCount,
  coachStrip as strip,
  emulateMeetCaptionsButton,
  jsonFile,
  line,
  openMeetPage,
  openPanel,
  seedCoach,
  seedSettings,
  speakCoachCall as speak,
  speakInMeet,
  startWithCoach,
  storeCount,
} from './helpers';

const ASK = 'Ask questions about the meeting';
const COACH_BOX = 'Follow a checklist during the call';
const TICK_TIMEOUT = 45_000;

test.describe('Coach in the real extension (023)', () => {
  test.setTimeout(120_000);

  test('Settings: a file with a backtracking pattern is refused within a second and stores nothing; a good file is kept', async ({
    context,
    extensionId,
  }) => {
    const panel = await openPanel(context, extensionId);
    await seedCoach(panel, { coach: false });
    await panel.getByRole('button', { name: 'Settings' }).click();
    const settings = panel.getByRole('region', { name: 'Settings' });
    await expect(settings.getByRole('checkbox', { name: COACH_BOX })).not.toBeChecked();
    await expect(settings.getByRole('button', { name: 'Import checklist' })).toHaveCount(0);

    await settings.getByRole('checkbox', { name: COACH_BOX }).check();
    await expect(settings.getByText('Add a checklist to use Coach.')).toBeVisible();
    // The chat provider's key is the one saved under Questions; Coach has no key or provider choice of its own.
    await expect(settings.getByRole('region', { name: 'OpenAI key' })).toContainText('••••0001');

    const asked = Date.now();
    await settings.locator('input[type="file"]').setInputFiles(jsonFile('slow.json', SLOW_CHECKLIST));
    const refusal = settings.getByRole('alert');
    await expect(refusal).toContainText("This file can't be used as a checklist:");
    await expect(refusal).toContainText('backtracks: the pattern is too slow on a long line. Make it simpler.');
    expect(Date.now() - asked).toBeLessThan(1000);
    await expect(settings.getByText('Add a checklist to use Coach.')).toBeVisible();
    expect(await panel.evaluate(async () => (await chrome.storage.local.get('coachChecklist')).coachChecklist)).toBe(
      undefined,
    );

    // A file with every kind of problem lists them all, and stores nothing either.
    await settings.locator('input[type="file"]').setInputFiles(jsonFile('bad.json', { version: 9 }));
    await expect(settings.getByRole('alert').locator('li').first()).toBeVisible();

    await settings.locator('input[type="file"]').setInputFiles(jsonFile('checklist.json', COACH_CHECKLIST));
    await expect(settings).toContainText('E2E checklist (invented) · 2 points · imported');
    await expect(settings.getByRole('alert')).toHaveCount(0);
    await expect(settings.getByText('Add a checklist to use Coach.')).toHaveCount(0);
  });

  test('tick, start (no question with the reminder off): ticks appear for both parties and the count moves', async ({
    context,
    extensionId,
  }) => {
    const { panel, meet } = await coachCall(context, extensionId);
    await expect(panel.locator('.main-view').getByRole('checkbox', { name: 'Coach this call' })).toBeEnabled();
    await startWithCoach(panel);
    await expect(strip(panel)).toContainText('0 of 360 checks');
    await expect(item(panel, 'They reply')).not.toContainText('done at');
    // Coach shows in the status line with its provider.
    await expect(
      panel.getByRole('region', { name: 'Status' }).locator('.status-dot[title^="Coach: "]'),
    ).toHaveAttribute('title', /^Coach: on, sending to OpenAI/);

    void speak(meet);
    await expect(item(panel, 'They reply')).toContainText('done at', { timeout: TICK_TIMEOUT });
    await expect(item(panel, 'Introduce the call')).toContainText('done at', { timeout: TICK_TIMEOUT });
    await expect(strip(panel)).not.toContainText('0 of 360 checks');
    expect(await coachRequestCount(panel)).toBeGreaterThan(0);
    // The ticks are on lines of the transcript, which keeps its own words.
    await expect(line(panel, 'Emma speaks first.')).toBeVisible();
    await panel.getByRole('button', { name: 'Stop', exact: true }).click();
  });

  test('a slip is warned about, with the right words, and can be dismissed', async ({ context, extensionId }) => {
    const { panel, meet } = await coachCall(context, extensionId, { scenario: 'slip' });
    await startWithCoach(panel);
    void speak(meet);
    const warning = strip(panel).getByRole('alert');
    await expect(warning).toContainText("Don't say: A promise. Correct: No result is promised.", {
      timeout: TICK_TIMEOUT,
    });
    await expect(strip(panel)).toContainText('1 slip');
    await warning.getByRole('button', { name: 'Dismiss' }).click();
    await expect(strip(panel).getByRole('alert')).toHaveCount(0);
    await expect(strip(panel)).toContainText('1 slip');
    await panel.getByRole('button', { name: 'Stop', exact: true }).click();
  });

  test('switching Coach off in the middle of the call sends nothing more and does not pause the call', async ({
    context,
    extensionId,
  }) => {
    const { panel, meet } = await coachCall(context, extensionId);
    await startWithCoach(panel);
    void speak(meet);
    await expect(item(panel, 'They reply')).toContainText('done at', { timeout: TICK_TIMEOUT });

    // The box follows the stored record, so the change shows a moment after the press: press, then wait for it.
    await strip(panel).getByRole('checkbox', { name: 'Coach', exact: true }).click();
    await expect(strip(panel).getByRole('checkbox', { name: 'Coach', exact: true })).not.toBeChecked();
    // Let any request already on its way end, then count.
    await expect(
      panel.getByRole('region', { name: 'Status' }).locator('.status-dot[title^="Coach: "]'),
    ).toHaveAttribute('title', /^Coach: off/);
    await panel.waitForTimeout(2500);
    const sent = await coachRequestCount(panel);

    // The user's line arrives after the switch was turned off: it is transcribed, and nothing is sent about it.
    await expect(line(panel, 'This is me speaking.')).toBeVisible({ timeout: TICK_TIMEOUT });
    await panel.waitForTimeout(4000);
    expect(await coachRequestCount(panel)).toBe(sent);
    await expect(item(panel, 'Introduce the call')).not.toContainText('done at');
    await expect(panel.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
  });

  test('Stop reaches the final state, the ticks stay, and the coach record can be downloaded', async ({
    context,
    extensionId,
  }) => {
    const { panel, meet } = await coachCall(context, extensionId);
    await startWithCoach(panel);
    void speak(meet);
    await expect(item(panel, 'They reply')).toContainText('done at', { timeout: TICK_TIMEOUT });
    await expect(item(panel, 'Introduce the call')).toContainText('done at', { timeout: TICK_TIMEOUT });

    await panel.getByRole('button', { name: 'Stop', exact: true }).click();
    const download = strip(panel).getByRole('button', { name: 'Download coach record' });
    await expect(download).toBeVisible({ timeout: 30_000 });
    // The final state has no tick box and no count; the points keep what was done.
    await expect(strip(panel).getByRole('checkbox')).toHaveCount(0);
    await expect(strip(panel)).not.toContainText('checks');
    await expect(item(panel, 'They reply')).toContainText('done at');

    const [file] = await Promise.all([panel.waitForEvent('download'), download.click()]);
    expect(file.suggestedFilename()).toMatch(/ — Coach\.txt$/);
    const body = await readFile(await file.path(), 'utf8');
    expect(body).toContain('Coach record');
    expect(body).toContain('Checklist: E2E checklist (invented)');
    expect(body).toMatch(/\[done \d\d:\d\d\]/);
    // The transcript download carries no coach text (SC-008).
    const [transcript] = await Promise.all([
      panel.waitForEvent('download'),
      panel.getByRole('button', { name: 'Download transcript' }).click(),
    ]);
    expect(await readFile(await transcript.path(), 'utf8')).not.toContain('Coach record');
  });

  test('Stop during a request that never answers makes one last check, closes the record as not checked, and deleting the meeting leaves no record', async ({
    context,
    extensionId,
  }) => {
    // The fixture provider holds its first byte for a minute; the last check's limit is three seconds in the e2e build.
    const { panel, meet } = await coachCall(context, extensionId, { scenario: 'slow-first-byte', lastCheckMs: 3000 });
    await startWithCoach(panel);
    void speak(meet);
    await expect.poll(() => coachRequestCount(panel), { timeout: TICK_TIMEOUT }).toBe(1);

    await panel.getByRole('button', { name: 'Stop', exact: true }).click();
    // The call stops at once; the strip says it is checking, then that nothing after the last lines was checked.
    await expect(panel.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
    await expect(strip(panel)).toContainText(/Nothing after \d\d:\d\d was checked: OpenAI did not answer in time\./, {
      timeout: 20_000,
    });
    const afterStop = await coachRequestCount(panel);
    expect(afterStop).toBeLessThanOrEqual(2); // the request in flight, aborted by Stop, and the one last check
    await expect(item(panel, 'They reply')).toContainText('not checked');
    await panel.waitForTimeout(3000);
    expect(await coachRequestCount(panel)).toBe(afterStop);

    // The record is stored with the meeting and goes with it.
    const records = () => storeCount(panel, 'coachRecords');
    expect(await records()).toBe(1);
    await panel.getByRole('button', { name: 'Delete transcript' }).click();
    await panel.getByRole('button', { name: 'Delete permanently' }).click();
    await expect(strip(panel)).toHaveCount(0);
    expect(await records()).toBe(0);
  });

  test('unticking Coach during a request that has not answered aborts it, sends nothing after, and does not pause', async ({
    context,
    extensionId,
  }) => {
    const { panel, meet } = await coachCall(context, extensionId, { scenario: 'slow-first-byte' });
    await startWithCoach(panel);
    void speak(meet);
    await expect.poll(() => coachRequestCount(panel), { timeout: TICK_TIMEOUT }).toBe(1);
    await strip(panel).getByRole('checkbox', { name: 'Coach', exact: true }).click();
    await expect(strip(panel).getByRole('checkbox', { name: 'Coach', exact: true })).not.toBeChecked();
    await expect(
      panel.getByRole('region', { name: 'Status' }).locator('.status-dot[title^="Coach: "]'),
    ).toHaveAttribute('title', /^Coach: off/);
    await panel.waitForTimeout(4000);
    expect(await coachRequestCount(panel)).toBe(1);
    await expect(strip(panel)).not.toContainText('paused');
    await expect(panel.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
    await panel.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
    // Switched off by the user: the last check is not made.
    await expect(strip(panel)).toContainText('Nothing after', { timeout: 20_000 });
    await expect(strip(panel)).toContainText('Coach was off');
    expect(await coachRequestCount(panel)).toBe(1);
  });

  for (const settingAfterStop of ['turned off', 'left on'] as const) {
    test(`Stop during a request that never answers, then the panel closed and Coach's setting ${settingAfterStop}: one last check at most, the record closed as not checked, no stored conversation (SC-014)`, async ({
      context,
      extensionId,
    }) => {
      const { panel, meet } = await coachCall(context, extensionId, { scenario: 'slow-first-byte', lastCheckMs: 3000 });
      await startWithCoach(panel);
      void speak(meet);
      await expect.poll(() => coachRequestCount(panel), { timeout: TICK_TIMEOUT }).toBe(1);

      await panel.getByRole('button', { name: 'Stop', exact: true }).click();
      await expect(panel.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
      // The panel is closed at once, and the setting changed from another page of the extension.
      const other = await context.newPage();
      await other.goto(`chrome-extension://${extensionId}/sidepanel.html`);
      await panel.close();
      if (settingAfterStop === 'turned off')
        await other.evaluate(async () => {
          const { settings } = await chrome.storage.local.get<{ settings: { coach: { enabled: boolean } } }>(
            'settings',
          );
          await chrome.storage.local.set({ settings: { ...settings, coach: { enabled: false } } });
        });
      // Longer than the last check's three seconds; then the panel is opened again on that meeting.
      await other.waitForTimeout(7000);
      const reopened = await openPanel(context, extensionId, undefined);
      await other.close();
      await reopened.getByRole('button', { name: 'Transcripts' }).click();
      await reopened
        .getByRole('button', { name: /E2E|Meeting|Transcript/i })
        .first()
        .waitFor({ state: 'visible' });
      const sent = await coachRequestCount(reopened);
      // The request in flight and Stop's one last check; nothing after.
      expect(sent).toBeLessThanOrEqual(2);
      await reopened.waitForTimeout(3000);
      expect(await coachRequestCount(reopened)).toBe(sent);
      expect(await storeCount(reopened, 'chatTurns')).toBe(0);
      expect(await storeCount(reopened, 'coachRecords')).toBe(1);
      const record = await reopened.evaluate(
        () =>
          new Promise<{ phase: string; unchecked: { why: string } | null }>((resolve, reject) => {
            const open = indexedDB.open('live-assist');
            open.onerror = () => reject(new Error(String(open.error)));
            open.onsuccess = () => {
              const all = open.result.transaction('coachRecords').objectStore('coachRecords').getAll();
              all.onsuccess = () => {
                open.result.close();
                resolve(all.result[0] as { phase: string; unchecked: { why: string } | null });
              };
            };
          }),
      );
      expect(record.phase).toBe('ended');
      expect(record.unchecked).not.toBeNull();
    });
  }

  test('Stop while held for a ruling sends no request, and the record says it was waiting for the answer (SC-015)', async ({
    context,
    extensionId,
  }) => {
    const { panel, meet } = await coachCall(context, extensionId, {
      checklist: CONSENT_CHECKLIST,
      transcription: 'coach-hold',
    });
    await startWithCoach(panel);
    // The host asks the transcript question, and the other party says no.
    void speakInMeet(meet, 'You', 7000)
      .then(() => speakInMeet(meet, 'Emma Jones', 10_000))
      .catch(() => undefined);
    await expect(strip(panel)).toContainText('They may have said no to the transcript. Did they agree?', {
      timeout: TICK_TIMEOUT,
    });
    await expect(strip(panel).getByRole('button', { name: 'They agreed' })).toBeVisible();
    await panel.waitForTimeout(3000);
    const sent = await coachRequestCount(panel);
    await panel.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
    await expect(strip(panel)).toContainText('Coach was waiting for your answer', { timeout: 20_000 });
    await panel.waitForTimeout(3000);
    expect(await coachRequestCount(panel)).toBe(sent);
  });

  test('a doubt raised during the call can be dealt with after Stop, and nothing else changes then', async ({
    context,
    extensionId,
  }) => {
    const { panel, meet } = await coachCall(context, extensionId, { scenario: 'doubt' });
    await startWithCoach(panel);
    void speak(meet);
    await expect(strip(panel).getByRole('button', { name: 'Doubts: 1' })).toBeVisible({ timeout: TICK_TIMEOUT });
    await panel.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(strip(panel).getByRole('button', { name: 'Download coach record' })).toBeVisible({ timeout: 30_000 });
    // After Stop the open doubts are listed by themselves.
    await expect(strip(panel)).toContainText('They may think the price is high.');
    await strip(panel).getByRole('button', { name: 'Dealt with' }).click();
    await expect(strip(panel).getByRole('button', { name: 'Doubts: 0' })).toBeVisible();
    await expect(strip(panel)).not.toContainText('They may think the price is high.');
    // The download shows it as dealt with.
    const [file] = await Promise.all([
      panel.waitForEvent('download'),
      strip(panel).getByRole('button', { name: 'Download coach record' }).click(),
    ]);
    expect(await readFile(await file.path(), 'utf8')).toContain('(dealt with)');
  });

  test('with Coach off the panel is as before: no box, no strip, no request, no coach record', async ({
    context,
    extensionId,
  }) => {
    await emulateMeetCaptionsButton(context);
    const meet = await openMeetPage(context, extensionId, 'in-call-captions-off');
    const panel = await openPanel(context, extensionId, meet.tabId);
    await seedCoach(panel, { coach: false, ask: true });
    const main = panel.locator('.main-view');
    await expect(main.getByRole('checkbox', { name: 'Coach this call' })).toHaveCount(0);
    await expect(main.getByRole('textbox', { name: 'Question' })).toBeVisible();
    await main.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(panel.getByRole('alertdialog')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
    await expect(strip(panel)).toHaveCount(0);
    void speak(meet.page);
    await expect(line(panel, 'Emma speaks first.')).toBeVisible({ timeout: 30_000 });
    await panel.waitForTimeout(3000);
    expect(await coachRequestCount(panel)).toBe(0);
    await panel.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
    await expect(strip(panel)).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Download coach record' })).toHaveCount(0);
    expect(await panel.evaluate(async () => Object.keys(await chrome.storage.local.get('coachChecklist')))).toEqual([]);
  });

  test('Coach on with Ask off sends; nothing is sent with the setting off or the box unticked', async ({
    context,
    extensionId,
  }) => {
    const { panel, meet } = await coachCall(context, extensionId);
    const main = panel.locator('.main-view');
    // Ask is off here: no question box, no model label, and the notes control is there for the ticked box only.
    await expect(main.getByRole('textbox', { name: 'Question' })).toHaveCount(0);
    // Box unticked: a meeting with Coach's setting on sends nothing.
    await main.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
    await expect(strip(panel)).toHaveCount(0);
    void speak(meet);
    await expect(line(panel, 'Emma speaks first.')).toBeVisible({ timeout: 30_000 });
    await panel.waitForTimeout(3000);
    expect(await coachRequestCount(panel)).toBe(0);
    await panel.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
    await panel.locator('.main-view').getByRole('button', { name: 'Close transcript' }).click();

    // Ticked, with Ask off: it sends.
    await startWithCoach(panel);
    await expect(main.getByRole('textbox', { name: 'Question' })).toHaveCount(0);
    await expect.poll(() => coachRequestCount(panel), { timeout: TICK_TIMEOUT }).toBeGreaterThan(0);
    await panel.getByRole('button', { name: 'Stop', exact: true }).click();
  });

  test('a new profile has Ask and Coach both off; an install with stored settings and no Ask choice keeps Ask on', async () => {
    const profile = mkdtempSync(join(tmpdir(), 'live-assist-e2e-'));
    try {
      const context = await launchExtension(profile);
      await context.route('https://api.elevenlabs.io/v1/single-use-token/realtime_scribe', (route) =>
        route.fulfill({ status: 200, json: { token: 'sutkn_e2e_fixture' } }),
      );
      const id = await extensionIdOf(context);
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${id}/sidepanel.html`);
      await panel.getByLabel('Your name').fill('Alex');
      await panel.getByLabel('ElevenLabs API key').fill('sk_test_fixture_e2e_key_e2e1');
      // No chat key: setup finishes with Ask off (017 FR-008), and Coach was never on.
      await panel.getByRole('button', { name: 'Check keys and save' }).click();
      await panel.getByRole('button', { name: 'Done' }).click();
      await expect(panel.getByRole('button', { name: 'Start', exact: true })).toBeEnabled();
      const main = panel.locator('.main-view');
      await expect(main.getByRole('textbox', { name: 'Question' })).toHaveCount(0);
      await expect(main.getByRole('checkbox', { name: 'Coach this call' })).toHaveCount(0);
      await expect(strip(panel)).toHaveCount(0);

      await panel.getByRole('button', { name: 'Settings' }).click();
      const settings = panel.getByRole('region', { name: 'Settings' });
      await expect(settings.getByRole('checkbox', { name: ASK })).not.toBeChecked();
      await expect(settings.getByRole('checkbox', { name: COACH_BOX })).not.toBeChecked();
      await expect(settings.getByRole('radiogroup', { name: 'Answers from' })).toHaveCount(0);
      expect(await panel.evaluate(async () => (await chrome.storage.local.get('settings')).settings)).toMatchObject({
        askEnabled: false,
        coach: { enabled: false },
      });
      // The setup the panel shows with both off is complete: either switch can be turned on from here.
      await settings.getByRole('checkbox', { name: COACH_BOX }).check();
      await expect(settings.getByRole('radiogroup', { name: 'Answers from' })).toBeVisible();
      await context.close();
    } finally {
      rmSync(profile, { recursive: true, force: true });
    }
  });

  test('an install that stored settings before this version, with no Ask choice, keeps Ask on and Coach off', async ({
    context,
    extensionId,
  }) => {
    const panel = await openPanel(context, extensionId);
    await seedSettings(panel);
    expect(await panel.evaluate(async () => (await chrome.storage.local.get('settings')).settings)).not.toHaveProperty(
      'askEnabled',
    );
    await panel.getByRole('button', { name: 'Settings' }).click();
    const settings = panel.getByRole('region', { name: 'Settings' });
    await expect(settings.getByRole('checkbox', { name: ASK })).toBeChecked();
    await expect(settings.getByRole('checkbox', { name: COACH_BOX })).not.toBeChecked();
  });
});

// Shared side-panel helpers for e2e specs (built in e2e mode: fake audio devices, fixture-replaying provider).
import { expect, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const LINE_TIMEOUT = 15_000;

/**
 * The real panel lives beside the meeting tab; here it is an ordinary tab, so it is told which tab is the meeting
 * (e2e builds only) — otherwise closing the panel tab would count as closing the captured tab (FR-023).
 */
export async function openPanel(context: BrowserContext, extensionId: string, meetingTabId?: number): Promise<Page> {
  const page = await context.newPage();
  const query = meetingTabId === undefined ? '' : `?e2eTabId=${meetingTabId}`;
  await page.goto(`chrome-extension://${extensionId}/sidepanel.html${query}`);
  return page;
}

/** The id of the newest tab other than the probe (the context also starts with a blank page). */
async function newestTabId(context: BrowserContext, extensionId: string): Promise<number> {
  const probe = await openPanel(context, extensionId);
  // Without the `tabs` permission tab URLs are hidden, so the tab is found by being the newest.
  const id = await probe.evaluate(async () => {
    const self = await chrome.tabs.getCurrent();
    const tabs = await chrome.tabs.query({});
    return tabs
      .filter((t) => t.id !== self?.id)
      .map((t) => t.id)
      .sort((a, b) => (b ?? 0) - (a ?? 0))[0];
  });
  await probe.close();
  if (id === undefined) throw new Error('meeting tab not found');
  return id;
}

/** Opens a stand-in meeting tab and returns its tab id. */
export async function openMeetingTab(context: BrowserContext, extensionId: string): Promise<number> {
  const meeting = await context.newPage();
  await meeting.goto('about:blank');
  return newestTabId(context, extensionId);
}

export const MEET_CALL_URL = 'https://meet.google.com/abc-defg-hij';

/**
 * Opens a Meet call tab whose page is a saved snapshot from tests/fixtures/meet/ (routed, never fetched), so the Meet
 * content script runs on it. Returns its tab id.
 */
export async function openMeetTab(context: BrowserContext, extensionId: string, snapshot: string): Promise<number> {
  return (await openMeetPage(context, extensionId, snapshot)).tabId;
}

export const meetSnapshotPath = (snapshot: string) =>
  fileURLToPath(new URL(`../fixtures/meet/${snapshot}.html`, import.meta.url));

/** As openMeetTab, also returning the page so a test can play Meet's part on it. */
export async function openMeetPage(
  context: BrowserContext,
  extensionId: string,
  snapshot: string,
): Promise<{ tabId: number; page: Page }> {
  const path = meetSnapshotPath(snapshot);
  await context.route('https://meet.google.com/**', (route) =>
    route.fulfill({ path, contentType: 'text/html; charset=utf-8' }),
  );
  const page = await context.newPage();
  await page.goto(MEET_CALL_URL);
  return { tabId: await newestTabId(context, extensionId), page };
}

/**
 * The saved snapshots have no Meet code, so this plays Meet's part on every page load: a click on the captions
 * button flips it (after 100 ms, like Meet) and shows or hides the captions band.
 */
export async function emulateMeetCaptionsButton(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    document.addEventListener(
      'click',
      (e) => {
        const button = (e.target as Element | null)?.closest?.('button');
        const icon = button?.querySelector('.google-symbols');
        const name = icon?.textContent?.trim();
        if (!button || !icon || (name !== 'closed_caption' && name !== 'closed_caption_off')) return;
        // The real page (real-dom-* fixtures, research R13) has no aria-pressed and keeps its icon: only the label flips.
        const pressable = button.hasAttribute('aria-pressed');
        const on = pressable
          ? button.getAttribute('aria-pressed') !== 'true'
          : !/^turn off captions/i.test(button.getAttribute('aria-label') ?? '');
        setTimeout(() => {
          if (pressable) {
            button.setAttribute('aria-pressed', String(on));
            icon.textContent = on ? 'closed_caption' : 'closed_caption_off';
          }
          button.setAttribute('aria-label', on ? 'Turn off captions (c)' : 'Turn on captions (c)');
          const band = document.querySelector<HTMLElement>('[jsname="dsyhDe"]');
          if (band) band.style.display = on ? '' : 'none';
        }, 100);
      },
      true,
    );
  });
}

/**
 * Meet captioning `name` for `ms`: a new caption turn whose text grows every 300 ms. Resolves when the turn ends.
 * The text is filler: live-assist never reads it.
 */
export async function speakInMeet(page: Page, name: string, ms: number): Promise<void> {
  await page.evaluate(
    async ({ name, ms }) => {
      const region = document.querySelector('[role="region"][aria-label="Captions"]');
      if (!region) throw new Error('no captions region');
      const item = document.createElement('div');
      item.className = 'nMcdL bj4p3b';
      item.innerHTML =
        '<div class="adE6rb"><img class="Z6byG r6DyN" data-iml="9" src="https://lh3.googleusercontent.com/a/x=s48" alt="" />' +
        '<div class="KcIKyf jxFHg"><span class="NWpY1d"></span></div></div><div class="ygicle VbkSUe"></div>';
      item.querySelector('span')!.textContent = name;
      const last = [...region.querySelectorAll(':scope > .nMcdL')].at(-1);
      if (last) last.after(item);
      else region.prepend(item);
      const text = item.querySelector('.ygicle')!;
      const end = Date.now() + ms;
      while (Date.now() < end) {
        text.append(' word');
        await new Promise((r) => setTimeout(r, 300));
      }
    },
    { name, ms },
  );
}

/**
 * Seeds complete settings. `scenario` scripts the first transcription session for the next meetings (e2e builds only,
 * `src/entrypoints/offscreen/e2e-provider.ts`): 'drop', 'time-limit' or 'auth-error'; omitted = happy path.
 */
export async function seedSettings(
  panel: Page,
  over: { consentReminder?: boolean; scenario?: string; showMeetCaptions?: boolean } = {},
): Promise<void> {
  await panel.evaluate(
    ({ consentReminder, scenario, showMeetCaptions }) =>
      chrome.storage.local.set({
        e2eScenario: scenario,
        settings: {
          schemaVersion: 1,
          userName: 'Alex',
          keyterms: ['Northwind'],
          consentReminder,
          firstRunComplete: true,
          headphonesNoticeDismissed: false,
          // 002 FR-028: Settings → Show Meet captions (off unless a test turns it on).
          showMeetCaptions,
          // 003: the chat step of setup is done (no chat key is needed to transcribe).
          chat: {
            provider: 'openai',
            models: { anthropic: 'claude-sonnet-5-5', openai: 'gpt-6-luna' },
            setupComplete: true,
          },
        },
        credentials: { elevenLabsApiKey: 'sk_test_fixture_e2e_tx_0001' },
      }),
    {
      consentReminder: over.consentReminder ?? false,
      scenario: over.scenario ?? '',
      showMeetCaptions: over.showMeetCaptions ?? false,
    },
  );
  await panel.reload();
}

/**
 * 014 (research R5): reloads the panel and shows the stored meeting on its main view again. The reload is an opening of
 * the panel, which clears the main view of a stopped meeting (design decision 91); once that clear is written, the
 * moment is set back to 0 and the panel's own change listener shows the most recent stored meeting, as in a panel that
 * stayed open across Stop. For specs that seed a meeting to use it on the main view.
 */
export async function reloadShowingStored(panel: Page): Promise<void> {
  await panel.evaluate(() => chrome.storage.local.remove('mainViewClearedAt'));
  await panel.reload();
  await showStoredOnMain(panel);
}

/**
 * 014: in a panel just opened over a stopped meeting, waits for the opening's clear and undoes it, so the stored meeting
 * shows on the main view again (see `reloadShowingStored`). The opening writes the current time, never 0.
 */
export async function showStoredOnMain(panel: Page): Promise<void> {
  // Polled from here: `waitForFunction` does not await an async predicate (its promise counts as true at once), so it
  // never waited, and on a slow machine the opening's clear landed after the undo below.
  await expect
    .poll(
      () =>
        panel.evaluate(async () => {
          const at = (await chrome.storage.local.get('mainViewClearedAt')).mainViewClearedAt;
          return typeof at === 'number' ? at : null;
        }),
      { intervals: [50], timeout: 15_000 },
    )
    .toBeGreaterThan(0);
  await panel.evaluate(() => chrome.storage.local.set({ mainViewClearedAt: 0 }));
  // Shown again once the main view offers to close it (any stopped meeting on the main view has the button).
  await panel
    .locator('.main-view')
    .getByRole('button', { name: 'Close transcript', exact: true })
    .waitFor({ state: 'attached' });
}

export const line = (panel: Page, text: string) =>
  panel.getByRole('region', { name: 'Transcript', exact: true }).getByRole('listitem').filter({ hasText: text });

/** 006: a status dot, found by its label; its `title` is "{label}: {state text}" (copy-review K21). */
export const statusDot = (panel: Page, label: string) =>
  panel.getByRole('region', { name: 'Status' }).locator(`.status-dot[title^="${label}: "]`);

/** 006: the expanded status problems (none while everything is fine). */
export const statusProblems = (panel: Page) => panel.getByRole('region', { name: 'Status' }).locator('.status-problem');

const standup = JSON.parse(
  readFileSync(fileURLToPath(new URL('../fixtures/chat/meetings/standup-en.json', import.meta.url)), 'utf8'),
) as { meeting: Record<string, unknown>; segments: Record<string, unknown>[] };

/**
 * 003: settings with `provider` selected and its key seeded (the e2e chat source only checks it exists), plus the
 * stored `standup-en` meeting. Answers come from the fixture chat provider, paced by `delayMs` per delta.
 */
export async function seedAskMeeting(
  panel: Page,
  delayMs: number,
  provider: 'anthropic' | 'openai' = 'anthropic',
): Promise<void> {
  await panel.evaluate(
    async ({ delayMs, fixture, provider }) => {
      await chrome.storage.local.set({
        e2eScenario: 'complete',
        e2eChatDelayMs: delayMs,
        settings: {
          schemaVersion: 1,
          userName: 'Alex',
          keyterms: [],
          consentReminder: false,
          firstRunComplete: true,
          headphonesNoticeDismissed: false,
          chat: {
            provider,
            models: { anthropic: 'claude-sonnet-5-5', openai: 'gpt-6-luna' },
            setupComplete: true,
          },
        },
        credentials: { elevenLabsApiKey: 'sk_test_fixture_e2e_tx_0001' },
        [`${provider}Credential`]: `test-${provider}-e2e-0001`,
      });
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        // Same version and upgrade as src/storage/db.ts.
        const req = indexedDB.open('live-assist', 5);
        req.onupgradeneeded = (event) => {
          if (event.oldVersion < 1) {
            const meetings = req.result.createObjectStore('meetings', { keyPath: 'id' });
            meetings.createIndex('startedAt', 'startedAt');
            const segments = req.result.createObjectStore('segments', { keyPath: 'id' });
            segments.createIndex('meetingId', 'meetingId');
            segments.createIndex('meetingStart', ['meetingId', 'startMs']);
          }
          if (event.oldVersion < 2) {
            const chatTurns = req.result.createObjectStore('chatTurns', { keyPath: 'id' });
            chatTurns.createIndex('meetingId', 'meetingId');
            chatTurns.createIndex('meetingSeq', ['meetingId', 'seq']);
          }
          // 008: meeting notes.
          if (event.oldVersion < 3) req.result.createObjectStore('meetingContexts', { keyPath: 'meetingId' });
          // 013: Meet's captions.
          if (event.oldVersion < 4) req.result.createObjectStore('captionTurns', { keyPath: ['meetingId', 'seq'] });
          // 023: a meeting's coach record.
          if (event.oldVersion < 5) req.result.createObjectStore('coachRecords', { keyPath: 'meetingId' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(new Error(String(req.error)));
      });
      const tx = db.transaction(['meetings', 'segments'], 'readwrite');
      tx.objectStore('meetings').put(fixture.meeting);
      for (const s of fixture.segments) tx.objectStore('segments').put(s);
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(new Error(String(tx.error)));
      });
      db.close();
    },
    { delayMs, fixture: standup, provider },
  );
  await reloadShowingStored(panel);
}

/**
 * 023 T029: an invented checklist (no real call): one point for each party, one never-say entry the fixture provider
 * checks by its description. Held here so a test imports it through the panel as a file, as a user would.
 */
export const COACH_CHECKLIST = {
  version: 1,
  name: 'E2E checklist (invented)',
  items: [
    {
      id: 'intro',
      label: 'Introduce the call',
      who: 'host',
      description: 'The host says what the call is for.',
      group: 'Opening',
    },
    {
      id: 'reply',
      label: 'They reply',
      who: 'other',
      description: 'The other party answers the host.',
      group: 'Opening',
    },
  ],
  neverSay: [
    {
      id: 'promise',
      label: 'A promise',
      description: 'The host promises a result.',
      correct: 'No result is promised.',
    },
  ],
};

/** The invented checklist with a consent sentence the host asks (`coach-hold` script): patterns that run locally. */
export const CONSENT_CHECKLIST = {
  ...COACH_CHECKLIST,
  name: 'With consent (invented)',
  consent: { item: 'intro', host: ['transcrib', '\\bok(?:ay)?\\b'] },
};

/** How many records a store of the panel's own IndexedDB holds. */
export const storeCount = (panel: Page, store: string): Promise<number> =>
  panel.evaluate(
    (name) =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('live-assist');
        open.onerror = () => reject(new Error(String(open.error)));
        open.onsuccess = () => {
          const count = open.result.transaction(name).objectStore(name).count();
          count.onsuccess = () => {
            open.result.close();
            resolve(count.result);
          };
        };
      }),
    store,
  );

/** Twelve points in five groups, for the layout check (SC-009): the two parties alternate. */
export const TWELVE_POINT_CHECKLIST = {
  version: 1,
  name: 'Twelve points (invented)',
  items: Array.from({ length: 12 }, (_, i) => ({
    id: `p${i + 1}`,
    label: `Point number ${i + 1} of the invented call`,
    who: i % 2 === 0 ? 'host' : 'other',
    description: `Point ${i + 1} is covered.`,
    group: ['Opening', 'Their situation', 'What we offer', 'The price', 'Next step'][
      [0, 0, 0, 1, 1, 1, 2, 2, 3, 3, 4, 4][i]!
    ],
  })),
  neverSay: COACH_CHECKLIST.neverSay,
};

/** The same file with a pattern that never finishes on a long line (FR-058). */
export const SLOW_CHECKLIST = {
  ...COACH_CHECKLIST,
  name: 'Slow pattern (invented)',
  neverSay: [{ id: 'backtracks', label: 'Backtracks', pattern: '(\\w+\\s?)+$' }],
};

export const jsonFile = (name: string, value: unknown) => ({
  name,
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(value)),
});

/**
 * 023: seeds an install that finished setup with Coach's settings, the chat key, and the e2e timings: a beat every second
 * and lines settled after a second. `scenario` is the fixture provider's coach scenario (`ticks` when omitted). The
 * transcription script is `names`, so a Meet page that captions Emma Jones and then "You" gives two named lines.
 */
export async function seedCoach(
  panel: Page,
  over: {
    coach?: boolean;
    ask?: boolean;
    scenario?: string;
    transcription?: string;
    lastCheckMs?: number;
    firstByteMs?: number;
  } = {},
): Promise<void> {
  await panel.evaluate(
    ({ coach, ask, scenario, transcription, lastCheckMs }) =>
      chrome.storage.local.set({
        e2eScenario: transcription,
        e2eCoachScenario: scenario,
        e2eCoachBeatMs: 1000,
        e2eCoachSettleMs: 1000,
        ...(lastCheckMs ? { e2eCoachLastCheckMs: lastCheckMs } : {}),
        settings: {
          schemaVersion: 1,
          userName: 'Alex',
          keyterms: [],
          consentReminder: false,
          firstRunComplete: true,
          headphonesNoticeDismissed: false,
          showMeetCaptions: false,
          askEnabled: ask,
          coach: { enabled: coach },
          chat: {
            provider: 'openai',
            models: { anthropic: 'claude-sonnet-5-5', openai: 'gpt-6-luna' },
            setupComplete: true,
          },
        },
        credentials: { elevenLabsApiKey: 'sk_test_fixture_e2e_tx_0001' },
        openaiCredential: 'test-openai-e2e-0001',
      }),
    {
      coach: over.coach ?? true,
      ask: over.ask ?? false,
      scenario: over.scenario ?? 'ticks',
      transcription: over.transcription ?? 'names',
      lastCheckMs: over.lastCheckMs ?? 0,
    },
  );
  await panel.reload();
}

/** How many coach requests the fixture provider has answered since the profile began. */
export const coachRequestCount = (panel: Page): Promise<number> =>
  panel.evaluate(async () => {
    const { e2eCoachRequestCount } = await chrome.storage.local.get('e2eCoachRequestCount');
    return typeof e2eCoachRequestCount === 'number' ? e2eCoachRequestCount : 0;
  });

/** Imports a checklist file through Settings → Coach, as a user does, and returns to the main view. */
export async function importChecklistInSettings(panel: Page, file: ReturnType<typeof jsonFile>): Promise<void> {
  await panel.getByRole('button', { name: 'Settings' }).click();
  const settings = panel.getByRole('region', { name: 'Settings' });
  const box = settings.getByRole('checkbox', { name: 'Follow a checklist during the call' });
  if (!(await box.isChecked())) await box.check();
  await settings.locator('input[type="file"]').setInputFiles(file);
}

export const coachStrip = (panel: Page) => panel.getByRole('region', { name: 'Coach', exact: true });
export const coachItem = (panel: Page, label: string) => coachStrip(panel).locator('li.coach-item', { hasText: label });

/** A Meet call with the panel beside it, set up with Coach on and the invented checklist imported through Settings. */
export async function coachCall(
  context: BrowserContext,
  extensionId: string,
  over: Parameters<typeof seedCoach>[1] & { checklist?: unknown; points?: string } = {},
): Promise<{ panel: Page; meet: Page }> {
  await emulateMeetCaptionsButton(context);
  const meet = await openMeetPage(context, extensionId, 'in-call-captions-off');
  const panel = await openPanel(context, extensionId, meet.tabId);
  const { checklist = COACH_CHECKLIST, points = '2 points', ...seed } = over;
  await seedCoach(panel, seed);
  await importChecklistInSettings(panel, jsonFile('checklist.json', checklist));
  const settings = panel.getByRole('region', { name: 'Settings' });
  await expect(settings).toContainText(`· ${points} · imported`);
  await settings.getByRole('button', { name: 'Back' }).click();
  return { panel, meet: meet.page };
}

/** Ticks `Coach this call`, presses Start and confirms at the consent step. */
export async function startWithCoach(panel: Page): Promise<void> {
  const main = panel.locator('.main-view');
  await main.getByRole('checkbox', { name: 'Coach this call' }).check();
  await main.getByRole('button', { name: 'Start', exact: true }).click();
  const step = panel.getByRole('alertdialog');
  await expect(step).toContainText('During the call the transcript and your notes are sent to OpenAI.');
  const start = step.getByRole('button', { name: 'Start', exact: true });
  await expect(start).toBeDisabled();
  await step.getByRole('checkbox', { name: 'I asked, and they agreed' }).check();
  await expect(start).toBeEnabled();
  await start.click();
  await expect(panel.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  await expect(coachStrip(panel)).toBeVisible();
}

/** Meet captions Emma Jones, then the user ("You" is shown as Alex): the two named lines of the `names` script. */
export const speakCoachCall = (meet: Page): Promise<void> =>
  speakInMeet(meet, 'Emma Jones', 7000)
    .then(() => speakInMeet(meet, 'You', 10_000))
    // The test may end, and the page close, before Meet's part is played out.
    .catch(() => undefined);

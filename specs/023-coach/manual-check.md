# Manual check record: 023 Coach, phase 2

Record here pass or fail, the date, the provider and model, the request count and the token totals, and nothing about the call or the people on it. Nothing from a real call goes in this file. T035's record comes first, then T030's steps and what is owed.

## T035: the active tab's address in a real panel (research R16)

Checked 2026-11-27 by an implementer session, with a scripted browser, not by hand. Production build (`pnpm build`, `.output/chrome-mv3`: permissions `sidePanel`, `tabCapture`, `offscreen`, `storage`, `activeTab`; no `tabs`; content script matched on `https://meet.google.com/*`) loaded in Chrome for Testing 148.0.7778.96 (the Playwright Chromium cached on this machine). Pages were routed fixtures at `https://meet.google.com/abc-defg-hij` and `https://example.com/`, so no call, no account and no network were involved. `chrome.tabs.query({ active: true, currentWindow: true })` was run in the extension's service worker, which has the same permissions as the panel (an `activeTab` grant belongs to the extension and the tab, not to the page that asks).

What was observed:

| Case | `url` | `title` |
|---|---|---|
| The Meet tab is active, the toolbar icon never clicked | not present | not present |
| Another tab is active, the toolbar icon never clicked | not present | not present |
| `chrome.tabs.query({})` over all three tabs, icon never clicked | not present on any | not present on any |
| `chrome.tabs.query({ url: 'https://meet.google.com/*' })`, icon never clicked | no tab matches (0) | |

So the content script's match pattern does not make the address readable, and without the icon click the panel cannot read any tab's address.

What could not be checked, and why: the cases that need the toolbar icon clicked (the panel opened by the icon on a Meet call; switching to another tab and back; a tab where the icon was never clicked while another had been). A scripted browser cannot click the toolbar icon. `chrome.sidePanel.open()` from the service worker is refused ("may only be called in response to a user gesture"), `chrome.action.openPopup()` is refused ("Extension does not have a popup on the active tab"), and neither would grant `activeTab` in any case: only a real click on the icon does. The e2e build cannot stand in: it adds the `tabs` permission (`wxt.config.ts`), which makes every address readable. What Chrome documents (the `activeTab` grant covers the tab where the icon was clicked, until it navigates or closes) was therefore not observed here; it needs the owner or someone at a real browser, with the steps above, before anyone relies on it.

Which of contracts/coach-ui.md M2's two behaviours T023 builds: both, because the one observed case (icon not clicked, address unreadable) is the fallback and the unobserved cases are the first. When the active tab's address can be read and is not a Meet call, the box is disabled and shows M2. When it cannot be read, the box stays enabled, M2 is not shown, and a Start refused with `coach-not-meet` shows M2 (the service worker's check against the tab it is about to capture is the rule, FR-009). No permission is added.

## T030: the steps of quickstart.md in a real browser

Not yet run: every step below needs a real Meet call with someone who has agreed, a real chat key and the toolbar icon, which a scripted browser cannot do, so they are the owner's. The automated coverage that stands in until then, written 2026-11-27 on the invented fixtures and the fixture provider (no key, no network): `tests/e2e/coach.spec.ts` (Settings and a refused file, Start with Coach ticked, ticks, a slip, switching off mid-call, Stop and the download, Stop during a request that never answers and the record's deletion, Coach off, Coach with Ask off, a new profile with both switches off), `tests/e2e/a11y.spec.ts` (Settings group, the idle panel with the box ticked, strip with a slip, in both colour schemes), `tests/e2e/panel-layout.spec.ts` (320 × 600, the strip within 40% of the height, the header on one row) and `tests/e2e/resilience.spec.ts` (a failing chat provider, a slow pattern). Not covered end to end: Stop while held for a ruling (SC-015), closing the panel and turning Coach's setting off before the last check ends (SC-014), and `Dealt with` after Stop; the unit tests cover them.

| Step | What to do | Expected | Date | Provider and model | Requests, tokens | Result |
|---|---|---|---|---|---|---|
| 1 | Settings, Coach: tick **Follow a checklist during the call**, save the chat provider's key under Questions, import a checklist file kept outside this repo. | The Coach group shows the file's name, its points and the date; Ask may be on or off. | | | | owed |
| 2 | On the Meet tab, attach a brief with the notes control if you use one, tick **Coach this call**, press Start (with the consent reminder on in Settings, acknowledge it; with it off, nothing is asked). | The strip appears above the transcript with `0 of 360 checks`; the status line shows Coach on, sending to the provider. | | | | owed |
| 3 | Talk through the checklist. Say one never-say line on purpose. Untick **Coach** in the strip and tick it again. | Points tick within about half a minute with their times; the transcript-notice point ticks only after you say the notice sentence, not at Start; a warning names the line; unticking sends nothing more, ticking again resumes. | | | | owed |
| 4 | Press Stop. Read the final state, press **Download coach record**, then delete the meeting. | The strip shows the points as done, not done or not checked; the file holds the checklist, `Coach started at hh:mm.` (and nothing about asking or agreeing), the ticks and the slips and no transcript text; after Delete the record is gone from the Transcripts screen. | | | | owed |
| 5 | The real browser with the panel closed: start a call with Coach, press Stop, close the panel at once. Wait a minute. Reopen the panel on that meeting. | The last check finished after Stop with the panel closed (the record shows ticks from the last lines, or a line saying nothing after that time was checked), and reopening the meeting sends nothing: the request count does not move. | | | | owed |
| 6 | Cut a last check short: start a call with Coach and let a few points tick, press Stop and quit Chrome at once (within a few seconds), then start Chrome and open the panel on that meeting. | The strip shows the record closed as interrupted: `Nothing after {mm:ss} was checked: the last check was interrupted.`, and the request count on the provider's usage page does not move after you reopen. | | | | owed |

Record each row with the date, the provider and model, the request count and the token totals from the provider's own usage page, and pass or fail. Write nothing about the call.

## Owed to the owner

1. **Steps 1 to 7 above.**
2. **T035's toolbar-icon cases**, left open on 2026-11-27: open the panel with the toolbar icon on a Meet call; switch to another tab and back; then to a tab where the icon was never clicked. In each case, in the panel's console (right-click the panel, Inspect), run `chrome.tabs.query({ active: true, currentWindow: true }).then((t) => console.log(t[0]?.url))` and write down whether the address shows (yes or no). Add one row per case to the table in the T035 section. No permission is added whatever the result; both behaviours of M2 are built.
3. **`pnpm eval:coach --provider anthropic` on the invented fixtures** (decision 130: Coach uses the chat provider, so an Anthropic user gets the unmeasured path; only `gpt-6.1-sol` has been measured, 022 run 2). Run it with your Anthropic key in the environment and `--output` outside this repo, and record here figures only: the date, the model, expected items ticked, unexpected ticks, false never-say alarms, unreadable answers, requests and input tokens. Until it is recorded Coach on Anthropic is allowed and not called proven.

   | Date | Provider and model | Expected items ticked | Unexpected ticks | False never-say alarms | Unreadable answers | Requests and input tokens | Result |
   |---|---|---|---|---|---|---|---|
   | | Anthropic, the chat default | | | | | | owed |

4. **T037, the rate on a long real call** (FR-026, research R8): run `pnpm eval:coach` on `gpt-6.1-sol` over at least one real call of more than 45 minutes, with the input and output folders outside this repo, and record only: the call's length to the minute, the requests made, requests per minute for each 15-minute stretch, input tokens and the cost. If the rate anywhere is above 3 a minute, or the cost above twice the estimate for that length, the limit of 360 and the Cost section of the spec go back to you before the limit line of the strip and the README's estimates are called final. Until it is recorded the limit of 360 is provisional.

   | Date | Length (minutes) | Requests | Requests a minute, by 15-minute stretch | Input tokens | Cost | Result |
   |---|---|---|---|---|---|---|
   | | | | | | | owed |

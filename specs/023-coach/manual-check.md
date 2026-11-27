# Manual check record: 023 Coach, phase 2

T030 adds the steps of quickstart.md here (pass or fail, the date, provider and model, request count and token totals, nothing about the call). This file starts with T035's record. Nothing from a real call goes in it.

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

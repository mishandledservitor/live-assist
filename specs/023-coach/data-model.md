# Data model: Coach, phase 2 (023)

## Checklist, version 2 (`src/core/coach/checklist.ts`)

Additions to 022's model; everything else is unchanged.

| Field | Type | Rule |
|---|---|---|
| `version` | `1` or `2` | any other value is refused |
| `items[].dueBy` | whole number 1-240, or `"end"`; absent | only in version 2; only on an item with `mustHit: true` |
| `closingMinute` | whole number 1-240; absent | only in version 2 |

Import limits, checked by the importer on top of the format's rules (FR-005): file ≤ 100,000 characters, ≤ 100 items, ≤ 100 never-say entries, each pattern ≤ 200 characters, and each pattern finishing within 100 ms on every stress input (research R11). The check that runs patterns happens in a worker started by the side panel; the service worker checks shape only.

## Line matches (`src/core/coach/match.ts`)

`LineMatches`: `{ slips: { entry, lineId }[]; asked: lineId[]; off: entryId[]; consentOff: boolean }`. Produced by the matcher worker in the offscreen document (by `match.ts` directly in the harness), carried by every `coach/beat` and by the end of the meeting, and read by `findSlips` and `checkConsent`. Ids only, no text.

## Settings (`src/core/settings/schema.ts`, `chrome.storage.local`)

`Settings.coach: { enabled: boolean; provider: ChatProviderId }`, default `{ enabled: false, provider: 'openai' }`. Read field by field with defaults, as the other settings are. No key, no model.

## Imported checklist (`chrome.storage.local`, key `coachChecklist`)

`{ checklist: Checklist; fileName: string; importedAt: number }` or absent. Its shape is checked again when read, running no pattern; a stored value that no longer validates reads as absent.

## Coach record (IndexedDB store `coachRecords`, key `meetingId`, DB version 5)

| Field | Type | Notes |
|---|---|---|
| `meetingId` | string | key |
| `checklist` | `Checklist` | as it was at Start |
| `provider`, `model` | string | as at Start |
| `confirmedAt` | number | epoch ms of the confirmation (FR-012) |
| `status` | `on`, `off-user`, `off-declined`, `hold-ruling`, `paused`, `at-limit`, `closing`, `ended` | `closing`: the meeting has stopped and the last check is running or waiting to be finished |
| `paused` | `{ kind: ChatErrorKind or 'unreadable' or 'timeout'; retry: 'backoff' or 'user'; inARow: number; nextTryAtMs: number or null }` or null | FR-046 to FR-048; an abandoned request never sets it |
| `hostRuling` | `agreed`, `declined` or null | FR-014 |
| `ticks` | `TickState` (022) with `doubts` added | a tick by the confirmation has `lineId: null`, `by: 'start'` |
| `patternSlips` | `{ entry, lineId, atMs }[]` | |
| `dismissedSlip` | `{ entry, lineId }` or null | the warning last dismissed |
| `doubts` | `{ text, lineId, atMs, dealtWith: boolean }[]` | inside `ticks` |
| `suggestion` | `{ text, lineId or null, fromNotes, shownAtMs }` or null | |
| `overdue` | `Record<itemId, minute>` | first minute each item was seen overdue |
| `counts` | `{ answered, failures, unreadable, dropped, ignored, withdrawn }` | `answered` is what the limit of 300 counts; the last check is not counted |
| `checkedUntilMs` | number | the end of the latest line an answered request covered |
| `unchecked` | `{ fromMs: number; why: 'limit' or 'off' or 'declined' or 'failed' or 'interrupted' }` or null | set when the record closes without the call being checked to its end |
| `patternsOff` | `string[]` | never-say entries switched off for overrunning (FR-059); `consentOff: boolean` beside it |
| `usage` | `ChatUsage` | totals |
| `inFlight` | `{ token: string; since: number }` or null | a beat's result is applied only while its token is still here (research R15); older than 40 s with no live request is a lost request, cleared without a failure |
| `turns` | `CoachTurn[]` | removed when `status` becomes `ended` |
| `final` | `{ at: number; lastCheck: boolean; items: { id, state: 'done' or 'not-done' or 'not-checked', lineId, atMs, overdueMinute }[]; slips; doubts; signals: { hostShare: number or null; questionsBunched: boolean } }` or null | written once, at the end |

Written only by the service worker, and only through `CoachRepo.update(meetingId, change)`: one read-modify-write transaction per change, queued per meeting (FR-060). Deleted with the meeting in `MeetingRepo.deleteMeeting`'s transaction.

Who owns which field: a beat owns `ticks` (but not a doubt's `dealtWith`), `patternSlips`, `suggestion`, `overdue`, `counts`, `usage`, `paused`, `checkedUntilMs`, `patternsOff`, `turns` and `inFlight`; commands own `status` between `on` and `off-user`, `hostRuling`, a doubt's `dealtWith`, `dismissedSlip` and the clearing of a pause that waits for the user; Stop owns `closing`, `ended`, `unchecked` and `final`.

State: `on` → `paused` → `on`; `on` → `hold-ruling` → `on` or `off-declined`; `on` ⇄ `off-user`; `on` → `at-limit`; any → `closing` → `ended`. `off-declined` lasts until the meeting stops; `ended` is final, except that a doubt can be marked dealt with and a slip dismissed (FR-040).

## Coach view (`src/core/coach/view.ts`, sent to panels)

What the strip draws, derived from the record and the clock; it holds no transcript text beyond the doubts' and the suggestion's own words:

`{ meetingId, status, provider, answered, limit, waitingFromMs, unchecked, patternsOff, groups: { name or null, items: { id, label, state: 'open' | 'next' | 'done' | 'overdue' | 'still-to-do' | 'not-done' | 'not-checked', atMs, lineId }[] }[], slip: { label, correct, lineId, atMs } or null, slipCount, doubts: { key, text, lineId, atMs, dealtWith }[], doubtsListed: boolean, suggestion, paused: { reason, retry } or null, namesWorking: boolean, final: … or null }`

## Coach record file (`src/core/export/coach-record-file.ts`)

Plain text, see [contracts/coach-record-file.md](contracts/coach-record-file.md).

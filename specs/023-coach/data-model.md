# Data model: Coach, phase 2 (023)

## Checklist, version 2 (`src/core/coach/checklist.ts`)

Additions to 022's model; everything else is unchanged.

| Field | Type | Rule |
|---|---|---|
| `version` | `1` or `2` | any other value is refused |
| `items[].dueBy` | whole number 1-240, or `"end"`; absent | only in version 2; only on an item with `mustHit: true` |
| `closingMinute` | whole number 1-240; absent | only in version 2 |

Import limits, checked by the importer on top of `parseChecklist` (FR-005): file ≤ 100,000 characters, ≤ 100 items, ≤ 100 never-say entries, each pattern ≤ 200 characters.

## Settings (`src/core/settings/schema.ts`, `chrome.storage.local`)

`Settings.coach: { enabled: boolean; provider: ChatProviderId }`, default `{ enabled: false, provider: 'openai' }`. Read field by field with defaults, as the other settings are. No key, no model.

## Imported checklist (`chrome.storage.local`, key `coachChecklist`)

`{ checklist: Checklist; fileName: string; importedAt: number }` or absent. Re-validated with `parseChecklist` when read; a stored value that no longer validates reads as absent.

## Coach record (IndexedDB store `coachRecords`, key `meetingId`, DB version 5)

| Field | Type | Notes |
|---|---|---|
| `meetingId` | string | key |
| `checklist` | `Checklist` | as it was at Start |
| `provider`, `model` | string | as at Start |
| `confirmedAt` | number | epoch ms of the confirmation (FR-012) |
| `status` | `on`, `off-user`, `off-declined`, `hold-ruling`, `paused`, `capped`, `ended` | |
| `paused` | `{ kind: ChatErrorKind or 'unreadable' or 'timeout'; retry: 'next-beat' or 'user' }` or null | FR-046 to FR-048 |
| `hostRuling` | `agreed`, `declined` or null | FR-014 |
| `ticks` | `TickState` (022) with `doubts` added | a tick by the confirmation has `lineId: null`, `by: 'start'` |
| `patternSlips` | `{ entry, lineId, atMs }[]` | |
| `dismissedSlip` | `{ entry, lineId }` or null | the warning last dismissed |
| `doubts` | `{ text, lineId, atMs, dealtWith: boolean }[]` | inside `ticks` |
| `suggestion` | `{ text, lineId or null, fromNotes, shownAtMs }` or null | |
| `overdue` | `Record<itemId, minute>` | first minute each item was seen overdue |
| `counts` | `{ requests, failures, unreadable, dropped, ignored, withdrawn }` | |
| `usage` | `ChatUsage` | totals |
| `inFlightSince` | number or null | a value older than 40 s is a lost request |
| `turns` | `CoachTurn[]` | removed when `status` becomes `ended` |
| `final` | `{ at: number; lastCheck: boolean; items: { id, state: 'done' or 'not-done', lineId, atMs, overdueMinute }[]; slips; doubts; signals: { hostShare: number or null; questionsBunched: boolean } }` or null | written once, at the end |

Written only by the service worker. Deleted with the meeting in `MeetingRepo.deleteMeeting`'s transaction.

State: `on` → `paused` → `on`; `on` → `hold-ruling` → `on` or `off-declined`; `on` ⇄ `off-user`; `on` → `capped`; any → `ended`. `off-declined` and `ended` are final.

## Coach view (`src/core/coach/view.ts`, sent to panels)

What the strip draws, derived from the record and the clock; it holds no transcript text beyond the doubts' and the suggestion's own words:

`{ meetingId, status, provider, requests, cap, groups: { name or null, items: { id, label, state: 'open' | 'next' | 'done' | 'overdue' | 'still-to-do' | 'not-done', atMs, lineId }[] }[], slip: { label, correct, lineId, atMs } or null, slipCount, doubts: { key, text, lineId, atMs, dealtWith }[], doubtsListed: boolean, suggestion, paused: { reason, retry } or null, namesWorking: boolean, final: … or null }`

## Coach record file (`src/core/export/coach-record-file.ts`)

Plain text, see [contracts/coach-record-file.md](contracts/coach-record-file.md).

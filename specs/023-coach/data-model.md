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

`Settings.coach: { enabled: boolean }`, default `{ enabled: false }`. Read field by field with defaults, as the other settings are: a stored `provider` from before decision 130 (2026-11-27) is read and dropped without error. No provider (Coach sends to the chat provider setting, `Settings.chat.provider`, read at every send), no key, no model.

## Imported checklist (`chrome.storage.local`, key `coachChecklist`)

`{ checklist: Checklist; fileName: string; importedAt: number }` or absent. Its shape is checked again when read, running no pattern; a stored value that no longer validates reads as absent.

## Coach record (IndexedDB store `coachRecords`, key `meetingId`, DB version 5)

| Field | Type | Notes |
|---|---|---|
| `meetingId` | string | key |
| `checklist` | `Checklist` | as it was at Start |
| `provider`, `model` | string | the chat provider and Coach's model for it: set at Start and again by each beat that makes a request, to where that request went (the chat provider is read at every send, decision 130). A beat that sends nothing leaves them. A meeting that saw the chat provider change names the latest. Owner: the beat |
| `confirmedAt` | number | epoch ms of the confirmation (FR-012) |
| `phase` | `running`, `closing`, `ended` | owner: Stop. `closingAt` beside it |
| `switch` | `on`, `off` | owner: the commands (`coach/set`). `switchedOffAtMs` beside it |
| `consent` | `{ state: 'yes' or 'hold' or 'declined'; sinceMs; hostLine; answerLine }` | owner: the beat, from the matches and `hostRuling` (research R3) |
| `run` | `{ notReadable: number; unreadable: number; lastKind: ChatErrorKind or 'unreadable' or 'timeout' or null; nextTryAtMs: number or null; lastOutcomeAt: number }` | owner: the beat (FR-046, FR-048). An abandoned request never touches it |
| `retryAskedAt` | number or null | owner: the commands (`coach/retry`); the next beat clears the run when this is later than `run.lastOutcomeAt` |
| `hostRuling` | `{ answer: 'agreed' or 'declined'; hostLine; answerLine }` or null | owner: the commands (`coach/ruling`); read by the beat for the pair of lines it names (FR-014) |
| `ticks` | `TickState` (022) with `doubts` added | every tick has a line; the transcript-notice point's tick has `by: 'consent'`, the host's line and `answerLineId: null` (decision 134; the value `'start'` and a tick with `lineId: null` no longer exist) |
| `patternSlips` | `{ entry, lineId, atMs }[]` | |
| `dismissedSlip` | `{ entry, lineId }` or null | the warning last dismissed |
| `doubts` | `{ key, text, lineId, lineText, atMs, dealtWith: boolean }[]` | inside `ticks`. `key` is the line id and the words (the commands name a doubt by it); `lineText` is the line as it was when logged, so a changed line withdraws the doubt; it is never shown or written to the record file |
| `suggestion` | `{ text, lineId or null, lineText or null, fromNotes, shownAtMs }` or null | `lineText` is the line as it was when the suggestion appeared: a change to the line takes the suggestion away. Never shown |
| `overdue` | `Record<itemId, minute>` | the due minute (the item's `dueBy`, or 2) at which the beat first saw the item overdue; never set for an item due by the end |
| `counts` | `{ readable, unreadable, failures, dropped, ignored, withdrawn }` | `readable` is what the limit of 360 counts; the last check is not counted |
| `checkedUntilMs` | number | the end of the latest line an answered request covered |
| `unchecked` | `{ fromMs: number; why: 'off' or 'no-key' or 'held' or 'declined' or 'failed' or 'interrupted' }` or null | owner: Stop. Set when the record closes without the call being checked to its end. `held`: stopped while waiting for the user's ruling, from the time the hold began. `failed`: the last check failed or ran out of its 20 seconds. `interrupted`: a crash, or a last check the browser cut short |
| `patternsOff` | `{ id, sinceMs }[]` | owner: the beat. Never-say entries switched off for overrunning (FR-059), each with the meeting-clock time of the beat that saw it (the record file says `Not checked after 12:30`); `consentOff: boolean` beside it |
| `usage` | `ChatUsage` | totals |
| `inFlight` | `{ token: string; since: number }` or null | a beat's result is applied only while its token is still here (research R15); older than 40 s with no live request is a lost request, cleared without a failure |
| `turns` | `CoachTurn[]` | removed when `status` becomes `ended` |
| `final` | `{ at: number; lastCheck: boolean; items: { id, state: 'done' or 'not-done' or 'not-checked', lineId, atMs, overdueMinute }[]; slips: { entry, lineId, atMs, by: 'pattern' or 'model' }[]; doubts: { key, text, lineId, atMs }[]; signals: { hostShare: number or null; questionsBunched: boolean } }` or null | written once, at the end by `closeRecord`. `at` is the end of the call's last line; every `atMs` is the start of the cited line (null for the point ticked by the confirmation, which has `lineId: null`); the doubts' flags stay in `ticks.doubts` where a command can still change them. A `closeRecord` told there was no reason but with lines left unchecked reads it as `interrupted` |

Written only by the service worker, only after the meeting has started successfully, and only through `CoachRepo.update(meetingId, change)`: one read-modify-write transaction per change, queued per meeting (FR-060). The offscreen document and the side panel never write it. Deleted with the meeting in `MeetingRepo.deleteMeeting`'s transaction.

### Who owns what

| Owner | Fields | Moves |
|---|---|---|
| The beat (`prepareBeat`, `completeBeat`) | `ticks` (not a doubt's `dealtWith`), `patternSlips`, `suggestion`, `overdue`, `counts`, `usage`, `run`, `consent`, `checkedUntilMs`, `patternsOff`, `consentOff`, `turns`, `inFlight`, `provider`, `model` | consent `yes` → `hold` (a plain no after the question); `hold` → `yes` or `declined` (reading `hostRuling`); the run's start, growth and clearing |
| The commands | `switch`, `switchedOffAtMs`, `hostRuling`, `retryAskedAt`, a doubt's `dealtWith`, `dismissedSlip`, and the clearing (never the setting) of `inFlight` when Coach is switched off | on ⇄ off; nothing else |
| Stop (`finish`, and the closing of a stale or interrupted record) | `phase`, `closingAt`, `unchecked`, `final`, the removal of `turns`, the clearing of `inFlight` | `running` → `closing` → `ended` |

There is no stored status. What the user sees is worked out by `view.ts`, first match wins: `ended` (phase); `closing` (phase); `declined` (consent); `off` (switch); `hold` (consent); `waiting for you` (`run.notReadable >= 10` or `run.unreadable >= 5`, or `run.lastKind` is a refusal of the key, account, billing or model); `paused` (`run.notReadable >= 1` for a failure, `>= 2` for unreadable answers); `at the limit` (`counts.readable >= 360`); `on`.

A request may be made only when all of this holds at the moment of sending (FR-062): `phase` is `running` (or this is the Stop flow's one last check), `switch` is `on`, `consent.state` is `yes`, Coach's setting is on, a key is present for the chat provider as it is at that moment; and, for an ordinary request, `inFlight` is null, the limit is not reached, `run.nextTryAtMs` has passed and the run is not waiting for the user.

## Coach view (`src/core/coach/view.ts`, sent to panels)

What the strip draws, derived from the record and the clock (`coachView(record, { nowMs, meeting, segments, namesWorking })`: the meeting is for the conversation clock behind `still-to-do`, the segments for each line's start). `next` is a flag beside the state, not a state, so the first open point can be both next and overdue; groups come out with the ungrouped points first and the rest in the order they first appear, while `next` follows the file's order; it holds no transcript text beyond the doubts' and the suggestion's own words:

`{ meetingId, status, provider, answered, limit, waitingFromMs, unchecked, patternsOff, consentOff, groups: { name or null, items: { id, label, state: 'open' | 'done' | 'overdue' | 'still-to-do' | 'not-done' | 'not-checked', next: boolean, atMs, lineId, overdueMinute }[] }[], slip: { label, correct, lineId, atMs } or null, slipCount, doubts: { key, text, lineId, atMs, dealtWith }[], doubtsListed: boolean, suggestion, paused: { reason, retry } or null, namesWorking: boolean, final: … or null }`

## Coach record file (`src/core/export/coach-record-file.ts`)

Plain text, see [contracts/coach-record-file.md](contracts/coach-record-file.md).

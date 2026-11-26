# Contract: Coach's messages (023)

All validated at the receiving boundary in `src/core/messaging/protocol.ts`, as every message is. None carries a key. Only `live/coach` carries any words from a call: the doubts' and the suggestion's.

## Side panel → service worker (commands)

| Command | Reply | Notes |
|---|---|---|
| `meeting/start` gains `coach?: { confirmedAt: number }` | `StartResult`; new `StartError` values `coach-unavailable`, `coach-not-meet` | The service worker checks again that Coach's setting is on, a checklist is stored, a key is saved for Coach's provider and the tab is a Meet call (`isMeetCallUrl`). On a refusal nothing starts. On success it writes the coach record before `offscreen/begin`. |
| `coach/import-checklist` `{ fileName, text }` | `{ ok: true, name, items, importedAt }` or `{ ok: false, errors: string[] }` | `text` ≤ 100,000 characters; parsed and validated in the service worker; stored only when valid. |
| `coach/remove-checklist` | `{ ok: true }` | |
| `coach/checklist-info` | `{ name, items, importedAt }` or `null` | |
| `coach/set` `{ meetingId, on: boolean }` | `CoachView` | Off aborts a request in flight. On is refused (the view comes back unchanged) after a no or for an ended meeting. |
| `coach/ruling` `{ meetingId, answer: 'agreed' or 'declined' }` | `CoachView` | Only while the status is `hold-ruling`. |
| `coach/doubt` `{ meetingId, key, dealtWith: boolean }` | `CoachView` | Allowed after the end too (FR-040). |
| `coach/dismiss-slip` `{ meetingId }` | `CoachView` | |
| `coach/retry` `{ meetingId }` | `CoachView` | Clears a pause that waits for the user (FR-047). |
| `coach/view` `{ meetingId }` | `CoachView` or `null` | For a stored meeting, after Stop. |

## Service worker → offscreen

`offscreen/begin` gains `coach: boolean` (absent = false). With `true` the offscreen document starts the beat when the meeting begins.

## Offscreen → service worker

| Message | Reply | Notes |
|---|---|---|
| `coach/beat` `{ meetingId }` | `{ view: CoachView or null, stop: boolean }` | Sent every 15 s while the meeting runs. Not sent while the previous one is unanswered, for up to 40 s. `stop: true` (status `off-declined` or `ended`, or no record) ends the beat for that meeting. Accepted only from the offscreen document (`isOffscreenSender`). |

On `meeting/stop` and `offscreen/ended` the service worker runs the last check itself (FR-020) and needs no message for it.

## Offscreen → side panels (the `live` port)

- `live/coach` `{ meetingId, view: CoachView }` after every beat and after every command above that changes a running meeting (the service worker's reply is relayed).
- `live/snapshot` gains `coach: CoachView or null`.

## The service worker's beat

1. Read the record; none, `ended` or `off-declined` → reply `stop: true`.
2. If `inFlightSince` is set and younger than 40 s → reply the stored view (another beat is still working). Older → count it as a failure and clear it.
3. Read the meeting, its segments and its notes; `nowMs = now - meeting.startedAt`.
4. `prepareBeat` (core): settled lines, consent, re-judging, pattern slips, due points. Store.
5. If it returns a request and the status is `on` and `counts.requests < 150`: set `inFlightSince`, store, call `providerFor(record.provider).stream` with a 30-second abort, collect the text and the usage.
6. `completeBeat` (core) with the text, the error kind or `timeout`. Clear `inFlightSince`. Store.
7. Reply with the view.

A thrown error anywhere in steps 3 to 6 is caught, logged by kind and stored as a pause of kind `unknown`; it never reaches the meeting's capture.

## Log lines

`coach beat` with: status, whether a request was made, error kind, model id, milliseconds, usage counts, counts of dropped and ignored entries. Nothing else (FR-054).

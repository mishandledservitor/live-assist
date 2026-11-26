# Contract: Coach's messages (023)

All validated at the receiving boundary in `src/core/messaging/protocol.ts`, as every message is. None carries a key. Only `live/coach` carries any words from a call: the doubts' and the suggestion's.

## Side panel → service worker (commands)

| Command | Reply | Notes |
|---|---|---|
| `meeting/start` gains `coach?: { confirmedAt: number }` | `StartResult`; new `StartError` values `coach-unavailable`, `coach-not-meet` | The service worker checks again that Coach's setting is on, a checklist is stored, a key is saved for Coach's provider and the tab is a Meet call (`isMeetCallUrl`). On a refusal nothing starts. On success it writes the coach record before `offscreen/begin`. |
| `coach/import-checklist` `{ fileName, text }` | `{ ok: true, name, items, importedAt }` or `{ ok: false, errors: string[] }` | Sent only after the panel's worker has passed the file (the format's rules, the approved-lines rule and the stress inputs, research R11). The service worker checks size and shape again, compiling but running no pattern, and stores it. |
| `coach/remove-checklist` | `{ ok: true }` | |
| `coach/checklist-info` | `{ name, items, importedAt }` or `null` | |
| `coach/set` `{ meetingId, on: boolean }` | `CoachView` | Off is one update of the record (status, `inFlight: null`) and then an abort of the request in flight; the abandoned request is not a failure. On is refused (the view comes back unchanged) after a no or once the meeting has stopped. Saving Coach's setting as off in Settings sends this for the running meeting at once. |
| `coach/ruling` `{ meetingId, answer: 'agreed' or 'declined' }` | `CoachView` | Only while the status is `hold-ruling`. |
| `coach/doubt` `{ meetingId, key, dealtWith: boolean }` | `CoachView` | Allowed on a closed record too (FR-040). |
| `coach/dismiss-slip` `{ meetingId }` | `CoachView` | Allowed on a closed record too (FR-040). |
| `coach/retry` `{ meetingId }` | `CoachView` | Clears a pause that waits for the user and the retry spacing (FR-046 to FR-048). Refused once the meeting has stopped. |
| `coach/view` `{ meetingId }` | `CoachView` or `null` | For a stored meeting, after Stop. If the record is still `closing` with no last check running, this finishes it (research R8). |

## Service worker → offscreen

`offscreen/begin` gains `coach: { patterns: { neverSay: { id, pattern }[]; consent: string[] } }` (absent = no Coach). With it the offscreen document starts the matcher worker and the beat when the meeting begins. Only pattern sources travel: no labels, descriptions or approved lines.

`offscreen/end`'s reply and the `offscreen/ended` notice gain `coachMatches: LineMatches` (absent = no Coach): the matches over every line of the finished meeting, made after the runtime has ended and before the worker is stopped, within the same 250 ms limit.

## Offscreen → service worker

| Message | Reply | Notes |
|---|---|---|
| `coach/beat` `{ meetingId, matches: LineMatches }` | `{ view: CoachView or null, stop: boolean }` | Sent every 15 s while the meeting runs. Not sent while the previous one is unanswered, for up to 40 s. `matches` are the totals for the meeting so far (ids only, data-model.md). `stop: true` (status `closing` or `ended`, or no record) ends the beat for that meeting. Accepted only from the offscreen document (`isOffscreenSender`). |

## The matcher worker (inside the offscreen document)

`match` `{ lines: { id, text }[] }` → `started` `{ entry }` before each entry, then `done` `{ slips, asked }`. The document waits 250 ms for `done`; on a timeout it terminates the worker, adds the last `started` entry to `off` (or sets `consentOff`), starts a new worker without it and sends the batch again. Nothing of this crosses to the service worker except `LineMatches`.

## Offscreen → side panels (the `live` port)

- `live/coach` `{ meetingId, view: CoachView }` after every beat and after every command above that changes a running meeting (the service worker's reply is relayed).
- `live/snapshot` gains `coach: CoachView or null`.

## The service worker's beat

Every write below is one `CoachRepo.update` (data-model.md): a read, a change and a store in one transaction, queued per meeting.

1. Read the record; none, `closing` or `ended` → reply `stop: true`.
2. Read the meeting, its segments and its notes; `nowMs = now - meeting.startedAt`.
3. **Update 1**: on the record as it now is, clear an `inFlight` older than 40 s that has no live request (not a failure); if `inFlight` is still set, change nothing and reply the view. Otherwise run `prepareBeat` (core) with the beat's `matches`: settled lines, consent, re-judging, slips, due points, entries switched off. If it returns a request, and the status is `on`, and `counts.answered < 300`, and `nextTryAtMs` has passed, set `inFlight` to a fresh token.
4. If a token was set: call `providerFor(record.provider).stream` with a controller that aborts after 30 s, kept in memory under the meeting's id; collect the text and the usage.
5. If the request was aborted by `coach/set` off or by Stop: write nothing. It is not a failure.
6. **Update 2**: on the record as it now is, if `inFlight.token` is this beat's and the status is `on`, apply `completeBeat` (core) with the text, the error kind or `timeout`, and clear `inFlight`; otherwise change nothing.
7. Reply with the view of the record as it now is.

A thrown error in steps 2 to 6 is caught, logged by kind and stored (through `update`) as a pause of kind `unknown`; it never reaches the meeting's capture. The service worker's step runs no checklist pattern (research R11).

## Stop

On `meeting/stop` (after the offscreen document's end reply) and on `offscreen/ended`:

1. **Update**: status `closing`, `inFlight: null`. Abort the request in flight.
2. If Coach was on for the meeting (not `off-user`, not `off-declined`): the last check. `prepareBeat` with `final: true` and the end's `coachMatches`, ignoring the limit, a pause and `nextTryAtMs`; the request; `completeBeat`. On a failure, again, up to three tries.
3. **Update**: `closeRecord`: `final` written, `unchecked` set when the call was not checked to its end, turns removed, status `ended`.

The reply to `meeting/stop` does not wait for steps 2 and 3. Stop's updates win: after step 1 no beat result is applied (its token is gone) and no command but `coach/doubt` and `coach/dismiss-slip` is accepted.

## Log lines

`coach beat` with: status, whether a request was made, error kind, model id, milliseconds, usage counts, counts of dropped and ignored entries. Nothing else (FR-054).

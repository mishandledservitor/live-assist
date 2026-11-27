# Contract: Coach's messages (023)

All validated at the receiving boundary in `src/core/messaging/protocol.ts`, as every message is. None carries a key. Only `live/coach` carries any words from a call: the doubts' and the suggestion's.

## Side panel → service worker (commands)

| Command | Reply | Notes |
|---|---|---|
| `meeting/start` gains `coach?: { confirmedAt: number }` | `StartResult`; new `StartError` values `coach-unavailable`, `coach-not-meet` | The service worker checks again that Coach's setting is on, a checklist is stored, a key is saved for the chat provider (`settings.chat.provider`; Coach has no provider of its own, decision 130) and the tab is a Meet call (`isMeetCallUrl`). On a refusal nothing starts. Before `offscreen/begin` it closes every coach record that is not `ended` (an interrupted meeting, a last check cut short), sending nothing. It writes the new coach record only after `offscreen/begin` has answered `ok`; a failed start writes none. |
| `coach/import-checklist` `{ fileName, text }` | `{ ok: true, name, items, importedAt }` or `{ ok: false, errors: string[] }` | Sent only after the panel's worker has passed the file (the format's rules, the approved-lines rule and the stress inputs, research R11). The service worker checks size and shape again, compiling but running no pattern, and stores it. |
| `coach/remove-checklist` | `{ ok: true }` | |
| `coach/checklist-info` | `{ name, items, importedAt }` or `null` | |
| `coach/set` `{ meetingId, on: boolean }` | `CoachView` | Off is one update (`switch: 'off'`, `inFlight: null`) and then an abort of the request in flight; the abandoned request is not a failure. On is refused (the view comes back unchanged) after a decline or once the meeting has stopped. Saving Coach's setting as off in Settings sends this for the running meeting at once. |
| `coach/ruling` `{ meetingId, answer: 'agreed' or 'declined' }` | `CoachView` | Stores `hostRuling` for the pair of lines the hold names; only while consent is `hold`. The next beat reads it. |
| `coach/doubt` `{ meetingId, key, dealtWith: boolean }` | `CoachView` | Allowed on a closed record too (FR-040). |
| `coach/dismiss-slip` `{ meetingId }` | `CoachView` | Allowed on a closed record too (FR-040). |
| `coach/retry` `{ meetingId }` | `CoachView` | Stores `retryAskedAt`; the next beat clears the run (FR-046 to FR-048). Refused once the meeting has stopped. |
| `coach/view` `{ meetingId }` | `CoachView` or `null` | For a stored meeting, after Stop. It never causes a request. If the record is `closing` and stale (30 s past `closingAt`, or this worker is not running that check), it is closed as not checked to the end (`interrupted`) with its conversation removed, and the closed view is returned. Every other coach command for an ended meeting does the same first. |

## Service worker → offscreen

`offscreen/begin` gains `coach: { patterns: { neverSay: { id, pattern }[]; consent: string[] }; timing: { beatMs, settleMs, matchLimitMs } }` (absent = no Coach). `timing` holds the constants (15,000, 10,000, 100) in production and the test's stored values in the e2e build; the offscreen document cannot read storage, so it takes them from here. With it the offscreen document starts the matcher worker and the beat when the meeting begins. Only pattern sources travel: no labels, descriptions or approved lines.

`offscreen/end`'s reply and the `offscreen/ended` notice gain `coachMatches: LineMatches` (absent = no Coach): the matches over every line of the finished meeting, made after the runtime has ended and before the worker is stopped, under the same per-entry limit.

## Offscreen → service worker

| Message | Reply | Notes |
|---|---|---|
| `coach/beat` `{ meetingId, matches: LineMatches }` | `{ view: CoachView or null, stop: boolean }` | Sent every 15 s while the meeting runs. Not sent while the previous one is unanswered, for up to 40 s. `matches` are the totals for the meeting so far (ids only, data-model.md). `stop: true` (phase `closing` or `ended`, consent `declined`, or no record) ends the beat for that meeting. Accepted only from the offscreen document (`isOffscreenSender`). |

## The matcher worker (inside the offscreen document)

`match` `{ lines: { id, text }[] }` (at most 50 lines a batch) → `started` `{ entry }` before each entry, then `done` `{ slips, asked }`. The document times each entry from its `started` message: when the next message has not come within `matchLimitMs` (100 ms), it terminates the worker, adds that entry to `off` (or sets `consentOff`), starts a new worker without it and sends the batch again. The batch as a whole has no limit. Nothing of this crosses to the service worker except `LineMatches`.

## Offscreen → side panels (the `live` port)

- `live/coach` `{ meetingId, view: CoachView }` after every beat and after every command above that changes a running meeting (the service worker's reply is relayed).
- `live/snapshot` gains `coach: CoachView or null`.

## The service worker's beat

Every write below is one `CoachRepo.update` (data-model.md): a read, a change and a store in one transaction, queued per meeting.

1. Read the record; none, phase `closing` or `ended`, or consent `declined` → reply `stop: true` (closing a stale `closing` record first, see `coach/view`).
2. Read the meeting, its segments and its notes; `nowMs = now - meeting.startedAt`.
3. **Update 1**: on the record as it now is, clear an `inFlight` older than 40 s that has no live request (not a failure); if `inFlight` is still set, change nothing and reply the view. Otherwise run `prepareBeat` (core) with the beat's `matches`: settled lines, consent (reading `hostRuling`), the run (reading `retryAskedAt`), re-judging, slips, due points, entries switched off. If it returns a request and every condition of data-model.md "A request may be made only when" holds, with Coach's setting and the key read now, set `inFlight` to a fresh token.
4. If a token was set: read the chat provider now and call `providerFor(chatProvider).stream`, with Coach's model for it (`gpt-6.1-sol` on OpenAI, the chat default on Anthropic), and with a controller that aborts after 30 s, kept in memory under the meeting's id; collect the text and the usage.
5. If the request was aborted by `coach/set` off or by Stop: write nothing. It is not a failure.
6. **Update 2**: on the record as it now is, if `inFlight.token` is this beat's, `phase` is `running` and `switch` is `on`, apply `completeBeat` (core) with the outcome (`readable` with the text, `unreadable`, or `failed` with the error kind or `timeout`) and clear `inFlight`; otherwise change nothing. The record's `provider` and `model` are set to where the request went (the chat provider read at step 4 and Coach's model for it).
7. Reply with the view of the record as it now is.

A thrown error in steps 2 to 6 is caught, logged by kind and stored (through `update`) as a `failed` outcome of kind `unknown`; it never reaches the meeting's capture. The service worker's step runs no checklist pattern (research R11).

## Stop

On `meeting/stop` (after the offscreen document's end reply) and on `offscreen/ended`, and nowhere else:

1. **Update**: `phase: 'closing'`, `closingAt`, `inFlight: null`. Abort the request in flight.
2. Decide, reading the record, Coach's setting and the key now. `switch` off, or the setting off → no check, `unchecked.why: 'off'`. No key → `no-key`. Consent `hold` → `held`, from `consent.sinceMs`. Consent `declined` → `declined`. Otherwise: the last check. `prepareBeat` with `final: true` and the end's `coachMatches`, ignoring only the limit and the run's spacing and wait; one request with a 20-second abort; `completeBeat`. Not readable in time → `unchecked.why: 'failed'`, from `checkedUntilMs`.
3. **Update**: `closeRecord`: `final` written, `unchecked` set as decided, turns removed, `phase: 'ended'`.

The reply to `meeting/stop` does not wait for steps 2 and 3. They run in the 30 seconds the browser allows the service worker after the Stop event; nothing is done to hold it open longer. If the worker is stopped before step 3, the record stays `closing` and is closed, with `interrupted` and without a request, by the next coach message for that meeting or the next `meeting/start` (research R8). After step 1 no beat result is applied (its token is gone) and no command but `coach/doubt` and `coach/dismiss-slip` is accepted.

## Log lines

`coach beat` with: status, whether a request was made, error kind, model id, milliseconds, usage counts, counts of dropped and ignored entries. Nothing else (FR-054).

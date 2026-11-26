# Research: Coach, phase 2 (023)

Read 2026-11-26 from the branch `022-coach-proof`; nothing was run against a provider.

## R1 Who runs the beat, who calls the provider

- **Decision**: the offscreen document owns the clock; the service worker owns the coach. While a meeting with Coach runs, the offscreen document sends `coach/beat` to the service worker every 15 seconds and does not send the next one until the previous has been answered or 40 seconds have passed. Each beat carries the pattern matches the offscreen document's matcher worker has found so far (R11). The service worker handles a beat from start to finish: it reads the meeting, its segments and its notes from IndexedDB, runs the core's step through the record's one write path (R15), calls the provider if the step asks for it, applies the result and replies with the view. The offscreen document broadcasts that view to side panels as `live/coach` on the existing `live` port and includes the latest in `live/snapshot`.
- **Rationale**: the offscreen document lives for the whole meeting and has timers, but only `chrome.runtime`: no storage, so no key (`src/entrypoints/offscreen/`). The service worker has the key and the stores and already makes Ask's calls (`chat-session.ts`), but the browser stops it when idle, so it cannot hold a timer. A message wakes it, and a pending reply keeps it alive for the length of a request. Panels already follow the offscreen document on the `live` port, so the strip needs no second connection and works when a panel opens mid-meeting.
- **Alternatives**: `chrome.alarms` (a new permission, and a one-minute floor in production builds); a `coach` port from each panel to the service worker (the coach would stop when the panel closed, against FR-016); the offscreen document making the provider call (it cannot read the key, constitution I).

## R2 One implementation of the beat, shared with the harness

- **Decision**: a new pure module `src/core/coach/session.ts` holds the step that 022's harness has inline in `replayCall`: `prepareBeat(record, input)` (settled lines, the consent gate, re-judging, pattern slips, due points, the request or none) and `completeBeat(record, built, outcome)` (keep or drop the turn, parse, apply ticks, slips, doubts and the suggestion, count). `spikes/lib/coach-replay.ts` is moved onto it in the same task, and its tests on the invented calls must stay green with only the two rule changes of this feature showing (FR-025).
- **Rationale**: the product must run what was proven. Two copies of the loop would drift on the first fix.
- **Carries over unchanged**: `coachLines`, `checkConsent`'s matcher, `findSlips`, `buildCoachRequest`, `parseCoachAnswer`, `applyAnswer`'s tick rules, `rejudge`, `COACH_PROMPT` byte for byte.

## R3 The confirmation at Start and the consent state

- **Decision**: `checkConsent` gains an option `confirmedAtStart: boolean`. With it the state starts as `{ status: 'yes', by: 'start' }` instead of `waiting`; a later host line that matches the checklist's consent patterns moves it to `asked`, and from there 022's rules apply (yes, no, unclear, the host's ruling). A checklist with no consent entry stays `yes` for the whole meeting. `applyConsent` ticks the consent item for `by: 'start'` with `lineId: null` and the confirmation time.
- **Rationale**: decision 126. The harness keeps calling it without the option (and with `--assume-consent` for older calls), so its behaviour is unchanged.
- **Risk kept**: a host line that happens to match every consent pattern mid-call (the patterns are few and loose) holds requests back until the next line of a named other party is read; a plain yes word in that line resumes. The cost of a false hold is a few beats; the cost of a false yes is a person's words sent against their wish (022 R8).

## R4 Due points

- **Decision**: `ChecklistItem.dueBy: number | 'end' | null`, `Checklist.closingMinute: number | null`, `Checklist.version: 1 | 2`. A new `dueStates(checklist, ticks, lines, nowMs, ended)` returns, per must-hit item, `not-due`, `overdue`, `still-to-do` or `not-done`; `mustHitOverdue` becomes a thin reader of it so the harness's call sites keep working. Minutes run from the first settled line of a named other party (`first.startMs`, as now).
- **Version rule**: the new fields under `version: 1` are a refusal. The 022 validator ignores unknown fields, so a version-1 file carrying `dueBy` would be read by an older build as due at the start with no word of warning; under `version: 2` that build refuses the file instead.

## R5 What does not count

- **Finding**: rule 1 of `COACH_PROMPT` already says "If the description lists several things that must all be present, or says something does not count, all of it must be met … A part-match does not count", and `checklistBlock` sends each description whole. The proof's second run used this text. So fix 1 needs no code: one contract test pins the sentence in the prompt and the description in the request. The test is a characterisation test and passes when written; the task shows it failing once against a local edit of the sentence, then restores the file.
- **Limit**: a description is 300 characters at most. That held for the checklist of the second run; if a company's file needs more, raising the limit is a one-line change with its own test, not done here.

## R6 Doubts

- **Decision**: `applyAnswer` records a risk as a doubt when its cited line was sent, is current, settled and `role === 'other'`; `rejudge` withdraws a doubt whose line changed. A doubt's identity is its line id plus its text. "Dealt with" is a flag the user sets; the model is not asked.
- **Alternative rejected**: asking the model to report answered doubts. It needs a new field in the answer and a new rule in the instruction, which makes the instruction a different one from the proven one.

## R7 The suggestion

- **Decision**: the record holds the shown suggestion and when it was first shown. `completeBeat` takes the latest readable answer's suggestion, or none, as the one to show, but never changes or clears the shown one within 30 seconds of its appearing. It is cleared at once when its line changes or Coach goes off.
- **Grounding**: with a line reference it must resolve to a sent, current line (any role); from the notes it needs `fromNotes: true` and notes present on the meeting. Anything else is dropped and counted (constitution II).

## R8 The limit, the time limit, the last check, retries

- **Limit**: 300 answered requests per meeting. Measured use is about 2.5 a minute, so a 90-minute call needs about 225 and the limit falls near two hours. Failed and abandoned requests do not count against it (a provider outage must not use up the meeting); unreadable answers do, since they were paid for, but five in a row stop requests until the user says to try again, so they cannot use it up either. The last check is outside the limit.
- **Why not a slower beat late in the call**: going from 15 to 30 seconds after minute 30 cuts a 90-minute call from about 225 requests to about 195 and its estimated cost by about a fifth, and adds up to 15 seconds of lag for the rest of the call, which is when the closing points are said. Not worth it; recorded so it is not proposed again without a measurement.
- **Estimated cost**: input tokens per request grow in line with the call's length, so a call's total grows with its square. From the measured 15 minutes (38 requests, 180,000 input tokens, about $0.05): 30 minutes about $0.20, 60 about $0.80, 90 about $1.80, the limit about $3.10. Estimates until T009's long replay and the manual check give counts.
- **Time limit**: 30 seconds, by `AbortController`. Ask's 45-second limit is for a first word of a long answer; a coach answer is a few ids.
- **Retries**: after a failure the next request is made no sooner than 15, 30, 60, then 120 seconds later (`nextTryAtMs` in the record; beats before it do the local checks only). Ten failures in a row, or five unreadable answers in a row, set the pause to wait for the user. An answered, readable request resets both.
- **Last check**: on `meeting/stop` and on `offscreen/ended` the service worker marks the record `closing`, abandons a request in flight, and runs one step with every stored, non-pending line treated as settled and with the final pattern matches the offscreen document sent with its end reply. `MeetingRuntime.end` flushes the builder and calls `attributor.finish()` first, so no line is pending by then. It ignores the limit, a pause and `nextTryAtMs`; a failure is tried again up to three times. Then the record is closed: status `ended`, the turns removed, `checkedUntilMs` set to the end of the call or left where the last answered request put it. Stop's reply to the panel does not wait for it.
- **If the browser stops the service worker during the last check**: the record is still `closing`. The next time the worker wakes for any coach message for that meeting (a panel showing it asks for the view), it finishes the last check. A record is never closed for being `closing` too long.
- **Interrupted meeting (a crash)**: the coach repo closes the record of a meeting that 001 marks as interrupted, in the same call (`markOrphanedCrashed`, made by the offscreen document when the next meeting begins), without a request. Never at service-worker start-up: the worker starts many times during one meeting, and the meeting it would find "open" is the one running.

## R9 Storage

- **Decision**: IndexedDB version 5 adds `coachRecords`, key `meetingId`, written only by the service worker (as `chatTurns` and `meetingContexts` are). `MeetingRepo.deleteMeeting` adds the store to its one transaction. The imported checklist lives in `chrome.storage.local` under its own key `coachChecklist`, beside settings; `Settings` gains `coach: { enabled: boolean; provider: ChatProviderId }`.
- **Rationale**: the record is meeting history (constitution: IndexedDB, deleted with the meeting, real deletion); the checklist is configuration.
- **While running** the record holds the coach's turns, which repeat transcript lines. They are needed to rebuild the append-only conversation after a service-worker restart and are removed at the last check.

## R10 The key

- **Decision**: no new credential. `LocalChatKeySource.providerFor(coach.provider)` is used as Ask uses it; Coach's Settings group renders the existing `KeyBlock` for its provider. With Ask off, 017 hides `KeyBlock` under Questions; the Coach group shows it regardless.
- **Finding**: the comment on `ChatRequest.system` ("GROUNDING_PROMPT, byte-identical on every request") is reworded to cover the coach's instruction (022 R4 left this for the runtime).

## R11 Where patterns run (red team, must-fix 1)

- **The fault in the first plan**: `compilePattern` gives a `RegExp` that is run synchronously. Run in the service worker, one badly backtracking pattern under 200 characters against one long line holds the worker's only thread, and that thread also mints every transcription key the offscreen document asks for and handles Start and Stop. A running regular expression cannot be interrupted from its own thread.
- **What each context can start** (Chrome MV3): a service worker has no `Worker` constructor and cannot start a dedicated worker. An extension page can: the offscreen document and the side panel both have a DOM and may start a worker from a script of the extension's own origin under the default content security policy. The offscreen document already loads an AudioWorklet module bundled by Vite (`src/audio/browser-deps.ts`, `?worker&url`). T032 begins by proving in the built e2e extension that the offscreen document can start, stop and restart a module worker; if it cannot, the task stops and reports before anything else is built on it.
- **Decision, during a call**: the offscreen document owns a matcher worker for the meeting (`src/entrypoints/offscreen/coach-matcher.ts` and `coach-matcher.worker.ts`). The service worker passes the checklist's pattern sources (never-say patterns and the consent patterns, nothing else of the checklist) in `offscreen/begin`. The worker compiles them once. At each beat the offscreen document takes the settled lines from the runtime's own segments (`coachLines`, pure), posts the new and changed lines of the user to the worker, and waits at most 250 ms. The worker posts the id of each entry before it starts on it, so on a timeout the document knows which entry was running: it calls `terminate()`, starts a new worker without that entry, and sends the batch again. Results are kept per line id and text, and each `coach/beat` carries the totals: slips, the lines that match the consent sentence, the entries switched off. All of this is on the worker's thread; the document's own thread only posts and waits on a timer, so audio is never behind a pattern.
- **Decision, at import**: the side panel starts a short-lived worker (`checklist-check.worker.ts`) that runs the whole validation: the format's rules, the approved-lines rule (which runs patterns), and each pattern against the stress inputs with 100 ms each. The panel stops it on a timeout and refuses the file naming the entry. Only a file that passed is sent to the service worker, which checks its shape again without running any pattern and stores it.
- **Stress inputs**: 2,000 characters each of `a a a … !`, `aaaa…!`, `1 2 3 … x`, and `twenty one twenty one … !`; plus each of the file's approved lines repeated to 2,000 characters. They catch the common nested-quantifier forms; they cannot catch every slow pattern, which is why the limit during a call exists as well.
- **Core changes**: `parseChecklist` is split into the shape check (compiles each pattern, runs none) and `approvedLineClashes` (runs them); a new pure `src/core/coach/match.ts` compiles a checklist's patterns once and matches lines; `findSlips` and `checkConsent` take the matches as input instead of compiling and running patterns themselves, so the service worker's step runs no checklist pattern. The harness, in Node, calls `match.ts` directly. The fixed yes and no forms of `readAnswer` are the extension's own and stay where they are.
- **A consent pattern switched off**: the question asked again can no longer be recognised. Coach holds its requests and asks the user once (FR-059); the safe side.

## R12 After-call observations

- **Decision**: `src/core/coach/signals.ts`, pure, on the final settled lines. Share by words: host words over host plus other words, shown above 60% when identified lines hold at least 80% of all words. Questions: sentences ending in `?` on host lines, each timed at its line's start; bunched when there are at least six and more than half start in the first third of the span from the first to the last line of a named other party.
- **Rationale**: decision 127 asks for light signals after the call. Words are steadier than line durations, which the segment builder sets by pauses.

## R13 The e2e build

- **Decision**: `createFixtureChatProvider` gains coach scenarios chosen by the stored `e2eCoachScenario` (`ticks`, `slip`, `unreadable`, `fail`, `refused`). A coach request is recognised by its system text. The e2e build reads `e2eCoachBeatMs`, `e2eCoachSettleMs` and `e2eCoachMatchLimitMs` from storage so a test does not wait 25 seconds for a line to settle and a beat to fall; production builds use the constants.

## R14 Copy

- Working strings are in [contracts/coach-ui.md](contracts/coach-ui.md). The validator's error texts (`src/core/coach/checklist.ts`) become on-screen text at import and go through the review with the rest (FR-053). Strings decided never to exist (a yes count, a talk share during the call, a close prompt, a score) go on the review's Delete list so the scanner fails if one is added.

## R15 One write path for the record (red team, must-fix 2)

- **The fault in the first plan**: a beat read the record, waited up to 30 seconds for the provider and stored its own copy. A command or Stop arriving meanwhile wrote the same record and was overwritten: an untick ended as `paused` with a retry, so a request followed it; a "dealt with", a dismissal or a ruling was lost; Stop could close the record and have it reopened.
- **Decision**: `CoachRepo.update(meetingId, change)` is the only way a record is written. It reads the record, applies `change` to it and stores the result inside one IndexedDB read-write transaction, and calls for one meeting are queued in the service worker. So every change is applied to the record as it then is, even if the browser has started a second worker.
- **A beat is two updates**. The first runs `prepareBeat` and, if there is a request to make, stores `inFlight: { token, since }` with a fresh token. The provider call happens outside any update. The second re-reads the record and applies `completeBeat` only if `inFlight.token` is still this beat's token and the status is still `on`; otherwise the answer is dropped and nothing is written. `completeBeat` adds to the beat's own fields (ticks, judged slips, doubts found, the suggestion, counts, usage, the pause, `checkedUntilMs`) and never writes the fields a command owns (status off or on, the ruling, a doubt's `dealtWith`, the dismissed slip).
- **Abandoning**: the service worker keeps the request's `AbortController` in memory by meeting. `coach/set` off does one update (status `off-user`, `inFlight: null`) and then aborts. The beat sees an abort, not an error: no second update, no failure, no pause, no retry time. If the worker was restarted and the controller is gone, the token check alone discards the late answer.
- **Stop wins**: `finish` does one update (status `closing`, `inFlight: null`), aborts, then runs the last check as its own request, then one update that closes the record. Commands other than "dealt with" and a slip dismissal are refused from `closing` on. A beat that arrives after `closing` gets `stop: true`.
- **A lost request**: `inFlight.since` older than 40 seconds with no live controller means the worker was restarted mid-request. The next beat clears it; the lines go again; it is not a failure.

## R16 The Meet-only line and the active tab

- The tick box's `Coach works on Google Meet calls only.` needs the active tab's address. The extension has `activeTab`, which gives the address of the tab on which the toolbar icon was last clicked; after the user switches tabs with the panel open, `chrome.tabs.query` may return a tab with no `url`. T035 checks this in a real panel. Either way the service worker's refusal at Start, made against the tab it is about to capture, is the rule (FR-009). If the address cannot be read, the box stays enabled, the line is not shown, and a refused Start says why.

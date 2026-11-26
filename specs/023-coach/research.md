# Research: Coach, phase 2 (023)

Read 2026-11-26 from the branch `022-coach-proof`; nothing was run against a provider.

## R1 Who runs the beat, who calls the provider

- **Decision**: the offscreen document owns the clock; the service worker owns the coach. While a meeting with Coach runs, the offscreen document sends `coach/beat` to the service worker every 15 seconds and does not send the next one until the previous has been answered or 40 seconds have passed. The service worker handles a beat from start to finish: it reads the meeting, its segments, its notes and its coach record from IndexedDB, runs the core's step, calls the provider if the step asks for it, stores the record and replies with the view. The offscreen document broadcasts that view to side panels as `live/coach` on the existing `live` port and includes the latest in `live/snapshot`.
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

## R8 The cap, the time limit, the last check

- **Cap**: 150 per meeting. The proof's longest design case is 27 minutes at one request per beat, 108; measured use is about 2.5 a minute, so 150 covers about an hour. Failed requests count, since a provider may have billed them.
- **Time limit**: 30 seconds, by `AbortController`. Ask's 45-second limit is for a first word of a long answer; a coach answer is a few ids.
- **Last check**: on `meeting/stop` and on `offscreen/ended` the service worker runs one step with every stored, non-pending line treated as settled. `MeetingRuntime.end` flushes the builder and calls `attributor.finish()` first, so no line is pending by then. Then the record is closed: status `ended`, the turns removed.
- **Interrupted meeting**: where 001 marks orphaned meetings as crashed at the next begin, the coach repo closes their records the same way, without a request.

## R9 Storage

- **Decision**: IndexedDB version 5 adds `coachRecords`, key `meetingId`, written only by the service worker (as `chatTurns` and `meetingContexts` are). `MeetingRepo.deleteMeeting` adds the store to its one transaction. The imported checklist lives in `chrome.storage.local` under its own key `coachChecklist`, beside settings; `Settings` gains `coach: { enabled: boolean; provider: ChatProviderId }`.
- **Rationale**: the record is meeting history (constitution: IndexedDB, deleted with the meeting, real deletion); the checklist is configuration.
- **While running** the record holds the coach's turns, which repeat transcript lines. They are needed to rebuild the append-only conversation after a service-worker restart and are removed at the last check.

## R10 The key

- **Decision**: no new credential. `LocalChatKeySource.providerFor(coach.provider)` is used as Ask uses it; Coach's Settings group renders the existing `KeyBlock` for its provider. With Ask off, 017 hides `KeyBlock` under Questions; the Coach group shows it regardless.
- **Finding**: the comment on `ChatRequest.system` ("GROUNDING_PROMPT, byte-identical on every request") is reworded to cover the coach's instruction (022 R4 left this for the runtime).

## R11 Where slow patterns run

- **Decision**: `findSlips` and `checkConsent` run in the service worker's step. A pattern that is slow by construction can stall one beat; it cannot touch the offscreen document, which captures audio, or a panel. Import limits (200 characters a pattern, 100 entries) keep the common cases small. A pattern cannot be interrupted once running; that is accepted and recorded here.

## R12 After-call observations

- **Decision**: `src/core/coach/signals.ts`, pure, on the final settled lines. Share by words: host words over host plus other words, shown above 60% when identified lines hold at least 80% of all words. Questions: sentences ending in `?` on host lines, each timed at its line's start; bunched when there are at least six and more than half start in the first third of the span from the first to the last line of a named other party.
- **Rationale**: decision 127 asks for light signals after the call. Words are steadier than line durations, which the segment builder sets by pauses.

## R13 The e2e build

- **Decision**: `createFixtureChatProvider` gains coach scenarios chosen by the stored `e2eCoachScenario` (`ticks`, `slip`, `unreadable`, `fail`, `refused`). A coach request is recognised by its system text. The e2e build reads `e2eCoachBeatMs` and `e2eCoachSettleMs` from storage so a test does not wait 25 seconds for a line to settle and a beat to fall; production builds use the constants.

## R14 Copy

- Working strings are in [contracts/coach-ui.md](contracts/coach-ui.md). The validator's error texts (`src/core/coach/checklist.ts`) become on-screen text at import and go through the review with the rest (FR-053). Strings decided never to exist (a yes count, a talk share during the call, a close prompt, a score) go on the review's Delete list so the scanner fails if one is added.

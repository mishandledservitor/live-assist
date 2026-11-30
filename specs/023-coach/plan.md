# Implementation Plan: Coach, phase 2: the coach in the extension

**Branch**: `023-coach` (cut from `022-coach-proof`) | **Date**: 2026-11-26 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/023-coach/spec.md` (design decisions 122-130). Revised 2026-11-26 after red team round 1 (spec, last section): patterns run in stoppable workers (research R11), the record has one write path (R15), the limit is on readable answers with the last check outside it (R8). Revised again the same day after round 2, the last: the last check is made only in the Stop flow, within 20 seconds, never later and never while consent is held (R8); no stored status, one owner per field (R15, data-model.md); a mid-call match of the transcript question cannot switch Coach off by itself (R3); the limit is 360, the ceiling for 90 minutes.

## Summary

The coach's decisions stay where 022 proved them, in `src/core/coach/`. Four small changes are made there, each behind its own tests: checklist version 2 with due points (`checklist.ts`, new `due.ts`), the running consent state, yes from Start with only the heard-no safeguard (`checkHeardNo` in `consent.ts`, decisions 126 and 134), doubts beside ticks (`ticks.ts`), and the beat's step lifted out of the harness into a pure `session.ts` that the harness and the extension both run. Three pure modules are new: `view.ts` (what the strip draws), `signals.ts` (the two after-call observations) and `src/core/export/coach-record-file.ts`.

Around that core: `Settings.coach` and an imported checklist in `chrome.storage.local`; one new IndexedDB store, `coachRecords`, written by the service worker through one serialised read-modify-write path and deleted in the meeting's delete transaction; a matcher worker inside the offscreen document that runs the checklist's patterns under a time limit, and another started by the side panel for import, so that no pattern ever runs on the service worker's thread or the audio document's own; a 15-second beat sent by the offscreen document, with the matches, to the service worker, which runs the step, calls the chat provider through the existing `ChatCredentialSource` and replies with the view, which the offscreen document relays to panels on the `live` port; and in the side panel a Settings group, a tick box before Start, a variant of the consent reminder, a status dot, the strip above the transcript, and a download button. No new permission, host or dependency.

Details: [research.md](research.md), [data-model.md](data-model.md), [contracts/checklist-format.md](contracts/checklist-format.md), [contracts/coach-messages.md](contracts/coach-messages.md), [contracts/coach-ui.md](contracts/coach-ui.md), [contracts/coach-record-file.md](contracts/coach-record-file.md), [quickstart.md](quickstart.md).

## Technical Context

**Language/Version**: TypeScript strict, Node 24 LTS, pnpm.

**Primary Dependencies**: none new (WXT, React, `idb`).

**Storage**: IndexedDB `live-assist` version 5 (adds `coachRecords`); `chrome.storage.local` keys `settings` (gains `coach`) and `coachChecklist`.

**Testing**: Vitest unit (node) for the core, the service worker's coach session and commands, the offscreen beat and the protocol; Vitest dom for the Settings group, the start flow, the strip and the status dot; Vitest integration (fake-indexeddb) for the store, the upgrade from version 4 and deletion; Playwright e2e against the e2e build with the scripted transcription and chat fixtures; the copy scanner. The harness's own tests on the invented calls.

**Target Platform**: Chrome MV3: service worker, offscreen document, side panel.

**Project Type**: Browser extension (single project).

**Performance Goals**: a beat's local work in the service worker (reading the stores, the step, no checklist pattern) under 200 ms for a 90-minute meeting on the development machine; a pattern entry stopped at 100 ms; a transcription-key request answered within 100 ms whatever the matcher is doing (SC-011); the strip redraws only when a view arrives; the transcript's existing performance bounds unchanged.

**Constraints**: no checklist pattern is run in the service worker, on the offscreen document's main thread or on the side panel's main thread (a lint boundary allows `match.ts`, `compilePattern`, `patternMatches`, `parseChecklist`, `approvedLineClashes` and `stressCheck` only in the two worker files, `spikes/` and tests); every write of a coach record goes through `CoachRepo.update`, in the service worker only; no request is ever made for a meeting outside its run and its Stop flow. `src/core/coach/` stays platform-free and never imports `src/core/captions` (022 R12). `COACH_PROMPT` is not edited. The offscreen document reads no key. No coach text enters `src/core/export/transcript-file.ts`, `merged-transcript.ts` or `meeting-files.ts`. Real calls never enter the checkout (022 FR-023).

**Scale/Scope**: about 6 new core files and 4 changed; 3 new service-worker and offscreen files and 4 changed; 5 new panel components and about 8 changed files; 1 new store; about 20 new test files; 1 new invented call.

## Permission impact

None. No manifest, permission or host change: Coach calls the two chat hosts the manifest already lists, and the beat is a timer in the offscreen document, not an alarm.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Status | Evidence / notes |
|-----------|--------|------------------|
| I. Privacy & Consent | Pass: the owner answered all three points (1: Ask's provider, decision 130; 2: two switches, decision 131; 3: the reminder is left to the setting, decision 132, and Start follows the setting exactly with no step of Coach's own, decision 133) | Transcript text and notes go only to the user's selected chat provider, the one Ask uses, read at every send (decision 130; no amendment of the principle's wording is needed), on the terms the owner ruled (114, 115): off by default, ticked per meeting, shown in the status line, capped. Nothing is sent for a meeting that did not start with Coach ticked (126, 133); Coach has no step of its own, the user's reminder setting is followed exactly (132, 133), and the constitution's own line (a consent reminder on Start unless the user has turned it off) stands unamended. The key stays in `chrome.storage.local`, read only by the service worker; no message, log, record or file carries it. The record is local, in its own store, and deleted for real with the meeting. The disclosure gains Coach's sentence (FR-052). |
| II. Grounded Answers, Raw Records | Pass | Every tick, slip and doubt rests on a line id and shows that line's time as a link; a suggestion carries a line or `From your notes:`; an unidentified line ticks nothing and is never named. Nothing of the coach is written into a transcript or any transcript download; the doubts, which are the model's words, live only in the coach record and its own file, under a heading that says so. |
| III. Test-First with Fixtures | Pass | Every task writes its tests first. No test needs a meeting, a key or the network: the chat fixture provider answers coach requests by scenario. The real-call check is the owner's and is recorded as pass or fail with figures only. |
| IV. Degrade Visibly, Never Lose the Transcript | Pass, after red team round 1 | Coach's state is a status dot and a line in the strip for every failure (FR-046 to FR-048). The first plan broke this principle: patterns matched in the service worker could hold the thread that mints transcription keys. Now the service worker's step runs no checklist pattern; the patterns run in a worker the offscreen document can stop, off its own thread (FR-058, FR-059, research R11). A record that was not checked to the end of the call says so instead of reporting points as not done (FR-041). |
| V. Isolate the Fragile Edges | Pass | The provider is reached only through `ChatProvider` and `ChatCredentialSource`; Meet is recognised only through `isMeetCallUrl`; the core knows no vendor and no DOM. |
| VI. Smallest Useful v1 | Pass, with one point recorded below | Two settings, one stored file and one store, each required by an FR. No model picker, no checklist editor, no second checklist, no history across meetings. Still one user with their own keys; a rollout to several users is out of scope (decision 120). |

Re-check after design: unchanged.

## Complexity Tracking

| Point | Why it is accepted | Simpler alternative rejected because |
|---|---|---|
| Coach's default model differs from the constitution's stated chat default (`gpt-6-luna`) | The owner's ruling (122); the constitution's line describes Ask, which keeps its default | Luna missed 8 of 25 expected items and raised 5 false alarms in the proof |
| (Removed 2026-11-27.) The row for a Coach-only consent step at Start, whenever Coach is ticked whatever the reminder setting, is withdrawn: the owner answered "(a) Follow my setting exactly" (decision 133, superseding the spec author's addition to decision 132). With the reminder setting off Start asks nothing, with it on Start shows the ordinary reminder once; nothing is stricter than Principle I for a Coach meeting | None: Principle I's line (a consent reminder unless the user has turned it off) is honoured as written | The earlier step; it is gone |
| New settings and a new store (Principle VI) | Each is required: FR-001, FR-002, FR-006, FR-039 | Keeping the record in memory would lose it when the browser stops the service worker (FR-050) |
| The coach record holds the conversation (lines as sent) while the meeting runs | Needed to rebuild the append-only request after a service-worker restart; removed at the last check (FR-039) | Rebuilding from segments alone cannot reproduce earlier turns byte for byte once a line has been corrected, and a changed replay loses the provider's cache |

The row that read "Coach has its own provider choice, so two chat providers can be selected at once" was removed on 2026-11-27: the owner answered open point 1 with "(b) Coach uses Ask's provider" (decision 130), so Coach has no provider choice, one meeting's transcript goes to one provider, and Principle I's wording ("the user's selected chat model provider") stands unamended; no `/speckit-constitution` run is needed for it. What the answer leaves: the second row (Coach's model is not the chat default on OpenAI) is the owner's ruling 122 and now also holds when Ask is set to another OpenAI model; the chat provider is read at every send, so a change mid-meeting moves the next request to the new provider; and with Ask off the provider Coach uses is the chat provider setting, which 017 FR-003 hid under Questions while Ask is off: the owner's answer to point 2 ("(a) Two switches, both off by default", decision 131) keeps the amendments of 017 FR-003 and FR-004 and 003 FR-016, and the provider choice and its key block are shown whenever Ask or Coach is on, with the existing controls and strings. The consent reminder row was changed on 2026-11-27 by his answer to point 3 (decision 132): the forced reminder is reverted and the confirmation has its own step. No open point remains for the owner.

## Project Structure

### Documentation (this feature)

```text
specs/023-coach/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/checklist-format.md
├── contracts/coach-messages.md
├── contracts/coach-ui.md
├── contracts/coach-record-file.md
├── checklists/requirements.md
├── tasks.md
└── manual-check.md            # written by T030
```

### Source Code (repository root)

```text
src/core/coach/
├── checklist.ts        # changed: version 2, dueBy, closingMinute; split into parseChecklistShape and approvedLineClashes
├── due.ts              # new: due states of must-hit items
├── consent.ts          # changed: confirmedAtStart; takes matches, compiles nothing
├── never-say.ts        # changed: takes matches, compiles nothing
├── ticks.ts            # changed: doubts, the start tick, mustHitOverdue reads due.ts
├── record.ts           # new: CoachRecord and its counts (types, empty record)
├── session.ts          # new: prepareBeat, completeBeat, closeRecord
├── match.ts            # new: compile a checklist's patterns once, match lines (runs only in workers and in the harness)
├── import.ts           # new: the extension's import limits
├── signals.ts          # new: the two after-call observations
└── view.ts             # new: CoachRecord → CoachView
src/core/export/coach-record-file.ts          # new
src/core/settings/schema.ts                   # changed: Settings.coach
src/core/messaging/protocol.ts                # changed: contracts/coach-messages.md
src/storage/db.ts, meeting-repo.ts            # changed: version 5, delete, orphans
src/storage/coach-repo.ts                     # new: get, update (the one write path), listOpen
src/storage/coach-checklist-store.ts          # new
src/entrypoints/background/coach-session.ts   # new: one beat, the provider call
src/entrypoints/background/coach-commands.ts  # new: the panel's commands
src/entrypoints/background/meeting-control.ts, index.ts   # changed
src/entrypoints/offscreen/coach-beat.ts       # new: the 15-second clock and the relay
src/entrypoints/offscreen/coach-matcher.ts, coach-matcher.worker.ts   # new: the stoppable pattern worker
src/entrypoints/sidepanel/checklist-check.ts, checklist-check.worker.ts   # new: import validation off every shared thread
src/entrypoints/offscreen/host.ts, main.ts    # changed
src/providers/chat/fixture-provider.ts, src/entrypoints/background/e2e-chat-source.ts   # changed (e2e only)
src/entrypoints/sidepanel/coach-api.ts, hooks/useCoach.ts                # new
src/entrypoints/sidepanel/components/CoachSettings.tsx, CoachSwitch.tsx, CoachStrip.tsx, DownloadCoachRecord.tsx, coach.css   # new
src/entrypoints/sidepanel/components/Settings.tsx, ChatRetention.tsx, ConsentDialog.tsx, StartControls.tsx, StatusLine.tsx, PastTranscript.tsx   # changed
src/entrypoints/sidepanel/App.tsx, start-flow.ts, start-messages.ts, meeting-api.ts, status-view.ts, hooks/useLive.ts   # changed
spikes/lib/coach-replay.ts, coach-fake.ts     # changed: runs session.ts, reports due points
tests/fixtures/coach/checklist-v2.json, calls/call-06-next-step-at-end.*   # new, invented
```

**Structure Decision**: the same layers as Ask: decisions in `src/core`, the provider call and the stores in the service worker, the clock where the meeting lives, drawing in the panel. The one new idea is the relay of the view through the offscreen document, chosen so a panel needs no second connection (research R1).

## Order of work

0. T035 (the active tab's address in a real panel) and T036 (the owner's three answers, all given 2026-11-27) is done; T035 comes before T023.
1. The core changes and the harness (tasks T003 to T012, with T032's `match.ts` before T006; T037, the rate on a long real call, as soon as T009 is done): after these, `pnpm eval:coach --fixtures --dry-run` proves fix 2 and the unchanged ticks with no extension code written.
2. Stores, settings, protocol (T013 to T015), the record's write path (T034) and the import worker (T033).
3. The service worker, the matcher worker and the offscreen beat (T016 to T019, T032): after these the coach runs headless in the e2e build.
4. The panel (T020 to T027).
5. Copy review, e2e, records, the full check (T028 to T031).

The owner's harness run on `gpt-6.1-sol` after step 1 is worth doing before step 4 is built: it is the cheapest point to learn that the lifted step or the changed unreadable-answer rule moved the figures.

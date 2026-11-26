# Implementation Plan: Coach, phase 2: the coach in the extension

**Branch**: `023-coach` (cut from `022-coach-proof`) | **Date**: 2026-11-26 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/023-coach/spec.md` (design decisions 122-129).

## Summary

The coach's decisions stay where 022 proved them, in `src/core/coach/`. Four small changes are made there, each behind its own tests: checklist version 2 with due points (`checklist.ts`, new `due.ts`), the confirmation at Start as the first consent state (`consent.ts`), doubts beside ticks (`ticks.ts`), and the beat's step lifted out of the harness into a pure `session.ts` that the harness and the extension both run. Three pure modules are new: `view.ts` (what the strip draws), `signals.ts` (the two after-call observations) and `src/core/export/coach-record-file.ts`.

Around that core: `Settings.coach` and an imported checklist in `chrome.storage.local`; one new IndexedDB store, `coachRecords`, written by the service worker and deleted in the meeting's delete transaction; a 15-second beat sent by the offscreen document to the service worker, which runs the step, calls the chat provider through the existing `ChatCredentialSource` and replies with the view, which the offscreen document relays to panels on the `live` port; and in the side panel a Settings group, a tick box before Start, a variant of the consent reminder, a status dot, the strip above the transcript, and a download button. No new permission, host or dependency.

Details: [research.md](research.md), [data-model.md](data-model.md), [contracts/checklist-format.md](contracts/checklist-format.md), [contracts/coach-messages.md](contracts/coach-messages.md), [contracts/coach-ui.md](contracts/coach-ui.md), [contracts/coach-record-file.md](contracts/coach-record-file.md), [quickstart.md](quickstart.md).

## Technical Context

**Language/Version**: TypeScript strict, Node 24 LTS, pnpm.

**Primary Dependencies**: none new (WXT, React, `idb`).

**Storage**: IndexedDB `live-assist` version 5 (adds `coachRecords`); `chrome.storage.local` keys `settings` (gains `coach`) and `coachChecklist`.

**Testing**: Vitest unit (node) for the core, the service worker's coach session and commands, the offscreen beat and the protocol; Vitest dom for the Settings group, the start flow, the strip and the status dot; Vitest integration (fake-indexeddb) for the store, the upgrade from version 4 and deletion; Playwright e2e against the e2e build with the scripted transcription and chat fixtures; the copy scanner. The harness's own tests on the invented calls.

**Target Platform**: Chrome MV3: service worker, offscreen document, side panel.

**Project Type**: Browser extension (single project).

**Performance Goals**: a beat's local work (reading the stores, the step) under 200 ms for a 60-minute meeting on the development machine; the strip redraws only when a view arrives; the transcript's existing performance bounds unchanged.

**Constraints**: `src/core/coach/` stays platform-free and never imports `src/core/captions` (022 R12). `COACH_PROMPT` is not edited. The offscreen document reads no key. No coach text enters `src/core/export/transcript-file.ts`, `merged-transcript.ts` or `meeting-files.ts`. Real calls never enter the checkout (022 FR-023).

**Scale/Scope**: about 6 new core files and 4 changed; 3 new service-worker and offscreen files and 4 changed; 5 new panel components and about 8 changed files; 1 new store; about 20 new test files; 1 new invented call.

## Permission impact

None. No manifest, permission or host change: Coach calls the two chat hosts the manifest already lists, and the beat is a timer in the offscreen document, not an alarm.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Status | Evidence / notes |
|-----------|--------|------------------|
| I. Privacy & Consent | Pass, with three points recorded below | Transcript text and notes go only to a chat provider the user chose, on the terms the owner ruled (114, 115): off by default, ticked per meeting, shown in the status line, capped. Nothing is sent without the confirmation at Start (126); the reminder cannot be skipped while Coach is ticked. The key stays in `chrome.storage.local`, read only by the service worker; no message, log, record or file carries it. The record is local, in its own store, and deleted for real with the meeting. The disclosure gains Coach's sentence (FR-052). |
| II. Grounded Answers, Raw Records | Pass | Every tick, slip and doubt rests on a line id and shows that line's time as a link; a suggestion carries a line or `From your notes:`; an unidentified line ticks nothing and is never named. Nothing of the coach is written into a transcript or any transcript download; the doubts, which are the model's words, live only in the coach record and its own file, under a heading that says so. |
| III. Test-First with Fixtures | Pass | Every task writes its tests first. No test needs a meeting, a key or the network: the chat fixture provider answers coach requests by scenario. The real-call check is the owner's and is recorded as pass or fail with figures only. |
| IV. Degrade Visibly, Never Lose the Transcript | Pass | Coach's state is a status dot and a line in the strip for every failure (FR-046 to FR-048). The coach runs in the service worker and reads the stores; capture, transcription and the writing of segments stay in the offscreen document and do not wait on it (FR-049). |
| V. Isolate the Fragile Edges | Pass | The provider is reached only through `ChatProvider` and `ChatCredentialSource`; Meet is recognised only through `isMeetCallUrl`; the core knows no vendor and no DOM. |
| VI. Smallest Useful v1 | Pass, with one point recorded below | Two settings, one stored file and one store, each required by an FR. No model picker, no checklist editor, no second checklist, no history across meetings. Still one user with their own keys; a rollout to several users is out of scope (decision 120). |

Re-check after design: unchanged.

## Complexity Tracking

| Point | Why it is accepted | Simpler alternative rejected because |
|---|---|---|
| Coach has its own provider choice, so two chat providers can be "selected" at once (Principle I names "the user's selected chat model provider") | Decision 116 gives Coach its own provider and key entry, and Coach must work with Ask off. Both are providers the user chose and keyed; no new destination is possible (FR-018, FR-055) | Sharing Ask's provider would tie Coach to a setting that 017 hides when Ask is off |
| Coach's default model differs from the constitution's stated chat default (`gpt-6-luna`) | The owner's ruling (122); the constitution's line describes Ask, which keeps its default | Luna missed 8 of 25 expected items and raised 5 false alarms in the proof |
| The reminder is forced on while Coach is ticked, although Principle I lets the user turn it off | It is stricter than the principle, never looser (126) | Honouring the setting would let Coach start with no confirmation |
| New settings and a new store (Principle VI) | Each is required: FR-001, FR-002, FR-006, FR-039 | Keeping the record in memory would lose it when the browser stops the service worker (FR-050) |
| The coach record holds the conversation (lines as sent) while the meeting runs | Needed to rebuild the append-only request after a service-worker restart; removed at the last check (FR-039) | Rebuilding from segments alone cannot reproduce earlier turns byte for byte once a line has been corrected, and a changed replay loses the provider's cache |

None of these changes a principle's text, so no constitution amendment is proposed. The first row is the one the owner should look at.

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
├── checklist.ts        # changed: version 2, dueBy, closingMinute
├── due.ts              # new: due states of must-hit items
├── consent.ts          # changed: confirmedAtStart
├── ticks.ts            # changed: doubts, the start tick, mustHitOverdue reads due.ts
├── record.ts           # new: CoachRecord and its counts (types, empty record)
├── session.ts          # new: prepareBeat, completeBeat, closeRecord
├── import.ts           # new: the extension's import limits
├── signals.ts          # new: the two after-call observations
└── view.ts             # new: CoachRecord → CoachView
src/core/export/coach-record-file.ts          # new
src/core/settings/schema.ts                   # changed: Settings.coach
src/core/messaging/protocol.ts                # changed: contracts/coach-messages.md
src/storage/db.ts, meeting-repo.ts            # changed: version 5, delete, orphans
src/storage/coach-repo.ts                     # new
src/storage/coach-checklist-store.ts          # new
src/entrypoints/background/coach-session.ts   # new: one beat, the provider call
src/entrypoints/background/coach-commands.ts  # new: the panel's commands
src/entrypoints/background/meeting-control.ts, index.ts   # changed
src/entrypoints/offscreen/coach-beat.ts       # new: the 15-second clock and the relay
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

1. The core changes and the harness (tasks T003 to T012): after these, `pnpm eval:coach --fixtures --dry-run` proves fix 2 and the unchanged ticks with no extension code written.
2. Stores, settings, protocol (T013 to T015).
3. The service worker and the offscreen beat (T016 to T019): after these the coach runs headless in the e2e build.
4. The panel (T020 to T027).
5. Copy review, e2e, records, the full check (T028 to T031).

The owner's harness run on `gpt-6.1-sol` after step 1 is worth doing before step 4 is built: it is the cheapest point to learn that the lifted step or the changed unreadable-answer rule moved the figures.

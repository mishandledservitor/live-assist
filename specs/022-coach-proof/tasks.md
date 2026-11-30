# Tasks: Coach, phase 1: prove it on replayed calls

**Input**: Design documents from `specs/022-coach-proof/` (spec.md, plan.md, research.md, data-model.md, contracts/, quickstart.md)

**Tests**: required (constitution III, CLAUDE.md standing rule 9). Every implementation task follows a test task whose test was run and seen failing for the right reason.

**Format**: `- [ ] [ID] [P?] [Story] Description`

## Phase 1: Setup

- [X] T001 Confirm the baseline: run `pnpm test` on the branch before any code change and note the result (no file changes). 2026-11-26: 3,567 passed, 4 skipped, 5 failed, all five timing bounds in tests/unit/core/export/merged-transcript-speed.test.ts and tests/unit/sidepanel/transcript-perf.test.tsx on a busy machine, on unchanged main code
- [X] T002 Amend 003 FR-017, 008 FR-015 and FR-016 and 017 FR-002 for Coach, and record decisions 114-121 in .specify/memory/design-decisions.md (FR-022)

## Phase 2: Foundational

**Purpose**: what every story reads: the checklist, the lines, the lint boundary.

- [X] T003 [P] Write a failing case in tests/unit/lint/boundaries.test.ts: `src/core/coach/__probe__.ts` may not import `src/core/captions`, `chrome`, `fetch` or a chat SDK
- [X] T004 Add `src/core/coach/**` to the captions block in eslint.config.js (research R12)
- [X] T005 [P] Write failing tests in tests/unit/core/coach/checklist.test.ts: a valid file is returned whole; every refusal of contracts/checklist-format.md is reported, several at once; nothing is partly accepted
- [X] T006 Implement `parseChecklist` and the types in src/core/coach/checklist.ts (the approved-lines rule arrives with T014)
- [X] T007 [P] Write failing tests in tests/unit/core/coach/lines.test.ts: `speakerRole` for Meet's self label, a caption name, an override to the user's name, `Others` and a pending line; `settledLines` keeps only lines past the 10-second deadline and not pending, in transcript order; `lineRef` for a line and a split piece; the rendered line
- [X] T008 Implement src/core/coach/lines.ts (research R1-R3)

**Checkpoint**: a checklist can be read and a meeting's settled lines listed with who spoke.

## Phase 3: User Story 3 - Nothing is read by AI before the other party agrees (Priority: P1)

**Goal**: the local consent check and the must-hit clock.

**Independent Test**: tests/unit/core/coach/consent.test.ts passes with no model and no network.

- [X] T009 [P] [US3] Write failing tests in tests/unit/core/coach/consent.test.ts: waiting, asked, yes, no, unclear; "no problem" is a yes; yes and no together is unclear; an unidentified line is skipped; the host asking again resets; the host's ruling settles unclear; a host line never answers; a relabelled line changes the outcome on recomputation
- [X] T010 [US3] Implement src/core/coach/consent.ts (research R8)

## Phase 4: User Story 4 - A slip is caught without a model (Priority: P2)

**Goal**: figures as words, the matcher, and the approved-lines refusal.

**Independent Test**: tests/unit/core/coach/numbers.test.ts and never-say.test.ts.

- [X] T011 [P] [US4] Write failing tests in tests/unit/core/coach/numbers.test.ts: units, teens, tens, "twenty one", "twenty-one", words inside other words untouched ("often", "someone")
- [X] T012 [US4] Implement src/core/coach/numbers.ts (research R6)
- [X] T013 [P] [US4] Write failing tests in tests/unit/core/coach/never-say.test.ts: a slip in digits and in words on a host line; none on the other party's or an unidentified line; the correct figure carried; once per entry per line; a described entry is never matched locally; and in checklist.test.ts: a pattern matching an approved line is a refusal naming both
- [X] T014 [US4] Implement src/core/coach/never-say.ts and the approved-lines rule in src/core/coach/checklist.ts (research R7)

## Phase 5: User Story 2 - The coach is right about who said what (Priority: P1)

**Goal**: the request, the answer parser and the tick rules.

**Independent Test**: tests/unit/core/coach/request.test.ts, answer.test.ts and ticks.test.ts.

- [X] T015 [P] [US2] Write failing tests in tests/unit/core/coach/request.test.ts: the first turn carries the checklist block, the host's name and the lines with references; the consent item and pattern entries are not listed; a later turn carries only new and changed lines; earlier turns replay byte for byte; a changed line is sent again under the same reference; the brief travels as notes once and again when replaced; the re-judge question; no request without a yes, and none with nothing new
- [X] T016 [US2] Implement src/core/coach/prompt.ts and src/core/coach/request.ts (contracts/coach-request.md)
- [X] T017 [P] [US2] Write failing tests in tests/unit/core/coach/answer.test.ts: a plain object; a fenced object; prose around it; not JSON; wrong types dropped and counted; a bad line reference dropped; a suggestion of 20 words dropped; a suggestion with neither a line nor the notes mark dropped
- [X] T018 [US2] Implement src/core/coach/answer.ts
- [X] T019 [P] [US2] Write failing tests in tests/unit/core/coach/ticks.test.ts: a valid tick; the host's line never ticks the other party's item; an unidentified line ticks nothing; a reference never sent ticks nothing; the consent item is never ticked by an answer; a tick stays when a later answer omits it; a relabelled, corrected or split line withdraws its tick and queues the item; a re-judged item ticks again on a valid line; a judged slip needs a host line; the must-hit clock starts at the first named other party and reports an item open two minutes later
- [X] T020 [US2] Implement src/core/coach/ticks.ts

**Checkpoint**: the whole core passes on hand-built lines.

## Phase 6: User Story 1 - Replay a call and read how the coach did (Priority: P1)

**Goal**: the invented calls, the harness and the score file.

**Independent Test**: tests/unit/spikes/coach-replay.test.ts on tests/fixtures/coach with the fake provider.

- [X] T021 [P] [US1] Write the invented checklist tests/fixtures/coach/checklist.json and five invented calls with label files in tests/fixtures/coach/calls/ (FR-021): a host's "yes" beside the other party's item and a hand correction after settling; a late label, a wrong name first, a line that stays unidentified and a split; a slip spoken as words; the other party declines; two lines in one second and an unclear answer the host settles
- [X] T022 [P] [US1] Write failing tests in tests/unit/spikes/coach-replay.test.ts for the pure parts: the transcript parser (two lines in one second keep their order, a non-matching file is refused), label loading (a quote or time that does not match its line is an error), the path guard (inside the checkout, through a link, a missing folder under it, the main checkout from a worktree file), argument parsing
- [X] T023 [US1] Implement those parts in spikes/lib/coach-replay.ts
- [X] T024 [P] [US1] Write failing tests in tests/unit/spikes/coach-replay.test.ts for the replay: on each invented call with the fake provider the expected ticks, delays, false ticks and slips; no request before a yes; none on the declined call; a line is never sent before its deadline; never two requests in flight; the same seed gives the same score; a provider failure is recorded and the next beat goes on; the fake's scripted wrong answers are refused by the tick rules
- [X] T025 [US1] Implement spikes/lib/coach-fake.ts and the simulation, beat loop and scoring in spikes/lib/coach-replay.ts (research R9, R11)
- [X] T026 [US1] Add spikes/coach-replay.ts (the CLI of contracts/replay-harness.md) and the `eval:coach` script in package.json; run it with `--fixtures --dry-run --speed 0` to an output folder outside the repo and with a path inside the repo (refused)

## Phase 7: Polish & Cross-Cutting

- [X] T027 Add the harness to spikes/README.md (privacy rules, the commands) and to the Commands list in CLAUDE.md
- [X] T028 Run `pnpm lint`, `pnpm typecheck` and `pnpm test`; fix what this feature broke. 2026-11-26, last run: lint and typecheck clean; 3,764 passed, 4 skipped, 3 failed, all three timing bounds in tests/unit/core/export/merged-transcript-speed.test.ts and tests/unit/sidepanel/transcript-perf.test.tsx, files this feature does not touch, which fail the same way on unchanged main on this machine under load (T001); this feature's own 271 tests pass
- [X] T029 Update ROADMAP.md, CLAUDE.md Current status and this file's ticks

## Dependencies

- T004 after T003; T006 after T005; T008 after T007.
- Phase 3 needs T008. Phase 4 needs T006 and T008. Phase 5 needs T006, T008, T010 and T014.
- Phase 6 needs every earlier phase. T023 before T025; T025 before T026.
- No task changes `src/entrypoints/`, `src/storage/`, `src/providers/` or any user-visible string (FR-024), so no copy-review entry and no e2e change is due.

## Not in these tasks

The owner's real run of the harness (manual-check.md) and everything listed under "Open, for a later feature" in the spec.

## Added during implementation

- [X] T030 [US1] Failing tests first, then code, in tests/unit/spikes/coach-replay.test.ts and spikes/lib/coach-replay.ts: a missed label may be marked unsure and any label may carry a note (`{ "missed": true, "unsure": true, "note": "…" }`); a line a download already labels `Others` stays unidentified in the replay and is never used as the wrong name

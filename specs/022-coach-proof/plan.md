# Implementation Plan: Coach, phase 1: prove it on replayed calls

**Branch**: `022-coach-proof` | **Date**: 2026-11-26 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/022-coach-proof/spec.md` (design decisions 114-121).

## Summary

A new platform-free folder, `src/core/coach/`, holds everything the coach decides without a browser: the checklist format and its validator, spoken-number normalisation and the never-say matcher, the speaker role and settled-line filter, the local consent check, the coach's append-only request (built like Ask's `buildContext`, with a line reference per line), the parser for the model's JSON answer, and the tick rules. A Node harness, `pnpm eval:coach` (`spikes/coach-replay.ts` and `spikes/lib/coach-replay.ts`, modelled on `eval:ask`), reads `[mm:ss] Name: text` transcripts and their label files from a folder outside the repo, replays each on a virtual call clock with simulated label settling, drives the core on a 15-second beat, calls the chat provider through `createChatProvider` with the key from the shell (or a fake provider with `--dry-run`), and writes a score file to an output folder outside the repo. Five invented calls and an invented checklist under `tests/fixtures/coach/` carry the hard cases; the harness's tests run on them with the fake provider. Nothing under `src/entrypoints/`, `src/storage/` or `src/providers/` changes, so the built extension is unchanged.

Details: [research.md](research.md), [data-model.md](data-model.md), [contracts/checklist-format.md](contracts/checklist-format.md), [contracts/coach-request.md](contracts/coach-request.md), [contracts/replay-harness.md](contracts/replay-harness.md), [quickstart.md](quickstart.md).

## Technical Context

**Language/Version**: TypeScript strict, Node 24 LTS, pnpm.

**Primary Dependencies**: none new. The harness uses `tsx` and the existing chat adapters.

**Storage**: none. The harness reads and writes plain files in folders given on the command line.

**Testing**: Vitest unit (node): `tests/unit/core/coach/*.test.ts` for the core, `tests/unit/spikes/coach-replay.test.ts` for the harness library on the committed fixtures with the fake provider, `tests/unit/lint/boundaries.test.ts` for the new lint boundary. No dom, integration or e2e test changes: no screen, store or built file changes.

**Target Platform**: the core runs anywhere (it is linted as `src/core`); the harness runs in Node on the developer's machine.

**Project Type**: Browser extension (single project); this feature touches only its core library and a developer tool.

**Performance Goals**: none for users. The matcher and the filter are linear in the lines given.

**Constraints**: `src/core/coach/` uses no `chrome`, DOM, `fetch`, `WebSocket`, storage or outer-layer import and never imports `src/core/captions` (kept captions stay out of anything sent to a model, decision 72). The harness never reads a key from a file, never writes inside the checkout, and refuses an input or output path inside it. No real call or anything derived from one is written in the checkout (FR-023).

**Scale/Scope**: about 9 new core files, 3 harness files, 9 test files, 11 fixture files; 1 line in `package.json`, 1 block in `eslint.config.js`.

## Permission impact

None. No manifest, permission or host change.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Status | Evidence / notes |
|-----------|--------|------------------|
| I. Privacy & Consent | Pass | The built extension sends nothing new: this feature has no runtime. The harness sends transcript lines only to the chat provider chosen on the command line, with a key from the shell, and only when a person runs it; its fake-provider mode sends nothing. Consent is checked locally and gates every request (FR-003, FR-004). The three rules a runtime Coach would break are amended in their own text with the owner's rulings (decisions 114-116) before any runtime exists. No key is read from or written to a file; fixtures hold no key. Real calls never enter the checkout (decision 121). |
| II. Grounded Answers, Raw Records | Pass | Every tick, slip and risk rests on a line id; a line with no confirmed speaker is sent as unidentified and can tick nothing; the model's answer is never written into a transcript. A suggestion must carry a line reference or the notes mark, or it is dropped. |
| III. Test-First with Fixtures | Pass | Each task's test is written and seen failing first. No test needs a meeting, a key or the network: the fake provider answers from the labels. The real-call check is the owner's run of the harness, recorded in `manual-check.md` as pass or fail with a date and nothing about the call. |
| IV. Degrade Visibly, Never Lose the Transcript | Pass | Nothing in capture, transcription or storage is touched. In the harness a failed provider call is recorded in the score file and the next beat goes on. |
| V. Isolate the Fragile Edges | Pass | The harness reaches the vendors only through `ChatProvider`; the core knows no vendor and no platform DOM. |
| VI. Smallest Useful v1 | Pass, with one item recorded | Only what the proof needs is built: no setting, no store, no UI. Rolling Coach out to several hosts would exceed v1; it is not built or planned here and is recorded as the owner's open decision (120). |

Re-check after design: unchanged. No deviation, so the Complexity Tracking table is empty.

## Project Structure

### Documentation (this feature)

```text
specs/022-coach-proof/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/checklist-format.md
├── contracts/coach-request.md
├── contracts/replay-harness.md
├── checklists/requirements.md
├── tasks.md
└── manual-check.md
```

### Source Code (repository root)

```text
src/core/coach/
├── checklist.ts      # format, parseChecklist (validator)
├── numbers.ts        # figures spoken as words → digits
├── never-say.ts      # local pattern matcher
├── lines.ts          # speaker role, settled-line filter, line reference
├── consent.ts        # local consent check
├── prompt.ts         # the fixed instruction and block headers
├── request.ts        # append-only coach conversation → ChatRequest
├── answer.ts         # parser for the model's JSON answer
└── ticks.ts          # tick rules, re-judging, must-hit clock
spikes/
├── coach-replay.ts           # CLI: pnpm eval:coach
└── lib/
    ├── coach-replay.ts       # transcript parser, simulation, beat loop, scoring, path guard
    └── coach-fake.ts         # fake ChatProvider answering from the labels
tests/unit/core/coach/*.test.ts
tests/unit/spikes/coach-replay.test.ts
tests/fixtures/coach/checklist.json
tests/fixtures/coach/calls/*.txt + *.labels.json
```

**Structure Decision**: the core goes in `src/core/coach/` because the runtime feature will use the same functions from the offscreen document and the service worker; the harness stays in `spikes/` beside `eval:ask`, outside the extension bundle.

## Complexity Tracking

No deviation to justify.

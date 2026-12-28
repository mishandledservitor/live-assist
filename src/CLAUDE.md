# Working on the code

Read this before planning, writing, testing or reviewing code here. The standing rules are in [`../CLAUDE.md`](../CLAUDE.md) and apply too.

## Conventions

- **User-facing copy embodies, never announces** (the copy rule; specs call it "embody-dont-announce"). Every string a user sees (panel, settings, status, errors, pages) is checked against these tells and a line that matches one is cut unless removing it loses something the reader needs:
  - it names the frame or stance of the screen instead of taking it ("Built around how you work");
  - it narrates the screen or the reader's path ("Below you'll find…", "In this section…");
  - it explains the interface's own logic ("We put this first because…");
  - it duplicates something already visible on the same screen;
  - it reassures or encourages ("You're all set!") — a real fact inside it is kept as a plain statement ("Changes save automatically");
  - it names the mechanism ("model", "prompt", "algorithm") where the user only cares what happens.
  Always kept: titles and one-line descriptions of what something does, instructions, error and empty states that say what happened and what to do, accessible equivalents (labels for colour or icons), and required disclosures (consent, retention, AI). Deleted lines are not replaced by new explanatory text. Every new string is recorded in `specs/006-panel-redesign/copy-review.md`, and a scanner test enforces it. Adopted 2026-10-08 (design decisions 33, 86).

## Commands

Node per `.nvmrc` (24 LTS) and pnpm per `packageManager` (`corepack enable`).

```sh
pnpm install                 # also runs `wxt prepare` (generates .wxt/ types)
pnpm dev                     # WXT dev server with a live-reloading Chrome
pnpm build                   # production extension → .output/chrome-mv3 (load unpacked)
pnpm build:e2e               # e2e mode → .output/chrome-mv3-e2e (used by Playwright)
pnpm build:spike             # spike mode → .output/chrome-mv3-spike (adds the dev-only spike recorder)
pnpm lint                    # ESLint (type-aware) + Prettier check; `pnpm format` to fix
pnpm typecheck               # wxt prepare && tsc --noEmit
pnpm test                    # Vitest projects: unit (node), dom (jsdom, *.test.tsx), integration (fake-indexeddb)
pnpm exec vitest run <path>  # one file
pnpm test:e2e                # Playwright against .output/chrome-mv3-e2e (run build:e2e first)
pnpm spike:echo [dir]        # Spike A scorer (needs ELEVENLABS_API_KEY in the shell, never a file); see spikes/README.md
pnpm spike:language [dir]    # Spike B scorer (same key rule); see spikes/README.md
pnpm eval:coach --fixtures --dry-run --speed 0 --output <folder outside the repo>   # 022 coach replay on the invented calls; real calls and scores never enter the repo, see spikes/README.md
codegraph sync               # refresh the local CodeGraph index (.codegraph/, gitignored)
```

## Structure

- `src/entrypoints/` — WXT entrypoints: `background/` (service worker: start/stop orchestration, token minting for the offscreen document), `sidepanel/` (React UI), `offscreen/` (runs the meeting: audio, sockets, DB writes, live port; it has only `chrome.runtime`, no `chrome.storage`), `mic-permission/`. Only place `chrome.*` is wired up.
- `src/core/` — platform-free logic (transcript model and segment builder, `MeetingRuntime`, transcription provider contract, status, settings, platform adapter contract, message protocol). ESLint forbids `chrome`, DOM, WebSocket, `fetch`, `idb` and outer-layer imports here.
- `src/providers/` — transcription provider (ElevenLabs realtime + fixture fake) and credential source; the only code that knows vendor wire protocols.
- `src/audio/` — PCM conversion, AudioWorklet, capture and playback.
- `src/storage/` — IndexedDB (`idb`) meeting repo and `chrome.storage.local` settings store.
- Coach (023): `src/core/coach/` (checklist format, matching, ticks, never-say, consent, the record and its view; patterns run only in workers that can be stopped, an ESLint boundary), `src/entrypoints/background/coach-*.ts` (the beat, the Stop flow, the one write path for the record), `src/entrypoints/offscreen/coach-*.ts` (the clock and the matcher worker), `src/entrypoints/sidepanel/components/Coach*.tsx` (Settings group, `Coach this call`, the strip, the record download), `src/storage/coach-*.ts` (the checklist, the `coachRecords` store since DB version 5), `src/providers/chat/fixture-coach.ts` (scripted answers, e2e builds only). Ask and Coach are both off on a new install (decision 131).
- `spikes/` — user-run Spike A/B harnesses (Node, via `tsx`); `spikes/data/` is gitignored and holds real audio and raw results. `eval:coach` (022) is the exception: it reads and writes only outside the checkout, and nothing from a real call goes in `spikes/data/` or anywhere else here (decision 121).
- `tests/unit|integration|contract|e2e` — Vitest and Playwright; `tests/fixtures/` holds ElevenLabs JSONL sequences and synthetic audio; `tests/support/` holds fakes.
- `specs/NNN-*/` — Spec Kit feature folders; manual-check records live there.

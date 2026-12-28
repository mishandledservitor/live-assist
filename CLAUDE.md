# live-assist

## What this repo is

A live meeting assistant: it transcribes a Google Meet, Zoom or Microsoft Teams meeting in real time via the ElevenLabs realtime speech-to-text API, uses context from the browser to help attribute speech to speakers, and lets the user ask questions of the transcript so far in a chat panel — to catch up after drifting off, or to get something explained. Requirements and design live in `.specify/memory/constitution.md`, `.specify/memory/design-decisions.md` and `specs/`.

## Where to look

Read the file before you do the thing.

| Before you | Read |
|---|---|
| plan, write, test or review code, or change any text a user sees | [`src/CLAUDE.md`](src/CLAUDE.md): the copy rule, the commands, the structure |
| merge a branch or cut a release | [`RELEASING.md`](RELEASING.md) |
| pick up work, or commit (rule 5) | [`STATUS.md`](STATUS.md): what is built, owed and open |
| run a red team | [`.claude/red-team-traps.md`](.claude/red-team-traps.md) |
| drain the inbox, or add a section to this file | [`.claude/README.md`](.claude/README.md) |

## Standing rules

Binding on any agent working in this repo. These are process rules, not project conventions. **This file is the only source of truth for them.** Delete one only deliberately, never because it looks like unused scaffolding.

1. **No agent memory.** Never rely on assistant-side memory, per-project memory files, or recall from a previous session. Everything durable lives in the repo: this file, `CHANGELOG.md`, `.specify/memory/constitution.md` and `specs/`. If something is worth remembering, write it here in the same turn you learn it. If a memory and the repo disagree, the repo wins.
2. **Spec Kit governs all development.** Every feature flows through `/speckit-specify` → (`/speckit-clarify` as needed) → `/speckit-plan` → `/speckit-tasks` → (`/speckit-analyze` / `/speckit-checklist` as needed) → `/speckit-implement`. No production code is written outside a spec'd, planned, tasked feature. The constitution outranks this file on anything about the code itself; these standing rules govern process and agent behaviour.
3. **All development happens on a worktree.** Never write code, tests, specs, or plans on a checkout of the main branch. Create a worktree with its own branch and work there. Only *repo management* belongs outside a worktree: opening and merging PRs, reviewing, tagging, releases, branch cleanup, and reading. If you notice you are about to edit a file on main, stop and make a worktree first.
4. **Commit every round.** Each round — one user request plus its completion — ends with a git commit of whatever that round changed, without waiting to be asked. This includes Spec Kit artifacts (`spec.md`, `plan.md`, `tasks.md`). Stage specific paths, never `-A`; review what's staged first; new commits only (no `--amend` unless asked); no force-push. A pure Q&A round that changes no files has nothing to commit.
5. **Refresh `Current status` before each commit.** Update the "Current status" section below — including its `Last updated:` date — to match reality as part of the same commit, so the summary can never drift from the repo.
6. **Context & delegation.** Keep long sessions clean: hand work that would produce large exploratory output (broad searches, file dumps, log reads) or that can run on its own to a subagent, and keep only its conclusion in the main conversation. Dispatch a **worktree** subagent per phase whenever a phase is self-contained enough to run independently (its own branch, its own test run). Typical split: one worktree per Spec Kit phase, or per independent task group in `tasks.md`. Skip it when the phase is a few lines, or when phases touch the same files and would conflict on merge.
7. **Don't narrate no-ops.** A check that came back empty doesn't need a line of output. Report what you did and what the user has to decide. In particular, with no `.specify/extensions.yml` every `/speckit-*` hook check is a guaranteed no-op — skip it silently.
8. **CodeGraph is mandatory.** [CodeGraph](https://github.com/colbymchenry/codegraph) indexes the codebase into a knowledge graph so agents get call paths and impact analysis in one tool call. Once there is code to index: install the CLI if missing (`npm i -g @colbymchenry/codegraph`), run `codegraph install` once to wire the agent's MCP config, then `codegraph init` in the repo root. Use `codegraph sync` if it needs a manual nudge. Once a `.codegraph/` index exists, use `codegraph_explore` for architecture, call-flow, or impact-analysis questions instead of manual exploration.
9. **True TDD — red, green, refactor.** No production code without a failing test first. For every unit of work: write a test that fails for the right reason (red), write the minimum code to make it pass (green), then clean up with the tests still green (refactor). This happens inside `/speckit-implement`: each task's test is written and shown failing before that task's implementation is written.
10. **Spec Kit and TDD apply whatever door the work came in by** — a queued task, an email, a chat message, or the user typing at a session directly. Act on what is genuinely urgent, then spec and test the build rather than implementing straight out of an inbox. The only exception is a small, reversible, non-shipping change — a typo, a comment, a note. If a user can see the behaviour change, it is spec'd and tested.
11. **Never hard-wrap text meant for a human to read.** No fixed-column line breaks in UI copy, generated reports, chat messages, docs prose, or commit-message bodies — one paragraph is one line, and the device does the wrapping. This does not touch code: source lines, `<pre>` blocks, ASCII tables, and fixed-width terminal output stay as they are.
12. **Never touch a `.env` file without asking the user.** Not to untrack it, delete it, move it, or rewrite it. Report what you found, say what reads the file, and ask. Reading one to classify a key is allowed, changing one is not, and no value ever appears in a report, a commit message, or a prompt. Before removing any file to satisfy a guard, ask what reads it — some builds (e.g. Vite) inline values from a tracked `.env` at build time, and removing it ships a broken build.
13. **Check, don't ask, and no question box.** Find out what you can yourself (CI status, a PR's state, build results) instead of asking the user, and ask the questions that remain in plain text: never in the app's end-of-turn question box with buttons (owner, 2026-11-03).

## Current status

Kept in [`STATUS.md`](STATUS.md), including its `Last updated:` date. Rule 5 means that file; write no status here.

## Repo files

- `.claude/skills/` holds only the Spec Kit `speckit-*` skills (see `THIRD_PARTY_NOTICES.md`). The rules in this file are complete without any other skill; personal skills and local notes are gitignored (decisions 82, 86).
- `.claude/settings.local.json` is gitignored — commit it only to deliberately share config across machines.
- Licence: MIT (`LICENSE`, decision 81). Third-party files: `THIRD_PARTY_NOTICES.md`. The history before 1.0.0 is not public: pull-request numbers, commit hashes and branch names in the logs and specs belong to it.

## Inbox

New corrections and things worth remembering (rule 1) go here, one dated bullet each, in the turn they are learned. Do not stop to place them. They are filed when a feature is merged, with the steps in [`.claude/README.md`](.claude/README.md).

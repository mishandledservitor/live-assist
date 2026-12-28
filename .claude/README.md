# .claude/

Local Claude Code config for this repo. Nothing here is required to start — this file just says where things go so the "do I need to create these?" question doesn't recur in every new repo.

- **`launch.json`** — dev-server / preview config. Not shipped empty: `/run` and the preview tooling create it when there's actually something to launch. Add it by hand if you prefer.
- **`agents/`** — opt-in subagents. Add one only for real multi-step delegation worth isolating. An agent should be bespoke and substantial — don't ship placeholders.
- **`skills/`** — opt-in reusable procedures. Same rule: add when a cross-session procedure is worth packaging, not before.
- **`settings.local.json`** — personal, machine-local permission allow-list. Gitignored by default; commit it only to deliberately share config across machines.
- **`worktrees/`** — harness-managed; gitignored.

## Draining the CLAUDE.md inbox

Do this each time a feature is merged into main. Rule changes are proposals: show the owner where each entry would go, and move it once the owner agrees. For each entry:

1. Look for a rule that already covers it, and read that rule's scope. If the rule is in the wrong place for the moment it is needed, move it there and do not add a copy. If it is there and failed because it asks for judgement, turn it into a count, a test or a script.
2. If the entry is a new rule that applies to every reply, add it to the standing rules in `CLAUDE.md` at the end of the list, because specs cite those rules by number. Otherwise put it in the file that is open when it applies ("Where to look" in `CLAUDE.md` lists them).
3. Write the rule as the instruction, its exception and one dated citation. The story goes in `.specify/memory/status-log.md`, word for word.
4. Delete the entry from the inbox.

## Sections CLAUDE.md gains only when they are real

Moved here from the end of `CLAUDE.md`. "Deep reference" is now real, under the name "Where to look". Recurring gotchas go in the inbox first.

```text
<!-- ─── Add the sections below only when each is REAL. An empty version of any of these is ceremony that rots — leave it out until true. ───

## Data model / API   schema or route list, once there is one
## Branch strategy    once there's a release process or more than one contributor
## Deep reference     Need | File routing table, once there are enough docs to route to
## Important notes    recurring gotchas — a lessons-learned LOG (add an entry once a mistake has actually recurred)
-->
```

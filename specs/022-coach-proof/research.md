# Research: Coach, phase 1 (022)

## R1 A line reference the model can cite

- **Decision**: every line in a coach request starts with a reference `L<seq>` or `L<seq>.w<k>`, the part of the line id after its last colon (`segmentId` is `${meetingId}:${stream}:${seq}`, a split piece adds `.w<k>`, `src/core/transcript/split.ts`). The rendered line is `L12 [00:31] Name: text`. The conversation's own record of sent lines maps a reference back to the full id.
- **Rationale**: the design's binding correction 4: times are to the second and two lines can start in the same second. The full id carries the meeting's UUID on every line; the reference is a few characters and needs no extra state because it is derived.
- **Alternatives**: the full segment id (many tokens per line, in every request); a running index kept by the coach (state that a split would have to renumber).

## R2 Settled means past the resolve deadline

- **Decision**: a line is given to the coach when `now >= endMs + RESOLVE_DEADLINE_MS` (10,000 ms, `src/core/speakers/attribution.ts`) and `labelPending` is not set. The constant is imported, not copied.
- **Rationale**: `speaker-attributor.ts` re-resolves a line until that deadline and a split can still happen until then; after it, only a correction by hand changes a line. So the coach sees each line once in the usual case, and re-judging is needed only for manual corrections.
- **Alternatives**: the 6-second settle timer (a label can still change and would cause ticks to flicker).

## R3 Who spoke

- **Decision**: `speakerRole(segment, meeting)` returns `host` when the display label is confirmed and is the user's own (Meet's self label, or a correction by hand to the meeting's user name), `other` when it is confirmed and not the user's, `unknown` otherwise. It reads the label through `displayLabel`, as every consumer does.
- **Rationale**: FR-010; a guess is never a name (constitution II). A line corrected by hand to the user's name counts as the host's.

## R4 The coach's conversation

- **Decision**: built like Ask's (`src/core/chat/context.ts`): a turn records its context block and `sentLines` (line id → rendered line); the next turn sends only lines whose rendering is new or changed. The result is a `ChatRequest` for the existing adapters: the system text is the fixed coach instruction; the first user turn's context holds the checklist block and the first lines; the brief travels in the turn's `notes` field, which the adapters already send first; each turn's `question` is a fixed one-line instruction, extended only by the ids of items to re-judge.
- **Rationale**: the adapters are unchanged (constitution V), earlier turns replay byte for byte so the prompt cache keeps hitting, and the model always has the whole call.
- **Finding**: `ChatRequest.system` is documented as the grounding prompt, "byte-identical on every request" (`src/core/chat/provider.ts`). The contract does not enforce which text it is, so the coach's own instruction fits without a change; the comment is left as it is and the runtime feature should reword it.

## R5 The model's answer

- **Decision**: one JSON object, `{"done":[{"item","line"}],"slips":[{"entry","line"}],"risks":[{"text","line"}],"suggestion":{"text","line"|null,"fromNotes"}|null}`. The model lists only what is new or re-judged in this answer; ticks never come off, so repeating them buys nothing and costs output on every beat. The parser takes the first balanced `{…}` in the text, so a code fence or a stray sentence does not lose the answer, and drops and counts every malformed entry.
- **Alternatives**: the full state on every answer (output grows with the call); structured-output features of the vendors (the adapters do not expose them, and adding them is runtime work).

## R6 Figures spoken as words

- **Decision**: a pattern is tested against two forms of the line, and a match in either counts: the line lower-cased as spoken, and the same with number words from zero to ninety-nine (with "twenty one" and "twenty-one") turned into digits; hundreds are not handled. So one pattern written with digits covers "14 days" and "fourteen days", and a phrase such as "no one has ever" still matches although "one" is a number word.
- **Rationale**: FR-007 with the smallest rule that covers refund windows, weeks and months; larger figures in a sales call are prices, which are spoken as digits by the transcription.

## R7 A pattern never fires on the approved script

- **Decision**: the checklist file may carry `approvedLines`, the sentences the script tells the host to say. `parseChecklist` runs every pattern against every approved line and refuses the file on a match, naming both.
- **Rationale**: the design requires it of whoever writes the list; making it a refusal at import means it cannot be forgotten when the script changes.

## R8 Yes, no, unclear

- **Decision**: fixed English forms in the core. Phrases that contain "no" but agree ("no problem", "no worries", "not a problem", "I don't mind") count as yes and are removed before the no forms are tested. Both kinds present, or neither: unclear.
- **Rationale**: FR-003. A wrong yes sends a person's words to a provider against their wish, so anything short of a plain yes is not one.

## R9 Replaying what live produces

- **Decision**: the harness runs on a virtual call clock. Each transcript line becomes a segment that exists from its end (estimated: about 2.5 words a second, never past the next line's start), is pending until it settles, and gets its name at a seeded time between 6 and 10 seconds after its end. A call's label file may fix events for a line: settle late, wrong name first, stay unidentified, split at a word, relabelled by hand after the deadline. A seeded draw can add the same events to calls with no such notes (rates on the command line, zero by default for staying unidentified).
- **Rationale**: FR-017; fixtures need exact events, real calls need plausible ones, and the same seed must give the same run (SC-005).
- **Timing**: beats fall every 15 seconds of call time. A request's real response time is added to the call clock, the tick is stamped then, and the next request waits for the first beat after it, so "never while a call is in flight" holds. At the default speed the harness also sleeps between beats so the provider sees the real pacing; `--speed` divides only the sleeping.

## R10 Paths outside the checkout

- **Decision**: the guard resolves each path with links followed (for a path that does not exist yet, its nearest existing ancestor), and refuses it when it lies inside the checkout the harness runs from or, when that checkout's `.git` is a worktree file, inside the main checkout it points to.
- **Rationale**: FR-016; worktrees live under the main checkout, and a link must not be a way in.

## R11 The fake provider

- **Decision**: `spikes/lib/coach-fake.ts` implements `ChatProvider`. It reads the line references present in the request and answers from the call's labels: an item is reported done once its labelled line has been sent. A call's label file may script wrong answers (an item with a line it should not rest on) to prove the tick rules. `--dry-run` uses it.
- **Rationale**: SC-006 and constitution III; the harness's own logic is tested end to end without a model.

## R12 Lint boundary

- **Decision**: `src/core/coach/**` joins the ESLint block that forbids importing `src/core/captions` (with `src/core/chat`, `speakers`, `transcript`).
- **Rationale**: decision 72: Meet's kept captions never reach a model.

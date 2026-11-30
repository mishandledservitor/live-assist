# Feature Specification: Coach, phase 1: prove it on replayed calls

**Feature Branch**: `022-coach-proof`

**Created**: 2026-11-26

**Status**: Draft (decisions 114-121)

**Input**: Owner, 2026-11-26, relayed: "it could read the transcript … the new bits of the transcript every 15 seconds, and like tick off items on the list … hey, you hit this, or you still need to hit this point … and make suggestions." Asked which part to build first, the owner answered, relayed the same day: "1 build the proof". This feature is that proof and nothing else. The design it follows was red-teamed twice before it reached this repo; its second round of corrections is binding and is folded into the requirements below.

## The whole feature, briefly

**Coach** is a general tool inside live-assist. The user imports a checklist (a small JSON file: the points a call must cover, who has to say each one, and phrases the user must never say) and may attach a brief as the meeting's notes. During a Google Meet call, with Coach switched on for that meeting, the extension reads the settled lines of the transcript on a fixed beat, ticks the checklist items the call has covered, warns when a must-hit item is still open, flags a never-say slip, and offers at most one suggested next question. Afterwards the final state (what was hit and when, what was missed, the slips) is kept with the meeting and can be downloaded on its own. Nothing about any one company is written into the extension: a company supplies its own checklist and brief.

Coach breaks three rules this repo had, and the owner has ruled on each (decisions 114-116). Those rules are amended on this branch so the record is right before any runtime is specified.

## What this feature is

Phase 1 answers one question before any runtime or screen is built: **given what a live call really produces, is the coach right often enough to trust at a glance?** It delivers:

1. the platform-free core the coach needs (checklist format, local consent check, local never-say matcher, settled-line filter, the coach's append-only request, the parser for the model's answer, the tick rules);
2. a replay harness that plays a finished transcript back at call speed as live would have produced it (lines arrive unidentified, settle after a delay, some are revised or split), drives that core, calls the chat provider, and writes a score file;
3. synthetic sales calls, invented for the purpose, with their expected labels, on which the automated tests run with a fake provider;
4. the three rule amendments and the decisions that record the owner's rulings.

No switch, panel strip, setting, stored record, beat timer or provider call exists in the built extension after this feature. A user of the extension sees no change.

## Clarifications

### Session 2026-11-26 (owner, relayed; each quoted in `.specify/memory/design-decisions.md`)

- Q: May Coach send the call's transcript to the chat provider in the background during a call? → A: "Yes, opt-in per call with status and cap" (decision 114; amends 003 FR-017).
- Q: May Coach also send the brief (the meeting's notes) to the chat provider on the same terms: opt-in per call, shown on screen, deleted with the meeting? → A: "Yes it can" (decision 115; amends 008 FR-015 and FR-016).
- Q: Where is the other party told that the call is transcribed and read by AI? → A: "Host says it on the call, plus privacy policy" (decision 117). It is the checklist's first must-hit item.
- Q: Should Coach work on Google Meet calls only? → A: "Meet only" (decision 118).
- Q: Whose provider accounts does a new host's live-assist use? → A: the company's own accounts, one revocable key per host (decision 119; the quote is there).
- Q: Which part is built first? → A: "1 build the proof" (this feature).

### Session 2026-11-26 (decided without the owner, from the design's binding corrections; each can be overruled)

- Q: What is a tick tied to? → A: a line id, never a time: times are to the second and two lines can start in the same second. The model is given a short reference for each line and cites references.
- Q: When is a line settled? → A: once the 10-second resolve deadline after its end has passed (002's `RESOLVE_DEADLINE_MS`), not at the 6-second settle timer, because a label can still change and a line can still be split until then.
- Q: What does the local never-say check cover? → A: only what a pattern can decide. The rest of a never-say list is described in words in the checklist and judged by the model, with a cited line.
- Q: Where do real calls live? → A: never anywhere in this repo's tree or any of its worktrees, tracked or not, anonymised or not. The harness takes an input folder and an output folder and refuses a path inside the checkout for either (decision 121).
- Q: Does the consent check need a model? → A: No. The host's question and the other party's answer are both matched in the core with no model call, and nothing is sent to a provider before a yes.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Replay a call and read how the coach did (Priority: P1)

The owner has transcripts of calls already held, exported by live-assist, and for each a hand-written record of when every checklist item was hit. He runs one command with an input folder and an output folder that are both outside this repo. Each call is played back as live would have produced it. He reads a score file: for every item, whether the coach ticked it, how many seconds after it was really said, any tick for something that did not happen, and the slips it caught.

**Why this priority**: it is the proof the owner asked for. Everything else in this feature exists so this run is honest.

**Independent Test**: run the harness in its fake-provider mode over the synthetic calls; the score file names every item of every call with ticked or not, the delay, false ticks and slips, and matches the expected labels where the fake answers correctly.

**Acceptance Scenarios**:

1. **Given** an input folder and an output folder outside the repo, **When** the harness runs, **Then** it writes one score file per run with, per call and per checklist item: ticked or not, seconds between the labelled line and the tick, and per call: every tick for an item the labels say was missed, every expected slip caught or not, and every slip flagged that the labels do not hold.
2. **Given** either folder is inside this repo's checkout (or, from a worktree, inside the main checkout), **When** the harness starts, **Then** it stops before reading or writing anything and says which path it refused.
3. **Given** no key in the shell and the fake-provider mode, **When** the harness runs, **Then** it completes with no network request.
4. **Given** the real provider is chosen and its key is not in the shell, **When** the harness starts, **Then** it stops and names the variable to export; it never reads a key from a file.
5. **Given** a call where the other party is never asked about the transcript, **When** it is replayed, **Then** the coach sends nothing to the provider for that call and the score file says so, unless the run was told to assume consent.

---

### User Story 2 - The coach is right about who said what (Priority: P1)

A line arrives without a speaker, gets a name some seconds later, and is sometimes corrected or split. The coach must never tick the other party's "yes" from the host's own words, and never from a line whose speaker is not yet known.

**Why this priority**: a wrong tick that stays is worse than no coach; it was the first must-fix of the design's red team.

**Independent Test**: the core's unit tests and the synthetic calls: a host's "yes" next to the other party's item; a label that settles late; a line corrected after it settled; a line that is split; two lines starting in the same second.

**Acceptance Scenarios**:

1. **Given** an item the other party must say and an answer from the model that cites a line spoken by the host, **When** the answer is applied, **Then** the item is not ticked.
2. **Given** a line whose 10-second resolve deadline has not passed, or whose speaker is pending, **When** the coach builds a request, **Then** the line is not in it.
3. **Given** a settled line whose speaker stayed unidentified, **When** an answer cites it for an item, **Then** the item is not ticked.
4. **Given** a ticked item whose cited line is later relabelled, corrected or split, **When** the lines are next examined, **Then** the tick is withdrawn, the item is put to the model again with the changed lines, and it is ticked again only on a valid citation.
5. **Given** a ticked item whose cited line has not changed, **When** a later answer does not list it, or says it is not done, **Then** it stays ticked.
6. **Given** two lines that start in the same second, **When** an answer cites one of them, **Then** the tick rests on that line and not the other.

---

### User Story 3 - Nothing is read by AI before the other party agrees (Priority: P1)

The host opens by saying the call is transcribed and read by AI, and asks if that is okay. The check for that question and for the answer happens on the machine. Until the answer is a yes the coach sends nothing to any provider; on a no it stops for the meeting.

**Why this priority**: it is the condition the owner's ruling on the transcript rests on, and the second must-fix of the design's second red team.

**Independent Test**: the consent check's unit tests and the synthetic call where the other party says no: zero provider requests are made.

**Acceptance Scenarios**:

1. **Given** no line from the host matches the checklist's consent sentence, **When** any number of lines settle, **Then** no request is built.
2. **Given** the host's consent line and then a plain yes from a named other party, **When** the next beat comes, **Then** the consent item is ticked on those two lines and requests may be built.
3. **Given** the host's consent line and then a plain no from a named other party, **When** the next beat comes, **Then** the coach is off for the meeting, nothing is ever sent, and the state says the other party declined.
4. **Given** the host's consent line and then a line from the other party that is neither, **When** the next beat comes, **Then** the state is unclear, nothing is sent, and it becomes yes or no only when the host says which or asks again and gets a plain answer.
5. **Given** an answer from the model that marks the consent item done, **When** it is applied, **Then** it is ignored: only the local check ticks that item.

---

### User Story 4 - A slip is caught without a model (Priority: P2)

The host says the wrong refund window, spoken as words. The checklist's never-say patterns catch it on the machine, on lines known to be the host's, and never on a sentence the approved script tells the host to say.

**Why this priority**: slips are the cheapest thing the coach can be sure of, and a pattern that fires on the script's own lines would teach hosts to ignore it.

**Independent Test**: the matcher's unit tests and the synthetic call with a slip spoken as words.

**Acceptance Scenarios**:

1. **Given** a pattern for a refund window other than the right one, **When** the host says the wrong figure as words ("fourteen days"), **Then** the slip is reported with its line, and with the right figure when the checklist gives one.
2. **Given** the same words spoken by the other party, or on a line whose speaker is unidentified, **When** the lines are checked, **Then** no slip is reported.
3. **Given** a checklist whose pattern matches one of its own approved lines, **When** it is imported, **Then** it is refused and the error names the pattern and the line.
4. **Given** a never-say entry that no pattern can decide, **When** the checklist is read, **Then** the entry is passed to the model in words and a slip it reports counts only with a cited line spoken by the host.

### Edge Cases

- The checklist file is not JSON, has two items with one id, an unknown speaker value, a pattern that does not compile, no items, or a consent entry that names no item: it is refused with every problem listed, and nothing is partly imported.
- The model's answer is not JSON, is wrapped in a code fence or prose, cites a line reference that was never sent, names an item that does not exist, or carries a suggestion of 20 words or more: the valid parts are used, the rest is dropped and counted, and an answer with no usable object ticks nothing.
- The host asks the consent question twice: the answer after the latest question decides.
- The other party's answer to the consent question lands on a line that stays unidentified: the state stays "asked" and nothing is sent.
- "No problem" or "no worries" after the consent question: a yes. An answer holding both a yes form and a no form: unclear.
- A line is split after an item was ticked on it: the tick is re-judged against the pieces.
- A transcript in the input folder is not in the `[mm:ss] Name: text` form (for example a Google Meet transcript with block times): the harness skips it and says so; it is not replayed.
- A call's label file names the host and no items: it is replayed and reported without a comparison.
- The provider fails or is slow on a beat: the harness records the failure, skips to the next beat, and never sends a second request while one is in flight.

## Requirements *(mandatory)*

### Functional Requirements

**The checklist**

- **FR-001**: A checklist MUST be one JSON document holding: a format version (1, or 2 since 023); a name; items, each with an id unique in the file, a short label, who must say it (the host or the other party), a one-sentence description of what counts as done, which may also say what does not count (023 FR-021, design decision 124), an optional group, an optional must-hit flag and, in version 2, an optional due point for a must-hit item; in version 2 an optional closing minute (023 FR-022; the due point is the owner's fix of 2026-11-26, decision 123, and its shape is the plan's reading, decision 125, awaiting the owner); an optional consent entry naming the item it ticks and the patterns that recognise the host's consent sentence; never-say entries, each with an id, a label and either a pattern (decided locally) or a description (judged by the model), and optionally the correct figure; and optionally the approved lines the script tells the host to say.
- **FR-002**: Reading a checklist MUST either return it whole or refuse it with every problem found; a pattern that does not compile, a pattern that matches one of the file's own approved lines, a duplicate id, an unknown speaker value, an empty item list or a consent entry naming no existing item are each a refusal.

**Consent, checked locally**

- **FR-003**: The consent check MUST use no model and no network. It recognises the host's consent sentence on a settled line spoken by the host, then reads the next settled line from a named other party as yes, no or unclear. Since 023 the other party is asked before Start, where no line exists: in the extension the yes is the user's confirmation at Start, and this check serves the question asked again during the call (023 FR-012, FR-014; design decision 126, owner 2026-11-26).
- **FR-004**: No coach request MUST be built until the consent state is yes, which in the extension begins with the confirmation at Start (design decision 126). On no, the coach is off for that meeting. On unclear, it stays unclear until the host states the answer or asks again.
- **FR-005**: The consent item MUST be ticked only by the local check, tied to the host's line and the other party's line, in the replay harness; in the extension it is ticked only by the confirmation at Start, with its time, and never by the local check (023 FR-012, design decision 126); a model's answer never ticks or unticks it.
- **FR-006**: The must-hit clock MUST start at the first settled line from a named other party, not at Start, and MUST NOT run while every line is still unidentified; a must-hit item still open two minutes after that is reported as overdue, unless the checklist gives the item its own due point: then it is overdue when open at that minute, and an item due by the end is never overdue while the call runs (023 FR-023; the plan's reading of the owner's fix, design decision 125, awaiting the owner).

**Never-say**

- **FR-007**: The local never-say check MUST run only on settled lines spoken by the host, MUST recognise figures spoken as words as well as digits, and MUST report each slip with its line id, the entry it matched and the correct figure when the checklist gives one.
- **FR-008**: Never-say entries that carry a description instead of a pattern MUST be given to the model in words; a slip the model reports counts only when it cites a settled line spoken by the host.

**Settled lines**

- **FR-009**: Only a line whose end is at least the resolve deadline (10 seconds, 002) in the past and whose speaker is not pending MUST be given to the coach. A settled line with no confirmed speaker is sent as an unidentified speaker and can tick nothing.
- **FR-010**: A line's speaker MUST be read as the host only from a confirmed label that is the user's own; as the other party only from a confirmed label that is not; otherwise as unidentified.

**The coach's conversation**

- **FR-011**: The coach's request MUST be an append-only conversation per meeting, separate from Ask's: a fixed instruction, the checklist and the brief first; then, per beat, only the settled lines that are new or whose rendering changed; then the coach's own earlier answers, replayed byte for byte.
- **FR-012**: Every line in a request MUST carry a short reference derived from its line id, and the model MUST be told to cite references, never times.
- **FR-013**: The model's answer MUST be read as one JSON object: items it judges done, each with a line reference; at most one suggestion under 20 words, with either a line reference or a mark that it comes from the notes; risks, each with a line reference; never-say slips, each with an entry id and a line reference. Anything malformed is dropped and counted; nothing in an answer is ever written into a transcript.

**Ticks**

- **FR-014**: An item MUST be ticked only when the answer cites a line that was sent, still exists, is settled, and was spoken by the party the item names.
- **FR-015**: A tick MUST stay until its cited line's speaker or text changes or the line is split; then it is withdrawn and the item is put to the model again. A tick is never removed for any other reason.

**The replay harness**

- **FR-016**: The harness MUST take an input folder and an output folder as arguments and MUST refuse, before reading or writing anything, either one that resolves (links followed) inside this repo's checkout or, when run from a worktree, inside the main checkout. A transcript a label file points to is held to the same rule. The committed synthetic calls are reached by their own flag, never by an input path.
- **FR-017**: The harness MUST replay each call as live produces it: every line arrives unidentified at its end, settles after a delay between the settle timer and the resolve deadline, and, as the call's replay notes or a seeded draw decide, is first given the wrong name, stays unidentified, is split, or is corrected by hand after it settled. The same seed gives the same replay.
- **FR-018**: The harness MUST run on a 15-second beat on the call's clock, send a request only when something has changed and the consent state is yes, never while a request is in flight, and count the provider's real response time into the time of each tick. It replays at call speed by default.
- **FR-019**: The harness MUST call the chat provider only through the existing provider contract, with the key read from the shell environment and nowhere else, and MUST offer a fake provider that needs no key and no network.
- **FR-020**: The score file MUST hold, per call and item: ticked or not, the cited line, and the seconds from the labelled line to the tick; per call: ticks for items the labels say were missed, slips expected and caught, slips flagged but not labelled, the consent outcome, the number of requests, tokens used, and failures; and since 023, for every must-hit item its due point and whether and when it went overdue, an item due by the end being reported only as done or not done by the end of the call (023 FR-024, design decision 125). It MUST be written only to the output folder.

**Records**

- **FR-021**: The repo MUST hold only invented calls: at least four, obviously fictional, each with its expected labels, covering a host's "yes" beside the other party's item, a label that settles late, a slip spoken as words, an other party who declines the transcript, and two lines starting in the same second.
- **FR-022**: 003's FR-017, 008's FR-015 and FR-016 and 017's FR-002 MUST be amended, narrowly, to admit Coach as the owner ruled, each with a design decision that quotes him and names the date.
- **FR-023**: No real call, no line from one, no name or detail of a person on one, and nothing derived from one MUST be written anywhere in this repo's checkout or worktrees. A real-call check is recorded here as pass or fail with its date and nothing about the call.
- **FR-024**: This feature MUST add no user-visible string, no setting, no permission, no stored record and no network request to the built extension.

### Key Entities

- **Checklist**: the items, the consent entry, the never-say entries and the approved lines, as imported.
- **Checklist item**: id, label, who must say it, description, group, must-hit.
- **Never-say entry**: id, label, a pattern or a description, the correct figure if there is one.
- **Consent state**: waiting, asked, yes, no or unclear, with the two lines it rests on.
- **Coach turn**: one request's block of lines as sent, the rendering of each line in it, and the answer that came back.
- **Tick**: an item, the line id it rests on, that line's speaker and text when it was ticked, and when.
- **Slip**: a never-say entry, the line id, and whether a pattern or the model found it.
- **Expected labels**: for one call, which item was hit on which line or was missed, and each slip with its line.
- **Score**: what the harness writes for one run.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On the synthetic calls with the fake provider answering correctly, every item the labels mark as hit by an identified speaker is ticked, and no item marked missed is ticked.
- **SC-002**: Across the automated suite, a line spoken by the host never ticks an item the other party must say, however the fake provider answers.
- **SC-003**: Across the automated suite, no request is built before the consent state is yes, and none at all on the call where the other party declines.
- **SC-004**: The slip spoken as words is caught on the synthetic calls, and no approved line of the synthetic checklist triggers a slip.
- **SC-005**: The same call, seed and answers give the same score file, byte for byte.
- **SC-006**: The harness's own tests run with no key and no network.
- **SC-007**: The built extension is unchanged: its manifest, permissions and bundles hold nothing of Coach.
- **SC-008**: After the owner's first real run, a bar for "right often enough to trust at a glance" is set with him from the score file; until then no bar is claimed.

## Open, for a later feature

Everything the coach's runtime needs, none of it built here:

- The per-meeting Coach switch, off by default; where it sits; the status line saying it is on and which provider receives the lines (decision 114).
- The beat itself in the extension: driven from the offscreen document, the provider call made by the service worker, only when something changed, never while one is in flight. Whether a 15-second beat holds in practice.
- The cap on coach calls per meeting, sized above a long call's beats, its visible count and what the coach says when it stops. `Coach paused` on a failed or slow call and the retry on the next beat.
- The consent step at Start, always shown while Coach is ticked whatever the reminder setting (the reminder setting itself is respected: 023 decision 132), saying the conversation is sent to that provider during the call.
- The strip above the transcript: labels with ticks in call order, the next open one highlighted, one suggestion line, a risk line, a slip warning with the right figure; switchable off. The `They agreed` and `They declined` buttons for an unclear answer, and the one line telling the host to turn the transcript off after a no. The must-hit warning.
- Coach's own entry in Settings for provider and key, separate from Ask's, and the notes control shown by Coach when Ask is off (decision 116). Importing a checklist file in Settings and where it is stored.
- The disclosure texts: that the transcript and the notes are sent during the call while Coach is on (decisions 114, 115). 003 FR-016 still says content is sent "each time a question is asked" and needs the same narrow amendment then.
- 017 FR-003 (Settings hides the provider and key while Ask is off) and FR-004 (nothing is sent to OpenAI or Anthropic while Ask is off) contradict Coach running with Ask off. No ruling names them, so they are not amended here; the runtime feature puts them to the owner (decision 116).
- Suggestions: grounding (a line reference or a notes mark), never naming or gendering an unidentified speaker, changing at most once every 30 seconds.
- The coach's final state stored with the meeting in its own store, deleted with it, downloadable as its own file, never merged into the transcript or its export.
- Meet only: the switch unavailable elsewhere, saying why (decision 118).
- Yes and no forms in languages other than English; whether a checklist may carry its own.
- A limit on the size and shape of patterns in an imported checklist (a pattern can be slow by construction).
- Whether an item may be one that either party can say.
- Whether a checklist with no consent entry may run Coach at all: today the core treats it as needing no local yes.
- Rolling Coach out to more than one host, which goes beyond the constitution's v1 scope and is the owner's call (decision 120), and the keys that would need (decision 119).
- The bar for trusting the coach (SC-008), and whether the feature is planned at all, set from the first real run.

## Assumptions

- A finished export has final names and no end times. The harness estimates each line's end from its length and the next line's start; the hand labels are to the second, so delays are reported in whole seconds and read as approximate.
- The simulated settling follows 002's constants (6-second settle, 10-second deadline). How often a real line stays unidentified is not known; the harness takes a rate and uses none by default.
- The real calls predate the consent sentence, so a real run needs the harness's assume-consent switch to score anything after the opening; that switch exists only in the harness.
- Slip detection is scored on the synthetic calls and on calls recorded after a never-say list was written, not on the calls a list was written from.
- The checklist a company uses, and anything else of that company's, lives outside this repo.
- The chat models on offer are the ones in the app's list; the harness accepts the same provider and model flags as `eval:ask`.

# Feature Specification: Coach, phase 2: the coach in the extension

**Feature Branch**: `023-coach`

**Created**: 2026-11-26

**Status**: Draft (decisions 122-133); red-teamed twice, 2026-11-26 (the last two sections; two rounds is the limit). All three points for the owner ("Open, for the owner") are answered: point 1 on 2026-11-27 (decision 130), points 2 and 3 on 2026-11-27 (decisions 131 and 132; decision 133 the same day supersedes the consent step that 132 added)

**Input**: Owner, 2026-11-26, relayed, after reading the two proof runs of 022: "Yes, build it with the two fixes". Before that, the same day, on the model: "Cool, switch to sol". This feature builds the product around the core that 022 proved: the switch, the screen, the stored record and the calls to the provider. It reuses `src/core/coach/` as proven and changes it only where this spec says so.

## The whole feature, briefly

**Coach** follows a checklist during a Google Meet call. The user imports a checklist once in Settings (a small JSON file: the points a call must cover, who has to say each one, when a point is due, and what must never be said) and may attach a brief as the meeting's notes. For a meeting where the user ticks `Coach this call` and presses Start (after the ordinary consent reminder when the user's setting has it on, decision 133), the extension sends the settled lines of the transcript to the user's chat provider, the one Ask uses (Coach has no provider of its own, decision 130), about every 15 seconds, and shows a strip above the transcript: the checklist's points grouped as the file groups them, ticked as the call covers them; a warning when the user says something on the never-say list; the doubts the other party raises; one suggested next question. After the call the final state is kept with the meeting and can be downloaded as its own file. Nothing about any one company is written into the extension.

Coach is off unless the user turns it on in Settings, and then off for every meeting until the user ticks it for that meeting.

## What the proof showed (022, two runs, 2026-11-26)

Figures only; the calls, their labels and the score files stay outside this repo (decision 121).

| | GPT-6.1 Sol (`gpt-6.1-sol`) | GPT-6 Luna (`gpt-6-luna`) |
|---|---|---|
| Expected items ticked, five replayed calls with firm labels | 25 of 25 | 17 of 25 |
| Ticks the labels did not expect | 4 (3 of them on one loosely described item) | not carried here |
| False never-say alarms | 0 | 5 |
| Answers that could not be read | 0 | 6 |

On Sol the median time from a line being said to its tick was about 33 seconds. A 15-minute call took about 38 requests and 183,000 input tokens, 95% of them read from the provider's cache, which is $0.054 a call at the provider's published prices of 2026-11-26. These usage figures are the second run's, on `gpt-6.1-sol`. The owner ruled that Coach's default model is `gpt-6.1-sol` (decision 122); Ask keeps its own default. Only Sol has been measured. Coach on Anthropic is allowed and has not been measured: nothing above says how it would score, and a run of `pnpm eval:coach --provider anthropic` on the invented fixtures is owed before that path is called proven (T030).

Where the figures come from: both columns of the table are from the second run (2026-11-26, the two models run a few minutes apart), both on the instruction of commit `a322e66` and with firm labels only. The commit that made Sol the default (`0626385`) changed no word of the instruction, so the instruction in this branch is the one the table measured. The owner's ruling on the model came before the second run, from the first run's cost table.

The two fixes the owner approved the build with, both in scope here:

1. **A checklist item can say what does not count.** The three unexpected ticks on one item came from a description that left its edges open. The format and the instruction let a description say what does not count, and the coach applies it (FR-021).
2. **A must-hit item has a due point.** In 022 every must-hit item is reported overdue two minutes into the conversation, which is wrong for a point that belongs at the end of a call. An item can now say when it is due (FR-022 to FR-024).

## Clarifications

### Session 2026-11-26 (owner, relayed; each quoted or cited in `.specify/memory/design-decisions.md`)

- Q: Which model does Coach use by default? → A: "Cool, switch to sol" (decision 122). `gpt-6.1-sol` on OpenAI; Ask keeps `gpt-6-luna`.
- Q: Is the coach built? → A: "Yes, build it with the two fixes" (decision 123).
- Q: When is the other party asked about the transcript? → A: "Yes, we should ask first." (decision 126). The transcript is turned on only after they agree, so the question is asked before Start and the coach cannot hear it. Amended by decision 133 (owner, 2026-11-27, "(a) Follow my setting exactly"): Start no longer asks the user to confirm that, beyond the ordinary reminder when the user's setting has it on. Amended again by decision 134 (owner, 2026-11-27, "5a"): nothing is then claimed about it either; the record says only when Coach started, and the notice point ticks only when the host is heard saying it.
- Earlier rulings, each with the owner's own words in the decisions file, that bind this feature unchanged: the transcript may be sent in the background while Coach is on (114), so may the notes (115), the other party is told (117), Google Meet only (118), real calls never enter this repo (121).

### The plan's readings, awaiting the owner

No quote from the owner covers these. They are how this spec reads what he approved, and each stands only until he says otherwise.

- Coach has its own switch in Settings (decision 116, from the design's correction 3). It has no provider or key entry of its own: the owner ruled that Coach uses Ask's provider (decision 130).
- A description says what does not count in its own words, with no new field (decision 124).
- The shape of the due point: `dueBy`, `closingMinute`, format version 2 (decision 125).
- What the coach shows and leaves out (decision 127): ticks grouped by the checklist's groups; doubts and objections the other party raises are logged and those still open are shown near the end; the coach interrupts live only for a never-say slip; it does not count yeses, show a running talk ratio or prompt a close; after the call it may show two light signals. This follows research relayed as accepted by the owner on 2026-11-26; this repo holds no words of his on it.

### Open, for the owner

Three of the readings changed a standing rule of this repo. All three are answered (T036). His words are quoted as relayed; the rulings that follow from them are the spec's author's and stay open to him.

1. **ANSWERED, 2026-11-27: may Coach use a different provider from Ask at the same time?** The owner, relayed: "(b) Coach uses Ask's provider". No. Coach has no provider of its own: one meeting's transcript goes to one provider, the user's selected chat provider (the chat provider setting), so Constitution I stands unamended on this point and no change to its wording is needed. Rulings that follow from it, by the spec's author and open to the owner (decision 130): the provider is read at every send and never kept for the meeting, so a change of the chat provider mid-meeting sends the next request to the new one, after the same checks; Coach's model is still not the user's choice and not Ask's chosen model (`gpt-6.1-sol` on OpenAI whatever model Ask is set to, decision 122; the chat default on Anthropic). "Ask's provider" means the chat provider setting whether or not Ask is on.
2. **ANSWERED, 2026-11-27: may 017 FR-003 and FR-004 and 003 FR-016 be amended so Coach works with Ask off?** The owner, relayed: "(a) Two switches, both off by default". Coach and Ask each have their own switch in Settings and Coach works with Ask off. Coach's switch is off by default (FR-001), and so is Ask's: the owner confirmed on 2026-11-27, relayed, "Both off by default", so a new install has both switches off. This changes 017's default and decision 103. Ruling by the spec's author, open to the owner: an install that stored settings before this version and never stored an Ask choice keeps Ask on after updating, so nobody loses Ask by updating (decided at every read of the stored settings, `parseSettings`; a new install has no stored settings). The amendments to 017 FR-003 and FR-004 and 003 FR-016 stand (decision 131). Ruling that follows, by the spec's author and open to the owner (decision 131): with Ask off and Coach on, the provider choice and its key block (the existing controls and strings) are reachable in Settings whenever Ask or Coach is on, so the user can see and change the chat provider Coach uses; with both off, Settings and the panel are exactly as before this feature.
3. **ANSWERED, 2026-11-27, twice: is the consent reminder forced on while Coach is ticked, whatever the user's setting?** First answer, relayed: "(b) Leave it to the setting". No. The user's reminder setting is respected, as Constitution I says, and the amendment to 001 FR-007 that forced the reminder is reverted (decision 132). The spec's author then added, as a ruling open to the owner, a consent step of its own shown whenever `Coach this call` is ticked, whatever the reminder setting. The owner was asked whether Start should still ask him to confirm the other person has agreed when his reminder setting is off, and answered (relayed, 2026-11-27): "(a) Follow my setting exactly" (decision 133). So the coach-only consent step is removed. With the reminder setting off, Start asks nothing, even with `Coach this call` ticked; with it on, Start shows the ordinary reminder exactly as for a meeting without Coach, once, and nothing coach-specific (the consent step's strings and tick box are gone). FR-011 and FR-012 are amended; contracts/coach-ui.md C1 to C3 are withdrawn.

### Session 2026-11-26 (decided without the owner; each can be overruled, and each is listed in decision 129)

- Q: Where is the per-meeting switch? → A: a tick box `Coach this call` beside the notes control, shown before Start, unticked for every meeting. Coach cannot be switched on for a meeting that is already running, because Start is the moment it begins (decision 133).
- Q: Can Coach be turned off during a meeting? → A: yes, with the tick box in the strip; nothing more is sent from then on. It can be turned on again in the same meeting unless the other party declined.
- Q: Does Coach have its own key? → A: No, and since 2026-11-27 no provider choice either (decision 130): Coach uses the chat provider, so the key is the chat provider's key, stored once per provider as for Ask. (This session answer first read: its own entry with its own provider choice; the owner's answer to open point 1 replaced it.)
- Q: Can the user choose Coach's model? → A: No. Coach uses its default for the chat provider (decision 122 on OpenAI, whatever model Ask is set to; the chat default on Anthropic). Only Sol has been measured.
- Q: What is the limit on requests? → A: 360 readable answers per meeting. One request per 15-second beat is the most there can be, four a minute, so 360 covers at least 90 minutes whatever the call is like; at the rate measured on 15-minute calls (about 2.5 a minute) it is about two hours and a half. Failed, abandoned and unreadable requests do not use it up; the last check at Stop is outside it.
- Q: When is a doubt no longer open? → A: when the user marks it dealt with. The coach does not judge whether a doubt was answered: that would change the proven instruction.
- Q: What is "near the end"? → A: from the checklist's `closingMinute` on, when the file gives one; a checklist without it shows the open doubts as a count the user can open at any time.
- Q: What does a point due "by the end" do during the call? → A: it is never overdue while the call runs. From `closingMinute` it is marked still to do, and after Stop it is recorded as not done if still open.
- Q: Are the last lines of the call checked? → A: yes, when the meeting stops: every line not yet checked is sent in one last request, started in the Stop flow and given 20 seconds, whatever the limit says. It is never made later: nothing is ever sent for a meeting that has ended, and a last check that did not finish leaves the record marked as not checked to the end.
- Q: What does the transcript question asked again during the call do? → A: from Start, hearing it again cannot switch Coach off by itself. Only the question followed by a plain no makes Coach hold its requests and ask the user; the user's `They declined` is what turns it off.
- Q: Where are the checklist's patterns run? → A: never in the service worker and never on the audio-capturing document's own thread: in a separate worker that is stopped when a pattern takes too long.
- Q: What happens to an answer that cannot be read? → A: it is treated as no answer: its lines go again at the next beat. 022's harness kept such a turn; this changes it (FR-048).
- Q: How long may one request take? → A: 30 seconds, then it is abandoned and counted as failed.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Follow the checklist during a call (Priority: P1)

The user is about to run a call on Google Meet. They tick `Coach this call`, press Start (answering the ordinary consent reminder if their setting shows it), and run the call. Above the transcript a strip shows the checklist's points under their group names. As the call covers a point, it is ticked, with the time of the line that shows it. The next open point is marked. The user glances at it or ignores it; nothing pops up.

**Why this priority**: it is the feature. Everything else guards it or reports on it.

**Independent Test**: in the e2e build with the scripted transcription and chat fixtures: tick the box, start; the strip shows the groups; after the fixture's lines settle and the scripted answer arrives, the expected points are ticked with their times and the next open point is marked.

**Acceptance Scenarios**:

1. **Given** Coach is set up and the active tab is a Meet call, **When** the user ticks `Coach this call`, presses Start (and acknowledges the ordinary reminder if it is shown), **Then** the meeting starts and the strip appears between the status line and the transcript with every point of the checklist unticked under its group, in the file's order, the transcript-notice point included: it ticks only when the host is heard saying it on the call (decision 134, FR-012).
2. **Given** a running meeting with Coach on, **When** an answer cites a settled line spoken by the party a point names, **Then** that point shows as done with that line's time, and selecting the time scrolls the transcript to that line.
3. **Given** several points are open, **When** the strip is drawn, **Then** exactly one is marked as next: the first open point in the file's order.
4. **Given** a ticked point whose cited line is then relabelled, corrected or split, **When** the next beat runs, **Then** the point shows as open again until an answer ticks it on a valid line (022 FR-015).
5. **Given** the side panel is closed during the meeting, **When** it is opened again, **Then** the strip shows the current state, and requests went on while it was closed.
6. **Given** a meeting started without the box ticked, **When** it runs, **Then** no strip is shown, no coach request is made and no coach record is stored.

---

### User Story 2 - Nothing is sent before they agree, and the user can see and stop what is sent (Priority: P1)

Start with Coach ticked asks exactly what the user's reminder setting asks, as for a meeting without Coach (decision 133): the ordinary reminder, once, when the setting is on, and nothing when it is off. Coach adds no question of its own. While the call runs, the status line says Coach is on and which provider receives the lines, the strip shows how many requests have been answered out of the limit, and one tick box turns it off.

**Why this priority**: it is the condition the owner's rulings on background sending rest on (114, 115, 126, 133).

**Independent Test**: unit and dom tests of the start steps and the service worker's start check; e2e: a meeting started without Coach makes no request to the fixture provider; turning Coach off stops requests within one beat.

**Acceptance Scenarios**:

1. **Given** `Coach this call` is ticked and the consent reminder is turned off in Settings, **When** the user presses Start, **Then** no dialog is shown and the meeting starts with Coach.
2. **Given** `Coach this call` is ticked and the consent reminder is on, **When** the user presses Start, **Then** the ordinary reminder is shown once, with nothing of Coach in it; Cancel starts nothing and sends nothing, and acknowledging it starts the meeting with Coach.
3. **Given** the meeting starts with Coach, **When** the record is read, **Then** it holds the moment Start went ahead (after the ordinary reminder when it is shown, at the press of Start when it is not), and nothing is ticked by it: the transcript-notice point ticks only when the host is heard saying it.
4. **Given** a running meeting with Coach on, **When** the user looks at the status line and the strip, **Then** they show that Coach is on, the provider's name and `n of 360`.
5. **Given** a running meeting with Coach on, **When** the user unticks `Coach` in the strip, **Then** a request in flight is abandoned and its answer discarded, no further request is made, and the status line says Coach is off.
6. **Given** the active tab is not a Google Meet call, **When** the user looks at `Coach this call`, **Then** it is disabled with one line saying Coach works on Google Meet calls only, and a start command with Coach for a tab that is not a Meet call is refused by the service worker.
7. **Given** a meeting started with Coach, a line of the user that matches the transcript question, and then a line of a named other party that holds a plain no, **When** the next beat runs, **Then** nothing more is sent, Coach is not off, and the strip asks the user with `They agreed` and `They declined`; `They declined` turns Coach off for the rest of the meeting, with one line telling the user to press Stop, and `They agreed` lets it go on.
8. **Given** the same match followed by a line that holds a plain yes, or neither a plain yes nor a plain no, or by no line of a named other party at all, **When** the next beat runs, **Then** Coach goes on as before and the strip shows nothing about it.
9. **Given** a meeting held for the user's ruling, **When** the meeting stops before the user answers, **Then** no last check is made and the record is closed as not checked from the time the hold began.
10. **Given** a meeting stopped while a slow request was in flight, the panel closed before the last check finished, and Coach's setting turned off afterwards, **When** the panel is opened on that meeting, **Then** no request is made, the record is closed as not checked to the end, and its stored conversation is gone.

---

### User Story 3 - A must-hit point is flagged when it is due (Priority: P1)

The checklist marks some points as must-hit. One belongs in the first minutes; one, a dated next step, belongs at the end. Each is flagged when it is late against its own due point, never before, and a point's description can say what does not count as covering it.

**Why this priority**: the two fixes the build was approved with.

**Independent Test**: unit tests of the checklist validator and the due logic; the replay harness on the invented calls, one of which ends with a point due by the end.

**Acceptance Scenarios**:

1. **Given** a must-hit point with no due point, **When** it is still open two minutes after the first settled line from a named other party, **Then** it is overdue (as in 022).
2. **Given** a must-hit point with `dueBy: 10`, **When** it is open nine minutes into the conversation, **Then** it is not overdue; at ten minutes it is.
3. **Given** a must-hit point with `dueBy: "end"`, **When** the meeting runs for any length of time, **Then** it is never overdue; from the checklist's `closingMinute` it is marked still to do; if it is open when the meeting stops it is recorded as not done.
4. **Given** a version-1 checklist file written for 022, **When** it is imported, **Then** it is accepted and every must-hit point is due two minutes into the conversation.
5. **Given** a file that uses `dueBy` or `closingMinute` and says `version: 1`, or gives `dueBy` to a point that is not must-hit, or gives a `dueBy` that is neither a number of minutes from 1 to 240 nor `"end"`, **When** it is imported, **Then** it is refused and the error names the field and the point.
6. **Given** a point whose description says what does not count, **When** a request is built, **Then** the description is in the request whole and unchanged, and the instruction sent with it tells the model that everything a description requires must be met and that what it says does not count does not count.
7. **Given** the harness replays a call whose label file marks a point due by the end as hit in the last minute, **When** the report is written, **Then** that point is not listed as overdue at two minutes, and the report shows each must-hit point's due point beside whether and when it went overdue.

---

### User Story 4 - A never-say slip is the one thing that interrupts (Priority: P2)

The user says the wrong refund window. Some seconds later, once the line is settled as theirs, the strip shows a plain warning naming what was said wrong and the right figure. It is the only thing in Coach that is announced; everything else changes quietly in place.

**Why this priority**: slips are what the coach is most sure of, and the proof showed no false alarm on the default model.

**Independent Test**: dom tests of the strip with a record holding a pattern slip and a model-judged slip; e2e with a fixture line that matches a pattern.

**Acceptance Scenarios**:

1. **Given** a settled line spoken by the user that matches a never-say pattern, **When** the next beat runs, **Then** the strip shows a warning with the entry's label, the correct figure when the checklist gives one, and the line's time; it is the only element of the strip announced to assistive technology as an alert.
2. **Given** the same words on a line spoken by someone else or by an unidentified speaker, **When** the beat runs, **Then** no warning is shown.
3. **Given** a warning is shown, **When** the user dismisses it or a later slip arrives, **Then** it goes or is replaced, and the strip keeps a count of slips so far.
4. **Given** a point becomes overdue, a doubt is logged, a suggestion changes or Coach pauses, **When** the strip updates, **Then** nothing is announced as an alert, nothing moves the focus, nothing covers the transcript and no sound is made.

---

### User Story 5 - Doubts are kept and shown before the call ends; one suggestion at a time (Priority: P2)

The other party says the price is more than they expected. The coach logs it. The user may mark it dealt with. When the call reaches the checklist's closing minute, the doubts not yet marked are listed so the user can go back to them. One line of the strip holds a suggested next question, which never changes more often than every 30 seconds.

**Why this priority**: useful, and it rests on the model's wording, so it is kept apart from the ticks and never treated as said in the call.

**Independent Test**: unit tests of the answer rules for risks; dom tests of the strip before and after the closing minute.

**Acceptance Scenarios**:

1. **Given** an answer reports a risk citing a settled line spoken by a named other party, **When** it is applied, **Then** the doubt is logged with that line's time; one citing the user's line, an unidentified line or a line that was not sent is ignored and counted.
2. **Given** logged doubts and a conversation not yet at the closing minute, **When** the strip is drawn, **Then** it shows their count, and the user can open the list.
3. **Given** the conversation has reached the closing minute, **When** the strip is drawn, **Then** every doubt not marked dealt with is listed with its time, without the user asking.
4. **Given** a doubt in the list, **When** the user presses `Dealt with`, **Then** it leaves the open list and the record keeps it as dealt with.
5. **Given** a suggestion was shown 20 seconds ago, **When** an answer brings a different one, **Then** the shown one stays until 30 seconds have passed since it appeared.
6. **Given** a suggestion that rests on the notes, **When** it is shown, **Then** it starts `From your notes:` and has no time; one that rests on a line shows that line's time.
7. **Given** any state of any call, **When** the strip is drawn, **Then** it holds no count of yeses, no share or ratio of who is talking, no score of the user and no prompt to close.

---

### User Story 6 - Review the call afterwards (Priority: P2)

After Stop the strip shows what was done and when, what was not, the slips, the doubts and at most two plain observations about the call. `Download coach record` saves that as its own file. Deleting the meeting deletes it.

**Why this priority**: it is what a new host reviews with someone after a call.

**Independent Test**: unit tests of the record file and the two observations; integration test of deletion; e2e download.

**Acceptance Scenarios**:

1. **Given** a meeting with Coach stops, **When** the last lines have been checked, **Then** the strip shows each point as done with its time or not done, and points that went overdue say so.
2. **Given** the user's words were more than 60% of the words on identified lines, and at least 80% of the call's words are on identified lines, **When** the final state is shown, **Then** one line says the user's share of the words on lines with a known speaker, as a whole percentage, and says that it counts those lines only; otherwise it is not shown. It is never shown while the meeting runs.
3. **Given** the user asked at least six questions and more than half of them start in the first third of the time between the first and the last line of a named other party, **When** the final state is shown, **Then** one line says so; otherwise it is not shown.
4. **Given** a stopped meeting with a coach record, **When** the user presses `Download coach record` in the strip or on that meeting's view in Transcripts, **Then** one text file is saved holding the checklist's name, the meeting's date, the time Coach started (`Coach started at hh:mm.`, saying nothing about asking or agreeing), every point with its state and time, the slips, the doubts and the observations.
5. **Given** any download of the transcript (007, 013, 016), **When** the file is built, **Then** it holds nothing from the coach.
6. **Given** a meeting with a coach record, **When** the user deletes the meeting, **Then** the record is deleted in the same step and cannot be read afterwards.

---

### User Story 7 - Set Coach up, with or without Ask (Priority: P2)

In Settings the user turns Coach on, enters the chat provider's key if it is not saved, and imports a checklist file. There is no provider choice in Coach's group: Coach uses the chat provider. Ask can be off the whole time (point 2, answered).

**Why this priority**: without it nobody reaches story 1; it is P2 only because it is done once.

**Independent Test**: dom tests of the Settings group; e2e with Ask off.

**Acceptance Scenarios**:

1. **Given** a fresh install, **When** the user opens Settings, **Then** a Coach group shows one tick box, unticked, and nothing else of Coach is on any screen.
2. **Given** the box is ticked, **When** the group is drawn, **Then** the checklist control is shown and, with no key or no checklist, the group says which is missing; the chat provider choice, its key field and what that provider keeps are shown under Questions whether Ask is on or off (decision 131), and the Coach group has no provider choice of its own.
3. **Given** a file that `parseChecklist` refuses, **When** it is imported, **Then** every problem is listed, nothing is stored and an earlier checklist stays.
4. **Given** a valid file, **When** it is imported, **Then** the group shows its name, the number of points and the date, and `Coach this call` is offered on the main view.
5. **Given** Ask is off and Coach is set up, **When** the user ticks `Coach this call`, **Then** the notes control is shown, a meeting with Coach sends its requests, and no element of Ask appears.
6. **Given** Coach is turned off in Settings while a meeting with Coach runs, **When** the setting is saved, **Then** Coach is off for that meeting at once, as if unticked in the strip: a request in flight is abandoned and none follows.

---

### User Story 8 - When something fails, Coach says so and the transcript goes on (Priority: P2)

The provider is down, slow, refuses the key or answers with something unreadable. The strip says Coach is paused and why; the transcript, its storage and its downloads are untouched.

**Why this priority**: constitution IV.

**Independent Test**: unit tests of the coach session with a failing provider; e2e with a failing chat scenario while lines keep arriving.

**Acceptance Scenarios**:

1. **Given** a request fails with a passing error (network, rate limit, overload, unavailable, unknown) or takes more than 30 seconds, **When** the beat ends, **Then** the strip and the status line show Coach paused with the reason, the lines of that request go again at the next try, the tries are spaced further apart each time (15, 30, 60, then 120 seconds), and transcription shows no change.
2. **Given** the provider refuses the key, the account or the model, **When** the beat ends, **Then** Coach is paused with what to do, and no request is made until the user presses `Try again` or saves a key.
3. **Given** an answer holds no readable object, **When** it arrives, **Then** nothing is ticked, the lines go again at the next beat, after two such answers in a row the strip shows Coach paused and the tries are spaced as for a failure, and after five unreadable answers with no readable one between them no request is made until the user presses `Try again`.
4. **Given** 360 readable answers have arrived for the meeting, **When** the next beat comes, **Then** no request is made until Stop, the strip says quietly from what time lines are waiting for the end of the call, never-say patterns and due points are still checked, and at Stop the waiting lines are checked. **Given** instead ten requests in a row have failed or been unreadable, in any mix, **When** the next beat comes, **Then** no request is made until the user presses `Try again`, and the count of readable answers has not moved.
5. **Given** the service worker is stopped by the browser mid-meeting, **When** the next beat wakes it, **Then** the coach continues from its stored state, the record is not closed, and the lines of a request that was in flight go again.
6. **Given** speaker names are not working, **When** the strip is drawn, **Then** it says Coach cannot tell who is speaking, and no point is ticked from an unidentified line.

7. **Given** a checklist pattern that backtracks without end on a long line (for example `(\w+\s?)+$`), **When** it is imported, **Then** the file is refused naming that entry; and if such a pattern is met during a call, **Then** it is switched off for that meeting within its time limit, the strip and the record say which entry is no longer checked, and Start, Stop, transcription and its keys never wait on it.
8. **Given** a request is in flight, **When** the user unticks `Coach`, marks a doubt dealt with, dismisses a slip, gives a ruling or presses Stop, **Then** that change is in the record afterwards, the answer of a request abandoned by an untick or a Stop is discarded and is not a failure, and no request follows an untick.

### Edge Cases

- The meeting ends because the call ended or the tab closed: the last lines are checked as on Stop. The browser crashed: the record is closed at the next start without the last check, and says so.
- The user turns Coach off and on again mid-meeting: the lines that settled meanwhile go in the next request; ticks are kept.
- The notes are replaced during the call: the new notes go with the next request and the old text is not sent again (008 FR-012, as the core already does).
- The checklist is replaced or removed in Settings while a meeting with Coach runs: that meeting keeps the checklist it started with; the record of a past meeting keeps its own copy.
- A checklist with no transcript-notice entry: Start with Coach is unchanged; no point is ticked by it.
- The user changes the chat provider (or its key) while a meeting with Coach runs: the next request goes to the new provider, with the model Coach has for it, after the same checks (a key present for it, the setting on and the rest of FR-062); if that provider has no key, nothing is sent and the strip says so as for any missing key. The record says which provider and model the latest request went to. The earlier requests are not resent.
- The user edits a line's text (020) or its speaker (002) after the last check: the record does not change.
- Two panels are open: both show the same state; a control pressed in one shows in the other.
- A second meeting cannot start while one runs (001), so there is never more than one coach.
- The meeting has no line from a named other party for its whole length: nothing is overdue, nothing is ticked, and requests still carry the lines as unidentified.
- The limit is reached and the user turns Coach off and on: the count is per meeting and does not reset.
- The last check cannot be made or does not finish (the provider is down or slow at Stop, Coach was off, its setting is off, the key is gone, Coach was held for the user's ruling, the other party declined, the browser stopped the service worker, the browser crashed): the record says from what time nothing was checked, and every point still open is recorded as not checked, never as not done.
- A doubt's cited line is relabelled or corrected: the doubt is withdrawn, as a tick is.
- The panel is narrower than the strip's widest group: labels wrap; the strip never needs sideways scrolling and never takes more than 40% of the panel's height (it scrolls inside itself).
- The imported file is larger than 100,000 characters, or a pattern is longer than 200 characters, or there are more than 100 points or 100 never-say entries, or a pattern overruns its time limit on the stress input: refused, with the limit or the entry named.

## Requirements *(mandatory)*

### Functional Requirements

**Setting up**

- **FR-001**: Settings MUST have a Coach group with one tick box that turns Coach on and off, off by default. While it is off, no element of Coach appears outside that group, no coach request is made and no beat runs.
- **FR-002**: While Coach's setting is on, the group MUST show the checklist control and, when one is missing, say whether the checklist or the key is. The chat provider choice (the existing `Answers from` control), the key field of the chat provider (the provider Ask uses; decision 130) and what that provider keeps (the same disclosure Ask shows) MUST be reachable in Settings whenever Ask or Coach is on, whether or not the other is, with the existing controls and strings and shown once (under Questions; decision 131). Coach's group has no provider choice of its own and Coach has no model choice (the model list stays with Ask).
- **FR-003**: A chat key MUST still be stored once per provider (003): the key shown in Coach's group is the chat provider's key, the one Ask uses. Coach adds no second credential and no provider choice (decision 130).
- **FR-004**: Coach MUST use its default model for the chat provider (`gpt-6.1-sol` on OpenAI, decision 122, even when Ask is set to another OpenAI model; the chat default on Anthropic) and MUST offer no model choice.
- **FR-005**: Importing a checklist MUST accept one `.json` file of at most 100,000 characters, validate it, and either store it whole or refuse it showing every problem found; a refused file changes nothing. On top of the format's rules, a file with more than 100 points, more than 100 never-say entries, or a pattern longer than 200 characters MUST be refused, and so MUST a file with a pattern that does not finish within 100 ms on each of the import's stress inputs (FR-058). No pattern MUST be run in the service worker at import.
- **FR-006**: The imported checklist MUST be kept in the extension's local storage only, replaced whole by the next import and removed by its remove control. The group MUST show its name, its number of points and the date it was imported.
- **FR-007**: Coach is **available** when its setting is on, a checklist is imported and a key is saved for the chat provider. While it is on and not available, the group MUST say which of the two is missing.

**Switching it on for one meeting**

- **FR-008**: While Coach is available and no meeting runs, the main view MUST show a tick box `Coach this call` beside the notes control. It MUST be unticked whenever the panel opens and after every meeting; the choice is never remembered.
- **FR-009**: Coach MUST be offered only for a Google Meet call (decision 118): when the active tab is not one, the box is disabled and one line says why. The service worker MUST refuse a start with Coach whose tab is not a Meet call, or when Coach is not available, and start nothing.
- **FR-010**: While the box is ticked, and for a running meeting with Coach, the notes control MUST be shown even when Ask is off (017 FR-002 as amended).
- **FR-011**: Pressing Start with the box ticked MUST follow the user's reminder setting exactly (owner, 2026-11-27, "(a) Follow my setting exactly", decision 133): with the setting off, nothing is asked; with it on, the ordinary consent reminder (001 FR-007) is shown, once, as for a meeting without Coach. Coach MUST add no dialog, tick box or text of its own (contracts/coach-ui.md C1 to C3 are withdrawn). Cancelling the reminder starts nothing.
- **FR-012**: No coach request MUST be made for a meeting that did not start with Coach ticked and the start command's `coach.confirmedAt`; that time is the moment Start went ahead (after the ordinary reminder when it is shown, at the press of Start when it is not) and MUST be stored in the meeting's coach record (the stored shape is unchanged). The service worker still refuses a Coach start without it; it no longer depends on any Coach-specific confirmation by the user. When the checklist has a transcript-notice entry, its point is ticked only when the host is heard saying it on the call (decision 134, owner "5a"; supersedes the tick from the confirmation): on the host's own settled line that holds the entry's consent patterns, found by the local check, shown like every other done point, never from Start, never marked as confirmed before Start, and not waiting for the other party's answer; it comes off only when that line changes or goes (FR-015). The model is never asked about it and what is sent to the model does not change. The consent state is yes from Start, so Coach sends with no spoken confirmation (amends 022 FR-003 to FR-005, where the replay harness's `--assume-consent`-era rule still ticks it on the host's line and the other party's yes). The record's fourth line and the strip say only what happened (FR-029, the record file contract).
- **FR-013**: Coach MUST NOT be switchable on for a meeting that started without it.
- **FR-014**: From Start, a match of the transcript question during the call MUST NOT by itself switch Coach off, hold it or show anything. Only this sequence acts: a settled line of the user that matches the checklist's consent patterns, and then the next settled line of a named other party holding a plain no and no plain yes. Coach then holds its requests and the strip asks the user with `They agreed` and `They declined`. `They declined` turns Coach off for the rest of the meeting (it cannot be turned on again, and the strip shows one line telling the user to press Stop); `They agreed` ends the hold and that exchange is not asked about again. Any other answer leaves Coach as it was. The check uses no model and no network. (The design's "a no heard there still switches the coach off" is kept as: a no stops the sending at once, and the user's word makes it final.)
- **FR-015**: The strip MUST hold a tick box that turns Coach off for the running meeting. Turning it off MUST abandon a request in flight, discard its answer and make no further request; turning it on again (not possible after a no) resumes with the lines settled meanwhile. Turning Coach's setting off in Settings does the same to a running meeting.

**What is sent, where and when**

- **FR-016**: While a meeting with Coach runs and Coach is on for it, the extension MUST examine the meeting on a 15-second beat, with the side panel open or closed. A request MUST be made only when a settled line is new or changed or a point must be judged again, never while another is in flight, never before Start went ahead (`confirmedAt`), never after Coach was turned off, and never while FR-014, FR-026 or FR-046 to FR-048 hold it back.
- **FR-017**: A coach request MUST hold only: the fixed instruction; the checklist's point ids, who must say each, and their descriptions; the never-say entries that have a description; the user's name; the meeting's settled lines (reference, time, speaker as shown, text), each sent once and again only when changed; the notes, once and again when replaced; and the coach's own earlier answers for that meeting. It MUST NOT hold audio, the meeting platform's kept captions, Ask's questions or answers, a line that is not settled, the checklist's patterns, labels or approved lines, or a key.
- **FR-018**: Coach requests MUST go only to the chat provider (the chat provider setting), which MUST be read at every send and never kept for the meeting: after a change of the chat provider, the next request goes to the new one, after the same checks (FR-062). No code path MUST send one meeting's coach request to any other provider. Nothing of Coach goes anywhere else.
- **FR-019**: Only settled lines count (022 FR-009), so the strip runs behind the call. The strip MUST carry one line of help saying it is about half a minute behind.
- **FR-020**: When a meeting with Coach stops for any reason the extension can see, every line not yet checked MUST be checked in one last request, started in the Stop flow itself, at once, and abandoned if it has not finished within 20 seconds. It is made only if, at that moment, Coach is switched on for the meeting, its setting is on, a key is present, and consent is neither held nor declined. It ignores only the limit of FR-026, a failure pause and the retry spacing; it never ignores consent or the off switch. A request in flight at Stop is abandoned first and its lines join the last check. It is tried once. Whether it finishes or not, the record is then closed; a record whose last check did not finish says from what time the call was not checked (FR-041). Stop wins over every other pending change.
- **FR-021**: A point's description MAY say what does not count as covering it, in the description's own words (up to 300 characters). The request MUST carry every description whole and unchanged, and the fixed instruction MUST tell the model that everything a description requires must be met, that what it says does not count does not count, and that a part-match is not a tick. A contract test MUST hold both.
- **FR-022**: The checklist format gains version 2 (decision 125). In a version-2 file a must-hit point MAY carry `dueBy`: a whole number of minutes from 1 to 240, or `"end"`; and the file MAY carry `closingMinute`, a whole number from 1 to 240. A version-1 file stays valid and means what it meant. A file MUST be refused when `dueBy` or `closingMinute` appears under `version: 1`, when `dueBy` is on a point that is not must-hit, or when either value is outside its range; the error names the field and the point.
- **FR-023**: Minutes are counted on the conversation clock of 022 FR-006 (from the first settled line of a named other party; it does not run while every line is unidentified). A must-hit point with no `dueBy` is overdue when open two minutes in; with a number, when open at that minute; with `"end"`, never while the meeting runs. From `closingMinute`, an open point due by the end is marked still to do. When the meeting stops, every open must-hit point is recorded as not done, and those that had gone overdue keep the minute at which they did.
- **FR-024**: The replay harness MUST apply the same due points, MUST report for every must-hit point its due point and whether and when it went overdue, and MUST report a point due by the end only as done or not done by the end of the call.
- **FR-025**: The extension and the replay harness MUST run one implementation of the beat's decisions (what is examined, what is sent, how an answer is applied, what counts as a failure). The harness's results on the invented calls MUST differ from 022's only where this spec changes a rule (FR-023, FR-048).
- **FR-026**: Readable answers MUST be limited to 360 per meeting: one request per beat is the most there can be, so the limit cannot be reached before minute 90. A failed request, an unreadable answer, an abandoned request and the last check do not count. The strip MUST show the count against the limit. At the limit no further request is made until the last check; the strip says, quietly and in place, from what time lines are waiting for the end of the call; and the local checks (never-say patterns, due points, FR-014) go on. The limit is not final until the rate has been measured on one real call of more than 45 minutes (task T037).
- **FR-027**: A request that has not finished within 30 seconds MUST be abandoned and counted as failed. A request abandoned because Coach was turned off or the meeting stopped is not a failure: it pauses nothing, schedules no retry and counts towards nothing (FR-061).

**The strip**

- **FR-028**: For a meeting with a coach record, the main view MUST show the strip between the status line and the transcript, and nowhere else. It MUST never take more than 40% of the panel's height, never need sideways scrolling at 320 px, never cover the transcript, never move the focus, never open a dialog and never make a sound.
- **FR-029**: The strip MUST show every point by its label, under its group's name, groups in the order they first appear in the file and points in the file's order; points without a group are shown without a heading. A done point shows a tick and the time of its line as a link that scrolls the transcript to that line; the transcript-notice point is shown the same way, from the host's line (decision 134); nothing is marked as done before Start or as confirmed. Each state MUST also be given in words to assistive technology.
- **FR-030**: Exactly one open point, the first in the file's order, MUST be marked as next while any is open and Coach is on.
- **FR-031**: The tick rules of 022 (FR-014, FR-015) apply unchanged: a tick rests on a line id, only on a settled line spoken by the party the point names, stays unless that line changes, and is then judged again.
- **FR-032**: An overdue point MUST be shown differently from an open one, in place, with the word for it; a point still to do (FR-023) likewise. Neither is announced as an alert.
- **FR-033**: A never-say slip, found by a pattern or judged by the model on a settled line spoken by the user (022 FR-007, FR-008), MUST be shown as a warning with the entry's label, the correct figure when the checklist gives one, and the line's time as a link. It is the only element of Coach announced as an alert. The latest slip stays until dismissed or replaced; the strip shows the number of slips so far (`1 slip`, then `{n} slips`) from the first slip on, whether or not it has been dismissed, and nothing at zero.
- **FR-034**: A risk in an answer MUST be logged as a doubt only when it cites a line that was sent, still exists, is settled and was spoken by a named other party; otherwise it is ignored and counted. A doubt whose line changes is withdrawn. The strip MUST show the number of open doubts and let the user open the list at any time; from `closingMinute` on, when the checklist gives one, the open doubts MUST be listed without asking. Each doubt shows the coach's words and the line's time as a link, and has a control that marks it dealt with.
- **FR-035**: The strip MUST show at most one suggestion. A suggestion is shown only when it carries a line reference that was sent or the notes mark; with a line it shows that line's time as a link, from the notes it starts `From your notes:` and has no time (constitution II). A shown suggestion MUST NOT be replaced or cleared within 30 seconds of appearing, except that it is removed at once when its line changes or Coach goes off.
- **FR-036**: Coach MUST NOT show, during a meeting or after it, a count of yeses, a score or rank of the user, or a prompt to close; and MUST NOT show any share or ratio of talking while a meeting runs (decision 127).
- **FR-037**: While a meeting with Coach runs, the status line MUST show Coach's state: on with the provider's name, paused, at the limit, waiting for the user, or off (decision 114; constitution IV).
- **FR-038**: While speaker names are not working, the strip MUST say that Coach cannot tell who is speaking.

**After the call**

- **FR-039**: A meeting with Coach MUST have one coach record, stored with the meeting in the extension's local database in its own store, written only after the meeting has started successfully, holding: the checklist as it was at Start, the time Start went ahead, the provider and model, every point's state with its line and time, the points that went overdue and when, the slips, the doubts with their state, the numbers of readable, unreadable and failed requests, the tokens used, the time up to which the call was checked and, when that is not the end of the call, why; the never-say entries switched off under FR-059; and the two observations. While the meeting runs it also holds the coach's conversation (the lines as sent and the answers); that part MUST be removed when the record is closed, however it is closed.
- **FR-040**: A closed record MUST NOT change, with two exceptions that stay possible until the transcript is closed: a doubt can be marked dealt with, and a slip warning can be dismissed. Every other command on a closed record is refused.
- **FR-041**: After Stop the strip MUST show the final state: each point done with its time, not done, or not checked; overdue points marked; slips; doubts; and the observations of FR-042 and FR-043. A point is recorded as not done only when the call was checked to its end. When it was not, the strip MUST say from what time nothing was checked and why, and every point still open is shown as not checked.
- **FR-042**: The first observation is shown only after the meeting has stopped, only when at least 80% of the transcript's words are on lines with an identified speaker, and only when the user's words are more than 60% of the words on those lines. It states the share as a whole percentage and says that it counts lines with a known speaker only.
- **FR-043**: The second observation is shown only after the meeting has stopped, only when the user's settled lines hold at least six questions (a sentence ending in a question mark), and only when more than half of them start in the first third of the time between the first and the last line of a named other party. Both observations are computed on the machine, with no model.
- **FR-044**: `Download coach record` MUST save the record as one text file of its own, named after the meeting's download name with `Coach` added, from the strip after Stop and from that meeting's view on the Transcripts screen. The file MUST say from what time nothing was checked, when that is so, and mark later open points not checked. No transcript download, zip or merged file MUST hold anything from the coach, and nothing from the coach MUST be written into a transcript line (constitution II).
- **FR-045**: Deleting a meeting MUST delete its coach record in the same step, with its transcript, chat and notes; nothing of it remains readable. A coach record is otherwise kept as long as its meeting is. Removing the checklist in Settings MUST NOT change any stored record.

**When it fails**

- **FR-046**: Every request ends in exactly one of four ways: **readable** (an answer with a readable object), **unreadable**, **failed** (a passing error, or abandoned for time under FR-027) or **abandoned** (FR-061, which changes nothing). A failed request MUST show Coach as paused with a plain reason in the strip and the status line and MUST leave its lines to go again. After a failed or an unreadable request the next try comes no sooner than 15, then 30, then 60, then 120 seconds later, and stays at 120; the spacing is kept by the beat itself, so the next try needs no one to act. After ten requests in a row that were failed or unreadable, in any mix, no request is made until the user presses `Try again`. Only a readable answer clears the pause, the spacing and the run.
- **FR-047**: A request refused for the key, the account, billing or the model MUST pause Coach with what the user can do, and no request MUST be made until the user presses `Try again` or a key is saved. A key missing at the time of a beat is treated the same way.
- **FR-048**: An unreadable answer MUST tick nothing and MUST be treated as no answer: its turn is not kept and its lines go again. It does not count towards the limit of FR-026. Two in a row show Coach as paused; five with no readable answer between them (failed requests between them do not reset this) stop requests until the user presses `Try again`. So neither an outage, nor a run of unreadable answers, nor a mix of the two can use up the meeting's limit or run on unattended. (Changes 022's harness, which kept such a turn.)
- **FR-049**: No failure of Coach (a provider error, an unreadable answer, a slow pattern, an error in its own code, a reached limit) MUST stop, delay or alter capture, transcription, the minting of transcription keys, Start, Stop, speaker names, the stored transcript or its downloads.
- **FR-050**: The coach's state MUST be stored after every beat, so that a service worker restarted by the browser during a meeting continues the same record. A restart MUST NOT close a record: the lines of a request that was in flight go again, and nothing is paused on its account.
- **FR-051**: A coach record that is not closed and does not belong to the running meeting MUST be closed by the service worker, without sending anything: when the next meeting begins, and whenever the service worker handles any coach message for that meeting (a panel asking for its view included). This covers a crash and a last check that the browser cut short. The record is closed as not checked from the last checked time, with the conversation removed. The record of the running meeting is never closed for the service worker having restarted. Only the service worker writes or closes a coach record; the offscreen document never does.

**Disclosure, copy and records**

- **FR-052**: The provider disclosure in first-run setup and Settings MUST say that while Coach is on for a meeting the transcript and that meeting's notes are sent to the provider during the call (003 FR-016 and 008 FR-016 as amended).
- **FR-053**: Every string Coach adds to a screen, the validator's error texts included, MUST go through the copy review and be recorded in `specs/006-panel-redesign/copy-review.md`; the scanner test MUST enforce it.
- **FR-054**: Coach's log lines MUST hold only counts, kinds, model ids and timings: never a line of a transcript, a checklist's text, the notes, an answer or a key.
- **FR-055**: The extension MUST gain no new permission and no new network destination.
- **FR-056**: 003 FR-016, 017 FR-003 and FR-004, 001 FR-007 and 022 FR-001, FR-003 to FR-006 and FR-020 MUST be amended, narrowly, where this feature changes them, each with a design decision naming its source and date.
- **FR-057**: 022 FR-023 stands: no real call, nothing from one and nothing derived from one is written anywhere in this repo. The real-call check of this feature is recorded as pass or fail with its date and nothing about the call.
- **FR-058**: No checklist pattern MUST ever be run on the service worker's thread, on the audio-capturing document's own thread or on the side panel's own thread, at import or during a call. Patterns MUST be run in a separate worker that the extension can stop: at import with a limit of 100 ms per pattern per stress input, during a call with a limit of 100 ms per entry per batch, timed entry by entry so that a large batch cannot put a harmless entry over the limit. Patterns are compiled once per worker, not on every check.
- **FR-059**: An entry that overruns its limit during a call MUST be switched off for the rest of that meeting; the worker is stopped and started again without it, the other entries go on, and the strip, the record and its file say which never-say entry is no longer checked. If the entry is one of the transcript question's patterns, the question asked again can no longer be recognised: the confirmation at Start stands, Coach goes on, and the strip and the record say that the question is no longer listened for.
- **FR-060**: Every change to a coach record MUST go through one path in the service worker that applies changes one at a time, each to the record as it then is. Each stored field has one owner (the beat, the commands, or Stop), and what the user sees as Coach's state is worked out from those fields, never stored as one value that several writers set. A beat's result is applied only to the fields a beat owns, only if the request it belongs to is still the record's current one, the meeting is still running and Coach is still switched on; otherwise the result is discarded. A command's change made while a request is in flight MUST survive that request's completion.
- **FR-061**: Turning Coach off, or stopping the meeting, MUST abandon the request in flight. An abandoned request is not a failure, is not counted, pauses nothing and schedules no retry; its lines stay unchecked and go with the next request or the last check.
- **FR-062**: Every request, the last check included, MUST be made only if, at the moment it is sent, Coach's setting is on, a key is present for the chat provider as it is at that moment, the meeting started with Coach (FR-012), Coach is switched on for it, and consent is neither held nor declined. No request MUST ever be made for a meeting outside its own run and Stop flow: not when a panel opens it, not when the service worker starts, not on any later event.

### Key Entities

- **Coach settings**: on or off. No provider (decision 130), no key, no model.
- **Imported checklist**: the validated checklist (022, with version 2's due points), its file name and the date it was imported.
- **Coach record**: one per meeting with Coach (FR-039).
- **Point state**: open, done (line id, time, by an answer, or for the transcript-notice point by the host's own line), overdue (minute), still to do, not done (the call was checked to its end), not checked (it was not).
- **Slip**: a never-say entry, a line id, a time, found by a pattern or judged, dismissed or not.
- **Doubt**: the coach's words, a line id, a time, open or dealt with.
- **Suggestion**: one question, a line id or the notes mark, the time it was first shown.
- **Coach status**: on, off (by the user or by a no), waiting for the user's ruling, paused (reason; retrying or waiting for the user), at the limit (waiting for the last check), ended.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With Coach's setting off, or a meeting started without the box ticked, the automated suite observes zero coach requests and zero coach records, and the main view holds no element of Coach.
- **SC-002**: Across the automated suite, no coach request is made for a meeting without a stored confirmation, and none after a no, after Coach is turned off or after the last check; at the limit none until the last check.
- **SC-003**: On the invented calls with the fake provider, the harness ticks every point the labels mark as hit by an identified speaker and none marked missed, as in 022, and the point due by the end is never reported overdue.
- **SC-004**: Every version-1 checklist fixture of 022 is accepted unchanged and produces the same must-hit results as in 022.
- **SC-005**: In the e2e build, with transcription failing over to reconnect and the chat fixture failing every request, every transcript line of the fixture is stored and shown, and the strip shows Coach paused.
- **SC-006**: In the e2e build a tick appears in the strip within two beats of its fixture line settling and its scripted answer arriving.
- **SC-007**: Deleting a meeting leaves no row for it in any store, the coach record's included.
- **SC-008**: No transcript download holds a string from the coach's record, in any of the three download forms.
- **SC-009**: The strip passes the automated accessibility check, and at 320 × 600 px takes no more than 40% of the height with a 12-point checklist in five groups.
- **SC-010**: In a real 15-minute Meet call on the default model, checked by the owner: the ticks he expects appear, typically within about half a minute of the line; no never-say warning appears that he judges false; the count ends near 40 readable answers; the transcript is complete. Recorded as pass or fail with the date (FR-057).
- **SC-011**: With a checklist holding the pattern `(\w+\s?)+$` and a 2,000-character line, the automated suite shows the import refused within one second; and, with that pattern forced past import, a running meeting whose service worker answers a transcription-key request within 100 ms while the pattern is being matched, the entry switched off, and the other entries still checked.
- **SC-012**: For each of the commands off, ruling, dealt with, dismiss and try again arriving while a request is in flight, and for Stop arriving while a request is in flight, the automated suite shows the command's change in the stored record after the request ends, no request after an off, no failure recorded for an abandoned request, and exactly one last check after Stop.
- **SC-013**: In a replay of a 90-minute generated call, no beat makes more than one request, so the limit cannot be reached (this shows the counting; the real rate is T037's to measure); with the limit set low enough to reach, the points said after the limit are ticked by the last check, and with the last check made to fail they are recorded as not checked.
- **SC-014**: In the e2e build: a first byte later than the last check's limit, Stop, the panel closed, Coach's setting turned off, the panel reopened on that meeting: zero requests after Stop's one, the record closed as not checked to the end, no stored conversation.
- **SC-015**: Across the automated suite, no request is made while consent is held or after it is declined, the last check included; a match of the transcript question with no plain no after it changes nothing the user can see.

## Cost

Measured in the second proof run on `gpt-6.1-sol`: about 38 requests and 183,000 input tokens for a 15-minute call, 95% read from the provider's cache, $0.054 a call at the provider's published prices of 2026-11-26. That is about 2.5 requests a minute.

Two things are not known. The rate was measured only on 15-minute calls; it cannot be more than 4 a minute (one per beat), and a longer call may run nearer that. And the cost of a call grows with about the square of its length, because each request replays the call so far (from cache); nothing longer than 15 minutes has been measured. The figures below apply that growth to the measurement and are estimates, not measurements:

| Call length | Requests at the measured rate | Estimated cost | Requests at the ceiling | Estimated cost |
|---|---|---|---|---|
| 15 minutes | about 38 (measured) | $0.054 (measured) | 60 | about $0.09 |
| 30 minutes | about 75 | about $0.22 | 120 | about $0.35 |
| 60 minutes | about 150 | about $0.86 | 240 | about $1.40 |
| 90 minutes | about 225 | about $1.95 | 360 | about $3.10 |

The limit is 360 readable answers: 90 minutes at the ceiling, so a call of up to 90 minutes is always covered, and about 2 hours 25 minutes at the measured rate (estimated at about $5 if a call ran that long). A slower beat late in a long call was considered and left out, because it saves about a fifth of the cost and makes the strip later exactly when the closing points are said. The last check adds one request. A generated call can show that the counting works; it says nothing about the real rate. So the limit is not called final until task T037 has measured the rate and the tokens on one real call of more than 45 minutes with the harness; the manual check records the same for one live call. The provider bills the user's own key; the extension shows the request count, not money.

## Out of scope

- Coaching the other party's side; scoring, ranking or comparing users; any history or total across meetings.
- Zoom and Teams (decision 118). A meeting on those sites runs as before, without Coach.
- Switching Coach on for a meeting that is already running.
- A model choice for Coach, and any model not in the app's list.
- Judging by model whether a doubt was answered; editing a checklist in the extension; more than one stored checklist; choosing a checklist per meeting.
- Yes and no forms in languages other than English for the question asked again mid-call (022, open).
- PDF or Word briefs; anything that builds a brief. The brief is the meeting's notes as they are (008).
- Rolling Coach out to more than one user, issuing or revoking keys, and anything a company does around the extension (decisions 119, 120): the extension stays a personal tool with user-supplied keys (constitution VI).
- An auto-posted notice to the other party (ROADMAP, later).
- Writing anything of the coach into a transcript, a transcript download or the knowledge-base export.
- Any company's checklist or script: a company keeps its own file outside this repo.

## Assumptions

- The figures above come from five calls; they are a reason to build, not a guarantee. Only `gpt-6.1-sol` has been measured as the coach (022, run 2). Coach on Anthropic is allowed, because it follows the provider contract, and it is unmeasured: a run of `pnpm eval:coach --provider anthropic` on the invented fixtures is owed before the Anthropic path is called proven (T030), and until then the manual check says so.
- The provider's cache keeps hitting when earlier turns are replayed byte for byte, as measured; if a provider changes that, cost rises and accuracy does not change.
- English calls. The transcription's punctuation is good enough to count questions for the second observation; where it is not, the observation is not shown (fewer than six).
- A user who turns Coach on has read what the provider keeps; the disclosure is the same text Ask shows, with Coach's sentence added.
- The fixed instruction is byte-identical to the one proven in 022's second run. Any change to it is a change to proven behaviour and needs a new run of the harness before release.

## Red team, round 1 (26 Nov)

Three must-fixes and five should-fixes, all accepted.

**Must-fix**

1. *A slow pattern could freeze the service worker.* Patterns were to be matched, and validated at import, on the service worker's one thread, which also mints every transcription key and handles Start and Stop; FR-049 was false as designed. Fixed: patterns never run there or on the audio-capturing document's own thread. During a call they run in a dedicated worker started by the offscreen document, at import in one started by the side panel; either is stopped on a time limit. An overrunning pattern is refused at import and switched off for the meeting during a call, and the record says so (FR-005, FR-049, FR-058, FR-059, SC-011; research R11; tasks T032, T033).
2. *The beat wrote back a stale record.* A beat read the record, waited up to 30 seconds for the provider, and stored its own old copy, losing any command made meanwhile and sending a request after Coach was turned off. Fixed: one serialised write path; a beat's completion re-reads the record and applies only its own result, and only if its request is still current and Coach is on; an abandoned request is never a failure; Stop wins and the last check is guaranteed (FR-020, FR-027, FR-060, FR-061, SC-012; research R15; task T034).
3. *The cap made every call over about an hour wrong.* At 150 requests the limit fell near minute 59, later points were never sent and were recorded as not done, and the file did not say so. Fixed: the limit was raised to 300 answered requests (360 readable answers after round 2), sized for 90 minutes with the cost stated; the last check is outside the limit; a record not checked to its end says from what time, and marks open points not checked, never not done (FR-020, FR-026, FR-039, FR-041, FR-044, SC-013; Cost).

**Should-fix**

4. *Where the figures come from* is now stated: both columns are the second run, on the instruction of `a322e66`, firm labels. Decision 122 and task T030 say the same.
5. *The plan's readings were listed as owner rulings.* Decisions 116, 124, 125, 127 and 128 are now under "The plan's readings, awaiting the owner", and three points were OPEN for him, with a task that held the work that depends on them (T036; all three answered 2026-11-27).
6. *Orphaned records* are closed when the next meeting begins, never at service-worker start-up, which happens mid-meeting by design (FR-050, FR-051; research R8; tasks T014, T017).
7. *Failures and the limit*: retries back off, an abandoned request does not count, failed requests do not use the limit, and ten failures or five unreadable answers in a row wait for the user (FR-026, FR-046, FR-048; tightened in round 2).
8. *A closed record* still takes "dealt with" and a slip dismissal, and nothing else (FR-040).

**Notes fixed**: turning Coach off in Settings takes effect at once (US7.6, FR-015); the talk-share line says it counts lines with a known speaker only; the confirmation is worded as the user's own statement; US6 and FR-043 give the same "first third"; task T035 checks in a real panel whether the Meet-only line can read the active tab's address.

## Red team, round 2 (26 Nov)

The last round. Two must-fixes and nine should-fixes, all accepted.

**Must-fix**

1. *A record stuck in `closing` sent the transcript later.* Round 1 let a last check that the browser cut short be finished by any later event, so opening the panel on an old meeting could send its transcript, even with Coach turned off or the key removed since. Fixed: the last check is one request, started in the Stop flow and given 20 seconds, inside the 30 seconds the browser allows a service worker after its last event; it is never made later. Any later event for a meeting that has ended closes a record left `closing` as not checked to the end and deletes its conversation, sending nothing. Every request, the last check included, checks at the moment of sending that the setting is on, a key is present and consent is neither held nor declined (FR-020, FR-051, FR-062, SC-014; research R8; tasks T016, T029).
2. *The last check could send while consent was held.* It ran unless Coach was off or declined, and ignored "a pause". Fixed: it ignores only the limit, a failure pause and the retry spacing. A meeting stopped while held for the user's ruling is closed unchecked from the time the hold began, with its own reason in the record and the file (FR-020, FR-062, SC-015; US2.9).

**Should-fix**

3. *Status transitions had several writers.* There is no stored status any more: the switch belongs to the commands, consent and the failure pause to the beat, the phase to Stop, and what the user sees is worked out from them. The retry spacing is the beat's own field, so a retry can fire (FR-046, FR-060; data-model.md "Who owns what").
4. *A false match of the transcript question mid-call* could leave Coach waiting for a button, or turn it off on an unrelated "No, …". Now a mid-call match does nothing by itself; only a plain no after it holds the requests and asks the user, and only the user's `They declined` turns Coach off (FR-014, US2.7, US2.8; research R3). This reads the design's "a no heard there still switches the coach off" as: stops sending at once, final on the user's word.
5. *"owner 2026-11-26" on the plan's readings* is removed from 022 FR-001, 022 FR-006 and 001 FR-007; they are worded as readings awaiting the owner.
6. *The 300-request claim* rested on a rate measured only on 15-minute calls. The limit is now 360, which is 90 minutes at the ceiling of one request per beat; the spec says what is measured and what is estimated, and T037 measures a real call of more than 45 minutes before the limit is final (FR-026, Cost).
7. *E2E timing values could not reach the offscreen document.* They travel in `offscreen/begin` (contracts/coach-messages.md; T015, T018, T019).
8. *The offscreen document would have written coach records.* Closing an interrupted meeting's record moves to the service worker's own begin path (FR-051; T014, T017).
9. *A record written before the meeting began was orphaned when the start failed.* It is written only after the start succeeded (FR-039; T017).
10. *The lint boundary was too narrow.* It now covers the whole service worker, the whole offscreen document and the whole side panel except the two worker files, and bans `parseChecklist` there too (T032).
11. *Mixed failures and unreadable answers* have one definition of each outcome, one run counter that a mix cannot evade, and unreadable answers no longer use the limit (FR-046, FR-048).

**Notes fixed**: research R2 no longer says `checkConsent` and `findSlips` carry over unchanged; the last check is tried once, said the same way everywhere; FR-012 and 022 FR-005 agree on what ticks the transcript-notice point; the success criteria are in order; the matcher times each entry, so a large batch cannot switch off a harmless entry; the usage figures are stated as the second run's on `gpt-6.1-sol` (38 requests, about 183,000 input tokens, $0.054 a call).

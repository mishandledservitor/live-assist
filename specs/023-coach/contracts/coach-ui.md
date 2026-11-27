# Contract: Coach on screen (023)

Every string here is a working label. Each goes through the copy review before it ships and is recorded as K51 in `specs/006-panel-redesign/copy-review.md` (FR-053); the review may change the words, not the behaviour. `{provider}` is the name of the chat provider (`OpenAI` or `Anthropic`): Coach has no provider of its own (decision 130, 2026-11-27).

## Surfaces

| Surface | What Coach adds |
|---|---|
| Settings screen | one group, `Coach`, after `Questions` |
| Main view, before Start | a tick box beside the notes control; one line when the tab is not a Meet call |
| The consent step at Start | one dialog with the provider named and a confirmation box, whenever Coach is ticked |
| Main view, status line | one dot, `Coach` |
| Main view, between the status line and the transcript | the strip |
| Transcripts screen, single-meeting view | one secondary button, `Download coach record` |

Nothing else changes. With Coach's setting off, only the Settings group's tick box exists.

## Settings group

| Id | String | When |
|---|---|---|
| S1 | `Coach` | group heading |
| S2 | `Follow a checklist during the call` | the tick box |
| S3 | (removed 2026-11-27) | Coach's group has no provider choice of its own: Coach uses the chat provider (decision 130). The existing `Answers from` control under Questions is shown whenever Ask or Coach is on (decision 131). The id is not reused |
| S4 | `Checklist` | heading over the import control |
| S5 | `Import checklist` | button, no checklist stored |
| S6 | `{name} · {n} points · imported {date}` | a checklist is stored; `1 point` for one, `{n} points` for two or more (owner's ruling, 2026-11-27); `{date}` is the app's existing en-US style, `Nov 27, 2026` |
| S7 | `Replace` , `Remove` | buttons beside S6 |
| S8 | `This file can't be used as a checklist:` | above the list of problems |
| S9 | `Add a checklist to use Coach.` | setting on, no checklist |
| S10 | `Add an {provider} key to use Coach.` | setting on, no key for the chat provider |

The key field is the existing `KeyBlock` for the chat provider and the retention text the existing `ChatRetention`, closed by default (018). They sit under Questions with the existing `Answers from` control, shown once whenever Ask or Coach is on (decision 131); the model list stays with Ask. `ChatRetention`'s text gains one sentence per provider, in setup and Settings (FR-052):

| Id | String |
|---|---|
| S11 | `While Coach is on for a meeting, the transcript and that meeting's notes are also sent to {provider} during the call.` |

The validator's error texts (S12, the set in `src/core/coach/checklist.ts` plus the four of version 2 and the four import limits) are listed one per line under S8. A file that cannot be read or checked at all shows `The file could not be checked.` in the same place (owner's ruling, 2026-11-27: the text is reused for an unreadable file). The import worker has two more texts of its own, found by the copy review (K51): `The file took too long to check. Try again, or simplify its patterns.` when the check does not finish, and `The checklist couldn't be saved. Try again.` when the stored copy cannot be written.

## Before Start

| Id | String | When |
|---|---|---|
| M1 | `Coach this call` | tick box; shown when Coach is available and no meeting runs; unticked on every panel opening and after every meeting |
| M2 | `Coach works on Google Meet calls only.` | the active tab's address can be read and is not a Meet call; the box is disabled. If the address cannot be read (research R16, T035) the box stays enabled and a refused Start shows this line |

While M1 is ticked the notes control is shown even with Ask off.

A Start the service worker refuses with `coach-unavailable` does not say what is missing. The panel first reads the checklist and the key status again; if it then knows, it shows S9 or S10; if it still cannot tell, it shows the general Start-failure text the app already uses for an offscreen failure (`Transcription couldn't start because the audio capture failed. Press Start to try again; if it keeps failing, reload live-assist in chrome://extensions.`). No new string (owner's ruling, 2026-11-27).

## The consent step at Start, with Coach ticked

Shown whenever `Coach this call` is ticked, whatever the reminder setting: the reminder setting is left to the user (owner, 2026-11-27, decision 132). With Coach ticked this is the one dialog Start shows, in place of the ordinary reminder, not before or after it. Same dialog element as today (`role="alertdialog"`).

| Id | String |
|---|---|
| C1 | `Ask everyone in the meeting before you start: the call is transcribed and read by AI. Their voices are sent to ElevenLabs. During the call the transcript and your notes are sent to {provider}. The transcript is kept on this computer.` |
| C2 | `I asked, and they agreed` (tick box). This is the user's own statement: the extension did not hear it, and every place that reports it says who confirmed (the record file's fourth line). |
| C3 | `Start` (disabled until C2 is ticked), `Cancel` |

Without Coach the reminder is unchanged and follows the setting.

## Status line

One more dot, label `Coach`, only for a running meeting with a coach record.

| State | Text | Tone |
|---|---|---|
| on | `on, sending to {provider}` | ok |
| paused | `paused` | problem; the reason is the strip's P-line, repeated in the problems list |
| at-limit | `waiting for the end of the call` | neutral |
| hold, or a run waiting for the user | `waiting for you` | problem |
| off, declined | `off` | neutral |

## The strip

A `section` labelled `Coach`, `aria-live="off"`. Max height 40% of the panel, scrolling inside itself; labels wrap; no sideways scroll at 320 px.

Row 1: tick box `Coach` (T1), the count `{n} of 360 checks` (T2), and a help mark whose text is T3.

| Id | String | When |
|---|---|---|
| T1 | `Coach` | tick box; unticking turns Coach off for the meeting |
| T2 | `{n} of 360 checks` | requests so far |
| T3 | `Coach is about half a minute behind the call.` | help text |
| T4 | group names and point labels | from the checklist, never from the extension |
| T5 | `done at {mm:ss}`, `done before Start`, `not done yet`, `next`, `overdue`, `still to do`, `not done`, `not checked` | each point's state, visible as a mark and given in words to assistive technology; `{mm:ss}` is a link to the line |
| T6 | `Don't say: {label}. Correct: {correct}.` or `Don't say: {label}.` followed by `{mm:ss}` | the slip warning, `role="alert"`; the only alert in Coach |
| T7 | `Dismiss` | on T6 |
| T8 | `1 slip` \| `{n} slips` | from the first slip on, whether or not it has been dismissed; `1 slip` for one, `{n} slips` for two or more; nothing at zero |
| T9 | `Doubts: {n}` | button that opens and closes the list; `{n}` is the open ones |
| T10 | `{text} {mm:ss}` and button `Dealt with` | one row per open doubt; listed without asking from the closing minute |
| T11 | `Try: {text} {mm:ss}` or `From your notes: {text}` | the suggestion |
| T12 | `They may have said no to the transcript. Did they agree?` with buttons `They agreed`, `They declined` | consent `hold`: the transcript question was heard again and the next line of the other party held a plain no. Nothing is sent while it shows. A match followed by anything else shows nothing |
| T13 | `They declined. Coach is off for this call. Press Stop to turn the transcript off.` | the user pressed `They declined` |
| T14 | `Coach can't tell who is speaking until speaker names work.` | speaker names not active |

Pauses (one line, in the strip and in the status line's problems list):

| Id | String | Kinds |
|---|---|---|
| P1 | `Coach paused: couldn't reach {provider}. Trying again.` | network, unavailable, overloaded, unknown, timeout; tries come 15, 30, 60, then 120 seconds apart |
| P1b | `Coach paused: couldn't reach {provider}.` with button `Try again` | ten requests in a row failed or unreadable, in any mix |
| P2 | `Coach paused: {provider} is limiting requests. Trying again.` | rate-limited |
| P3 | `Coach paused: {provider} refused the key. Check it in Settings.` with button `Try again` | invalid-key, forbidden, missing-key |
| P4 | `Coach paused: check billing for your {provider} account.` with `Try again` | billing |
| P5 | `Coach paused: {provider} can't use this model right now.` with `Try again` | model-unavailable |
| P6 | `Coach paused: the last answers couldn't be read. Trying again.` | two unreadable answers in a row |
| P6b | `Coach paused: the answers couldn't be read.` with button `Try again` | five unreadable answers with no readable one between them, whatever request came last: five unreadable answers followed by a network failure or by a rate limit are P6b, not P1b or P2 (P1b needs ten requests in a row; its text does not name rate limiting, owner's ruling 2026-11-27) |
| P7 | `Lines after {mm:ss} are checked when you press Stop.` | at the limit; not an alert, no problem tone |
| P8 | `No longer checking: {label}.` | a never-say entry switched off for the meeting (FR-059) |
| P9 | `No longer listening for the transcript question.` | a consent pattern switched off for the meeting (FR-059); Coach goes on |

Order of rows: row 1; T6 when there is a slip; T12, T13, T14 or a P-line when one applies; the groups; T9 and T10; T11.

Keyboard: every control is a native button, link or tick box in document order; no key is taken over.

## After Stop

The strip stays for the meeting shown until `Close transcript`. Row 1 loses the tick box and the count; the points show `done at {mm:ss}`, `not done` or `not checked`, with `overdue` kept where it applied. `Dealt with` and `Dismiss` still work; nothing else does (FR-040).

| Id | String | When |
|---|---|---|
| A1 | `On the lines with a known speaker, you spoke about {n}% of the words.` | FR-042 |
| A2 | `Most of your questions came in the first third of the call.` | FR-043 |
| A3 | `Nothing after {mm:ss} was checked: {why}.` with `{why}` one of `Coach was off`, `there was no {provider} key`, `Coach was waiting for your answer`, `they declined`, `{provider} did not answer in time`, `the last check was interrupted` | the record has `unchecked`; open points then read `not checked` |
| A5 | `Checking the last lines.` | phase `closing`, for at most 30 seconds |
| A4 | `Download coach record` | button, here and on the Transcripts single-meeting view |

## Never shown (the review's Delete list, A16)

`yeses`, `Yes count`, `talk ratio`, `Talk time` (while a meeting runs), `Score`, `Close now`, `Ask for the sale`, `Coach is listening`, `AI coach`, `Great job`, `You're on track`.

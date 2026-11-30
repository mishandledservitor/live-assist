# Contract: the coach record file (023)

`coachRecordFile(meeting, record)` in `src/core/export/coach-record-file.ts`, pure. Saved by `Download coach record` as `<the meeting's download name> — Coach.txt` (the name from `download-names.ts`, so `Meeting — 26-11-2026 at 14h05 — Coach.txt`). It is never placed in the 013 zip, the 016 merged file or any transcript file.

```text
Coach record
Meeting — 26-11-2026 at 14h05
Checklist: Kite club sales call
Coach started at 14:05.
Checked by OpenAI (gpt-6.1-sol), 38 requests, to the end of the call.

Opening
  [done 00:42] Transcript notice
  [done 01:12] Yes to the plan

Price
  [done 11:40] Price said (overdue from minute 10)

Next step
  [not done] Dated next step

Never-say slips
  [06:02] Refund window. Correct: 30 days from the first payment.

Doubts (the coach's wording, not a quote)
  [07:31] Worried about the monthly price (dealt with)
  [09:48] Wants to ask a partner first

After the call
  On the lines with a known speaker, you spoke about 68% of the words.
```

Rules:

- Times are the line's start on the meeting clock, `mm:ss` (or `h:mm:ss`), as the transcript shows them. Every done point shows its line's time, the transcript-notice point included (decision 134); the clock time Coach started is on the fourth line.
- A group heading is the checklist's group name; points without a group come first under no heading.
- Sections with nothing in them are left out, except that every point of the checklist is always listed.
- The doubts are the model's words; the section heading says so. No other line of the file is written by a model. No line of the transcript is copied into the file.
- The `Checked by` line names the provider and model of the latest request. If the chat provider changed during the meeting (decision 130: Coach follows it), the file names the latest only; it does not list earlier ones.
- The fourth line is exactly `Coach started at hh:mm.` (the clock time of `confirmedAt`, the moment Start went ahead). It says nothing about asking or agreeing: the file never states or implies that anyone confirmed or agreed (decision 134).
- When the call was not checked to its end, the fifth line ends `nothing after 59:10 was checked: Coach was waiting for your answer.` (or another reason of contracts/coach-ui.md A3: `off`, `no-key`, `held`, `declined`, `failed`, `interrupted`) in place of `to the end of the call`, and every point still open reads `[not checked]`. `[not done]` appears only in a file whose fifth line says the call was checked to its end.
- A never-say entry switched off during the call is listed under `Never-say slips` as `Not checked after 12:30: Refund window.`
- No key, no notes text and no request or answer text is in the file.
- The example above is invented.

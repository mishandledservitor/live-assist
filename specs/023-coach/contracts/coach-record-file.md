# Contract: the coach record file (023)

`coachRecordFile(meeting, record)` in `src/core/export/coach-record-file.ts`, pure. Saved by `Download coach record` as `<the meeting's download name> — Coach.txt` (the name from `download-names.ts`, so `Meeting — 26-11-2026 at 14h05 — Coach.txt`). It is never placed in the 013 zip, the 016 merged file or any transcript file.

```text
Coach record
Meeting — 26-11-2026 at 14h05
Checklist: Kite club sales call
Confirmed before Start at 14:05: the other party was asked and agreed.
Checked by OpenAI (gpt-6.1-sol), 38 requests.

Opening
  [done before Start] Transcript notice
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
  You spoke for about 68% of the call.
```

Rules:

- Times are the line's start on the meeting clock, `mm:ss` (or `h:mm:ss`), as the transcript shows them. The point ticked by the confirmation shows `done before Start`; the confirmation's clock time is on the fourth line.
- A group heading is the checklist's group name; points without a group come first under no heading.
- Sections with nothing in them are left out, except that every point of the checklist is always listed.
- The doubts are the model's words; the section heading says so. No other line of the file is written by a model. No line of the transcript is copied into the file.
- A record closed without the last check ends with `The call ended before the last lines were checked.`
- No key, no notes text and no request or answer text is in the file.
- The example above is invented.

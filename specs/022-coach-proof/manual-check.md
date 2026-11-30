# Manual check record: 022 Coach, phase 1

The real-call check of this feature is a run of the replay harness over real calls, by the owner, with his key. Real calls, their labels and the score files stay outside this repo (decision 121, FR-023): record here only pass or fail, the date, the provider and model, and the bar that was applied. Write nothing about the calls or the people on them.

Run twice on 2026-11-26. The rows below are the second run's, figures only, each on the instruction of commit `a322e66` and with firm labels only (decision 123; `specs/023-coach/spec.md`, "Where the figures come from"). No bar for trusting the coach was set (022 SC-008, left open); the third column says what was counted, not a threshold passed.

| Date | Provider and model | Calls | Bar applied | Result |
|---|---|---|---|---|
| 2026-11-26 (the second run; instruction of `a322e66`) | OpenAI `gpt-6.1-sol` | Five replayed calls, firm labels | None set; counted: expected items ticked, ticks not expected, false never-say alarms, unreadable answers | 25 of 25 expected items ticked; 4 ticks the labels did not expect (3 of them on one loosely described item); 0 false never-say alarms; 0 unreadable answers. Median about 33 seconds from a line to its tick. Usage, the second run's: 38 requests for a 15-minute call, about 183,000 input tokens (95% read from cache), $0.054 a call at the provider's published prices of 2026-11-26 |
| 2026-11-26 (the second run; instruction of `a322e66`) | OpenAI `gpt-6-luna` | Five replayed calls, firm labels | None set; counted as above | 17 of 25 expected items ticked; unexpected ticks not carried here; 5 false never-say alarms; 6 unreadable answers. Usage not carried here |

Owed: a run of `pnpm eval:coach --provider anthropic` on the invented fixtures before Coach on Anthropic is called proven (decision 130; `specs/023-coach/manual-check.md`). Only Sol has been measured on a real call.

Automated coverage in place: `tests/unit/core/coach/*.test.ts` (checklist, numbers, never-say, lines, consent, request, answer, ticks), `tests/unit/spikes/coach-replay.test.ts` (the harness on the invented calls with the fake provider, the path guard), `tests/unit/lint/boundaries.test.ts` (the coach folder never imports kept captions).

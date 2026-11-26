# Manual check record: 022 Coach, phase 1

The real-call check of this feature is a run of the replay harness over real calls, by the owner, with his key. Real calls, their labels and the score files stay outside this repo (decision 121, FR-023): record here only pass or fail, the date, the provider and model, and the bar that was applied. Write nothing about the calls or the people on them.

Not yet run.

| Date | Provider and model | Calls | Bar applied | Result |
|---|---|---|---|---|
| | | | | |

Automated coverage in place: `tests/unit/core/coach/*.test.ts` (checklist, numbers, never-say, lines, consent, request, answer, ticks), `tests/unit/spikes/coach-replay.test.ts` (the harness on the invented calls with the fake provider, the path guard), `tests/unit/lint/boundaries.test.ts` (the coach folder never imports kept captions).

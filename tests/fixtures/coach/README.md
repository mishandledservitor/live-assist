# Coach fixtures (022, 023)

Every call here is invented for the tests: the kite club, the people and what they say do not exist. No real call, and nothing taken from one, belongs in this folder or anywhere else in the repo (design decision 121).

- `checklist.json`: an invented checklist in the format of `specs/022-coach-proof/contracts/checklist-format.md`.
- `calls/<name>.txt`: a call in the form of a live-assist download, `[mm:ss] Name: text`.
- `calls/<name>.labels.json`: what really happens in that call (which line hits each item, or `missed`; the never-say slips), who the host is, and notes for the replay (`specs/022-coach-proof/contracts/replay-harness.md`).

| Call | The hard case |
|---|---|
| `call-01-host-says-yes` | The host says "Yes, good" and "Yes, exactly" right beside the other party's items. One line settles under the wrong name until corrected by hand; another is relabelled wrongly and back. |
| `call-02-late-label` | A label that settles at 9.8 seconds, a wrong name first, a line that stays unidentified, and two lines that arrive as one and are split. One item is never hit. |
| `call-03-slip-in-words` | The wrong refund window spoken as words, "trial", "no one has ever cancelled", and another member named. The other party repeats the wrong figure, which is no slip. |
| `call-04-declined` | The other party says no to the transcript. |
| `call-05-same-second` | Two lines start in the same second, twice. The answer to the transcript question is unclear and the host states it. |
| `call-06-next-step-at-end` (023) | With `checklist-v2.json`: a dated next step agreed in the last minute (due by the end), the price said at 12:05 against a due point of 10, and descriptions that say what does not count. |
| `call-07-ninety-minutes` (023) | 90 minutes, generated from a seed by `generate-long-call.ts` (`pnpm exec tsx tests/fixtures/coach/generate-long-call.ts`; the tests check the committed files against it). It shows that the counting works, not how often a real model asks. |
| `call-08-false-match` (023) | The host never says the notice and later says a sentence that holds the notice patterns, which the other party answers with a question. Run with `--as-extension` the requests start at once and the notice point is ticked on that later line, the only line that holds the patterns. |

- `checklist-v2.json`: the same invented club in the format of `specs/023-coach/contracts/checklist-format.md`: version 2, a closing minute, due points, and descriptions that say what does not count. A label file names it with `"checklist": "checklist-v2.json"`.


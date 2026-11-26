# Coach fixtures (022)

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

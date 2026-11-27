# Contract: the checklist file, version 2 (023)

Extends [022's contract](../../022-coach-proof/contracts/checklist-format.md); every rule there still holds. `parseChecklist(value)` returns the checklist whole or every problem found.

```json
{
  "version": 2,
  "name": "Kite club sales call",
  "closingMinute": 12,
  "items": [
    {
      "id": "notice",
      "label": "Transcript notice",
      "who": "host",
      "description": "The host says the call is transcribed and read by AI, asks if that is okay, and the other party agrees.",
      "group": "Opening",
      "mustHit": true
    },
    {
      "id": "kite-size",
      "label": "Kite size",
      "who": "other",
      "description": "The other party says which size of kite they fly. Saying only that they own a kite does not count.",
      "group": "Their kite"
    },
    {
      "id": "price",
      "label": "Price said",
      "who": "host",
      "description": "The host states the monthly price as a figure.",
      "group": "Price",
      "mustHit": true,
      "dueBy": 10
    },
    {
      "id": "next-step",
      "label": "Dated next step",
      "who": "other",
      "description": "The other party agrees to a next step on a named day. Agreeing to 'talk soon' does not count.",
      "group": "Next step",
      "mustHit": true,
      "dueBy": "end"
    }
  ],
  "consent": { "item": "notice", "host": ["transcrib", "\\bai\\b", "okay|ok\\b|all right|alright"] },
  "neverSay": [],
  "approvedLines": []
}
```

## New in version 2

| Field | Where | Value | Meaning |
|---|---|---|---|
| `dueBy` | an item with `mustHit: true` | a whole number 1-240 | overdue when still open that many minutes into the conversation |
| `dueBy` | the same | `"end"` | never overdue while the call runs; still to do from `closingMinute`; not done if open when the call stops |
| (absent) | a must-hit item | | overdue when still open 2 minutes into the conversation, as in version 1 |
| `closingMinute` | the file | a whole number 1-240 | the minute from which the call is treated as closing: open doubts are listed and items due by the end are marked still to do |

The conversation's minutes run from the start of the first settled line spoken by a named other party. The clock does not run while every line is unidentified.

## Refusals added

- `version` is neither `1` nor `2`.
- `dueBy` or `closingMinute` in a file whose `version` is `1`: `items[3] (next-step): dueBy needs version 2.`
- `dueBy` on an item whose `mustHit` is not `true`.
- `dueBy` that is not a whole number from 1 to 240 or the string `"end"`; `closingMinute` that is not a whole number from 1 to 240.

A version-1 file is read exactly as 022 read it.

## What does not count

There is no field for it. A description may say what does not count, within its 300 characters, as `kite-size` and `next-step` do above. The request sends every description whole, and rule 1 of the fixed instruction requires all of it to be met. Contract test (`tests/unit/core/coach/fuzzy-items.test.ts`): a checklist with such a description passes `parseChecklist` unchanged; `buildCoachRequest` puts the description in the first turn byte for byte; `COACH_PROMPT` holds the sentences `says something does not count, all of it must be met` and `A part-match does not count.`

## Import limits (the extension, not `parseChecklist`)

A file over 100,000 characters, more than 100 items, more than 100 never-say entries, or a pattern (consent or never-say) over 200 characters is refused with the limit named. So is a file with a pattern that does not finish within 100 ms on any stress input: `neverSay (refund-window): the pattern is too slow to use.` The check runs in a worker the side panel starts and stops; no pattern is run in the service worker (research R11). The harness does not apply these.

`parseChecklist` itself is split so that nothing needs to run a pattern to read a file's shape: `parseChecklistShape(value)` applies every rule except the approved-lines rule and compiles each pattern without running it; `approvedLineClashes(checklist)` runs the patterns against the approved lines. `parseChecklist` calls both and behaves as in 022; because it runs patterns, lint forbids it in the service worker, the offscreen document and the side panel outside the two worker files (research R11).

## In the replay harness

`mustHitOverdue` in the score file becomes one row per must-hit item:

```json
"mustHit": [
  { "item": "notice", "dueBy": 2, "overdueAtSeconds": null, "doneBy": "end-of-call" },
  { "item": "price", "dueBy": 10, "overdueAtSeconds": 600, "doneBy": "end-of-call" },
  { "item": "next-step", "dueBy": "end", "overdueAtSeconds": null, "doneBy": "not-done" }
]
```

The command line keeps every flag of 022 (`--assume-consent` as it was) and gains three. `--as-extension` (named `--confirmed-at-start` until decision 134) replays as the extension runs: consent is yes from Start, the notice point is ticked when the host is heard saying the notice sentence and by nothing else, and a hold needs the notice sentence followed by a plain no. Without it the harness reads consent by 022's rule, for calls held before Coach ran from Start. `--limit <n>` sets the readable answers allowed before the last check (default 360). `--fail-last-check` makes the last check fail. A label file may name its checklist among the fixtures (`"checklist": "checklist-v2.json"`; a plain file name in `tests/fixtures/coach`, fixtures runs only). No consumer reads the old `mustHitOverdue` key of a score file (it was read by nothing but the report), so it is replaced, not kept; `checkedUntilSeconds` and `notChecked` are new beside `mustHit`. The harness makes the last check at the end of the call, as Stop does.

A long invented call (`call-07-ninety-minutes`, generated by a seeded script, not written by hand) is replayed to show that the counting works (it says nothing about the real rate, which T037 measures), and with `--limit 40` to show that points said after the limit are ticked by the last check, and marked not checked when `--fail-last-check` is given (SC-013).

`dueBy` is the effective due point (2 for an item with none). `overdueAtSeconds` is the first beat at which the item was overdue, never set for an item due by the end. `doneBy` is `end-of-call` when the item was ticked by the call's last line and `not-done` otherwise. The Markdown report shows the same three columns in place of `Must-hit overdue`. An answer that cannot be read is no longer kept as a turn: it is counted under `unparsed` and its lines go again at the next beat (023 FR-048).

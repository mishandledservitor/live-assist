# Contract: the replay harness (022)

```sh
pnpm eval:coach --input <folder> --output <folder> --checklist <file> [--provider anthropic|openai] [--model <id>]
                [--dry-run] [--speed <n>] [--seed <n>] [--assume-consent] [--others-rate <0..1>] [--revise-rate <0..1>] [--answers]
pnpm eval:coach --fixtures --output <folder> [--dry-run] …
```

- `--input`: a folder of `*.labels.json` files (and, if a label file gives a relative transcript path, the transcripts). `--fixtures` uses the committed invented calls and checklist instead; `--input` and `--checklist` are then not allowed.
- `--output`: where the score files go. Created if missing.
- `--input`, `--output`, `--checklist` and every transcript path MUST resolve outside this checkout and, from a worktree, outside the main checkout; otherwise the harness exits with status 2 before reading or writing, naming the path.
- `--provider`, `--model`: as `eval:ask`, except the defaults: the coach's own, `openai` and `gpt-6.1-sol` (owner's ruling, 26 Nov 2026; Ask keeps `gpt-6-luna`), and on `anthropic` the chat default. An explicit `--model` wins and is checked against the provider; the key comes from `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` in the shell and nowhere else. `--dry-run` uses the fake provider and needs neither.
- `--speed`: 1 (default) sleeps between beats so the replay takes as long as the call; `n` sleeps 1/n of that; `0` does not sleep. The call clock and the scores do not depend on it.
- `--seed`: the seed for simulated settling (default 1).
- `--assume-consent`: treat the first settled line from a named other party as a yes when the host's consent sentence never comes. For calls held before the notice existed. The score file records that it was used.
- `--others-rate`, `--revise-rate`: the share of lines that stay unidentified, and that get the wrong name before the right one (defaults 0 and 0.05).
- `--answers`: also write the provider's answers to `answers-<stamp>.json` in the output folder. They are the model's own words about the calls.

Exit status: 0 done, 2 a path was refused, 1 anything else. A call whose transcript is not in the `[mm:ss] Name: text` form is skipped and named.

## Label file

```json
{
  "transcript": "call-01.txt",
  "host": "Dana Whitlock",
  "items": {
    "notice": { "line": 2, "time": "00:09", "quote": "…" },
    "plan-yes": { "line": 4, "time": "00:21", "quote": "…", "unsure": true },
    "price": "missed"
  },
  "slips": [{ "entry": "refund-window", "line": 31, "time": "06:02", "quote": "…" }],
  "replay": {
    "lateSettle": [{ "line": 4, "afterMs": 9800 }],
    "wrongFirst": [5],
    "stayOthers": [9],
    "split": [12],
    "settleAs": [{ "line": 14, "as": "Dana Whitlock" }],
    "relabel": [{ "line": 7, "atMs": 95000, "to": "Dana Whitlock" }],
    "hostSays": { "atMs": 40000, "answer": "agreed" },
    "fakeMistakes": [{ "item": "plan-yes", "line": 3 }]
  }
}
```

`line` is the 1-based number of the transcript line among the file's `[mm:ss]` lines, which is what tells two lines in one second apart; `time` and `quote` are for the person checking the label and are verified against the transcript when the file is loaded (a mismatch is an error). `unsure` marks a label the person was not sure of, and the score carries the mark; a missed item can be unsure too, written `{ "missed": true, "unsure": true }`. Any label may carry a `note` for the person checking it, which the harness ignores. `replay` is optional and used mainly by the invented calls: `lateSettle` fixes when a line's name settles; `wrongFirst` gives a line the wrong speaker's name at 6 seconds and the right one at 9; `stayOthers` leaves it unidentified; `split` makes a line and the next arrive as one and split 8 seconds after it ends (the second piece then has the id `<line>.w<k>`); `settleAs` settles a line under another name for good; `relabel` is a correction by hand at a time on the call clock; `hostSays` is the host stating the answer to the transcript question; `fakeMistakes` are wrong answers for the fake provider to give. A label file with no items is replayed and reported without a comparison.

## Score file

`score-<stamp>.json`, and the same content as `score-<stamp>.md`:

```json
{
  "run": { "provider": "…", "model": "…", "dryRun": false, "seed": 1, "assumeConsent": false, "beatMs": 15000, "othersRate": 0, "reviseRate": 0.05 },
  "calls": [
    {
      "call": "call-01",
      "consent": "yes",
      "requests": 14,
      "failures": 0,
      "unparsed": 0,
      "ignored": 0,
      "withdrawn": 0,
      "usage": { "inputTokens": 0, "outputTokens": 0, "cacheReadTokens": 0, "cacheWriteTokens": 0 },
      "items": [
        { "item": "plan-yes", "expected": "hit", "expectedLine": 4, "ticked": true, "citedLine": 4, "delaySeconds": 27, "unsure": false }
      ],
      "falseTicks": [{ "item": "price", "citedLine": 17 }],
      "slips": { "caught": [{ "entry": "refund-window", "line": 31, "by": "pattern", "delaySeconds": 19 }], "missed": [], "unexpected": [] },
      "mustHitOverdue": [],
      "dropped": 0
    }
  ],
  "totals": { "calls": 0, "expectedHits": 0, "ticked": 0, "falseTicks": 0, "medianDelaySeconds": 0, "maxDelaySeconds": 0, "slipsExpected": 0, "slipsCaught": 0, "slipsUnexpected": 0, "requests": 0, "failures": 0, "usage": {} }
}
```

The score file holds item ids, line numbers and counts. It holds no line text. It is still derived from the calls it scores and is written only to `--output`.

# Contract: the replay harness (022)

```sh
pnpm eval:coach --input <folder> --output <folder> --checklist <file> [--provider anthropic|openai] [--model <id>]
                [--dry-run] [--speed <n>] [--seed <n>] [--assume-consent] [--others-rate <0..1>] [--revise-rate <0..1>]
pnpm eval:coach --fixtures --output <folder> [--dry-run] …
```

- `--input`: a folder of `*.labels.json` files (and, if a label file gives a relative transcript path, the transcripts). `--fixtures` uses the committed invented calls and checklist instead; `--input` and `--checklist` are then not allowed.
- `--output`: where the score files go. Created if missing.
- `--input`, `--output`, `--checklist` and every transcript path MUST resolve outside this checkout and, from a worktree, outside the main checkout; otherwise the harness exits with status 2 before reading or writing, naming the path.
- `--provider`, `--model`: as `eval:ask`; the key comes from `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` in the shell and nowhere else. `--dry-run` uses the fake provider and needs neither.
- `--speed`: 1 (default) sleeps between beats so the replay takes as long as the call; `n` sleeps 1/n of that; `0` does not sleep. The call clock and the scores do not depend on it.
- `--seed`: the seed for simulated settling (default 1).
- `--assume-consent`: treat the first settled line from a named other party as a yes when the host's consent sentence never comes. For calls held before the notice existed. The score file records that it was used.
- `--others-rate`, `--revise-rate`: the share of lines that stay unidentified, and that get the wrong name before the right one (defaults 0 and 0.05).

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
    "split": [{ "line": 12, "atWord": 6, "secondSpeaker": "Orla Fennimore" }],
    "relabel": [{ "line": 7, "atMs": 95000, "to": "Dana Whitlock" }],
    "hostSays": { "atMs": 40000, "answer": "agreed" },
    "fakeMistakes": [{ "item": "plan-yes", "line": 3 }]
  }
}
```

`line` is the 1-based number of the transcript line among the file's `[mm:ss]` lines, which is what tells two lines in one second apart; `time` and `quote` are for the person checking the label and are verified against the transcript when the file is loaded (a mismatch is an error). `unsure` marks a label the person was not sure of; the score lists those separately. `replay` is optional and used mainly by the invented calls.

## Score file

`score-<stamp>.json`, and the same content as `score-<stamp>.md`:

```json
{
  "run": { "provider": "…", "model": "…", "dryRun": false, "seed": 1, "assumeConsent": false, "beatMs": 15000 },
  "calls": [
    {
      "call": "call-01",
      "consent": "yes",
      "requests": 14,
      "failures": 0,
      "usage": { "inputTokens": 0, "outputTokens": 0, "cacheReadTokens": 0, "cacheWriteTokens": 0 },
      "items": [
        { "item": "plan-yes", "expected": "hit", "expectedLine": 4, "ticked": true, "citedLine": 4, "delaySeconds": 27, "unsure": false }
      ],
      "falseTicks": [{ "item": "price", "citedLine": 17 }],
      "slips": { "caught": [], "missed": [], "unexpected": [] },
      "dropped": 0
    }
  ],
  "totals": { "expectedHits": 0, "ticked": 0, "falseTicks": 0, "medianDelaySeconds": 0, "slipsExpected": 0, "slipsCaught": 0, "slipsUnexpected": 0, "requests": 0 }
}
```

The score file holds item ids, line numbers and counts. It holds no line text. It is still derived from the calls it scores and is written only to `--output`.

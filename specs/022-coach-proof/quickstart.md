# Quickstart: Coach, phase 1 (022)

```sh
pnpm install
pnpm exec vitest run tests/unit/core/coach tests/unit/spikes/coach-replay.test.ts tests/unit/lint/boundaries.test.ts
```

The harness on the invented calls, with no key and no network (the output folder must be outside the repo):

```sh
pnpm eval:coach --fixtures --dry-run --speed 0 --output ~/coach-proof-out
```

The same calls against a real model (the key only in the shell, never in a file). With no `--provider` or `--model` the coach uses `openai` and `gpt-6.1-sol` (needs `OPENAI_API_KEY`):

```sh
export ANTHROPIC_API_KEY=…
pnpm eval:coach --fixtures --provider anthropic --model claude-haiku-5-5 --speed 0 --output ~/coach-proof-out
```

Your own calls: put a label file per call in a folder outside the repo (format in `contracts/replay-harness.md`), with your checklist outside the repo too:

```sh
pnpm eval:coach --input ~/calls/labels --checklist ~/calls/checklist.json --output ~/calls/scores --provider anthropic --model claude-haiku-5-5
```

Record the result in `manual-check.md` as pass or fail with the date and nothing about the calls.

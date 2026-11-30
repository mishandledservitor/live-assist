# Quickstart: Coach, phase 2 (023)

```sh
pnpm install
pnpm exec vitest run tests/unit/core/coach tests/unit/spikes/coach-replay.test.ts
pnpm eval:coach --fixtures --dry-run --speed 0 --output ~/coach-proof-out   # the invented calls, no key, no network
pnpm build:e2e && pnpm exec playwright test tests/e2e/coach.spec.ts
```

By hand, in a Meet call with someone who has agreed (the real-call check, `manual-check.md`):

1. Settings → Coach: tick the box, save the chat provider's key (Coach uses the provider chosen under Questions; it has no choice of its own), import a checklist file kept outside this repo.
2. On the Meet tab, attach a brief with the notes control if there is one, tick `Coach this call`, press Start, confirm.
3. Watch the strip: ticks under their groups, the count, the status line. Say a never-say line on purpose; untick `Coach` and tick it again.
4. Press Stop. Read the final state, `Download coach record`, then delete the meeting and check the record is gone from the Transcripts screen.

Record pass or fail with the date, the provider and model, the request count and the token totals. Write nothing about the call or the people on it.

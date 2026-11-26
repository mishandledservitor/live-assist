// pnpm eval:coach --input <folder> --output <folder> --checklist <file> [--provider anthropic|openai] [--model <id>]
// Without --provider/--model: openai and gpt-6.1-sol, the coach's own default (src/core/coach/defaults.ts); Ask keeps gpt-6-luna.
//                 [--dry-run] [--speed <n>] [--seed <n>] [--assume-consent] [--others-rate <r>] [--revise-rate <r>] [--answers]
//                 [--confirmed-at-start] [--limit <n>] [--fail-last-check]   (023: the replay as the extension runs it)
// pnpm eval:coach --fixtures --output <folder> [--dry-run] …
//
// 022 (contracts/replay-harness.md): replays finished transcripts as live produces them (lines arrive unidentified,
// settle after a delay, some revised or split), drives the coach core on a 15-second beat, and writes a score file.
// 023: the beat's decisions are the extension's own (src/core/coach/session.ts), so the replay reports each must-hit
// point's due point (`mustHit`), how far the call was checked, and makes the last check at the call's end.
//   --confirmed-at-start  consent is yes from the first moment, as after the confirmation at Start; without it, 022's
//                         rule: the notice sentence and a yes (older calls). --assume-consent works as before.
//   --limit <n>           readable answers allowed before the last check (the extension's limit is 360).
//   --fail-last-check     the last check fails, so what it would have ticked is reported as not checked.
// A label file may name its checklist among the fixtures: "checklist": "checklist-v2.json" (only with --fixtures).
// The input folder holds one `<name>.labels.json` per call. The key comes from the shell only. Real calls, their
// labels and the scores never enter this repo: every path given must be outside the checkout (design decision 121),
// and the harness stops before reading or writing anything if one is not.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseChecklist } from '../src/core/coach/checklist';
import { createChatProvider } from '../src/providers/chat/factory';
import { requireChatKey } from './lib/ask-eval';
import { createFakeCoachProvider } from './lib/coach-fake';
import {
  buildTimeline,
  checkoutRoots,
  fixtureChecklistName,
  loadLabels,
  parseCoachArgs,
  parseTranscript,
  refusedRoot,
  renderScore,
  replayCall,
  summarize,
  type CallScore,
  type ReplayOptions,
  type ScoreFile,
} from './lib/coach-replay';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FIXTURES = join(ROOT, 'tests/fixtures/coach');
const BEAT_MS = 15_000;
/** The fake provider's response time on the call clock. */
const DRY_RUN_LATENCY_MS = 2000;

class Refused extends Error {}

async function main(): Promise<void> {
  const run = parseCoachArgs(process.argv.slice(2));
  const roots = checkoutRoots(ROOT);
  const outside = (flag: string, path: string) => {
    const root = refusedRoot(path, roots);
    if (root)
      throw new Refused(
        `${flag} ${path} is inside the repo checkout ${root}. Calls, labels and scores stay outside it.`,
      );
    return resolve(path);
  };

  // Every path is checked before anything is read or written.
  const output = outside('--output', run.output);
  const input = run.fixtures ? join(FIXTURES, 'calls') : outside('--input', run.input!);
  const checklistPath = run.fixtures ? join(FIXTURES, 'checklist.json') : outside('--checklist', run.checklist!);

  const readChecklist = async (path: string) => {
    const parsed = parseChecklist(JSON.parse(await readFile(path, 'utf8')));
    if (!parsed.ok) throw new Error(`The checklist was refused:\n- ${parsed.errors.join('\n- ')}`);
    return parsed.checklist;
  };
  const checklist = await readChecklist(checklistPath);

  const key = run.dryRun ? null : requireChatKey(run.provider, process.env);
  const options: ReplayOptions = {
    seed: run.seed,
    othersRate: run.othersRate,
    reviseRate: run.reviseRate,
    assumeConsent: run.assumeConsent,
    confirmedAtStart: run.confirmedAtStart,
    limit: run.limit,
    failLastCheck: run.failLastCheck,
    beatMs: BEAT_MS,
    latencyMs: run.dryRun ? DRY_RUN_LATENCY_MS : 'measured',
    sleep: (ms) => (run.speed === 0 ? Promise.resolve() : new Promise((done) => setTimeout(done, ms / run.speed))),
  };

  const files = (await readdir(input)).filter((n) => n.endsWith('.labels.json')).sort();
  if (files.length === 0) throw new Error(`No *.labels.json file in ${input}.`);
  const scores: CallScore[] = [];
  const answers: Record<string, (string | null)[]> = {};
  for (const file of files) {
    const name = file.replace(/\.labels\.json$/, '');
    const raw = JSON.parse(await readFile(join(input, file), 'utf8')) as { transcript?: unknown; checklist?: unknown };
    if (typeof raw.transcript !== 'string') throw new Error(`${file}: transcript must be the path of the call's file.`);
    const transcriptPath = resolve(dirname(join(input, file)), raw.transcript);
    if (!run.fixtures) outside(`${file}: transcript`, transcriptPath);
    const transcript = parseTranscript(await readFile(transcriptPath, 'utf8'));
    if (!transcript) {
      console.log(`${name}: skipped, its transcript is not in the [mm:ss] Name: text form.`);
      continue;
    }
    // Only the invented calls may name their checklist, and only among the fixtures.
    const named = run.fixtures ? fixtureChecklistName(raw.checklist) : null;
    const callChecklist = named ? await readChecklist(join(FIXTURES, named)) : checklist;
    const labels = loadLabels(raw, transcript, callChecklist);
    const provider = key
      ? createChatProvider(run.provider, key, (url, init) => fetch(url, init))
      : createFakeCoachProvider({
          checklist: callChecklist,
          labels,
          refOf: buildTimeline(transcript, labels, options).refOf,
          failOn: [],
        });
    console.log(`${name}: replaying ${transcript.length} lines${run.speed === 1 ? ' at call speed' : ''}…`);
    const { score, requests } = await replayCall({
      name,
      transcript,
      labels,
      checklist: callChecklist,
      provider,
      model: run.model,
      options,
    });
    scores.push(score);
    answers[name] = requests.map((r) => r.answer);
    const hits = score.items.filter((i) => i.expected === 'hit');
    console.log(
      `${name}: consent ${score.consent}, ${score.requests} requests, ${hits.filter((i) => i.ticked).length} of ${hits.length} labelled items ticked, ${score.falseTicks.length} false.`,
    );
  }

  const scoreFile: ScoreFile = {
    run: {
      provider: run.dryRun ? 'fake' : run.provider,
      model: run.dryRun ? 'fake' : run.model,
      dryRun: run.dryRun,
      seed: run.seed,
      assumeConsent: run.assumeConsent,
      confirmedAtStart: run.confirmedAtStart,
      limit: run.limit,
      failLastCheck: run.failLastCheck,
      beatMs: BEAT_MS,
      othersRate: run.othersRate,
      reviseRate: run.reviseRate,
    },
    calls: scores,
    totals: summarize(scores),
  };
  await mkdir(output, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  await writeFile(join(output, `score-${stamp}.json`), `${JSON.stringify(scoreFile, null, 2)}\n`);
  await writeFile(join(output, `score-${stamp}.md`), renderScore(scoreFile));
  // The model's own words about the calls: only on request, and only ever in the output folder.
  if (run.answers) await writeFile(join(output, `answers-${stamp}.json`), `${JSON.stringify(answers, null, 2)}\n`);
  console.log(`\nScore: ${join(output, `score-${stamp}.md`)}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : 'eval:coach failed');
  process.exitCode = e instanceof Refused ? 2 : 1;
});

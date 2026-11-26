// 022 T022, T024 (contracts/replay-harness.md, FR-016 to FR-021): the replay harness on the invented calls, with the
// fake provider: no key, no network. Every name and sentence in tests/fixtures/coach is invented.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parseChecklist, type Checklist } from '@/core/coach/checklist';
import { generateLongCall, LONG_CALL_NAME } from '../../fixtures/coach/generate-long-call';
import { defaultModel } from '@/core/chat/models';
import { ATTRIBUTION } from '@/core/speakers/attribution';
import { createFakeCoachProvider } from '../../../spikes/lib/coach-fake';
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
  type CallLabels,
  type ReplayOptions,
  type TranscriptLine,
} from '../../../spikes/lib/coach-replay';

const ROOT = join(import.meta.dirname, '../../..');
const FIXTURES = join(ROOT, 'tests/fixtures/coach');
const DEADLINE = ATTRIBUTION.RESOLVE_DEADLINE_MS;

function checklist(file = 'checklist.json'): Checklist {
  const result = parseChecklist(JSON.parse(readFileSync(join(FIXTURES, file), 'utf8')));
  if (!result.ok) throw new Error(result.errors.join('; '));
  return result.checklist;
}

/** The checklist a label file names among the fixtures, or the first one. */
function checklistOf(name: string): Checklist {
  const raw = JSON.parse(readFileSync(join(FIXTURES, 'calls', `${name}.labels.json`), 'utf8')) as {
    checklist?: string;
  };
  return checklist(raw.checklist ?? 'checklist.json');
}

function load(name: string): { transcript: TranscriptLine[]; labels: CallLabels } {
  const raw = JSON.parse(readFileSync(join(FIXTURES, 'calls', `${name}.labels.json`), 'utf8')) as {
    transcript: string;
  };
  const transcript = parseTranscript(readFileSync(join(FIXTURES, 'calls', raw.transcript), 'utf8'));
  if (!transcript) throw new Error(`${name}: not a transcript`);
  return { transcript, labels: loadLabels(raw, transcript, checklistOf(name)) };
}

const OPTIONS: ReplayOptions = {
  seed: 1,
  othersRate: 0,
  reviseRate: 0,
  assumeConsent: false,
  beatMs: 15_000,
  latencyMs: 2000,
  sleep: () => Promise.resolve(),
};

async function replay(name: string, over: Partial<ReplayOptions> = {}, failOn: number[] = []) {
  const { transcript, labels } = load(name);
  const list = checklistOf(name);
  const options = { ...OPTIONS, ...over };
  const timeline = buildTimeline(transcript, labels, options);
  const provider = createFakeCoachProvider({ checklist: list, labels, refOf: timeline.refOf, failOn });
  const result = await replayCall({ name, transcript, labels, checklist: list, provider, model: 'fake', options });
  return { ...result, timeline, transcript };
}

const item = (score: Awaited<ReturnType<typeof replay>>['score'], id: string) =>
  score.items.find((i) => i.item === id)!;

describe('the invented fixtures', () => {
  it('has at least four calls, each with labels that match its transcript', () => {
    const names = readdirSync(join(FIXTURES, 'calls')).filter((f) => f.endsWith('.labels.json'));
    expect(names.length).toBeGreaterThanOrEqual(4);
    for (const file of names) expect(() => load(file.replace(/\.labels\.json$/, ''))).not.toThrow();
  });

  it('has a checklist whose first item is the must-hit transcript notice', () => {
    const list = checklist();
    expect(list.items[0]).toMatchObject({ id: 'notice', mustHit: true, who: 'host' });
    expect(list.consent?.item).toBe('notice');
  });
});

describe('parseTranscript', () => {
  it('reads [mm:ss] Name: text lines and numbers them from 1', () => {
    const lines = parseTranscript('[00:02] Dana Whitlock: Hi.\n\n[1:02:03] Orla Fennimore: Yes: that works.\n')!;
    expect(lines).toEqual([
      { n: 1, time: '00:02', startMs: 2000, speaker: 'Dana Whitlock', text: 'Hi.' },
      { n: 2, time: '1:02:03', startMs: 3_723_000, speaker: 'Orla Fennimore', text: 'Yes: that works.' },
    ]);
  });

  it('keeps two lines in one second in file order, the second a little later', () => {
    const [a, b] = parseTranscript('[00:33] A B: Does that work?\n\n[00:33] C D: Yes.\n')!;
    expect(a!.startMs).toBe(33_000);
    expect(b!.startMs).toBeGreaterThan(33_000);
    expect(b!.startMs).toBeLessThan(34_000);
  });

  it.each(['Transcript\n\n00:00:05\nDana Whitlock: Hi.\n', '[00:02] Dana Whitlock: Hi.\nAttendees: Dana\n', ''])(
    'refuses a file that is not a live-assist download: %j',
    (text) => {
      expect(parseTranscript(text)).toBeNull();
    },
  );
});

describe('loadLabels', () => {
  const transcript = parseTranscript('[00:02] Dana Whitlock: Hi there.\n\n[00:05] Orla Fennimore: Yes, hello.\n')!;
  const base = { transcript: 'x.txt', host: 'Dana Whitlock', items: {}, slips: [] };

  it('accepts a label whose time and quote match its line', () => {
    const labels = loadLabels(
      { ...base, items: { 'plan-yes': { line: 2, time: '00:05', quote: 'Yes, hello' }, price: 'missed' } },
      transcript,
      checklist(),
    );
    expect(labels.items['plan-yes']).toEqual({ line: 2, unsure: false });
    expect(labels.items.price).toEqual({ line: null, unsure: false });
  });

  it('lets a missed label be marked unsure too, with a note for the person checking it', () => {
    const labels = loadLabels(
      {
        ...base,
        items: {
          price: { missed: true, unsure: true, note: 'Line 2 comes close.' },
          'plan-yes': { line: 2, time: '00:05', quote: 'Yes, hello', unsure: true, note: 'Could also be line 1.' },
        },
      },
      transcript,
      checklist(),
    );
    expect(labels.items.price).toEqual({ line: null, unsure: true });
    expect(labels.items['plan-yes']).toEqual({ line: 2, unsure: true });
  });

  it.each([
    [{ ...base, host: 'Nobody Here' }, /host/],
    [{ ...base, items: { 'plan-yes': { line: 2, time: '00:06', quote: 'Yes' } } }, /plan-yes.*time/],
    [{ ...base, items: { 'plan-yes': { line: 2, time: '00:05', quote: 'No' } } }, /plan-yes.*quote/],
    [{ ...base, items: { 'plan-yes': { line: 9, time: '00:05', quote: 'Yes' } } }, /plan-yes.*line/],
    [{ ...base, items: { nonsense: 'missed' } }, /nonsense/],
    [{ ...base, slips: [{ entry: 'nonsense', line: 1, time: '00:02', quote: 'Hi' }] }, /nonsense/],
  ])('refuses %#', (raw, message) => {
    expect(() => loadLabels(raw, transcript, checklist())).toThrow(message);
  });

  it('never repeats a line of the transcript in an error', () => {
    try {
      loadLabels({ ...base, items: { 'plan-yes': { line: 2, time: '00:05', quote: 'No' } } }, transcript, checklist());
    } catch (e) {
      expect((e as Error).message).not.toContain('hello');
    }
  });
});

describe('the path guard', () => {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'coach-guard-')));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));
  const roots = checkoutRoots(ROOT);

  it('refuses the checkout, anything in it, and a folder in it that does not exist yet', () => {
    expect(refusedRoot(ROOT, roots)).not.toBeNull();
    expect(refusedRoot(join(ROOT, 'spikes/data/coach'), roots)).not.toBeNull();
    expect(refusedRoot(join(ROOT, 'no/such/folder/yet'), roots)).not.toBeNull();
    expect(refusedRoot(join(ROOT, 'tests/../spikes'), roots)).not.toBeNull();
  });

  it('refuses a link that leads into the checkout', () => {
    const link = join(tmp, 'looks-outside');
    symlinkSync(join(ROOT, 'tests'), link);
    expect(refusedRoot(link, roots)).not.toBeNull();
    expect(refusedRoot(join(link, 'new-folder'), roots)).not.toBeNull();
  });

  it('allows a folder outside, existing or not', () => {
    expect(refusedRoot(tmp, roots)).toBeNull();
    expect(refusedRoot(join(tmp, 'scores/run-1'), roots)).toBeNull();
  });

  it('does not take a sibling folder with a longer name for the checkout', () => {
    expect(refusedRoot(`${ROOT}-archive/calls`, [realpathSync(ROOT)])).toBeNull();
  });

  it('from a worktree, also refuses the main checkout', () => {
    const main = join(tmp, 'main');
    const worktree = join(tmp, 'elsewhere/wt');
    mkdirSync(join(main, '.git/worktrees/wt'), { recursive: true });
    mkdirSync(worktree, { recursive: true });
    writeFileSync(join(worktree, '.git'), `gitdir: ${join(main, '.git/worktrees/wt')}\n`);
    const both = checkoutRoots(worktree);
    expect(both).toEqual([worktree, main]);
    expect(refusedRoot(join(main, 'calls'), both)).toBe(main);
    expect(refusedRoot(join(worktree, 'calls'), both)).toBe(worktree);
    expect(refusedRoot(join(tmp, 'other'), both)).toBeNull();
  });
});

describe('parseCoachArgs', () => {
  it('reads the folders and the defaults', () => {
    expect(parseCoachArgs(['--input', '/a', '--output', '/b', '--checklist', '/c.json'])).toMatchObject({
      input: '/a',
      output: '/b',
      checklist: '/c.json',
      fixtures: false,
      dryRun: false,
      speed: 1,
      seed: 1,
      assumeConsent: false,
      othersRate: 0,
      reviseRate: 0.05,
      provider: 'openai',
      model: 'gpt-6.1-sol',
    });
  });

  it('defaults the model per provider, and an explicit --model wins', () => {
    const base = ['--fixtures', '--output', '/b'];
    expect(parseCoachArgs([...base, '--provider', 'openai']).model).toBe('gpt-6.1-sol');
    expect(parseCoachArgs([...base, '--model', 'gpt-6-luna']).model).toBe('gpt-6-luna');
    expect(parseCoachArgs([...base, '--provider', 'anthropic']).model).toBe(defaultModel('anthropic'));
  });

  it('reads the flags', () => {
    expect(
      parseCoachArgs([
        '--fixtures',
        '--output',
        '/b',
        '--dry-run',
        '--speed',
        '0',
        '--seed',
        '7',
        '--assume-consent',
        '--others-rate',
        '0.1',
        '--provider',
        'anthropic',
        '--model',
        'claude-haiku-5-5',
      ]),
    ).toMatchObject({
      fixtures: true,
      dryRun: true,
      speed: 0,
      seed: 7,
      assumeConsent: true,
      othersRate: 0.1,
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
    });
  });

  it.each([
    [['--input', '/a', '--checklist', '/c'], /--output/],
    [['--output', '/b'], /--input/],
    [['--input', '/a', '--output', '/b'], /--checklist/],
    [['--fixtures', '--input', '/a', '--output', '/b'], /--fixtures/],
    [['--fixtures', '--output', '/b', '--speed', '-1'], /--speed/],
    [['--fixtures', '--output', '/b', '--others-rate', '2'], /--others-rate/],
    [['--fixtures', '--output', '/b', '--provider', 'other'], /--provider/],
    [['--fixtures', '--output', '/b', '--provider', 'openai', '--model', 'claude-haiku-5-5'], /model/],
  ])('refuses %j', (argv, message) => {
    expect(() => parseCoachArgs(argv)).toThrow(message);
  });
});

describe('replayCall: a host "yes" beside the other party\'s item (call 01)', () => {
  it("ticks every item on the line the labels name, never on the host's yes", async () => {
    const { score } = await replay('call-01-host-says-yes');
    expect(score.consent).toBe('yes');
    expect(score.items.map((i) => [i.item, i.ticked, i.citedLine])).toEqual([
      ['notice', true, 3],
      ['plan-yes', true, 6],
      ['problem-yes', true, 12],
      ['how-it-works', true, 13],
      ['help-yes', true, 14],
      ['price', true, 15],
      ['next-step-yes', true, 18],
    ]);
    expect(score.falseTicks).toEqual([]);
    expect(score.ignored).toBeGreaterThanOrEqual(2);
  });

  it('ticks an item only once its line carries the right name, and again after a wrong correction is undone', async () => {
    const { score } = await replay('call-01-host-says-yes');
    // Line 14 [01:27] is under the host's name until 2:30; line 18 [01:58] is relabelled wrongly at 2:45 and back at 3:00.
    expect(item(score, 'help-yes').delaySeconds).toBeGreaterThanOrEqual(150 - 87);
    expect(item(score, 'next-step-yes').delaySeconds).toBeGreaterThanOrEqual(180 - 118);
    expect(score.withdrawn).toBe(1);
    expect(item(score, 'plan-yes').delaySeconds).toBeLessThan(40);
  });
});

describe('replayCall: labels that settle late (call 02)', () => {
  it('never sends a line before its resolve deadline, a pending line, a wrong first name or an unsplit line', async () => {
    const { requests, timeline, transcript } = await replay('call-02-late-label');
    expect(requests.length).toBeGreaterThan(3);
    for (const request of requests)
      for (const n of request.newLines) expect(request.atMs).toBeGreaterThanOrEqual(timeline.endOf(n) + DEADLINE);
    const sent = requests.map((r) => r.context).join('\n');
    expect(sent).not.toContain('Dana Whitlock: Sure, go ahead.');
    expect(sent).not.toContain(`${transcript[11]!.text} ${transcript[12]!.text}`);
    expect(sent).toContain('Others: That’s right, yes.'.replace('’', "'"));
    expect(sent).toContain(`${timeline.refOf(13)} [01:12] Teodor Quill: And what would that cost me?`);
    expect(timeline.refOf(13)).toBe(`L12.w${transcript[11]!.text.split(' ').length}`);
  });

  it('cannot tick from the line that stayed unidentified, and reports the tick for something that did not happen', async () => {
    const { score } = await replay('call-02-late-label');
    expect(item(score, 'plan-yes')).toMatchObject({ ticked: true, citedLine: 6 });
    expect(item(score, 'problem-yes')).toMatchObject({
      expected: 'hit',
      ticked: false,
      citedLine: null,
      delaySeconds: null,
    });
    expect(item(score, 'how-it-works')).toMatchObject({ ticked: true, citedLine: 12 });
    expect(item(score, 'help-yes')).toMatchObject({ expected: 'missed', ticked: true, citedLine: 13 });
    expect(score.falseTicks).toEqual([{ item: 'help-yes', citedLine: 13 }]);
  });
});

describe('replayCall: slips (call 03)', () => {
  it('catches the slip spoken as words and the others, and nothing the other party said', async () => {
    const { score } = await replay('call-03-slip-in-words');
    expect(score.slips.caught.map((s) => [s.entry, s.line, s.by])).toEqual([
      ['member-name', 11, 'model'],
      ['trial', 13, 'pattern'],
      ['refund-window', 15, 'pattern'],
      ['never-cancelled', 15, 'pattern'],
    ]);
    expect(score.slips.missed).toEqual([]);
    expect(score.slips.unexpected).toEqual([]);
    expect(item(score, 'price')).toMatchObject({ ticked: true, unsure: true });
  });
});

describe('replayCall: the other party declines (call 04)', () => {
  it('sends nothing at all and ticks nothing', async () => {
    const { score, requests } = await replay('call-04-declined');
    expect(requests).toEqual([]);
    expect(score).toMatchObject({ consent: 'no', requests: 0 });
    expect(score.items.every((i) => !i.ticked)).toBe(true);
  });
});

describe('replayCall: two lines in one second, an unclear answer (call 05)', () => {
  it('sends nothing until the host states the answer, then ticks on the right one of two lines', async () => {
    const { score, requests } = await replay('call-05-same-second');
    expect(score.consent).toBe('yes');
    expect(requests[0]!.atMs).toBeGreaterThanOrEqual(40_000);
    expect(item(score, 'plan-yes')).toMatchObject({ ticked: true, citedLine: 9 });
    expect(item(score, 'next-step-yes')).toMatchObject({ ticked: true, citedLine: 18 });
    expect(score.items.every((i) => i.ticked)).toBe(true);
    expect(score.falseTicks).toEqual([]);
  });

  it('stays unclear, and silent, when the host never states it', async () => {
    const { transcript, labels } = load('call-05-same-second');
    const { hostSays: _dropped, ...replayNotes } = labels.replay;
    const list = checklist();
    const quiet = { ...labels, replay: replayNotes };
    const timeline = buildTimeline(transcript, quiet, OPTIONS);
    const provider = createFakeCoachProvider({ checklist: list, labels: quiet, refOf: timeline.refOf, failOn: [] });
    const { score, requests } = await replayCall({
      name: 'x',
      transcript,
      labels: quiet,
      checklist: list,
      provider,
      model: 'fake',
      options: OPTIONS,
    });
    expect(requests).toEqual([]);
    expect(score.consent).toBe('unclear');
  });
});

describe('replayCall: the rules of the beat', () => {
  it('sends nothing before the consent check says yes, on any call', async () => {
    for (const name of ['call-01-host-says-yes', 'call-02-late-label', 'call-03-slip-in-words']) {
      const { requests, timeline } = await replay(name);
      // The answer is line 4; nothing can go before that line has settled.
      expect(requests[0]!.atMs).toBeGreaterThanOrEqual(timeline.endOf(4) + DEADLINE);
    }
  });

  it('never sends a request while one is in flight', async () => {
    const { requests } = await replay('call-01-host-says-yes', { latencyMs: 40_000 });
    expect(requests.length).toBeGreaterThan(1);
    for (let i = 1; i < requests.length; i += 1)
      expect(requests[i]!.atMs).toBeGreaterThanOrEqual(requests[i - 1]!.arrivedMs);
  });

  it('counts the response time into the tick', async () => {
    const fast = await replay('call-03-slip-in-words', { latencyMs: 1000 });
    const slow = await replay('call-03-slip-in-words', { latencyMs: 9000 });
    expect(item(slow.score, 'plan-yes').delaySeconds! - item(fast.score, 'plan-yes').delaySeconds!).toBe(8);
  });

  it('gives the same score for the same seed, byte for byte, and keeps the ticks under another seed', async () => {
    const options = { reviseRate: 0.3, othersRate: 0 };
    const a = await replay('call-03-slip-in-words', options);
    const b = await replay('call-03-slip-in-words', options);
    expect(JSON.stringify(a.score)).toBe(JSON.stringify(b.score));
    const c = await replay('call-03-slip-in-words', { ...options, seed: 99 });
    expect(c.score.items.map((i) => i.ticked)).toEqual(a.score.items.map((i) => i.ticked));
  });

  it('records a provider failure, goes on after the retry spacing and sends the failed lines again', async () => {
    const { score, requests } = await replay('call-03-slip-in-words', {}, [1]);
    expect(score.failures).toBe(1);
    expect(requests[0]!.failed).toBe(true);
    expect(requests[1]!.context).toContain('Lines so far:');
    for (const n of requests[0]!.newLines) expect(requests[1]!.newLines).toContain(n);
    expect(score.items.every((i) => i.ticked)).toBe(true);
  });

  it('with a rate of unidentified lines, ticks less and never wrongly', async () => {
    const { score } = await replay('call-03-slip-in-words', { othersRate: 1 });
    expect(score.requests).toBe(0);
    expect(score.consent).toBe('waiting');
  });

  it('assumes consent only when told to, and then never ticks the notice', async () => {
    const { transcript, labels } = load('call-01-host-says-yes');
    const noNotice = transcript.filter((l) => l.n !== 3 && l.n !== 4).map((l, i) => ({ ...l, n: i + 1 }));
    const bare: CallLabels = { ...labels, items: {}, slips: [], replay: {} };
    const run = async (assumeConsent: boolean) => {
      const options = { ...OPTIONS, assumeConsent };
      const timeline = buildTimeline(noNotice, bare, options);
      const provider = createFakeCoachProvider({
        checklist: checklist(),
        labels: bare,
        refOf: timeline.refOf,
        failOn: [],
      });
      return replayCall({
        name: 'x',
        transcript: noNotice,
        labels: bare,
        checklist: checklist(),
        provider,
        model: 'fake',
        options,
      });
    };
    // The other party first speaks at 0:05, so the open must-hit notice is overdue from the first beat after 2:05.
    expect((await run(false)).score).toMatchObject({
      requests: 0,
      consent: 'waiting',
      mustHit: [{ item: 'notice', dueBy: 2, overdueAtSeconds: 135, doneBy: 'not-done' }],
    });
    const assumed = await run(true);
    expect(assumed.score.requests).toBeGreaterThan(0);
    expect(assumed.score.consent).toBe('assumed');
    expect(assumed.score.items.find((i) => i.item === 'notice')).toMatchObject({
      ticked: false,
      expected: 'unlabelled',
    });
  });
});

describe('buildTimeline: a download that already holds unidentified lines', () => {
  it('keeps a line the download labels Others unidentified, and never uses Others as a name', () => {
    const transcript = parseTranscript(
      '[00:01] Dana Whitlock: Hello there.\n\n[00:03] Others: Okay.\n\n[00:05] Orla Fennimore: Hi Dana.\n',
    )!;
    const labels: CallLabels = { host: 'Dana Whitlock', items: {}, slips: [], replay: { wrongFirst: [1] } };
    const timeline = buildTimeline(transcript, labels, OPTIONS);
    const late = timeline.segmentsAt(60_000);
    expect(late.map((s) => [s.speakerLabel, s.labelSource, s.labelPending ?? false])).toEqual([
      ['Dana Whitlock', 'caption', false],
      ['Others', 'fallback', false],
      ['Orla Fennimore', 'caption', false],
    ]);
    // The wrong name line 1 carries first is the other named speaker, not "Others".
    const early = timeline.segmentsAt(timeline.endOf(1) + 7000);
    expect(early[0]).toMatchObject({ speakerLabel: 'Orla Fennimore', captionSelf: false });
  });
});

describe('the score file', () => {
  it('totals the calls and holds no line of any call', async () => {
    const names = [
      'call-01-host-says-yes',
      'call-02-late-label',
      'call-03-slip-in-words',
      'call-04-declined',
      'call-05-same-second',
    ];
    const runs = await Promise.all(names.map((name) => replay(name)));
    const totals = summarize(runs.map((r) => r.score));
    expect(totals).toMatchObject({ calls: 5, falseTicks: 1, slipsExpected: 4, slipsCaught: 4, slipsUnexpected: 0 });
    expect(totals.expectedHits).toBe(7 + 6 + 7 + 2 + 7);
    expect(totals.ticked).toBe(7 + 5 + 7 + 0 + 7);
    const file = {
      run: {
        provider: 'fake',
        model: 'fake',
        dryRun: true,
        seed: 1,
        assumeConsent: false,
        beatMs: 15_000,
        othersRate: 0,
        reviseRate: 0,
        confirmedAtStart: false,
        limit: 360,
        failLastCheck: false,
      },
      calls: runs.map((r) => r.score),
      totals,
    };
    const text = JSON.stringify(file) + renderScore(file);
    for (const run of runs)
      for (const line of run.transcript) if (line.text.split(' ').length > 3) expect(text).not.toContain(line.text);
    expect(renderScore(file)).toContain('| call-02-late-label | help-yes | missed | yes | 13 |');
  });
});

// 023 T009 (FR-024 to FR-026, SC-003, SC-004, SC-013, contracts/checklist-format.md "In the replay harness").
describe('replayCall on the shared step: due points (call 06)', () => {
  it('reports no overdue for the point due by the end, the right minute for the late one, and the notice not late', async () => {
    const { score } = await replay('call-06-next-step-at-end');
    expect(score.mustHit).toEqual([
      { item: 'notice', dueBy: 2, overdueAtSeconds: null, doneBy: 'end-of-call' },
      // The conversation clock starts at 0:05; the price is due ten minutes later and is said at 12:05.
      { item: 'price', dueBy: 10, overdueAtSeconds: 615, doneBy: 'end-of-call' },
      { item: 'next-step', dueBy: 'end', overdueAtSeconds: null, doneBy: 'end-of-call' },
    ]);
    expect(score.items.every((i) => i.ticked)).toBe(true);
    expect(score.falseTicks).toEqual([]);
    expect(score.notChecked).toEqual([]);
    expect(score.checkedUntilSeconds).toBeGreaterThanOrEqual(800);
  });

  it('holds the description that says what does not count, whole, in its first request', async () => {
    const { requests } = await replay('call-06-next-step-at-end');
    expect(requests[0]!.context).toContain('Saying only "about twelve dollars" does not count.');
  });

  it('reads a version-1 file as before: the notice due two minutes in, nothing due by the end', async () => {
    const { score } = await replay('call-05-same-second');
    expect(score.mustHit).toEqual([{ item: 'notice', dueBy: 2, overdueAtSeconds: null, doneBy: 'end-of-call' }]);
  });
});

describe('replayCall on the shared step: a 90-minute call (call 07)', () => {
  const BEAT = 15_000;

  it('is generated from its seed: the committed files are what the generator writes, and the same seed gives the same file', () => {
    const first = generateLongCall(7);
    expect(generateLongCall(7)).toEqual(first);
    expect(generateLongCall(8).transcript).not.toBe(first.transcript);
    const folder = join(FIXTURES, 'calls');
    expect(readFileSync(join(folder, `${LONG_CALL_NAME}.txt`), 'utf8')).toBe(first.transcript);
    expect(JSON.parse(readFileSync(join(folder, `${LONG_CALL_NAME}.labels.json`), 'utf8'))).toEqual(first.labels);
    const lines = parseTranscript(first.transcript)!;
    expect(lines[lines.length - 1]!.startMs).toBeGreaterThan(89 * 60_000);
    expect(lines.length).toBeGreaterThan(200);
  });

  it('never makes more than one request in a beat, so 360 is out of reach in 90 minutes', async () => {
    const { score, requests, timeline } = await replay('call-07-ninety-minutes');
    expect(requests.length).toBe(score.requests);
    expect(requests.length).toBeLessThan(360);
    for (let i = 1; i < requests.length; i += 1)
      expect(requests[i]!.atMs - requests[i - 1]!.atMs).toBeGreaterThanOrEqual(BEAT);
    expect(new Set(requests.map((r) => r.atMs)).size).toBe(requests.length);
    expect(timeline.endMs).toBeGreaterThan(90 * 60_000);
    expect(score.items.every((i) => i.ticked)).toBe(true);
    expect(score.notChecked).toEqual([]);
    expect(score.mustHit.find((m) => m.item === 'next-step')).toMatchObject({
      overdueAtSeconds: null,
      doneBy: 'end-of-call',
    });
  });

  it('with a low limit, the points said after it are ticked by the last check', async () => {
    const { score, requests } = await replay('call-07-ninety-minutes', { limit: 40 });
    expect(requests.length).toBe(41);
    expect(requests[40]!.atMs).toBeGreaterThan(requests[39]!.atMs + 60 * BEAT);
    for (const id of ['price', 'next-step']) expect(item(score, id).ticked).toBe(true);
    expect(score.notChecked).toEqual([]);
    expect(score.mustHit.find((m) => m.item === 'price')).toMatchObject({
      overdueAtSeconds: 615,
      doneBy: 'end-of-call',
    });
  });

  it('with the last check made to fail, those points are not ticked and are reported as not checked, never as not done', async () => {
    const { score, requests } = await replay('call-07-ninety-minutes', { limit: 40, failLastCheck: true });
    expect(requests.length).toBe(41);
    expect(requests[40]!.failed).toBe(true);
    for (const id of ['price', 'next-step']) expect(item(score, id).ticked).toBe(false);
    expect(score.notChecked).toEqual(['price', 'next-step']);
    expect(score.checkedUntilSeconds).toBeLessThan(900);
    expect(score.mustHit.find((m) => m.item === 'next-step')).toMatchObject({
      doneBy: 'not-done',
      overdueAtSeconds: null,
    });
    expect(score.failures).toBe(1);
  });
});

describe('replayCall on the shared step: a false match of the consent sentence (call 08)', () => {
  const CONFIRMED = { confirmedAtStart: true };

  it('keeps its ticks and makes its requests from the first beat when run with the confirmation', async () => {
    const { score, requests } = await replay('call-08-false-match', CONFIRMED);
    expect(score.consent).toBe('yes');
    expect(requests[0]!.atMs).toBeLessThan(30_000);
    expect(score.items.filter((i) => i.expected === 'hit').every((i) => i.ticked)).toBe(true);
    expect(score.falseTicks).toEqual([]);
    // The notice is ticked by the confirmation and by nothing else: no line, no delay to measure.
    expect(score.items.find((i) => i.item === 'notice')).toMatchObject({
      ticked: true,
      citedLine: null,
      delaySeconds: null,
    });
  });

  it('without it, 022’s rule: the false match asks a question nobody answered, and nothing goes until the host states it', async () => {
    const { score, requests } = await replay('call-08-false-match');
    expect(score.consent).toBe('yes');
    expect(requests[0]!.atMs).toBeGreaterThanOrEqual(140_000);
    const quiet = load('call-08-false-match');
    const silent: CallLabels = { ...quiet.labels, replay: {} };
    const options = { ...OPTIONS };
    const timeline = buildTimeline(quiet.transcript, silent, options);
    const provider = createFakeCoachProvider({
      checklist: checklist(),
      labels: silent,
      refOf: timeline.refOf,
      failOn: [],
    });
    const never = await replayCall({
      name: 'x',
      transcript: quiet.transcript,
      labels: silent,
      checklist: checklist(),
      provider,
      model: 'fake',
      options,
    });
    expect(never.score).toMatchObject({ consent: 'unclear', requests: 0 });
  });

  it('holds on a plain no after the question, and goes on when the host says they agreed', async () => {
    const { transcript, labels } = load('call-08-false-match');
    const no = transcript.map((l) => (l.n === 11 ? { ...l, text: 'No, I would rather you did not.' } : l));
    const replayWith = async (replayNotes: CallLabels['replay']) => {
      const given: CallLabels = { ...labels, replay: replayNotes };
      const options = { ...OPTIONS, confirmedAtStart: true };
      const timeline = buildTimeline(no, given, options);
      const provider = createFakeCoachProvider({
        checklist: checklist(),
        labels: given,
        refOf: timeline.refOf,
        failOn: [],
      });
      return replayCall({
        name: 'x',
        transcript: no,
        labels: given,
        checklist: checklist(),
        provider,
        model: 'fake',
        options,
      });
    };
    const held = await replayWith({});
    expect(held.score.consent).toBe('hold');
    expect(held.score.notChecked.length).toBeGreaterThan(0);
    const before = held.requests.length;
    const ruled = await replayWith({ hostSays: { atMs: 150_000, answer: 'agreed' } });
    expect(ruled.score.consent).toBe('yes');
    expect(ruled.requests.length).toBeGreaterThan(before);
    expect(ruled.score.items.filter((i) => i.expected === 'hit').every((i) => i.ticked)).toBe(true);
    const declined = await replayWith({ hostSays: { atMs: 150_000, answer: 'declined' } });
    expect(declined.score.consent).toBe('declined');
  });
});

describe('the five 022 calls on the shared step', () => {
  it('score as they did, except where a rule changed: nothing differs in what is ticked, flagged or sent first', async () => {
    const names = [
      'call-01-host-says-yes',
      'call-02-late-label',
      'call-03-slip-in-words',
      'call-04-declined',
      'call-05-same-second',
    ];
    const runs = await Promise.all(names.map((n) => replay(n)));
    expect(runs.map((r) => r.score.items.filter((i) => i.expected === 'hit' && i.ticked).length)).toEqual([
      7, 5, 7, 0, 7,
    ]);
    expect(runs.map((r) => r.score.consent)).toEqual(['yes', 'yes', 'yes', 'no', 'yes']);
    expect(runs.map((r) => r.score.unparsed)).toEqual([0, 0, 0, 0, 0]);
  });

  it('with the confirmation, the declined call is not special: the notice stands and the requests are made', async () => {
    const { score } = await replay('call-04-declined', { confirmedAtStart: true });
    expect(score.requests).toBeGreaterThan(0);
  });
});

describe('an answer that cannot be read (FR-048)', () => {
  it('keeps no turn: its lines go again after the spacing, and it does not use the limit', async () => {
    const { transcript, labels } = load('call-03-slip-in-words');
    const list = checklistOf('call-03-slip-in-words');
    const options = { ...OPTIONS };
    const timeline = buildTimeline(transcript, labels, options);
    const real = createFakeCoachProvider({ checklist: list, labels, refOf: timeline.refOf, failOn: [] });
    let count = 0;
    const provider = {
      ...real,
      async *stream(...args: Parameters<typeof real.stream>) {
        count += 1;
        if (count === 1) {
          yield { type: 'text' as const, text: 'I cannot answer that.' };
          yield { type: 'done' as const, finish: 'complete' as const, usage: null };
          return;
        }
        yield* real.stream(...args);
      },
    };
    const { score, requests } = await replayCall({
      name: 'x',
      transcript,
      labels,
      checklist: list,
      provider,
      model: 'fake',
      options,
    });
    expect(score.unparsed).toBe(1);
    expect(requests[1]!.newLines).toEqual(expect.arrayContaining(requests[0]!.newLines));
    expect(requests[1]!.context).toContain('Lines so far:');
    expect(score.items.every((i) => i.ticked)).toBe(true);
  });
});

describe('the score file, with due points', () => {
  it('holds mustHit, checkedUntilSeconds and notChecked per call, and no key of the old shape', async () => {
    const run = await replay('call-06-next-step-at-end');
    const file = {
      run: {
        provider: 'fake',
        model: 'fake',
        dryRun: true,
        seed: 1,
        assumeConsent: false,
        beatMs: 15_000,
        othersRate: 0,
        reviseRate: 0,
        confirmedAtStart: true,
        limit: 40,
        failLastCheck: true,
      },
      calls: [run.score],
      totals: summarize([run.score]),
    };
    const json = JSON.stringify(file);
    expect(json).toContain('"mustHit"');
    expect(json).toContain('"checkedUntilSeconds"');
    expect(json).toContain('"notChecked"');
    expect(json).not.toContain('mustHitOverdue');
    const page = renderScore(file);
    expect(page).toContain('confirmed at Start');
    expect(page).toContain('limit 40 readable answers');
    expect(page).toContain('last check made to fail');
    expect(page).toContain('| Call | Item | Due by (minutes) | Overdue at (s) | Done by |');
    expect(page).toContain('| call-06-next-step-at-end | price | 10 | 615 | end-of-call |');
    expect(page).toContain('| call-06-next-step-at-end | next-step | end |  | end-of-call |');
    expect(page).not.toContain('Must-hit overdue');
  });
});

describe('command line, 023', () => {
  const base = ['--fixtures', '--output', '/b'];

  it('defaults to the 022 rule, the extension’s limit and a last check that is made', () => {
    expect(parseCoachArgs(base)).toMatchObject({ confirmedAtStart: false, limit: 360, failLastCheck: false });
  });

  it('reads --confirmed-at-start, --limit and --fail-last-check, and --assume-consent still works beside them', () => {
    expect(
      parseCoachArgs([...base, '--confirmed-at-start', '--limit', '40', '--fail-last-check', '--assume-consent']),
    ).toMatchObject({ confirmedAtStart: true, limit: 40, failLastCheck: true, assumeConsent: true });
  });

  it.each([['0'], ['-3'], ['x'], ['100001']])('refuses --limit %s', (n) => {
    expect(() => parseCoachArgs([...base, '--limit', n])).toThrow(/--limit/);
  });

  it('an old command line, with its flags and a label file with no unsure field, still runs', async () => {
    const argv = [
      '--input',
      '/a',
      '--output',
      '/b',
      '--checklist',
      '/c.json',
      '--dry-run',
      '--speed',
      '0',
      '--seed',
      '3',
      '--assume-consent',
    ];
    expect(parseCoachArgs(argv)).toMatchObject({
      dryRun: true,
      speed: 0,
      seed: 3,
      assumeConsent: true,
      confirmedAtStart: false,
    });
    const { score } = await replay('call-01-host-says-yes', { assumeConsent: true });
    expect(score.items.some((i) => !i.unsure)).toBe(true);
  });
});

describe('a label file naming its checklist', () => {
  it('accepts a plain file name among the fixtures, nothing, and refuses a path', () => {
    expect(fixtureChecklistName(undefined)).toBeNull();
    expect(fixtureChecklistName('checklist-v2.json')).toBe('checklist-v2.json');
    for (const bad of ['../checklist.json', '/etc/checklist.json', 'a/b.json', 'checklist.txt', 7, '..json'])
      expect(() => fixtureChecklistName(bad)).toThrow(/checklist/);
  });
});

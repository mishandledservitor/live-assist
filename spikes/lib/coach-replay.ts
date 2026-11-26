// The library of `pnpm eval:coach` (022 contracts/replay-harness.md, research R9-R10): replays a finished transcript
// as live produces it and scores the coach core against hand labels. Everything here is pure except the path guard,
// which reads the file system; the runner in spikes/coach-replay.ts does the reading, the writing and the network.
//
// Real calls, their labels and the score files never enter this repo's checkout (design decision 121): the runner
// refuses an input or output path inside it.
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { ChatError, type ChatProvider, type ChatUsage } from '../../src/core/chat/provider';
import { isModelOf, type ChatProviderId } from '../../src/core/chat/models';
import { COACH_DEFAULT_PROVIDER, coachDefaultModel } from '../../src/core/coach/defaults';
import { parseCoachAnswer } from '../../src/core/coach/answer';
import type { Checklist } from '../../src/core/coach/checklist';
import { checkConsent, type ConsentState, type HostRuling } from '../../src/core/coach/consent';
import { coachLines, lineRef, UNIDENTIFIED } from '../../src/core/coach/lines';
import { compileMatchers, matchLines, type LineMatches, type MatchPatterns } from '../../src/core/coach/match';
import { findSlips } from '../../src/core/coach/never-say';
import { buildCoachRequest, sentRefs, type CoachTurn } from '../../src/core/coach/request';
import {
  applyAnswer,
  applyConsent,
  EMPTY_TICKS,
  mustHitOverdue,
  rejudge,
  type TickState,
} from '../../src/core/coach/ticks';
import { ATTRIBUTION } from '../../src/core/speakers/attribution';
import type { Meeting, TranscriptSegment } from '../../src/core/transcript/model';
import { pieceId } from '../../src/core/transcript/split';

// ─── Transcript ───

export interface TranscriptLine {
  /** 1-based number among the file's lines: what a label names. */
  n: number;
  /** The stamp as written. */
  time: string;
  startMs: number;
  speaker: string;
  text: string;
}

const LINE = /^\[((?:\d+:)?\d{1,2}:\d{2})\] ([^:]+): (.*)$/;
/** Two lines stamped with the same second keep their order: each later one starts this much after the one before. */
const SAME_SECOND_STEP_MS = 300;

/** A live-assist download: `[mm:ss] Name: text` lines with blank lines between. Anything else: null. */
export function parseTranscript(text: string): TranscriptLine[] | null {
  const lines: TranscriptLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    if (raw.trim() === '') continue;
    const m = LINE.exec(raw);
    if (!m) return null;
    const seconds = m[1]!.split(':').reduce((total, part) => total * 60 + Number(part), 0);
    const before = lines[lines.length - 1];
    const startMs =
      before && Math.floor(before.startMs / 1000) === seconds ? before.startMs + SAME_SECOND_STEP_MS : seconds * 1000;
    lines.push({ n: lines.length + 1, time: m[1]!, startMs, speaker: m[2]!.trim(), text: m[3]!.trim() });
  }
  return lines.length > 0 ? lines : null;
}

// ─── Labels ───

export interface ReplayNotes {
  /** The line's name settles this long after its end (default: a seeded time from 6 to 9.5 seconds). */
  lateSettle?: { line: number; afterMs: number }[];
  /** The line gets the wrong speaker's name at 6 seconds and the right one at 9. */
  wrongFirst?: number[];
  /** The line never gets a name. */
  stayOthers?: number[];
  /** The line and the next arrive as one line and are split 8 seconds after it ends. */
  split?: number[];
  /** The line settles, and stays, under this name. */
  settleAs?: { line: number; as: string }[];
  /** A correction by hand after the line settled. */
  relabel?: { line: number; atMs: number; to: string }[];
  /** The host states the answer to the transcript question. */
  hostSays?: { atMs: number; answer: HostRuling };
  /** Wrong answers for the fake provider to give. */
  fakeMistakes?: { item: string; line: number }[];
}

export interface CallLabels {
  /** The host's name as the transcript writes it. */
  host: string;
  /** Per item: the line that hit it, or null when the call never did. `unsure`: the person labelling was not sure. */
  items: Record<string, { line: number | null; unsure: boolean }>;
  slips: { entry: string; line: number; unsure: boolean }[];
  replay: ReplayNotes;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Reads a label file against its transcript. An error names the label and the line number, never the line's text. */
export function loadLabels(raw: unknown, transcript: readonly TranscriptLine[], checklist: Checklist): CallLabels {
  if (!isRecord(raw)) throw new Error('The label file must be a JSON object.');
  const host = raw.host;
  if (typeof host !== 'string' || !transcript.some((l) => l.speaker === host))
    throw new Error('host must be a speaker name exactly as the transcript writes it.');

  const located = (what: string, value: unknown): { line: number; unsure: boolean } => {
    if (!isRecord(value)) throw new Error(`${what}: must be "missed" or an object with line, time and quote.`);
    const line = typeof value.line === 'number' ? transcript[value.line - 1] : undefined;
    if (!line) throw new Error(`${what}: line ${String(value.line)} is not a line of the transcript.`);
    if (value.time !== line.time) throw new Error(`${what}: time does not match line ${line.n} (${line.time}).`);
    if (
      typeof value.quote !== 'string' ||
      collapse(value.quote) === '' ||
      !collapse(line.text).includes(collapse(value.quote))
    )
      throw new Error(`${what}: quote is not in line ${line.n}.`);
    return { line: line.n, unsure: value.unsure === true };
  };

  const items: CallLabels['items'] = {};
  for (const [id, value] of Object.entries(isRecord(raw.items) ? raw.items : {})) {
    if (!checklist.items.some((i) => i.id === id)) throw new Error(`items: ${id} is not an item of the checklist.`);
    if (value === 'missed') items[id] = { line: null, unsure: false };
    else if (isRecord(value) && value.missed === true) items[id] = { line: null, unsure: value.unsure === true };
    else items[id] = located(`items.${id}`, value);
  }
  const slips = (Array.isArray(raw.slips) ? (raw.slips as unknown[]) : []).map((value, i) => {
    const entry = isRecord(value) ? value.entry : undefined;
    if (typeof entry !== 'string' || !checklist.neverSay.some((e) => e.id === entry))
      throw new Error(`slips[${i}]: ${String(entry)} is not a never-say entry of the checklist.`);
    return { entry, ...located(`slips[${i}] (${entry})`, value) };
  });
  return { host, items, slips, replay: isRecord(raw.replay) ? raw.replay : {} };
}

// ─── Paths outside the checkout ───

/** The path with links followed; for a path that does not exist yet, its nearest existing ancestor resolved. */
export function resolveReal(path: string): string {
  let existing = resolve(path);
  const rest: string[] = [];
  while (!existsSync(existing)) {
    const parent = dirname(existing);
    if (parent === existing) break;
    rest.unshift(basename(existing));
    existing = parent;
  }
  return join(existsSync(existing) ? realpathSync(existing) : existing, ...rest);
}

/** The checkout the harness runs from and, when that is a worktree, the main checkout its `.git` file points to. */
export function checkoutRoots(root: string): string[] {
  const roots = [resolveReal(root)];
  const dotGit = join(root, '.git');
  if (existsSync(dotGit) && statSync(dotGit).isFile()) {
    const gitDir = /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, 'utf8'))?.[1]?.trim();
    const at = gitDir?.lastIndexOf(`${sep}.git${sep}`) ?? -1;
    if (gitDir && at > 0) roots.push(resolveReal(gitDir.slice(0, at)));
  }
  return [...new Set(roots)];
}

/** The checkout root a path lies in, or null when it is outside all of them. */
export function refusedRoot(path: string, roots: readonly string[]): string | null {
  const real = resolveReal(path);
  return roots.find((root) => real === root || real.startsWith(root + sep)) ?? null;
}

// ─── Arguments ───

export interface CoachRun {
  input: string | null;
  output: string;
  checklist: string | null;
  fixtures: boolean;
  provider: ChatProviderId;
  model: string;
  dryRun: boolean;
  speed: number;
  seed: number;
  assumeConsent: boolean;
  othersRate: number;
  reviseRate: number;
  answers: boolean;
}

export function parseCoachArgs(argv: readonly string[]): CoachRun {
  const value = (flag: string) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const has = (flag: string) => argv.includes(flag);
  const number = (flag: string, fallback: number, min: number, max: number) => {
    const raw = value(flag);
    if (raw === undefined) return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${flag} must be a number from ${min} to ${max}.`);
    return n;
  };

  const fixtures = has('--fixtures');
  const input = value('--input') ?? null;
  const checklist = value('--checklist') ?? null;
  const output = value('--output');
  if (!output) throw new Error('--output <folder> is required, and must be outside this repo.');
  if (fixtures && (input || checklist))
    throw new Error('--fixtures uses the invented calls and checklist: leave out --input and --checklist.');
  if (!fixtures && !input)
    throw new Error('--input <folder> is required (or --fixtures), and must be outside this repo.');
  if (!fixtures && !checklist)
    throw new Error('--checklist <file> is required (or --fixtures), and must be outside this repo.');

  const provider = value('--provider') ?? COACH_DEFAULT_PROVIDER;
  if (provider !== 'anthropic' && provider !== 'openai') throw new Error('--provider must be anthropic or openai.');
  const model = value('--model') ?? coachDefaultModel(provider);
  if (!isModelOf(provider, model)) throw new Error(`${model} is not an ${provider} model in the app's list.`);

  return {
    input,
    output,
    checklist,
    fixtures,
    provider,
    model,
    dryRun: has('--dry-run'),
    speed: number('--speed', 1, 0, 1000),
    seed: number('--seed', 1, 0, 2 ** 31),
    assumeConsent: has('--assume-consent'),
    othersRate: number('--others-rate', 0, 0, 1),
    reviseRate: number('--revise-rate', 0.05, 0, 1),
    answers: has('--answers'),
  };
}

// ─── The call as live produces it ───

export interface ReplayOptions {
  seed: number;
  /** Share of lines that never get a name. */
  othersRate: number;
  /** Share of lines that get the wrong name first. */
  reviseRate: number;
  assumeConsent: boolean;
  beatMs: number;
  /** A fixed response time on the call clock, or `measured` to time the provider. */
  latencyMs: number | 'measured';
  /** Waits between beats; the call clock does not depend on it. */
  sleep: (ms: number) => Promise<void>;
}

export interface Timeline {
  /** The stored lines at `t` on the call clock, as the offscreen document would hold them. */
  segmentsAt: (t: number) => TranscriptSegment[];
  idOf: (n: number) => string;
  refOf: (n: number) => string;
  /** The transcript line a segment id stands for. */
  lineOf: (id: string) => number | null;
  startOf: (n: number) => number;
  endOf: (n: number) => number;
  /** When nothing can change any more. */
  endMs: number;
}

const MEETING_ID = 'replay';
const WORD_MS = 400;
const WRONG_NAME_AT_MS = 6000;
const RIGHT_NAME_AT_MS = 9000;
const SPLIT_AT_MS = 8000;

/** Deterministic and independent of the order lines are asked about: one generator per (seed, line, draw). */
function draw(seed: number, n: number, k: number): number {
  let a = (seed * 73_856_093) ^ (n * 19_349_663) ^ (k * 83_492_791);
  a = Math.imul(a ^ (a >>> 15), 0x2c1b3c6d);
  a = Math.imul(a ^ (a >>> 12), 0x297a2d39);
  return ((a ^ (a >>> 15)) >>> 0) / 4_294_967_296;
}

const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);

export function buildTimeline(
  transcript: readonly TranscriptLine[],
  labels: Pick<CallLabels, 'host' | 'replay'>,
  options: Pick<ReplayOptions, 'seed' | 'othersRate' | 'reviseRate' | 'beatMs'>,
): Timeline {
  const notes = labels.replay;
  // A download writes a line nobody was matched to as "Others": that is not a person, and it stays unidentified.
  const firstOther =
    transcript.find((l) => l.speaker !== labels.host && l.speaker !== UNIDENTIFIED)?.speaker ?? 'Guest';
  const at = (n: number) => transcript[n - 1]!;

  // A download has no end times: about 2.5 words a second, never running into the next line.
  const ends = transcript.map((line, i) => {
    const next = transcript[i + 1];
    const spoken = line.startMs + Math.max(600, wordsOf(line.text).length * WORD_MS);
    return next ? Math.max(line.startMs + 200, Math.min(spoken, next.startMs - 100)) : spoken;
  });
  const endOf = (n: number) => ends[n - 1]!;

  const splitFirst = new Set(notes.split ?? []);
  const splitSecond = new Set([...splitFirst].map((n) => n + 1));
  const base = (n: number) => `${MEETING_ID}:mixed:${n}`;
  const idOf = (n: number) => (splitSecond.has(n) ? pieceId(base(n - 1), wordsOf(at(n - 1).text).length) : base(n));
  const ids = new Map(transcript.map((l) => [idOf(l.n), l.n]));

  const fixed = <T extends { line: number }>(list: T[] | undefined, n: number) => list?.find((e) => e.line === n);
  const staysOthers = (n: number) =>
    at(n).speaker === UNIDENTIFIED ||
    notes.stayOthers?.includes(n) === true ||
    draw(options.seed, n, 1) < options.othersRate;
  const wrongFirst = (n: number) =>
    !staysOthers(n) && (notes.wrongFirst?.includes(n) === true || draw(options.seed, n, 2) < options.reviseRate);
  const settleDelay = (n: number) =>
    fixed(notes.lateSettle, n)?.afterMs ?? ATTRIBUTION.SETTLE_MS + Math.floor(draw(options.seed, n, 3) * 3500);

  function segment(
    n: number,
    id: string,
    name: string | null,
    pending: boolean,
    text: string,
    startMs: number,
    endMs: number,
    t: number,
  ) {
    const isHost = name === labels.host;
    const override = (notes.relabel ?? [])
      .filter((r) => r.line === n && r.atMs <= t)
      .sort((a, b) => b.atMs - a.atMs)[0];
    const s: TranscriptSegment = {
      id,
      meetingId: MEETING_ID,
      stream: 'mixed',
      seq: n,
      startMs,
      endMs,
      text,
      language: null,
      speakerLabel: name ?? 'Others',
      labelSource: name === null ? 'fallback' : 'caption',
      captionName: name === null ? null : isHost ? 'You' : name,
      captionSelf: isHost,
      labelOverride: override?.to ?? null,
      textOverride: null,
      words: [],
      timing: 'estimated',
      sessionId: 'replay',
      createdAt: 0,
      schemaVersion: 2,
    };
    return pending ? { ...s, labelPending: true } : s;
  }

  /** The name line `n` carries `since` milliseconds after its end, and whether it is still pending. */
  function nameAt(n: number, since: number): { name: string | null; pending: boolean } {
    const line = at(n);
    if (staysOthers(n)) return { name: null, pending: since < ATTRIBUTION.RESOLVE_DEADLINE_MS };
    const settled = fixed(notes.settleAs, n)?.as ?? line.speaker;
    if (wrongFirst(n)) {
      if (since < WRONG_NAME_AT_MS) return { name: null, pending: true };
      return {
        name: since < RIGHT_NAME_AT_MS ? (line.speaker === labels.host ? firstOther : labels.host) : settled,
        pending: false,
      };
    }
    return since < settleDelay(n) ? { name: null, pending: true } : { name: settled, pending: false };
  }

  function segmentsAt(t: number): TranscriptSegment[] {
    const out: TranscriptSegment[] = [];
    for (const line of transcript) {
      const n = line.n;
      if (splitSecond.has(n)) continue;
      if (splitFirst.has(n) && n < transcript.length) {
        const second = at(n + 1);
        const since = t - endOf(n + 1);
        if (since < 0) continue;
        if (since < SPLIT_AT_MS)
          out.push(segment(n, idOf(n), null, true, `${line.text} ${second.text}`, line.startMs, endOf(n + 1), t));
        else {
          out.push(segment(n, idOf(n), line.speaker, false, line.text, line.startMs, endOf(n), t));
          out.push(segment(n + 1, idOf(n + 1), second.speaker, false, second.text, second.startMs, endOf(n + 1), t));
        }
        continue;
      }
      const since = t - endOf(n);
      if (since < 0) continue;
      const { name, pending } = nameAt(n, since);
      out.push(segment(n, idOf(n), name, pending, line.text, line.startMs, endOf(n), t));
    }
    return out;
  }

  const lastEvent = Math.max(0, ...(notes.relabel ?? []).map((r) => r.atMs), notes.hostSays?.atMs ?? 0);
  const endMs = Math.max(Math.max(0, ...ends) + ATTRIBUTION.RESOLVE_DEADLINE_MS, lastEvent) + 2 * options.beatMs;
  return {
    segmentsAt,
    idOf,
    refOf: (n) => lineRef(idOf(n)),
    lineOf: (id) => ids.get(id) ?? null,
    startOf: (n) => at(n).startMs,
    endOf,
    endMs,
  };
}

// ─── The replay ───

export interface ItemScore {
  item: string;
  expected: 'hit' | 'missed' | 'unlabelled';
  expectedLine: number | null;
  ticked: boolean;
  citedLine: number | null;
  /** From the start of the labelled line to the tick, response time included. */
  delaySeconds: number | null;
  /** The label was marked unsure by the person who wrote it. */
  unsure: boolean;
}

export interface SlipScore {
  entry: string;
  line: number;
  by: 'pattern' | 'model';
}

export interface CallScore {
  call: string;
  /** The consent check's last state; `assumed` when the run was told to assume a yes. */
  consent: ConsentState['status'] | 'assumed';
  requests: number;
  failures: number;
  /** Answers with no usable JSON object. */
  unparsed: number;
  /** Entries the parser dropped as malformed. */
  dropped: number;
  /** Claims the tick rules refused (wrong speaker, a line never sent, an unknown item). */
  ignored: number;
  /** Ticks withdrawn because their line changed. */
  withdrawn: number;
  usage: ChatUsage;
  items: ItemScore[];
  /** Ticks for items the labels say never happened. */
  falseTicks: { item: string; citedLine: number | null }[];
  slips: {
    caught: (SlipScore & { delaySeconds: number })[];
    missed: { entry: string; line: number }[];
    unexpected: SlipScore[];
  };
  mustHitOverdue: { item: string; atSeconds: number }[];
}

export interface RequestTrace {
  atMs: number;
  arrivedMs: number;
  /** The block this request added, as sent. Stays in memory: never written to a score file. */
  context: string;
  /** The transcript lines that block holds. */
  newLines: number[];
  failed: boolean;
  /** The provider's answer text, for `--answers`. */
  answer: string | null;
}

export interface ReplayInput {
  name: string;
  transcript: readonly TranscriptLine[];
  labels: CallLabels;
  checklist: Checklist;
  provider: ChatProvider;
  model: string;
  options: ReplayOptions;
}

const NO_USAGE: ChatUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

/** The pattern sources the extension would hand its matcher: never-say patterns and the consent patterns. */
export function patternSources(checklist: Pick<Checklist, 'neverSay' | 'consent'>): MatchPatterns {
  return {
    neverSay: checklist.neverSay.flatMap((e) => (e.kind === 'pattern' ? [{ id: e.id, pattern: e.pattern }] : [])),
    consent: checklist.consent?.host ?? [],
  };
}

export async function replayCall(input: ReplayInput): Promise<{ score: CallScore; requests: RequestTrace[] }> {
  const { transcript, labels, checklist, provider, options } = input;
  const timeline = buildTimeline(transcript, labels, options);
  const meeting: Pick<Meeting, 'userName' | 'speakerRenames'> = { userName: labels.host, speakerRenames: {} };

  const turns: CoachTurn[] = [];
  const requests: RequestTrace[] = [];
  let ticks: TickState = EMPTY_TICKS;
  let consent: ConsentState | { status: 'assumed' } = { status: 'waiting' };
  let busyUntil = 0;
  let spentMs = 0;
  const score = { failures: 0, unparsed: 0, dropped: 0, ignored: 0, withdrawn: 0, usage: { ...NO_USAGE } };
  const patternSlips = new Map<string, { entry: string; lineId: string; atMs: number }>();
  const judgedAt = new Map<string, number>();
  const overdue = new Map<string, number>();
  // The checklist's patterns are compiled once and run over the user's lines, as the extension's matcher worker does.
  const matchers = compileMatchers(patternSources(checklist));
  const matchesOf = (lines: ReturnType<typeof coachLines>): LineMatches =>
    matchLines(
      matchers,
      lines.filter((l) => l.role === 'host').map(({ id, text }) => ({ id, text })),
    );

  for (let t = options.beatMs; t <= timeline.endMs; t += options.beatMs) {
    await options.sleep(Math.max(0, options.beatMs - spentMs));
    spentMs = 0;
    // The model's answer is still on its way: nothing is examined and nothing is sent (FR-018).
    if (t < busyUntil) continue;

    const lines = coachLines(meeting, timeline.segmentsAt(t), t);
    const ruling =
      labels.replay.hostSays && labels.replay.hostSays.atMs <= t ? labels.replay.hostSays.answer : undefined;
    const matches = matchesOf(lines);
    const checked = checkConsent(checklist, lines, { asked: matches.asked, hostRuling: ruling });
    // For calls held before the notice existed: a yes is assumed once a named other party has spoken.
    const assumed = options.assumeConsent && checked.status === 'waiting' && lines.some((l) => l.role === 'other');
    consent = assumed ? { status: 'assumed' } : checked;
    const gate: ConsentState = assumed ? { status: 'yes', hostLine: null, answerLine: null, by: 'none' } : checked;
    ticks = applyConsent(ticks, checklist, gate, lines, t);
    for (const item of mustHitOverdue(checklist, ticks, lines, t)) if (!overdue.has(item)) overdue.set(item, t);
    // A no switches the coach off for the meeting.
    if (checked.status === 'no') break;

    const before = Object.keys(ticks.ticks).length;
    ticks = rejudge(ticks, lines);
    score.withdrawn += before - Object.keys(ticks.ticks).length;
    for (const slip of findSlips(checklist, lines, matches)) {
      const key = `${slip.entry} ${slip.lineId}`;
      if (!patternSlips.has(key)) patternSlips.set(key, { entry: slip.entry, lineId: slip.lineId, atMs: t });
    }

    const built = buildCoachRequest({
      model: input.model,
      hostName: labels.host,
      checklist,
      lines,
      earlier: turns,
      consent: gate,
      rejudge: ticks.rejudge,
    });
    if (!built) continue;
    const asked = [...ticks.rejudge];
    const started = performance.now();
    let text: string | null = '';
    try {
      for await (const event of provider.stream(built.request, new AbortController().signal)) {
        if (event.type === 'text') text += event.text;
        if (event.type === 'done' && event.usage)
          for (const key of Object.keys(score.usage) as (keyof ChatUsage)[]) score.usage[key] += event.usage[key];
      }
    } catch (e) {
      if (!(e instanceof ChatError)) throw e;
      text = null;
      score.failures += 1;
    }
    const real = performance.now() - started;
    spentMs = real;
    const arrivedMs = t + (options.latencyMs === 'measured' ? Math.round(real) : options.latencyMs);
    busyUntil = arrivedMs;
    requests.push({
      atMs: t,
      arrivedMs,
      context: built.turn.contextBlock,
      newLines: Object.keys(built.turn.sentLines).flatMap((id) => timeline.lineOf(id) ?? []),
      failed: text === null,
      answer: text,
    });
    // A failed turn is not recorded: its lines count as not sent and go again at the next beat.
    if (text === null) continue;
    turns.push({ ...built.turn, answer: text });
    const answer = parseCoachAnswer(text);
    if (!answer) {
      score.unparsed += 1;
      continue;
    }
    const applied = applyAnswer(ticks, answer, { checklist, lines, sent: sentRefs(turns), nowMs: arrivedMs, asked });
    ticks = applied.state;
    score.dropped += answer.dropped;
    score.ignored += applied.ignored;
    for (const slip of ticks.judgedSlips) {
      const key = `${slip.entry} ${slip.lineId}`;
      if (!judgedAt.has(key)) judgedAt.set(key, arrivedMs);
    }
  }

  // Slips the model reported and a later relabel withdrew are not counted; pattern slips are recomputed at the end.
  const finalLines = coachLines(meeting, timeline.segmentsAt(timeline.endMs), timeline.endMs);
  const off = consent.status === 'no';
  const found: (SlipScore & { atMs: number })[] = off
    ? []
    : [
        ...findSlips(checklist, finalLines, matchesOf(finalLines)).map((s) => ({
          entry: s.entry,
          line: timeline.lineOf(s.lineId)!,
          by: 'pattern' as const,
          atMs: patternSlips.get(`${s.entry} ${s.lineId}`)?.atMs ?? timeline.endMs,
        })),
        ...ticks.judgedSlips.map((s) => ({
          entry: s.entry,
          line: timeline.lineOf(s.lineId)!,
          by: 'model' as const,
          atMs: judgedAt.get(`${s.entry} ${s.lineId}`) ?? timeline.endMs,
        })),
      ];
  const order = (entry: string) => checklist.neverSay.findIndex((e) => e.id === entry);
  found.sort((a, b) => a.line - b.line || order(a.entry) - order(b.entry));
  const expectedSlip = (s: { entry: string; line: number }) =>
    labels.slips.some((l) => l.entry === s.entry && l.line === s.line);
  const seconds = (fromMs: number, toMs: number) => Math.round((toMs - fromMs) / 1000);

  const items: ItemScore[] = checklist.items.map((item) => {
    const label = labels.items[item.id];
    const tick = ticks.ticks[item.id];
    const expectedLine = label?.line ?? null;
    return {
      item: item.id,
      expected: label === undefined ? 'unlabelled' : label.line === null ? 'missed' : 'hit',
      expectedLine,
      ticked: tick !== undefined,
      citedLine: tick?.lineId ? timeline.lineOf(tick.lineId) : null,
      delaySeconds: tick && expectedLine !== null ? seconds(timeline.startOf(expectedLine), tick.atMs) : null,
      unsure: label?.unsure ?? false,
    };
  });

  return {
    requests,
    score: {
      call: input.name,
      consent: consent.status,
      requests: requests.length,
      ...score,
      items,
      falseTicks: items
        .filter((i) => i.expected === 'missed' && i.ticked)
        .map((i) => ({ item: i.item, citedLine: i.citedLine })),
      slips: {
        caught: found
          .filter(expectedSlip)
          .map(({ atMs, ...s }) => ({ ...s, delaySeconds: seconds(timeline.startOf(s.line), atMs) })),
        missed: labels.slips
          .filter((l) => !found.some((s) => s.entry === l.entry && s.line === l.line))
          .map((l) => ({ entry: l.entry, line: l.line })),
        unexpected: found.filter((s) => !expectedSlip(s)).map(({ atMs: _at, ...s }) => s),
      },
      mustHitOverdue: [...overdue].map(([item, atMs]) => ({ item, atSeconds: Math.round(atMs / 1000) })),
    },
  };
}

// ─── The score file ───

export interface ScoreTotals {
  calls: number;
  /** Items the labels say were hit. */
  expectedHits: number;
  /** Of those, how many the coach ticked. */
  ticked: number;
  falseTicks: number;
  medianDelaySeconds: number | null;
  maxDelaySeconds: number | null;
  slipsExpected: number;
  slipsCaught: number;
  slipsUnexpected: number;
  requests: number;
  failures: number;
  usage: ChatUsage;
}

export interface ScoreFile {
  run: {
    provider: string;
    model: string;
    dryRun: boolean;
    seed: number;
    assumeConsent: boolean;
    beatMs: number;
    othersRate: number;
    reviseRate: number;
  };
  calls: CallScore[];
  totals: ScoreTotals;
}

export function summarize(calls: readonly CallScore[]): ScoreTotals {
  const hits = calls.flatMap((c) => c.items.filter((i) => i.expected === 'hit'));
  const delays = hits
    .flatMap((i) => (i.ticked && i.delaySeconds !== null ? [i.delaySeconds] : []))
    .sort((a, b) => a - b);
  const sum = (pick: (c: CallScore) => number) => calls.reduce((total, c) => total + pick(c), 0);
  return {
    calls: calls.length,
    expectedHits: hits.length,
    ticked: hits.filter((i) => i.ticked).length,
    falseTicks: sum((c) => c.falseTicks.length),
    medianDelaySeconds: delays.length > 0 ? delays[Math.floor((delays.length - 1) / 2)]! : null,
    maxDelaySeconds: delays.length > 0 ? delays[delays.length - 1]! : null,
    slipsExpected: sum((c) => c.slips.caught.length + c.slips.missed.length),
    slipsCaught: sum((c) => c.slips.caught.length),
    slipsUnexpected: sum((c) => c.slips.unexpected.length),
    requests: sum((c) => c.requests),
    failures: sum((c) => c.failures),
    usage: {
      inputTokens: sum((c) => c.usage.inputTokens),
      outputTokens: sum((c) => c.usage.outputTokens),
      cacheReadTokens: sum((c) => c.usage.cacheReadTokens),
      cacheWriteTokens: sum((c) => c.usage.cacheWriteTokens),
    },
  };
}

/** The score as a page a person reads. Item ids, line numbers and counts only: no line of any call. */
export function renderScore(file: ScoreFile): string {
  const { run, calls, totals: t } = file;
  const out = [
    '# Coach replay score',
    '',
    `${run.dryRun ? 'Fake provider (dry run)' : `${run.provider} ${run.model}`}, seed ${run.seed}, beat ${run.beatMs / 1000} s${run.assumeConsent ? ', consent assumed where the notice was never said' : ''}, unidentified rate ${run.othersRate}, wrong-name-first rate ${run.reviseRate}.`,
    '',
    `- Items the labels say were hit: ${t.expectedHits}; ticked: ${t.ticked}.`,
    `- Ticks for something that did not happen: ${t.falseTicks}.`,
    `- Seconds from the labelled line to the tick: median ${t.medianDelaySeconds ?? 'n/a'}, longest ${t.maxDelaySeconds ?? 'n/a'}.`,
    `- Slips labelled: ${t.slipsExpected}; caught: ${t.slipsCaught}; flagged but not labelled: ${t.slipsUnexpected}.`,
    `- Requests: ${t.requests}; failed: ${t.failures}. Tokens: ${t.usage.inputTokens} in (${t.usage.cacheReadTokens} read from cache, ${t.usage.cacheWriteTokens} written to it), ${t.usage.outputTokens} out.`,
    '',
    '## Items',
    '',
    '| Call | Item | Labelled | Ticked | Cited line | Labelled line | Seconds after | Label unsure |',
    '|---|---|---|---|---|---|---|---|',
  ];
  for (const call of calls)
    for (const i of call.items)
      out.push(
        `| ${call.call} | ${i.item} | ${i.expected} | ${i.ticked ? 'yes' : 'no'} | ${i.citedLine ?? ''} | ${i.expectedLine ?? ''} | ${i.delaySeconds ?? ''} | ${i.unsure ? 'yes' : ''} |`,
      );
  out.push(
    '',
    '## Calls',
    '',
    '| Call | Consent | Requests | Failed | Unreadable answers | Claims refused | Ticks withdrawn | Must-hit overdue | Slips caught | Slips missed | Slips not labelled |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
  );
  const list = (slips: { entry: string; line: number }[]) => slips.map((s) => `${s.entry} (line ${s.line})`).join(', ');
  for (const c of calls)
    out.push(
      `| ${c.call} | ${c.consent} | ${c.requests} | ${c.failures} | ${c.unparsed} | ${c.ignored + c.dropped} | ${c.withdrawn} | ${c.mustHitOverdue.map((m) => `${m.item} at ${m.atSeconds} s`).join(', ')} | ${list(c.slips.caught)} | ${list(c.slips.missed)} | ${list(c.slips.unexpected)} |`,
    );
  return `${out.join('\n')}\n`;
}

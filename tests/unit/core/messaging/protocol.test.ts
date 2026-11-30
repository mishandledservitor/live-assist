import { describe, expect, it } from 'vitest';
import { closeRecord } from '@/core/coach/session';
import { coachView, type CoachView } from '@/core/coach/view';
import {
  createReceiver,
  parseCoachBeat,
  parseCoachBeatReply,
  parseCoachImportReply,
  parseCoachInfoReply,
  parseCoachView,
  parseEndResult,
  parseCommand,
  parseKeyHintReply,
  parseInternal,
  MAX_LINE_TEXT_LENGTH,
  parseLabelCommand,
  parseLineText,
  parseLive,
  parseOffscreenNotice,
  parseOffscreenRequest,
  parseTokenReply,
  type Command,
  type InternalMessage,
  type StartError,
  type LabelCommand,
  type LiveEvent,
} from '@/core/messaging/protocol';
import { initialStatus } from '@/core/status/status';
import type { Meeting, TranscriptSegment } from '@/core/transcript/model';
import { storedCoachRecord } from '../../../support/stored-meetings';

const meeting: Meeting = {
  id: 'm1',
  startedAt: 1_000,
  endedAt: null,
  endReason: null,
  source: { url: 'https://meet.google.com/x', title: 'Standup', platform: 'generic' },
  languageMode: { kind: 'auto' },
  userName: 'Alex',
  speakerRenames: {},
  schemaVersion: 1,
};

const v2Meeting: Meeting = {
  ...meeting,
  speakerRenames: { 'caption:emma jones': { name: 'Emma', origin: 'manual' } },
  schemaVersion: 2,
};

const segment: TranscriptSegment = {
  id: 'm1:mixed:0',
  meetingId: 'm1',
  stream: 'mixed',
  seq: 0,
  startMs: 100,
  endMs: 900,
  text: 'Καλημέρα, hello',
  language: 'el',
  speakerLabel: 'Others',
  labelSource: 'fallback',
  captionName: null,
  captionSelf: false,
  labelOverride: null,
  textOverride: null,
  schemaVersion: 2,
  words: [{ text: 'hello', startMs: 500, endMs: 900 }],
  timing: 'words',
  sessionId: 's1',
  createdAt: 2_000,
};

const namedSegment: TranscriptSegment = {
  ...segment,
  speakerLabel: 'Emma Jones',
  labelSource: 'caption',
  captionName: 'Emma Jones',
  labelOverride: 'Emma C.',
};

/** T110 (decision 37): a line whose name is not settled yet. */
const pendingSegment: TranscriptSegment = { ...segment, labelPending: true };

/** A segment stored before 002: no caption fields, no schemaVersion. */
const v1Segment: Partial<TranscriptSegment> = { ...segment };
delete v1Segment.captionName;
delete v1Segment.captionSelf;
delete v1Segment.labelOverride;
delete v1Segment.textOverride;
delete v1Segment.schemaVersion;

const commands: Command[] = [
  { type: 'meeting/start', tabId: 7, language: { kind: 'auto' } },
  { type: 'meeting/start', tabId: 7, language: { kind: 'fixed', code: 'el' } },
  { type: 'meeting/stop' },
  { type: 'settings/validate-key' },
  { type: 'settings/key-hint' },
];

const internal: InternalMessage[] = [
  {
    type: 'offscreen/begin',
    meetingId: 'm1',
    tabStreamId: 'stream-abc',
    language: { kind: 'auto' },
    keyterms: ['Northwind'],
    userName: 'Alex',
    source: { url: 'https://meet.google.com/abc', title: 'Standup' },
    speakerNameMappings: [],
    cleanTranscript: true,
  },
  {
    type: 'offscreen/begin',
    meetingId: 'm2',
    tabStreamId: 'stream-def',
    language: { kind: 'auto' },
    keyterms: [],
    userName: 'Alex',
    source: { url: 'https://meet.google.com/abc', title: 'Standup' },
    speakerNameMappings: [{ captionName: 'Jane D.', displayName: 'Jane', updatedAt: 5 }],
    cleanTranscript: false,
  },
  { type: 'offscreen/end', reason: 'user-stop' },
  { type: 'offscreen/end', reason: 'tab-navigated' },
];

const live: LiveEvent[] = [
  {
    type: 'live/snapshot',
    meeting,
    segments: [segment],
    partials: [{ stream: 'mixed', text: 'hel' }],
    status: initialStatus(),
  },
  { type: 'live/snapshot', meeting: null, segments: [], partials: [], status: initialStatus() },
  { type: 'live/segment', segment },
  { type: 'live/partial', stream: 'mixed', text: '' },
  { type: 'live/status', status: initialStatus() },
  // 002 (contracts/live-port-and-labels.md)
  {
    type: 'live/snapshot',
    meeting: v2Meeting,
    segments: [segment, v1Segment as TranscriptSegment],
    partials: [],
    status: initialStatus(),
  },
  { type: 'live/segment', segment: namedSegment },
  { type: 'live/segment-updated', segment: namedSegment },
  { type: 'live/segment', segment: pendingSegment },
  {
    type: 'live/labels',
    meetingId: 'm1',
    speakerRenames: {
      'caption:emma jones': { name: 'Emma', origin: 'remembered' },
      others: { name: 'Bob', origin: 'manual' },
    },
  },
];

const labelCommands: LabelCommand[] = [
  { type: 'labels/rename', meetingId: 'm1', speakerKey: 'caption:emma jones', name: 'Emma' },
  { type: 'labels/rename', meetingId: 'm1', speakerKey: 'self', name: 'Alex S.' },
  { type: 'labels/override', meetingId: 'm1', segmentId: 'm1:mixed:3', name: 'Jane' },
  { type: 'labels/override', meetingId: 'm1', segmentId: 'm1:mixed:3', name: null },
  { type: 'text/override', meetingId: 'm1', segmentId: 'm1:mixed:3', text: 'We ship on Friday.' },
  { type: 'text/override', meetingId: 'm1', segmentId: 'm1:mixed:3', text: null },
];

describe('valid messages are accepted unchanged', () => {
  it.each(commands)('command %o', (m) => expect(parseCommand(structuredClone(m))).toEqual(m));
  it.each(internal)('internal %o', (m) => expect(parseInternal(structuredClone(m))).toEqual(m));
  it.each(live)('live %o', (m) => expect(parseLive(structuredClone(m))).toEqual(m));
  it.each(labelCommands)('label command %o', (m) => expect(parseLabelCommand(structuredClone(m))).toEqual(m));
});

describe('002 additions (contracts/live-port-and-labels.md)', () => {
  // Design decision 41: an older service worker sends no cleanTranscript; the setting's default (on) applies.
  it('reads an offscreen/begin without cleanTranscript as on, and rejects a non-boolean', () => {
    const { cleanTranscript: _, ...older } = internal[0] as Extract<InternalMessage, { type: 'offscreen/begin' }>;
    expect(parseInternal(older)).toEqual(internal[0]);
    expect(parseInternal({ ...internal[0], cleanTranscript: false })).toMatchObject({ cleanTranscript: false });
    expect(parseInternal({ ...internal[0], cleanTranscript: 'yes' })).toBeNull();
  });

  it('reads an offscreen/begin without speakerNameMappings as having none', () => {
    const { speakerNameMappings: _, ...older } = internal[0] as Extract<InternalMessage, { type: 'offscreen/begin' }>;
    expect(parseInternal(older)).toEqual(internal[0]);
  });

  it.each([
    { speakerNameMappings: 'all' },
    { speakerNameMappings: [{ captionName: 'A', displayName: '', updatedAt: 1 }] },
    { speakerNameMappings: [{ captionName: 'A', displayName: 'x'.repeat(61), updatedAt: 1 }] },
    { speakerNameMappings: [{ captionName: 'A', displayName: 'B' }] },
  ])('rejects offscreen/begin with bad mappings %o', (over) => {
    expect(parseInternal({ ...internal[0], ...over })).toBeNull();
  });

  it('trims label names', () => {
    expect(parseLabelCommand({ type: 'labels/rename', meetingId: 'm1', speakerKey: 'self', name: '  Bob ' })).toEqual({
      type: 'labels/rename',
      meetingId: 'm1',
      speakerKey: 'self',
      name: 'Bob',
    });
    expect(
      parseLabelCommand({ type: 'labels/override', meetingId: 'm1', segmentId: 's', name: ' Jane ' }),
    ).toMatchObject({ name: 'Jane' });
  });

  it.each([
    { type: 'labels/rename', meetingId: 'm1', speakerKey: 'self', name: '   ' },
    // Red-team 2026-10-08 (T092, decision 35): "Others" is never renamed everywhere, only overridden line by line.
    { type: 'labels/rename', meetingId: 'm1', speakerKey: 'others', name: 'Bob' },
    { type: 'labels/rename', meetingId: 'm1', speakerKey: 'self', name: 'x'.repeat(61) },
    { type: 'labels/rename', meetingId: 'm1', speakerKey: 'self', name: 'Line\nbreak' },
    { type: 'labels/rename', meetingId: 'm1', speakerKey: 'everyone', name: 'A' },
    { type: 'labels/rename', meetingId: 'm1', speakerKey: 'caption:', name: 'A' },
    { type: 'labels/rename', meetingId: 'm1', speakerKey: 'self', name: null },
    { type: 'labels/rename', speakerKey: 'self', name: 'A' },
    { type: 'labels/override', meetingId: 'm1', segmentId: 's', name: '' },
    { type: 'labels/override', meetingId: 'm1', name: 'A' },
    { type: 'labels/delete', meetingId: 'm1' },
    { type: 'labels/rename', meetingId: 'm1', speakerKey: 'self', name: 'A', apiKey: 'x' },
  ])('rejects label command %o', (m) => expect(parseLabelCommand(m)).toBeNull());

  it.each([
    { type: 'live/labels', meetingId: 'm1', speakerRenames: { others: { name: '', origin: 'manual' } } },
    { type: 'live/labels', meetingId: 'm1', speakerRenames: { others: { name: 'A', origin: 'guessed' } } },
    { type: 'live/labels', meetingId: 'm1', speakerRenames: { everyone: { name: 'A', origin: 'manual' } } },
    { type: 'live/labels', speakerRenames: {} },
    { type: 'live/segment-updated', segment: { ...namedSegment, captionSelf: 'yes' } },
    { type: 'live/segment-updated', segment: { ...namedSegment, captionName: 3 } },
    { type: 'live/segment-updated', segment: { ...namedSegment, schemaVersion: 3 } },
    { type: 'live/segment', segment: { ...namedSegment, labelPending: 'yes' } },
    {
      type: 'live/snapshot',
      meeting: { ...v2Meeting, speakerRenames: 'none' },
      segments: [],
      partials: [],
      status: initialStatus(),
    },
    {
      type: 'live/snapshot',
      meeting: { ...meeting, schemaVersion: 3 },
      segments: [],
      partials: [],
      status: initialStatus(),
    },
  ])('rejects live event %o', (m) => expect(parseLive(m)).toBeNull());
});

describe('malformed or unknown messages are rejected', () => {
  it.each([
    null,
    undefined,
    42,
    'meeting/start',
    {},
    { type: 'meeting/explode' },
    { type: 'meeting/start' },
    { type: 'meeting/start', tabId: '7', language: { kind: 'auto' } },
    { type: 'meeting/start', tabId: 7, language: { kind: 'fixed' } },
    { type: 'meeting/start', tabId: 7, language: { kind: 'sometimes' } },
  ])('command %o', (m) => expect(parseCommand(m)).toBeNull());

  it.each([
    { type: 'offscreen/begin', meetingId: 'm1' },
    { type: 'offscreen/begin', ...internal[0], keyterms: [1] },
    { type: 'offscreen/begin', ...internal[0], source: { url: 'https://x' } },
    { type: 'offscreen/begin', ...internal[0], source: undefined },
    { type: 'offscreen/end', reason: 'bored' },
    { type: 'meeting/stop' },
  ])('internal %o', (m) => expect(parseInternal(m)).toBeNull());

  it.each([
    { type: 'live/segment', segment: { ...segment, stream: 'speaker' } },
    // Two-session shapes, gone since constitution v1.1.0 (one mixed stream, no own-mic label).
    { type: 'live/segment', segment: { ...segment, stream: 'tab' } },
    { type: 'live/segment', segment: { ...segment, labelSource: 'self' } },
    { type: 'live/partial', stream: 'mic', text: 'hel' },
    {
      type: 'live/status',
      status: {
        ...initialStatus(),
        transcription: { mic: initialStatus().transcription, tab: initialStatus().transcription },
      },
    },
    { type: 'live/segment', segment: { ...segment, text: 3 } },
    { type: 'live/partial', stream: 'tab' },
    { type: 'live/status' },
    { type: 'live/snapshot', meeting, segments: 'all', partials: [], status: initialStatus() },
  ])('live %o', (m) => expect(parseLive(m)).toBeNull());
});

describe('no key or token ever travels in a message', () => {
  it.each([
    { type: 'meeting/stop', apiKey: 'x' },
    { type: 'settings/validate-key', key: 'x' },
    { type: 'settings/validate-key', elevenLabsApiKey: 'x' },
    { type: 'meeting/stop', token: 'sutkn_x' },
    { type: 'meeting/stop', nested: { authorization: 'Bearer x' } },
  ])('command %o is rejected', (m) => expect(parseCommand(m)).toBeNull());

  it('rejects a key-like field nested in an internal message', () => {
    expect(parseInternal({ ...internal[0], extra: { xiApiKey: 'x' } })).toBeNull();
  });

  it('still accepts keyterms (not a key)', () => {
    expect(parseInternal(internal[0])).not.toBeNull();
  });
});

describe('offscreen → service worker credential requests', () => {
  it.each([{ type: 'credentials/transcription-token' }, { type: 'credentials/status' }])('accepts %o', (m) =>
    expect(parseOffscreenRequest(m)).toEqual(m),
  );

  it.each([{ type: 'meeting/stop' }, { type: 'credentials/key' }, { type: 'credentials/status', apiKey: 'x' }, 'x'])(
    'rejects %o',
    (m) => expect(parseOffscreenRequest(m)).toBeNull(),
  );

  it('reads a token reply only in its exact shape', () => {
    const credential = { token: 'sutkn_fixture_1', expiresAt: 5 };
    expect(parseTokenReply({ ok: true, credential })).toEqual({ ok: true, credential });
    expect(parseTokenReply({ ok: false, kind: 'invalid' })).toEqual({ ok: false, kind: 'invalid' });
    expect(parseTokenReply({ ok: false, kind: 'boom' })).toBeNull();
    expect(parseTokenReply({ ok: true, credential: { token: 3, expiresAt: 5 } })).toBeNull();
    expect(parseTokenReply(undefined)).toBeNull();
  });
});

describe('offscreen → service worker notice that the meeting ended by itself', () => {
  it.each(['failed', 'user-stop', 'call-ended'])('accepts reason %s', (reason) =>
    expect(parseOffscreenNotice({ type: 'offscreen/ended', reason })).toEqual({ type: 'offscreen/ended', reason }),
  );
  it.each([
    { type: 'offscreen/ended' },
    { type: 'offscreen/ended', reason: 'bored' },
    { type: 'offscreen/end', reason: 'failed' },
  ])('rejects %o', (m) => expect(parseOffscreenNotice(m)).toBeNull());
});

describe('createReceiver', () => {
  it('counts dropped messages instead of throwing', () => {
    const receiver = createReceiver(parseCommand);
    expect(receiver.accept({ type: 'meeting/stop' })).toEqual({ type: 'meeting/stop' });
    expect(receiver.accept({ type: 'nope' })).toBeNull();
    expect(receiver.accept(null)).toBeNull();
    expect(receiver.dropped()).toBe(2);
  });
});

// Red-team 2026-10-08 (001 T109, FR-003a): the key hint reaches the panel from the service worker, validated.
describe('parseKeyHintReply', () => {
  it('accepts a hint of at most four characters, or null', () => {
    expect(parseKeyHintReply({ hint: 'a1b2' })).toEqual({ hint: 'a1b2' });
    expect(parseKeyHintReply({ hint: null })).toEqual({ hint: null });
  });

  it.each([undefined, null, 'a1b2', {}, { hint: 5 }, { hint: 'sk_full_key_value' }])('reads %o as no key', (reply) =>
    expect(parseKeyHintReply(reply)).toEqual({ hint: null }),
  );
});

// 013 T022/T023 (contracts/captions-capture.md "Live port"): the panel is told that a meeting has kept captions, and
// nothing about them.
describe('live/captions-kept (013)', () => {
  it('round-trips', () => {
    const e = { type: 'live/captions-kept', meetingId: 'm1' };
    expect(parseLive(JSON.parse(JSON.stringify(e)))).toEqual(e);
  });

  it('is rebuilt from its meeting id alone: no text, name or count travels with it', () => {
    const parsed = parseLive({
      type: 'live/captions-kept',
      meetingId: 'm1',
      text: 'An invented caption sentence.',
      speakerName: 'Emma Jones',
      turns: 3,
    });
    expect(parsed).toEqual({ type: 'live/captions-kept', meetingId: 'm1' });
  });

  it.each([{ type: 'live/captions-kept' }, { type: 'live/captions-kept', meetingId: 7 }])('rejects %o', (m) =>
    expect(parseLive(m)).toBeNull(),
  );

  it('a snapshot carries the mark on its meeting, and only as true', () => {
    const snapshot = (hasCaptions: unknown) => ({
      type: 'live/snapshot',
      meeting: { ...v2Meeting, hasCaptions },
      segments: [],
      partials: [],
      status: initialStatus(),
    });
    expect(parseLive(snapshot(true))).toMatchObject({ meeting: { hasCaptions: true } });
    expect(parseLive(snapshot(false))).toBeNull();
    expect(parseLive(snapshot('An invented caption sentence.'))).toBeNull();
    expect(parseLive(snapshot(['An invented caption sentence.']))).toBeNull();
  });
});

describe('020 line text (data-model.md "Messages")', () => {
  it('turns line breaks and white-space runs into one space and trims', () => {
    expect(parseLineText('  We ship\n on\r\n\tFriday.  ')).toBe('We ship on Friday.');
  });

  it(`accepts 1 to ${MAX_LINE_TEXT_LENGTH} characters after normalising`, () => {
    expect(MAX_LINE_TEXT_LENGTH).toBe(2_000);
    expect(parseLineText('a')).toBe('a');
    expect(parseLineText('a'.repeat(2_000))).toBe('a'.repeat(2_000));
    expect(parseLineText(` ${'a'.repeat(2_000)}\n`)).toBe('a'.repeat(2_000));
    expect(parseLineText('a'.repeat(2_001))).toBeNull();
  });

  it.each([[''], ['   '], ['\n\t'], [null], [undefined], [3]])('rejects %o', (v) => {
    expect(parseLineText(v)).toBeNull();
  });

  it('normalises the text of a text/override command', () => {
    expect(parseLabelCommand({ type: 'text/override', meetingId: 'm1', segmentId: 's', text: ' We\nship. ' })).toEqual({
      type: 'text/override',
      meetingId: 'm1',
      segmentId: 's',
      text: 'We ship.',
    });
  });

  it.each([
    { type: 'text/override', meetingId: 'm1', segmentId: 's', text: '  ' },
    { type: 'text/override', meetingId: 'm1', segmentId: 's', text: 'a'.repeat(2_001) },
    { type: 'text/override', meetingId: 'm1', segmentId: 's' },
    { type: 'text/override', meetingId: 'm1', text: 'A' },
    { type: 'text/override', segmentId: 's', text: 'A' },
  ])('rejects text command %o', (m) => expect(parseLabelCommand(m)).toBeNull());

  it('accepts a segment with textOverride absent, null or a string, and nothing else', () => {
    expect(parseLive({ type: 'live/segment-updated', segment: v1Segment })).not.toBeNull();
    expect(parseLive({ type: 'live/segment-updated', segment: segment })).not.toBeNull();
    const corrected = { ...segment, textOverride: 'Good morning, hello' };
    expect(parseLive({ type: 'live/segment-updated', segment: corrected })).toEqual({
      type: 'live/segment-updated',
      segment: corrected,
    });
    expect(parseLive({ type: 'live/segment-updated', segment: { ...segment, textOverride: 4 } })).toBeNull();
  });
});

// ── 023 T015 (contracts/coach-messages.md) ──
const clone = <T>(v: T): T => structuredClone(v);
const hostMeeting = { userName: 'Alex', speakerRenames: {} };

/** A real view from a real record (a doubt with a `key` field in it, a tick, a never-say entry), so the parser is held to what `coachView` makes. */
function liveView(): CoachView {
  return coachView(
    storedCoachRecord('m1', {
      ticks: {
        ticks: {
          notice: {
            item: 'notice',
            lineId: 'm1:mixed:1',
            answerLineId: null,
            role: 'host',
            text: 'I transcribe this call.',
            atMs: 1_000,
            by: 'consent',
          },
          size: {
            item: 'size',
            lineId: 'm1:mixed:3',
            answerLineId: null,
            role: 'other',
            text: 'Ten metres.',
            atMs: 9_000,
            by: 'model',
          },
        },
        rejudge: [],
        judgedSlips: [],
        doubts: [
          {
            key: 'm1:mixed:3 price',
            text: 'Worried about the price.',
            lineId: 'm1:mixed:3',
            lineText: 'Ten metres.',
            atMs: 9_000,
            dealtWith: false,
          },
        ],
      },
      suggestion: { text: 'Ask about the wind.', lineId: null, lineText: null, fromNotes: true, shownAtMs: 5_000 },
      patternsOff: [{ id: 'promise', sinceMs: 12_000 }],
    }),
    { nowMs: 20_000, meeting: hostMeeting, segments: [], namesWorking: true },
  );
}

function finalView(): CoachView {
  const closed = closeRecord(storedCoachRecord('m1', { phase: 'closing', closingAt: 90_000 }), {
    endMs: 90_000,
    why: 'off',
    lines: [],
  });
  return coachView(closed, { nowMs: 90_000, meeting: hostMeeting, segments: [], namesWorking: false });
}

const patterns = { neverSay: [{ id: 'refund-window', pattern: '\\brefund\\b' }], consent: ['transcrib', '\\bai\\b'] };
const timing = { beatMs: 15_000, settleMs: 10_000, matchLimitMs: 100 };
const matches = {
  slips: [{ entry: 'refund-window', lineId: 'm1:mixed:3' }],
  asked: ['m1:mixed:1'],
  off: ['trial'],
  consentOff: false,
};

describe('023 meeting/start with Coach', () => {
  const start = { type: 'meeting/start', tabId: 7, language: { kind: 'auto' } } as const;

  it('carries the confirmation time and nothing else of coach', () => {
    const m = { ...start, coach: { confirmedAt: 1_700_000_000_000 } };
    expect(parseCommand(clone(m))).toEqual(m);
    expect(parseCommand({ ...start, coach: { confirmedAt: 5, extra: 'x' } })).toEqual({
      ...start,
      coach: { confirmedAt: 5 },
    });
  });

  it('is the same command as before without coach, and has no coach key', () => {
    expect(parseCommand(clone(start))).toEqual(start);
    expect(parseCommand(clone(start))).not.toHaveProperty('coach');
  });

  it.each([{}, { confirmedAt: 0 }, { confirmedAt: -1 }, { confirmedAt: '5' }, { confirmedAt: NaN }, null, 'yes', []])(
    'rejects coach %o',
    (coach) => expect(parseCommand({ ...start, coach })).toBeNull(),
  );

  it('names the two new refusals as start errors', () => {
    const errors: StartError[] = ['coach-unavailable', 'coach-not-meet'];
    expect(errors).toHaveLength(2);
  });
});

describe('023 the nine coach commands', () => {
  const ok: [Command, unknown?][] = [
    [{ type: 'coach/import-checklist', fileName: 'kite.json', text: '{"version":1}' }],
    [{ type: 'coach/remove-checklist' }],
    [{ type: 'coach/checklist-info' }],
    [{ type: 'coach/set', meetingId: 'm1', on: false }],
    [{ type: 'coach/set', meetingId: 'm1', on: true }],
    [{ type: 'coach/ruling', meetingId: 'm1', answer: 'agreed' }],
    [{ type: 'coach/ruling', meetingId: 'm1', answer: 'declined' }],
    [{ type: 'coach/doubt', meetingId: 'm1', key: 'm1:mixed:3 price', dealtWith: true }],
    [{ type: 'coach/dismiss-slip', meetingId: 'm1' }],
    [{ type: 'coach/retry', meetingId: 'm1' }],
    [{ type: 'coach/view', meetingId: 'm1' }],
  ];
  it.each(ok)('accepts %o unchanged', (m) => expect(parseCommand(clone(m))).toEqual(m));

  it('the doubt command is accepted although its field is named `key`: a doubt’s key is a line id and words, not a credential', () => {
    expect(parseCommand({ type: 'coach/doubt', meetingId: 'm1', key: 'x', dealtWith: false })).not.toBeNull();
  });

  it.each([
    { type: 'coach/import-checklist', fileName: '', text: '{}' },
    { type: 'coach/import-checklist', fileName: 'a.json' },
    { type: 'coach/import-checklist', fileName: 3, text: '{}' },
    { type: 'coach/set', meetingId: 'm1' },
    { type: 'coach/set', meetingId: '', on: true },
    { type: 'coach/set', meetingId: 'm1', on: 'yes' },
    { type: 'coach/ruling', meetingId: 'm1', answer: 'maybe' },
    { type: 'coach/doubt', meetingId: 'm1', key: '', dealtWith: true },
    { type: 'coach/doubt', meetingId: 'm1', key: 'x' },
    { type: 'coach/doubt', meetingId: 'm1', dealtWith: true },
    { type: 'coach/dismiss-slip' },
    { type: 'coach/retry', meetingId: 7 },
    { type: 'coach/view' },
  ])('rejects %o', (m) => expect(parseCommand(m)).toBeNull());

  it('still refuses anything key-shaped beside the doubt’s key', () => {
    const doubt = { type: 'coach/doubt', meetingId: 'm1', key: 'x', dealtWith: true };
    expect(parseCommand({ ...doubt, apiKey: 'sk_x' })).toBeNull();
    expect(parseCommand({ ...doubt, token: 't' })).toBeNull();
    expect(parseCommand({ type: 'coach/set', meetingId: 'm1', on: true, key: 'sk_x' })).toBeNull();
    expect(parseCommand({ type: 'coach/view', meetingId: 'm1', authorization: 'Bearer x' })).toBeNull();
    expect(parseCommand({ type: 'coach/import-checklist', fileName: 'a.json', text: '{}', apiKey: 'x' })).toBeNull();
  });
});

describe('023 offscreen/begin with Coach', () => {
  const begin = internal[0] as Extract<InternalMessage, { type: 'offscreen/begin' }>;

  it('carries the pattern sources and the timing, and nothing else', () => {
    const m = { ...begin, coach: { patterns, timing } };
    expect(parseInternal(clone(m))).toEqual(m);
    const noisy = {
      ...begin,
      coach: {
        patterns: {
          ...patterns,
          neverSay: [{ id: 'a', pattern: 'b', label: 'A label', correct: '30 days' }],
          approvedLines: ['x'],
        },
        timing: { ...timing, lastCheckMs: 20_000 },
        checklist: { name: 'x' },
      },
    };
    expect(parseInternal(noisy)).toEqual({
      ...begin,
      coach: { patterns: { neverSay: [{ id: 'a', pattern: 'b' }], consent: patterns.consent }, timing },
    });
  });

  it('has no coach key without Coach', () => {
    expect(parseInternal(clone(begin))).not.toHaveProperty('coach');
  });

  it.each([
    { patterns, timing: { beatMs: 15_000, settleMs: 10_000 } },
    { patterns, timing: { ...timing, beatMs: 0 } },
    { patterns, timing: { ...timing, matchLimitMs: -1 } },
    { patterns, timing: { ...timing, settleMs: '10' } },
    { patterns: { neverSay: [{ id: 'a' }], consent: [] }, timing },
    { patterns: { neverSay: [], consent: [3] }, timing },
    { patterns: { consent: [] }, timing },
    { patterns, timing: undefined },
    { timing },
    null,
  ])('rejects coach %o', (coach) => expect(parseInternal({ ...begin, coach })).toBeNull());

  it('still refuses a key-shaped field inside coach', () => {
    expect(parseInternal({ ...begin, coach: { patterns, timing, apiKey: 'x' } })).toBeNull();
  });
});

describe('023 the matches the offscreen document returns at the end', () => {
  it('end reply: ok, with the matches when it has them', () => {
    expect(parseEndResult({ ok: true })).toEqual({ ok: true });
    expect(parseEndResult({ ok: true, coachMatches: clone(matches) })).toEqual({ ok: true, coachMatches: matches });
  });

  it('end reply: matches that are not in shape are dropped, the end is still an end', () => {
    expect(parseEndResult({ ok: true, coachMatches: { slips: 'no' } })).toEqual({ ok: true });
    expect(parseEndResult({ ok: true, coachMatches: { ...matches, asked: [3] } })).toEqual({ ok: true });
  });

  it.each([null, 'x', { ok: false }, {}, { ok: 'yes' }])('end reply: rejects %o', (m) =>
    expect(parseEndResult(m)).toBeNull(),
  );

  it('the ended notice carries them too, ids only', () => {
    const m = { type: 'offscreen/ended', reason: 'call-ended', coachMatches: clone(matches) };
    expect(parseOffscreenNotice(m)).toEqual(m);
    expect(parseOffscreenNotice({ type: 'offscreen/ended', reason: 'failed' })).toEqual({
      type: 'offscreen/ended',
      reason: 'failed',
    });
    expect(parseOffscreenNotice({ ...m, coachMatches: { nope: 1 } })).toEqual({
      type: 'offscreen/ended',
      reason: 'call-ended',
    });
  });

  it('matches hold ids only: a text field on a slip is not carried', () => {
    const read = parseEndResult({
      ok: true,
      coachMatches: { ...matches, slips: [{ entry: 'a', lineId: 'l', text: 'a sentence' }] },
    });
    expect(JSON.stringify(read)).not.toContain('a sentence');
  });
});

describe('023 coach/beat', () => {
  it('carries the totals and nothing else', () => {
    const m = { type: 'coach/beat', meetingId: 'm1', matches: clone(matches) };
    expect(parseCoachBeat(m)).toEqual(m);
    expect(parseCoachBeat({ ...m, extra: 1 })).toEqual(m);
  });

  it.each([
    { type: 'coach/beat', matches },
    { type: 'coach/beat', meetingId: 'm1' },
    { type: 'coach/beat', meetingId: 'm1', matches: { ...matches, consentOff: 'no' } },
    { type: 'coach/beat', meetingId: 'm1', matches: { ...matches, off: 'trial' } },
    { type: 'coach/view', meetingId: 'm1', matches },
    { type: 'coach/beat', meetingId: 'm1', matches, apiKey: 'x' },
  ])('rejects %o', (m) => expect(parseCoachBeat(m)).toBeNull());

  it('the reply is a view or null, and whether to stop', () => {
    const view = liveView();
    expect(parseCoachBeatReply({ view: clone(view), stop: false })).toEqual({ view, stop: false });
    expect(parseCoachBeatReply({ view: null, stop: true })).toEqual({ view: null, stop: true });
    expect(parseCoachBeatReply({ view, stop: 'yes' })).toBeNull();
    expect(parseCoachBeatReply({ view: { status: 'on' }, stop: false })).toBeNull();
    expect(parseCoachBeatReply(undefined)).toBeNull();
  });
});

describe('023 the coach view on the wire', () => {
  it('reads a live view exactly, doubts and their `key` included', () => {
    const view = liveView();
    expect(view.doubts[0]?.key).toBe('m1:mixed:3 price');
    expect(parseCoachView(clone(view))).toEqual(view);
  });

  it('reads a final view, with its items, observations and the reason it was not checked to the end', () => {
    const view = finalView();
    expect(view.final).not.toBeNull();
    expect(view.unchecked?.why).toBe('off');
    expect(parseCoachView(clone(view))).toEqual(view);
  });

  it('is null for anything that is not a view', () => {
    expect(parseCoachView(null)).toBeNull();
    expect(parseCoachView('on')).toBeNull();
    expect(parseCoachView({})).toBeNull();
    const view = liveView();
    expect(parseCoachView({ ...view, status: 'bored' })).toBeNull();
    expect(parseCoachView({ ...view, answered: 'many' })).toBeNull();
    expect(parseCoachView({ ...view, groups: [{ name: 3, items: [] }] })).toBeNull();
    expect(parseCoachView({ ...view, groups: [{ name: null, items: [{ id: 'a' }] }] })).toBeNull();
    expect(parseCoachView({ ...view, paused: { reason: 'tired', retry: true } })).toBeNull();
    expect(parseCoachView({ ...view, doubts: [{ text: 'x' }] })).toBeNull();
  });

  it('drops a field it does not know, so nothing rides along', () => {
    const read = parseCoachView({ ...liveView(), checklist: { name: 'x' }, turns: ['a sentence'] });
    expect(read).toEqual(liveView());
    expect(JSON.stringify(read)).not.toContain('a sentence');
  });

  it('refuses a key-shaped field anywhere in it, beside the doubt’s key', () => {
    const view = liveView();
    expect(parseCoachView({ ...view, apiKey: 'sk_x' })).toBeNull();
    expect(parseCoachView({ ...view, slip: { ...(view.slip ?? {}), token: 't' } })).toBeNull();
    expect(
      parseCoachView({ ...view, groups: [{ name: null, items: [{ ...view.groups[0]!.items[0]!, secret: 'x' }] }] }),
    ).toBeNull();
    expect(parseCoachView({ ...view, doubts: [{ ...view.doubts[0]!, apiKey: 'x' }] })).toBeNull();
    expect(parseCoachView({ ...view, key: 'x' })).toBeNull();
  });

  it('live/coach carries a meeting id and a view; live/snapshot carries coach, a view or null', () => {
    const view = liveView();
    const event = { type: 'live/coach', meetingId: 'm1', view };
    expect(parseLive(clone(event))).toEqual(event);
    expect(parseLive({ ...event, view: { status: 'on' } })).toBeNull();
    expect(parseLive({ type: 'live/coach', view })).toBeNull();

    const base = { type: 'live/snapshot', meeting, segments: [segment], partials: [], status: initialStatus() };
    expect(parseLive({ ...clone(base), coach: clone(view) })).toEqual({ ...base, coach: view });
    expect(parseLive({ ...clone(base), coach: null })).toEqual({ ...base, coach: null });
    expect(parseLive(clone(base))).not.toHaveProperty('coach');
    expect(parseLive({ ...clone(base), coach: { status: 'on' } })).toBeNull();
  });

  it('live events still refuse a key-shaped field beside a coach view', () => {
    expect(parseLive({ type: 'live/coach', meetingId: 'm1', view: liveView(), token: 'x' })).toBeNull();
  });
});

describe('023 the replies the panel reads', () => {
  it('import: the name, the count and the date, or every problem', () => {
    expect(parseCoachImportReply({ ok: true, name: 'Kite club', items: 4, importedAt: 9 })).toEqual({
      ok: true,
      name: 'Kite club',
      items: 4,
      importedAt: 9,
    });
    expect(parseCoachImportReply({ ok: false, errors: ['a', 'b'] })).toEqual({ ok: false, errors: ['a', 'b'] });
    const refused = parseCoachImportReply({ ok: true, name: 3 });
    expect(refused.ok).toBe(false);
    expect(parseCoachImportReply(undefined).ok).toBe(false);
  });

  it('checklist info: the name, the count and the date, or null', () => {
    expect(parseCoachInfoReply({ name: 'Kite club', items: 4, importedAt: 9 })).toEqual({
      name: 'Kite club',
      items: 4,
      importedAt: 9,
    });
    expect(parseCoachInfoReply(null)).toBeNull();
    expect(parseCoachInfoReply({ name: 'x' })).toBeNull();
    expect(parseCoachInfoReply({ name: 'Kite club', items: 4, importedAt: 9, checklist: { items: [] } })).toEqual({
      name: 'Kite club',
      items: 4,
      importedAt: 9,
    });
  });
});

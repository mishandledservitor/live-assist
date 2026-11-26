// 006 T016 (US2, FR-006, FR-007, FR-009; data-model.md "State → text"; copy-review D1–D4, R5–R8, R11, R12, K21, K33).
import { describe, expect, it } from 'vitest';
import {
  CALL_ENDED_REASON,
  MUTE_CHECKING_REASON,
  MUTE_UNKNOWN_REASON,
  MUTE_UNREADABLE_REASON,
  MUTED_REASON,
  initialStatus,
  type StatusSnapshot,
} from '@/core/status/status';
import type { CoachView } from '@/core/coach/view';
import { statusDots, type StatusDot } from '@/entrypoints/sidepanel/status-view';
import { coachViewFixture } from './fake-coach-api';

type Patch = { [K in keyof StatusSnapshot]?: Partial<StatusSnapshot[K]> };
const snap = (patch: Patch = {}): StatusSnapshot => {
  const s = initialStatus();
  return {
    ...s,
    capture: { ...s.capture, ...patch.capture },
    transcription: { ...s.transcription, ...patch.transcription },
    speakerNames: { ...s.speakerNames, ...patch.speakerNames },
    mic: { ...s.mic, ...patch.mic },
  };
};
const dot = (s: StatusSnapshot, key: StatusDot['key'], running = true) =>
  statusDots(s, { running }).dots.find((d) => d.key === key)!;
const text = (s: StatusSnapshot, key: StatusDot['key'], running = true) => dot(s, key, running).text;

describe('statusDots', () => {
  it('has four dots in order with the K21 labels', () => {
    expect(statusDots(initialStatus(), { running: false }).dots.map((d) => [d.key, d.label])).toEqual([
      ['capture', 'Capture'],
      ['transcription', 'Transcription'],
      ['speakerNames', 'Speaker names'],
      ['mic', 'Microphone'],
    ]);
  });

  it('before any meeting: every dot idle, speaker names Not running, nothing expanded (FR-009, D3)', () => {
    const { dots, problems } = statusDots(initialStatus(), { running: false });
    expect(dots.map((d) => [d.text, d.tone])).toEqual([
      ['Not capturing', 'idle'],
      ['Not running', 'idle'],
      ['Not running', 'idle'],
      ['Off', 'idle'],
    ]);
    expect(problems).toEqual([]);
  });

  it('capture states', () => {
    expect(dot(snap({ capture: { state: 'starting' } }), 'capture')).toMatchObject({ text: 'Starting…', tone: 'busy' });
    expect(dot(snap({ capture: { state: 'active' } }), 'capture')).toMatchObject({
      text: 'Capturing the meeting tab',
      tone: 'ok',
    });
    expect(dot(snap({ capture: { state: 'stopped', reason: 'Tab closed' } }), 'capture')).toMatchObject({
      text: 'Stopped — Tab closed',
      tone: 'idle',
    });
    expect(dot(snap({ capture: { state: 'failed', reason: 'boom' } }), 'capture')).toMatchObject({
      text: 'Failed — boom',
      tone: 'error',
    });
  });

  it('transcription reads Transcribing, with no stream note or reconnect counter (R5, D1, D2)', () => {
    expect(dot(snap({ transcription: { state: 'active', reconnects: 2 } }), 'transcription')).toMatchObject({
      text: 'Transcribing',
      tone: 'ok',
    });
    expect(
      text(snap({ transcription: { state: 'active', reconnects: 0, reason: 'About 3 s lost' } }), 'transcription'),
    ).toBe('Transcribing — About 3 s lost');
    expect(dot(snap({ transcription: { state: 'connecting', reconnects: 0 } }), 'transcription')).toMatchObject({
      text: 'Connecting…',
      tone: 'busy',
    });
    expect(
      dot(
        snap({ transcription: { state: 'reconnecting', reconnects: 1, reason: 'Connection to ElevenLabs lost' } }),
        'transcription',
      ),
    ).toMatchObject({ text: 'Reconnecting… — Connection to ElevenLabs lost', tone: 'busy' });
    expect(
      dot(snap({ transcription: { state: 'failed', reconnects: 0, reason: 'x' } }), 'transcription'),
    ).toMatchObject({
      text: 'Stopped working — x',
      tone: 'error',
    });
    expect(text(snap({ transcription: { state: 'stopped', reconnects: 0 } }), 'transcription')).toBe('Stopped');
  });

  it('speaker names: On, Unavailable, Not available, starting (R6–R8, D4)', () => {
    expect(dot(snap({ speakerNames: { state: 'active', reason: '' } }), 'speakerNames')).toMatchObject({
      text: 'On',
      tone: 'ok',
    });
    expect(
      dot(snap({ speakerNames: { state: 'degraded', reason: "Couldn't turn on Meet captions" } }), 'speakerNames'),
    ).toMatchObject({ text: "Unavailable — Couldn't turn on Meet captions", tone: 'error' });
    expect(
      text(
        snap({ speakerNames: { state: 'unavailable', reason: 'Speaker names work on Google Meet only.' } }),
        'speakerNames',
      ),
    ).toBe('Not available — Speaker names work on Google Meet only.');
    expect(
      dot(snap({ speakerNames: { state: 'starting', reason: 'Turning on Meet captions…' } }), 'speakerNames'),
    ).toMatchObject({ text: 'Turning on Meet captions…', tone: 'busy' });
    for (const d of statusDots(snap({ speakerNames: { state: 'degraded', reason: 'x' } }), { running: true }).dots)
      expect(d.text).not.toMatch(/labelled Others/);
  });

  it('microphone: Live, sent even while muted, muted, off, unavailable with an action (R11, R12, K21, K33)', () => {
    expect(dot(snap({ mic: { state: 'active', muteFollowed: true } }), 'mic')).toMatchObject({
      text: 'Live',
      tone: 'ok',
    });
    expect(text(snap({ mic: { state: 'active', muteFollowed: false, reason: MUTE_UNKNOWN_REASON } }), 'mic')).toBe(
      'Live — sent even while muted',
    );
    expect(text(snap({ mic: { state: 'muted', muteFollowed: true, reason: MUTED_REASON } }), 'mic')).toBe(
      'Muted in Meet — not sent',
    );
    expect(text(snap({ mic: { state: 'muted', muteFollowed: true } }), 'mic')).toBe('Muted — not sent');
    expect(text(snap({ mic: { state: 'muted', muteFollowed: true, reason: MUTE_UNREADABLE_REASON } }), 'mic')).toBe(
      "Not sent — can't see Meet's mute button",
    );
    const unavailable = dot(snap({ mic: { state: 'unavailable', muteFollowed: false, reason: 'No mic' } }), 'mic');
    expect(unavailable).toMatchObject({ text: 'Not available — No mic', tone: 'error', action: 'allow-mic' });
    expect(dot(snap({ mic: { state: 'active', muteFollowed: true } }), 'mic').action).toBeUndefined();
  });

  describe('problems (FR-007)', () => {
    const keys = (s: StatusSnapshot, running = true) => statusDots(s, { running }).problems.map((d) => d.key);

    it('are the error-tone dots, in capture, transcription, speaker names, microphone order', () => {
      const s = snap({
        mic: { state: 'unavailable', muteFollowed: false, reason: 'No mic' },
        capture: { state: 'failed', reason: 'boom' },
        speakerNames: { state: 'degraded', reason: 'Captions were turned off' },
      });
      expect(keys(s)).toEqual(['capture', 'speakerNames', 'mic']);
    });

    it('include speaker names Not available during a meeting, but not before one', () => {
      const s = snap({ speakerNames: { state: 'unavailable', reason: 'Speaker names work on Google Meet only.' } });
      expect(keys(s, true)).toEqual(['speakerNames']);
      expect(keys(s, false)).toEqual([]);
    });

    it("include a Meet mute state that can't be read, with no action (K33, decision 34)", () => {
      const s = snap({ mic: { state: 'muted', muteFollowed: true, reason: MUTE_UNREADABLE_REASON } });
      expect(keys(s)).toEqual(['mic']);
      expect(statusDots(s, { running: true }).problems[0]!.action).toBeUndefined();
    });

    it('include a meeting that stopped because the call ended, after it stopped (K34, decision 36)', () => {
      const s = snap({ capture: { state: 'stopped', reason: CALL_ENDED_REASON } });
      expect(keys(s, false)).toEqual(['capture']);
      expect(text(s, 'capture', false)).toBe('Stopped — the call ended');
      expect(keys(snap({ capture: { state: 'stopped' } }), false)).toEqual([]);
    });

    it('leave out busy, muted and checking states', () => {
      const s = snap({
        transcription: { state: 'reconnecting', reconnects: 1, reason: 'Connection to ElevenLabs lost' },
        mic: { state: 'muted', muteFollowed: true, reason: MUTE_CHECKING_REASON },
        speakerNames: { state: 'starting', reason: 'Turning on Meet captions…' },
      });
      expect(keys(s)).toEqual([]);
      expect(keys(snap({ mic: { state: 'muted', muteFollowed: true, reason: MUTED_REASON } }))).toEqual([]);
    });
  });
});

// 023 T026 (FR-037, contracts/coach-ui.md "Status line"): one more dot, `Coach`, only for a running meeting with a coach
// record, and the strip's pause line repeated in the problems list.
describe('statusDots: Coach (023 FR-037)', () => {
  const coach = (over: Partial<CoachView> = {}) => coachViewFixture(over);
  const coachDot = (view: CoachView | null, running = true) =>
    statusDots(initialStatus(), { running, coach: view }).dots.find((d) => d.key === 'coach');

  it('has no dot without a record, without a running meeting, or once the record is closing or ended', () => {
    expect(coachDot(null)).toBeUndefined();
    expect(coachDot(coach(), false)).toBeUndefined();
    expect(coachDot(coach({ status: 'closing' }))).toBeUndefined();
    expect(coachDot(coach({ status: 'ended' }))).toBeUndefined();
    expect(statusDots(initialStatus(), { running: true }).dots.map((d) => d.key)).toEqual([
      'capture',
      'transcription',
      'speakerNames',
      'mic',
    ]);
  });

  it('comes last, labelled Coach', () => {
    const keys = statusDots(initialStatus(), { running: true, coach: coach() }).dots.map((d) => [d.key, d.label]);
    expect(keys[keys.length - 1]).toEqual(['coach', 'Coach']);
    expect(keys).toHaveLength(5);
  });

  it('each state of the contract: its text and tone', () => {
    expect(coachDot(coach({ provider: 'openai' }))).toMatchObject({ text: 'on, sending to OpenAI', tone: 'ok' });
    expect(coachDot(coach({ provider: 'anthropic' }))).toMatchObject({ text: 'on, sending to Anthropic', tone: 'ok' });
    expect(coachDot(coach({ status: 'paused', paused: { reason: 'unreachable', retry: false } }))).toMatchObject({
      text: 'paused',
      tone: 'error',
    });
    expect(coachDot(coach({ status: 'at-limit', waitingFromMs: 5000 }))).toMatchObject({
      text: 'waiting for the end of the call',
      tone: 'idle',
    });
    expect(coachDot(coach({ status: 'hold' }))).toMatchObject({ text: 'waiting for you', tone: 'error' });
    expect(
      coachDot(coach({ status: 'waiting-for-you', paused: { reason: 'unreachable', retry: true } })),
    ).toMatchObject({ text: 'waiting for you', tone: 'error' });
    expect(coachDot(coach({ status: 'off' }))).toMatchObject({ text: 'off', tone: 'idle' });
    expect(coachDot(coach({ status: 'declined' }))).toMatchObject({ text: 'off', tone: 'idle' });
  });

  it('only paused, waiting for you and hold are problems, in dot order after the others', () => {
    const problemKeys = (view: CoachView) =>
      statusDots(initialStatus(), { running: true, coach: view }).problems.map((d) => d.key);
    expect(problemKeys(coach())).toEqual([]);
    expect(problemKeys(coach({ status: 'off' }))).toEqual([]);
    expect(problemKeys(coach({ status: 'declined' }))).toEqual([]);
    expect(problemKeys(coach({ status: 'at-limit' }))).toEqual([]);
    expect(problemKeys(coach({ status: 'hold' }))).toEqual(['coach']);
    expect(problemKeys(coach({ status: 'paused', paused: { reason: 'unreachable', retry: false } }))).toEqual([
      'coach',
    ]);
  });

  const pauseProblem = (view: Partial<CoachView>) =>
    statusDots(initialStatus(), { running: true, coach: coach(view) }).problems[0]!;

  it('a pause repeats the strip line in the problems list, with Try again where the line has it', () => {
    expect(pauseProblem({ status: 'paused', paused: { reason: 'unreachable', retry: false } })).toMatchObject({
      line: "Coach paused: couldn't reach OpenAI. Trying again.",
    });
    expect(pauseProblem({ status: 'waiting-for-you', paused: { reason: 'unreachable', retry: true } })).toMatchObject({
      line: "Coach paused: couldn't reach OpenAI.",
      action: 'coach-retry',
    });
    expect(
      pauseProblem({ provider: 'anthropic', status: 'paused', paused: { reason: 'rate-limited', retry: false } }),
    ).toMatchObject({ line: 'Coach paused: Anthropic is limiting requests. Trying again.' });
    expect(pauseProblem({ status: 'waiting-for-you', paused: { reason: 'key', retry: true } })).toMatchObject({
      line: 'Coach paused: OpenAI refused the key. Check it in Settings.',
      action: 'coach-retry',
    });
    expect(pauseProblem({ status: 'waiting-for-you', paused: { reason: 'billing', retry: true } })).toMatchObject({
      line: 'Coach paused: check billing for your OpenAI account.',
      action: 'coach-retry',
    });
    expect(pauseProblem({ status: 'waiting-for-you', paused: { reason: 'model', retry: true } })).toMatchObject({
      line: "Coach paused: OpenAI can't use this model right now.",
      action: 'coach-retry',
    });
    expect(pauseProblem({ status: 'paused', paused: { reason: 'unreadable', retry: false } })).toMatchObject({
      line: "Coach paused: the last answers couldn't be read. Trying again.",
    });
    expect(pauseProblem({ status: 'waiting-for-you', paused: { reason: 'unreadable', retry: true } })).toMatchObject({
      line: "Coach paused: the answers couldn't be read.",
      action: 'coach-retry',
    });
  });

  it('a hold is a problem with no pause line and no button', () => {
    const p = pauseProblem({ status: 'hold' });
    expect(p.line).toBeUndefined();
    expect(p.action).toBeUndefined();
  });
});

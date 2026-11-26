// 022 T009 (FR-003 to FR-005, research R8): the consent check runs on the machine, with no model.
import { describe, expect, it } from 'vitest';
import { parseChecklist, type Checklist } from '@/core/coach/checklist';
import { checkConsent, readAnswer } from '@/core/coach/consent';
import { coachLines } from '@/core/coach/lines';
import { HOST, MEETING, RAW_CHECKLIST, seg } from './support';

function parsed(raw: unknown = structuredClone(RAW_CHECKLIST)): Checklist {
  const result = parseChecklist(raw);
  if (!result.ok) throw new Error(result.errors.join('; '));
  return result.checklist;
}

const ASK = 'Before we start, I transcribe my calls and AI reads the transcript to help me. Is that okay with you?';
const consentOf = (segments: ReturnType<typeof seg>[], hostSays?: 'agreed' | 'declined') =>
  checkConsent(parsed(), coachLines(MEETING, segments, 10_000_000), hostSays);

describe('readAnswer', () => {
  it.each([
    'Yes.',
    'Yeah, sure.',
    'Of course',
    'That’s fine.',
    'OK',
    'Okay, go ahead',
    'No problem.',
    'No worries at all',
    "I don't mind",
    'Absolutely',
    'Sure thing',
    'Yep',
  ])('%s is a yes', (text) => expect(readAnswer(text)).toBe('yes'));

  it.each([
    'No.',
    'No, thanks.',
    "I'd rather you didn't.",
    'I would prefer not.',
    "I'm not comfortable with that.",
    'Nope',
    'Please don’t.',
    "No, I don't want that.",
  ])('%s is a no', (text) => expect(readAnswer(text)).toBe('no'));

  it.each([
    'Sorry, what was that?',
    'Not at all.',
    'Hmm.',
    'What does the AI do with it?',
    'Yes... actually no.',
    'No, wait, yes.',
  ])('%s is unclear', (text) => expect(readAnswer(text)).toBe('unclear'));

  it('does not read a yes inside another word', () => {
    expect(readAnswer('Surely there is another way, yesterday you said so.')).toBe('unclear');
  });
});

describe('checkConsent', () => {
  it('waits until the host asks', () => {
    expect(consentOf([seg(1, 'host', 'Hello, thanks for joining.', 0), seg(2, 'lead', 'Yes, hello.', 3000)])).toEqual({
      status: 'waiting',
    });
  });

  it('is asked once the host says the consent sentence', () => {
    expect(consentOf([seg(1, 'host', ASK, 0)])).toEqual({ status: 'asked', hostLine: 'm1:mixed:1' });
  });

  it('needs every host pattern on the one line', () => {
    expect(consentOf([seg(1, 'host', 'I transcribe my calls. Is that okay?', 0)]).status).toBe('waiting');
  });

  it('is yes on a plain yes from a named other party', () => {
    expect(consentOf([seg(1, 'host', ASK, 0), seg(2, 'lead', 'Yes, that is fine.', 9000)])).toEqual({
      status: 'yes',
      hostLine: 'm1:mixed:1',
      answerLine: 'm1:mixed:2',
      by: 'line',
    });
  });

  it('is no on a plain no', () => {
    expect(consentOf([seg(1, 'host', ASK, 0), seg(2, 'lead', "I'd rather you didn't.", 9000)])).toMatchObject({
      status: 'no',
      answerLine: 'm1:mixed:2',
      by: 'line',
    });
  });

  it('is unclear when the next line from the other party is neither, and later lines do not change it', () => {
    const state = consentOf([
      seg(1, 'host', ASK, 0),
      seg(2, 'lead', 'What does the AI do with it?', 9000),
      seg(3, 'host', 'It helps me keep track.', 12_000),
      seg(4, 'lead', 'Yes, okay.', 15_000),
    ]);
    expect(state).toEqual({ status: 'unclear', hostLine: 'm1:mixed:1', answerLine: 'm1:mixed:2' });
  });

  it("never takes the host's own words as the answer", () => {
    expect(consentOf([seg(1, 'host', ASK, 0), seg(2, 'host', 'Yes, okay, great.', 9000)]).status).toBe('asked');
  });

  it('skips an unidentified line: the answer may have been on it, so it stays asked', () => {
    expect(consentOf([seg(1, 'host', ASK, 0), seg(2, 'others', 'Yes.', 9000)]).status).toBe('asked');
  });

  it('does not see the question on a line whose speaker is unidentified', () => {
    expect(consentOf([seg(1, 'others', ASK, 0), seg(2, 'lead', 'Yes.', 9000)]).status).toBe('waiting');
  });

  it('lets the latest question decide', () => {
    const state = consentOf([
      seg(1, 'host', ASK, 0),
      seg(2, 'lead', 'Sorry, you cut out.', 9000),
      seg(3, 'host', ASK, 12_000),
      seg(4, 'lead', 'Sure.', 21_000),
    ]);
    expect(state).toEqual({ status: 'yes', hostLine: 'm1:mixed:3', answerLine: 'm1:mixed:4', by: 'line' });
  });

  it('a yes followed by a new question and a no is a no', () => {
    const state = consentOf([
      seg(1, 'host', ASK, 0),
      seg(2, 'lead', 'Yes.', 9000),
      seg(3, 'host', ASK, 12_000),
      seg(4, 'lead', 'No.', 21_000),
    ]);
    expect(state.status).toBe('no');
  });

  it("is settled by the host's ruling when unclear or still asked", () => {
    const unclear = [seg(1, 'host', ASK, 0), seg(2, 'lead', 'Hmm.', 9000)];
    expect(consentOf(unclear, 'agreed')).toEqual({
      status: 'yes',
      hostLine: 'm1:mixed:1',
      answerLine: 'm1:mixed:2',
      by: 'host',
    });
    expect(consentOf(unclear, 'declined')).toMatchObject({ status: 'no', by: 'host' });
    expect(consentOf([seg(1, 'host', ASK, 0)], 'agreed')).toEqual({
      status: 'yes',
      hostLine: 'm1:mixed:1',
      answerLine: null,
      by: 'host',
    });
  });

  it("does not let the host's ruling overturn a plain answer, or stand in for the question", () => {
    expect(consentOf([seg(1, 'host', ASK, 0), seg(2, 'lead', 'No.', 9000)], 'agreed').status).toBe('no');
    expect(consentOf([seg(1, 'host', 'Hello.', 0)], 'agreed').status).toBe('waiting');
  });

  it('changes with the lines: a line corrected to the host stops being the answer', () => {
    const lines = [seg(1, 'host', ASK, 0), { ...seg(2, 'lead', 'Yes.', 9000), labelOverride: HOST }];
    expect(consentOf(lines).status).toBe('asked');
  });

  it('is yes from the start for a checklist with no consent entry', () => {
    const raw = structuredClone(RAW_CHECKLIST) as unknown as Record<string, unknown>;
    delete raw.consent;
    expect(checkConsent(parsed(raw), [], undefined)).toEqual({
      status: 'yes',
      hostLine: null,
      answerLine: null,
      by: 'none',
    });
  });
});

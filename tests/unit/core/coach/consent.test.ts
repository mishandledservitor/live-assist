// 022 T009 (FR-003 to FR-005, research R8): the consent check runs on the machine, with no model.
import { describe, expect, it } from 'vitest';
import { parseChecklist, type Checklist } from '@/core/coach/checklist';
import { checkConsent, readAnswer } from '@/core/coach/consent';
import { coachLines } from '@/core/coach/lines';
import { HOST, LEAD as LEADNAME, MEETING, RAW_CHECKLIST, matchesOf, seg } from './support';

function parsed(raw: unknown = structuredClone(RAW_CHECKLIST)): Checklist {
  const result = parseChecklist(raw);
  if (!result.ok) throw new Error(result.errors.join('; '));
  return result.checklist;
}

const ASK = 'Before we start, I transcribe my calls and AI reads the transcript to help me. Is that okay with you?';
const consentOf = (segments: ReturnType<typeof seg>[], hostSays?: 'agreed' | 'declined') => {
  const checklist = parsed();
  const lines = coachLines(MEETING, segments, 10_000_000);
  return checkConsent(checklist, lines, { asked: matchesOf(checklist, lines).asked, hostRuling: hostSays });
};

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
    expect(checkConsent(parsed(raw), [], { asked: [] })).toEqual({
      status: 'yes',
      hostLine: null,
      answerLine: null,
      by: 'none',
    });
  });
});

// 023 T006 (FR-012, FR-014, research R3): with the confirmation at Start the state is yes from the first moment, and
// only the question asked again followed by a plain no holds the requests. `asked` is what the matcher found.
describe('checkConsent with the confirmation at Start', () => {
  const NO = "I'd rather you didn't.";
  const stateOf = (
    segments: ReturnType<typeof seg>[],
    ruling?: Parameters<typeof checkConsent>[2]['hostRuling'],
    over: Partial<Parameters<typeof checkConsent>[2]> = {},
  ) => {
    const checklist = parsed();
    const lines = coachLines(MEETING, segments, 10_000_000);
    return checkConsent(checklist, lines, {
      asked: matchesOf(checklist, lines).asked,
      confirmedAtStart: true,
      hostRuling: ruling,
      ...over,
    });
  };
  const START = { status: 'yes', hostLine: null, answerLine: null, by: 'start' };

  it('is yes by start with no line at all, and with lines that never match', () => {
    expect(stateOf([])).toEqual(START);
    expect(stateOf([seg(1, 'host', 'Hello.', 0), seg(2, 'lead', 'No, thank you, hello.', 3000)])).toEqual(START);
  });

  it('is unchanged by a match followed by a yes, an unclear line, nothing, another line of the user or an unidentified line', () => {
    expect(stateOf([seg(1, 'host', ASK, 0), seg(2, 'lead', 'Yes, fine.', 9000)])).toEqual(START);
    expect(stateOf([seg(1, 'host', ASK, 0), seg(2, 'lead', 'What does the AI do with it?', 9000)])).toEqual(START);
    expect(stateOf([seg(1, 'host', ASK, 0)])).toEqual(START);
    expect(stateOf([seg(1, 'host', ASK, 0), seg(2, 'host', 'It helps me.', 5000)])).toEqual(START);
    expect(stateOf([seg(1, 'host', ASK, 0), seg(2, 'others', NO, 9000)])).toEqual(START);
  });

  it('holds, with both line ids and the time of the no, when a match is followed by a plain no from a named other party', () => {
    expect(stateOf([seg(1, 'host', ASK, 0), seg(2, 'lead', NO, 9000)])).toEqual({
      status: 'hold',
      hostLine: 'm1:mixed:1',
      answerLine: 'm1:mixed:2',
      sinceMs: 9000,
    });
  });

  it('holds when the no comes after other lines of the user and an unidentified line', () => {
    const state = stateOf([
      seg(1, 'host', ASK, 0),
      seg(2, 'host', 'Take your time.', 4000),
      seg(3, 'others', 'Hm.', 6000),
      seg(4, 'lead', 'No.', 9000),
    ]);
    expect(state).toMatchObject({ status: 'hold', hostLine: 'm1:mixed:1', answerLine: 'm1:mixed:4' });
  });

  it('does not hold on "No problem", "No worries" or a no that carries a yes', () => {
    for (const text of ['No problem.', 'No worries at all', 'No, wait, yes.'])
      expect(stateOf([seg(1, 'host', ASK, 0), seg(2, 'lead', text, 9000)])).toEqual(START);
  });

  it('a no with no question before it, even in the same breath as the call, changes nothing', () => {
    expect(stateOf([seg(1, 'lead', 'No.', 0), seg(2, 'host', 'Hello.', 3000)])).toEqual(START);
  });

  describe('the user answers the hold', () => {
    const call = [seg(1, 'host', ASK, 0), seg(2, 'lead', NO, 9000)];
    const pair = { hostLine: 'm1:mixed:1', answerLine: 'm1:mixed:2' };

    it('agreed for that pair goes back to yes, and the same pair is never held again', () => {
      expect(stateOf(call, { answer: 'agreed', ...pair })).toEqual(START);
      const later = [...call, seg(3, 'host', 'Thanks.', 12_000), seg(4, 'lead', 'Fine.', 15_000)];
      expect(stateOf(later, { answer: 'agreed', ...pair })).toEqual(START);
    });

    it('agreed for that pair does not cover a later question and a later no', () => {
      const later = [...call, seg(3, 'host', ASK, 20_000), seg(4, 'lead', 'No.', 25_000)];
      expect(stateOf(later, { answer: 'agreed', ...pair })).toMatchObject({
        status: 'hold',
        hostLine: 'm1:mixed:3',
        answerLine: 'm1:mixed:4',
        sinceMs: 25_000,
      });
    });

    it('declined is final: nothing after it brings the state back', () => {
      const declined = { status: 'declined', hostLine: 'm1:mixed:1', answerLine: 'm1:mixed:2', sinceMs: 9000 };
      expect(stateOf(call, { answer: 'declined', ...pair })).toEqual(declined);
      const later = [...call, seg(3, 'host', ASK, 20_000), seg(4, 'lead', 'Yes.', 25_000)];
      expect(stateOf(later, { answer: 'declined', ...pair })).toEqual(declined);
    });

    it('a ruling that names another pair decides nothing', () => {
      expect(stateOf(call, { answer: 'agreed', hostLine: 'm1:mixed:9', answerLine: 'm1:mixed:2' }).status).toBe('hold');
      expect(stateOf(call, { answer: 'declined', hostLine: 'm1:mixed:1', answerLine: 'm1:mixed:9' }).status).toBe(
        'hold',
      );
    });

    it('a bare ruling, as 022 gave it, is not a ruling on any pair here', () => {
      expect(stateOf(call, 'agreed').status).toBe('hold');
      expect(stateOf(call, 'declined').status).toBe('hold');
    });

    it('a relabelled answer line lifts the hold: it was never a named other party', () => {
      const relabelled = [seg(1, 'host', ASK, 0), { ...seg(2, 'lead', NO, 9000), labelOverride: HOST }];
      expect(stateOf(relabelled)).toEqual(START);
    });

    it('a question line that is no longer the user’s lifts the hold', () => {
      const relabelled = [{ ...seg(1, 'host', ASK, 0), labelOverride: LEADNAME }, seg(2, 'lead', NO, 9000)];
      // The matcher found the sentence before the relabel; the check still reads who says it now.
      expect(stateOf(relabelled, undefined, { asked: ['m1:mixed:1'] })).toEqual(START);
    });
  });

  it('a checklist with no consent entry stays yes with no start mark: there is no point to tick', () => {
    const raw = structuredClone(RAW_CHECKLIST) as unknown as Record<string, unknown>;
    delete raw.consent;
    expect(checkConsent(parsed(raw), [], { asked: [], confirmedAtStart: true })).toEqual({
      status: 'yes',
      hostLine: null,
      answerLine: null,
      by: 'none',
    });
  });

  it('only reads the matches it is given: a line that holds the sentence but is not in `asked` is never a question', () => {
    const checklist = parsed();
    const lines = coachLines(MEETING, [seg(1, 'host', ASK, 0), seg(2, 'lead', NO, 9000)], 10_000_000);
    expect(checkConsent(checklist, lines, { asked: [], confirmedAtStart: true })).toEqual(START);
    expect(checkConsent(checklist, lines, { asked: [], confirmedAtStart: false }).status).toBe('waiting');
  });
});

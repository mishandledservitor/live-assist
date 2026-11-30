// 022 T017 (contracts/coach-request.md "Answer", FR-013): the model's JSON answer, read tolerantly and strictly typed.
import { describe, expect, it } from 'vitest';
import { parseCoachAnswer } from '@/core/coach/answer';

const FULL = {
  done: [{ item: 'plan-yes', line: 'L4' }],
  slips: [{ entry: 'member-name', line: 'L22' }],
  risks: [{ text: 'Flies only on one beach', line: 'L9' }],
  suggestion: { text: 'Ask how far they will travel to fly.', line: 'L9', fromNotes: false },
};

describe('parseCoachAnswer', () => {
  it('reads a plain object', () => {
    expect(parseCoachAnswer(JSON.stringify(FULL))).toEqual({
      done: [{ item: 'plan-yes', ref: 'L4' }],
      slips: [{ entry: 'member-name', ref: 'L22' }],
      risks: [{ text: 'Flies only on one beach', ref: 'L9' }],
      suggestion: { text: 'Ask how far they will travel to fly.', ref: 'L9', fromNotes: false },
      dropped: 0,
    });
  });

  it('reads an object inside a code fence or prose, braces in strings included', () => {
    const body = JSON.stringify({
      done: [{ item: 'price', line: 'L7.w3' }],
      risks: [{ text: 'Said "{maybe}"', line: 'L8' }],
    });
    for (const text of ['```json\n' + body + '\n```', `Here is the answer: ${body} Hope that helps.`]) {
      const answer = parseCoachAnswer(text);
      expect(answer?.done).toEqual([{ item: 'price', ref: 'L7.w3' }]);
      expect(answer?.risks).toEqual([{ text: 'Said "{maybe}"', ref: 'L8' }]);
    }
  });

  it('treats every part as optional', () => {
    expect(parseCoachAnswer('{}')).toEqual({ done: [], slips: [], risks: [], suggestion: null, dropped: 0 });
  });

  it.each(['', 'I cannot help with that.', '{"done": [', '[1,2]', '"text"'])('gives null for %j', (text) => {
    expect(parseCoachAnswer(text)).toBeNull();
  });

  it('drops and counts entries of the wrong shape', () => {
    const answer = parseCoachAnswer(
      JSON.stringify({
        done: [
          { item: 'plan-yes', line: 'L4' },
          { item: 7, line: 'L4' },
          { item: 'price' },
          'price',
          { item: 'price', line: '00:13' },
          { item: 'price', line: 'L' },
        ],
        slips: 'none',
        risks: [
          { text: '', line: 'L1' },
          { text: 'Fine', line: 'L1' },
        ],
      }),
    );
    expect(answer?.done).toEqual([{ item: 'plan-yes', ref: 'L4' }]);
    expect(answer?.risks).toEqual([{ text: 'Fine', ref: 'L1' }]);
    expect(answer?.slips).toEqual([]);
    expect(answer?.dropped).toBe(7);
  });

  it('drops a suggestion of 20 words or more', () => {
    const text = Array.from({ length: 20 }, () => 'word').join(' ');
    expect(parseCoachAnswer(JSON.stringify({ suggestion: { text, line: 'L1', fromNotes: false } }))).toMatchObject({
      suggestion: null,
      dropped: 1,
    });
  });

  it('keeps a suggestion from the notes with no line, and drops one with neither', () => {
    expect(
      parseCoachAnswer(
        JSON.stringify({ suggestion: { text: 'Ask about the delta kite.', line: null, fromNotes: true } }),
      )?.suggestion,
    ).toEqual({ text: 'Ask about the delta kite.', ref: null, fromNotes: true });
    expect(
      parseCoachAnswer(JSON.stringify({ suggestion: { text: 'Ask something.', line: null, fromNotes: false } })),
    ).toMatchObject({
      suggestion: null,
      dropped: 1,
    });
  });
});

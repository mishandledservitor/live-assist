// 022 T011 (research R6): figures spoken as words become digits before a never-say pattern is tested.
import { describe, expect, it } from 'vitest';
import { normaliseForMatching, numberWordsToDigits } from '@/core/coach/numbers';

describe('numberWordsToDigits', () => {
  it.each([
    ['zero', '0'],
    ['seven days', '7 days'],
    ['fourteen days', '14 days'],
    ['nineteen', '19'],
    ['thirty days', '30 days'],
    ['twenty one days', '21 days'],
    ['twenty-one days', '21 days'],
    ['ninety nine', '99'],
    ['two weeks or two months', '2 weeks or 2 months'],
    ['fifteen, not fourteen', '15, not 14'],
  ])('%s → %s', (spoken, digits) => {
    expect(numberWordsToDigits(spoken)).toBe(digits);
  });

  it('leaves words that only contain a number word', () => {
    expect(numberWordsToDigits('someone often tends to listen')).toBe('someone often tends to listen');
  });

  it('does not join a tens word to a following teen or tens word', () => {
    expect(numberWordsToDigits('twenty fourteen')).toBe('20 14');
    expect(numberWordsToDigits('twenty thirty')).toBe('20 30');
  });

  it('leaves digits as they are', () => {
    expect(numberWordsToDigits('14 days and 2 weeks')).toBe('14 days and 2 weeks');
  });
});

describe('normaliseForMatching', () => {
  it('lower-cases, straightens apostrophes, collapses white space and converts number words', () => {
    expect(normaliseForMatching('  It’s  Fourteen\n days ')).toBe("it's 14 days");
  });
});

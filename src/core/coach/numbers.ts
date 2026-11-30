// Figures spoken as words (022 research R6, FR-007). Pure. A transcript writes "fourteen days" as often as "14 days",
// so a never-say pattern is tested against the line as spoken and against the line with its number words as digits.

const SMALL = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
]; // prettier-ignore
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

const VALUE = new Map<string, number>([
  ...SMALL.map((word, i): [string, number] => [word, i]),
  ...TENS.map((word, i): [string, number] => [word, (i + 2) * 10]),
]);

const COMPOUND = new RegExp(`\\b(${TENS.join('|')})[ -](${SMALL.slice(1, 10).join('|')})\\b`, 'gi');
const SINGLE = new RegExp(`\\b(${[...SMALL, ...TENS].join('|')})\\b`, 'gi');

/** Number words from zero to ninety-nine become digits ("twenty-one days" → "21 days"); everything else is kept. */
export function numberWordsToDigits(text: string): string {
  return text
    .replace(COMPOUND, (_all, tens: string, unit: string) =>
      String(VALUE.get(tens.toLowerCase())! + VALUE.get(unit.toLowerCase())!),
    )
    .replace(SINGLE, (word: string) => String(VALUE.get(word.toLowerCase())!));
}

/** Lower case, straight apostrophes, single spaces: the line as a pattern sees it, as spoken. */
export function plainForMatching(text: string): string {
  return text.replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
}

/** The same, with number words as digits. */
export function normaliseForMatching(text: string): string {
  return numberWordsToDigits(plainForMatching(text));
}

/** Both forms a pattern is tested against: "no one has ever" survives in the first, "14 days" appears in the second. */
export function matchTexts(text: string): [string, string] {
  const plain = plainForMatching(text);
  return [plain, numberWordsToDigits(plain)];
}

// 023 T028 (FR-053): the strings of `specs/023-coach/contracts/coach-ui.md`, read from the contract itself, so a test can
// hold the sources and the copy review to it. Only the tables whose second column is `String` or `Text` carry strings;
// everything else in the file is prose or a description of when a string shows.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const CONTRACT = 'specs/023-coach/contracts/coach-ui.md';

export const contractText = (root: string) => readFileSync(join(root, CONTRACT), 'utf8');

const cells = (line: string) =>
  line
    .replaceAll('\\|', '\u0000')
    .split('|')
    .slice(1, -1)
    .map((c) => c.replaceAll('\u0000', '|').trim());

const backticked = (text: string) => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]!);

/** Every backticked string of a String or Text column, with the id of its row where there is one. */
export function contractStrings(root: string): { id: string; text: string }[] {
  const out: { id: string; text: string }[] = [];
  let carries = false;
  for (const line of contractText(root).split('\n')) {
    if (!line.startsWith('|')) {
      carries = false;
      continue;
    }
    const row = cells(line);
    if (row[1] === 'String' || row[1] === 'Text') {
      carries = true;
      continue;
    }
    if (!carries || /^-+$/.test(row[0] ?? '')) continue;
    for (const text of backticked(row[1] ?? '')) out.push({ id: row[0] ?? '', text });
  }
  return out;
}

/** The never-shown strings (A16): the backticked words under that heading. */
export function contractNeverShown(root: string): string[] {
  const section = contractText(root).split('## Never shown')[1] ?? '';
  return backticked(section);
}

/** What is fixed in a contract string: the pieces between its `{placeholders}`, trimmed, those with a letter in them. */
export function fixedPieces(text: string): string[] {
  return text
    .split(/\{[^}]*\}/)
    .map((p) => p.trim())
    .filter((p) => /[A-Za-z]/.test(p));
}

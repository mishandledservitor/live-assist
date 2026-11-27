// 006 T003 (FR-017, FR-019, SC-004): every enabled copy-review Delete fragment is gone from the user-facing strings in
// src/ and wxt.config.ts, and every Rewrite replacement is there. DOM-only entries are checked by component tests.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkEntry,
  collectHtmlStrings,
  collectProjectStrings,
  collectStrings,
  loadCopyFixture,
} from '../../support/copy-scan';
import { contractNeverShown, contractStrings, fixedPieces } from '../../support/coach-contract';

const ROOT = join(import.meta.dirname, '../../..');

describe('copy scanner self-test', () => {
  const sample = `
    // a comment saying fallback label
    /* block comment: Clear override */
    const fallbackLabel = 'plain literal';
    const t = \`head \${x} middle \${y} tail\`;
    const n = \`no substitution\`;
    export const C = () => <p title="attr literal">
      JSX text across
      two lines &ldquo;quoted&rdquo;
    </p>;
  `;
  const strings = collectStrings(sample, 'sample.tsx');

  it('collects literals, template pieces, attributes and JSX text', () => {
    expect(strings).toEqual(
      expect.arrayContaining([
        'plain literal',
        'head ',
        ' middle ',
        ' tail',
        'no substitution',
        'attr literal',
        'JSX text across two lines “quoted”',
      ]),
    );
  });

  it('ignores comments and identifiers', () => {
    expect(strings.some((s) => s.includes('fallback label') || s.includes('Clear override'))).toBe(false);
    expect(strings.some((s) => s.includes('fallbackLabel'))).toBe(false);
  });

  it('reads HTML text and ignores HTML comments', () => {
    expect(collectHtmlStrings('<title>live-assist</title><!-- Clear override --><p>Hi\n  there</p>')).toEqual([
      'live-assist',
      'Hi there',
    ]);
  });

  it('reports a found absent fragment and a missing present fragment', () => {
    const byFile = new Map([['a.ts', ['Clear override now']]]);
    const problems = checkEntry(
      { id: 'X', enabled: true, absent: ['Clear override'], present: ['Reset this line'] },
      byFile,
    );
    expect(problems).toEqual(['X: "Clear override" still in a.ts', 'X: "Reset this line" not found']);
  });
});

describe('copy review (copy-review.md)', () => {
  const fixture = loadCopyFixture(ROOT);
  const byFile = collectProjectStrings(ROOT);

  it('has one entry per Delete and Rewrite ID', () => {
    // 006 D1-D12, R1-R29; 003 A1-A7; 008 A8-A9 (K41, R30-R31); 013 W1 (C2 withdrawn, decision 79); 003 A10 (K45,
    // decision 80); 014 A11 (K46, decisions 91, 92); 016 A12 (K47, decisions 93-99); 017 A13 (K48, decisions 102,
    // 103); 018 D13-D16, R32-R35, A14 (K49, decisions 105, 106); 018 D17-D20, R36-R39 (decisions 108, 109); 020 A15
    // (K50, decisions 111, 112); 023 A16 (K51, FR-053); 023 W2 (decision 133)
    expect(fixture.entries).toHaveLength(75);
  });

  for (const entry of fixture.entries.filter((e) => e.enabled && !e.dom)) {
    it(`${entry.id} is applied`, () => {
      expect(checkEntry(entry, byFile)).toEqual([]);
    });
  }
});

// 023 T028 (FR-053): every string Coach adds is in the copy review as K51, the never-shown ones as A16, and the sources
// say what the contract says. The scan fails until the review records them, and when a source drifts from the contract.
describe('Coach copy review (K51, A16; contracts/coach-ui.md)', () => {
  const fixture = loadCopyFixture(ROOT);
  const byFile = collectProjectStrings(ROOT);
  const review = readFileSync(join(ROOT, 'specs/006-panel-redesign/copy-review.md'), 'utf8');
  const k51 = review.split('\n').find((line) => line.startsWith('| K51 |')) ?? '';
  const a16 = fixture.entries.find((e) => e.id === 'A16');
  // Strings the sources build from a number or from parts, so no single literal holds them: checked on the rendered panel
  // by the K51 cases of `keep-strings.test.tsx`.
  const composed = new Set(['{n} of 360 checks', '{name} · {n} points · imported {date}']);
  const strings = contractStrings(ROOT).filter((s) => !composed.has(s.text));

  it('reads the contract: its tables hold the strings S1 to A5', () => {
    const ids = new Set(contractStrings(ROOT).map((s) => s.id));
    for (const id of ['S1', 'S2', 'S6', 'S10', 'S11', 'M1', 'M2', 'T3', 'T6', 'T13', 'P1', 'P6b', 'P9', 'A3', 'A5'])
      expect(ids.has(id), id).toBe(true);
    expect(ids.has('S3')).toBe(false);
    // Decision 133: Coach has no consent step of its own.
    for (const id of ['C1', 'C2', 'C3']) expect(ids.has(id), id).toBe(false);
  });

  it('records K51 in the copy review, with every string of the contract', () => {
    expect(k51, 'no K51 row').not.toBe('');
    const missing = contractStrings(ROOT)
      .map((s) => s.text)
      .filter((text) => !k51.includes(text));
    expect(missing).toEqual([]);
  });

  it('records the strings the contract does not list: the record file, the validator and the import worker', () => {
    expect(a16, 'no A16 entry').toBeDefined();
    const missing = (a16?.present ?? []).map((f) => f.trim()).filter((f) => !k51.includes(f));
    expect(missing).toEqual([]);
  });

  it('records A16 in the fixture: the never-shown strings absent, the contract’s strings present', () => {
    expect(a16, 'no A16 entry').toBeDefined();
    expect(a16!.enabled).toBe(true);
    expect([...a16!.absent].sort()).toEqual([...contractNeverShown(ROOT)].sort());
    const present = new Set(a16!.present.map((f) => f.trim()));
    const unlisted = strings
      .flatMap((s) => fixedPieces(s.text))
      .filter((piece) => ![...present].some((p) => p.includes(piece)));
    expect(unlisted).toEqual([]);
  });

  it('finds every fixed piece of every contract string in a source literal', () => {
    const missing = strings.flatMap((s) =>
      fixedPieces(s.text)
        .filter((piece) => ![...byFile.values()].some((found) => found.some((literal) => literal.includes(piece))))
        .map((piece) => `${s.id}: "${piece}"`),
    );
    expect(missing).toEqual([]);
  });

  it('records the pause lines, the status words and the reasons exactly (P1 to P9, A3)', () => {
    for (const id of ['P1', 'P1b', 'P2', 'P3', 'P4', 'P5', 'P6', 'P6b', 'P7', 'P8', 'P9'])
      expect(
        contractStrings(ROOT).some((s) => s.id === id),
        id,
      ).toBe(true);
  });
});

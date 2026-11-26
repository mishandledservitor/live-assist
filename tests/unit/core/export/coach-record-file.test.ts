// 023 T012 (FR-044, contracts/coach-record-file.md): the coach's record as one text file of its own. Pure. Every name and
// sentence is invented.
import { describe, expect, it } from 'vitest';
import { parseChecklist } from '@/core/coach/checklist';
import { coachLines } from '@/core/coach/lines';
import { newRecord, type CoachRecord, type UncheckedWhy } from '@/core/coach/record';
import { closeRecord } from '@/core/coach/session';
import { coachRecordFile } from '@/core/export/coach-record-file';
import { meetingBaseName } from '@/core/export/download-names';
import { MEETING, seg } from '../coach/support';

const raw = {
  version: 2,
  name: 'Kite club sales call',
  items: [
    {
      id: 'notice',
      label: 'Transcript notice',
      who: 'host',
      description: 'The notice.',
      group: 'Opening',
      mustHit: true,
    },
    { id: 'plan', label: 'Yes to the plan', who: 'other', description: 'The plan.', group: 'Opening' },
    {
      id: 'price',
      label: 'Price said',
      who: 'host',
      description: 'The price.',
      group: 'Price',
      mustHit: true,
      dueBy: 10,
    },
    {
      id: 'next',
      label: 'Dated next step',
      who: 'other',
      description: 'The step.',
      group: 'Next step',
      mustHit: true,
      dueBy: 'end',
    },
  ],
  consent: { item: 'notice', host: ['transcrib'] },
  neverSay: [
    { id: 'refund-window', label: 'Refund window', pattern: 'x{9}', correct: '30 days from the first payment' },
    { id: 'trial', label: 'The word "trial"', pattern: 'y{9}' },
  ],
};
const checklist = (() => {
  const r = parseChecklist(raw);
  if (!r.ok) throw new Error(r.errors.join('; '));
  return r.checklist;
})();

const STARTED = new Date(2026, 10, 26, 14, 5, 12).getTime();
const meeting = { startedAt: STARTED };
const at = (m: number, s: number) => (m * 60 + s) * 1000;
// Lines a person would recognise in a transcript; none of this text may reach the file.
const LINES = [
  seg(1, 'host', 'SECRETLINE alpha about the kite.', at(0, 30), at(0, 33)),
  seg(2, 'lead', 'SECRETLINE bravo yes to the plan.', at(1, 12), at(1, 15)),
  seg(3, 'host', 'SECRETLINE charlie a refund in nine days.', at(6, 2), at(6, 6)),
  seg(4, 'lead', 'SECRETLINE delta worried about the price.', at(7, 31), at(7, 35)),
  seg(5, 'lead', 'SECRETLINE echo wants to ask a partner.', at(9, 48), at(9, 52)),
  seg(6, 'host', 'SECRETLINE foxtrot the price is twelve.', at(11, 40), at(11, 44)),
];
const lines = coachLines(MEETING, LINES, 1e9);
const END = at(11, 44);

const tick = (item: string, lineId: string | null, by: 'model' | 'start' = 'model') => ({
  item,
  lineId,
  answerLineId: null,
  role: 'host' as const,
  text: 'x',
  atMs: 700_000,
  by,
});

function base(over: Partial<CoachRecord> = {}): CoachRecord {
  const rec = newRecord({
    meetingId: 'm1',
    checklist,
    provider: 'openai',
    model: 'gpt-6.1-sol',
    confirmedAt: new Date(2026, 10, 26, 14, 5, 40).getTime(),
  });
  return {
    ...rec,
    ticks: {
      ...rec.ticks,
      ticks: {
        notice: tick('notice', null, 'start'),
        plan: tick('plan', 'm1:mixed:2'),
        price: tick('price', 'm1:mixed:6'),
      },
      doubts: [
        {
          key: 'a',
          text: 'Worried about the monthly price',
          lineId: 'm1:mixed:4',
          lineText: 'x',
          atMs: 460_000,
          dealtWith: true,
        },
        {
          key: 'b',
          text: 'Wants to ask a partner first',
          lineId: 'm1:mixed:5',
          lineText: 'x',
          atMs: 600_000,
          dealtWith: false,
        },
      ],
    },
    patternSlips: [{ entry: 'refund-window', lineId: 'm1:mixed:3', atMs: 370_000 }],
    overdue: { price: 10 },
    counts: { ...rec.counts, readable: 38 },
    checkedUntilMs: END,
    ...over,
  };
}
function closed(
  over: Partial<CoachRecord> = {},
  why: UncheckedWhy | null = null,
  signals?: { hostShare: number | null; questionsBunched: boolean },
): CoachRecord {
  const rec = closeRecord(base(over), { endMs: END, why, lines });
  return signals ? { ...rec, final: { ...rec.final!, signals } } : rec;
}

const EXAMPLE = `Coach record
Meeting — 26-11-2026 at 14h05
Checklist: Kite club sales call
The host confirmed before Start, at 14:05, that they asked and the other party agreed.
Checked by OpenAI (gpt-6.1-sol), 38 requests, to the end of the call.

Opening
  [done before Start] Transcript notice
  [done 01:12] Yes to the plan

Price
  [done 11:40] Price said (overdue from minute 10)

Next step
  [not done] Dated next step

Never-say slips
  [06:02] Refund window. Correct: 30 days from the first payment.

Doubts (the coach's wording, not a quote)
  [07:31] Worried about the monthly price (dealt with)
  [09:48] Wants to ask a partner first

After the call
  On the lines with a known speaker, you spoke about 68% of the words.
`;

describe('coachRecordFile', () => {
  it("is the contract's example, to the byte", () => {
    expect(coachRecordFile(meeting, closed({}, null, { hostShare: 68, questionsBunched: false }))).toBe(EXAMPLE);
    expect(EXAMPLE.split('\n')[1]).toBe(meetingBaseName(STARTED));
  });

  it('leaves out an empty section but always lists every point of the checklist', () => {
    const rec = closed({ patternSlips: [], ticks: { ...base().ticks, doubts: [] } }, null, {
      hostShare: null,
      questionsBunched: false,
    });
    const text = coachRecordFile(meeting, rec);
    expect(text).not.toContain('Never-say slips');
    expect(text).not.toContain('Doubts');
    expect(text).not.toContain('After the call');
    for (const label of ['Transcript notice', 'Yes to the plan', 'Price said', 'Dated next step'])
      expect(text).toContain(label);
    expect(text.endsWith('[not done] Dated next step\n')).toBe(true);
  });

  it('puts points without a group first, under no heading', () => {
    const ungrouped = {
      ...raw,
      items: [{ id: 'colour', label: 'Colour', who: 'other', description: 'Their colour.' }, ...raw.items],
    };
    const parsed = parseChecklist(ungrouped);
    if (!parsed.ok) throw new Error('bad');
    const rec = closeRecord({ ...base(), checklist: parsed.checklist }, { endMs: END, why: null, lines });
    const text = coachRecordFile(meeting, rec);
    expect(text).toContain('\n\n  [not done] Colour\n\nOpening\n');
  });

  it('the fourth line reports the confirmation as the host’s, and never states that the other party agreed as a fact', () => {
    const text = coachRecordFile(meeting, closed());
    expect(text.split('\n')[3]).toBe(
      'The host confirmed before Start, at 14:05, that they asked and the other party agreed.',
    );
    expect(text).not.toMatch(/the other party agreed\.\n\n/);
  });

  it('the talk share names lines with a known speaker, and shows the questions observation when bunched', () => {
    const text = coachRecordFile(meeting, closed({}, null, { hostShare: 71, questionsBunched: true }));
    expect(text).toContain('  On the lines with a known speaker, you spoke about 71% of the words.');
    expect(text).toContain('  Most of your questions came in the first third of the call.');
    const only = coachRecordFile(meeting, closed({}, null, { hostShare: null, questionsBunched: true }));
    expect(only).not.toContain('known speaker');
    expect(only).toContain('first third of the call');
  });

  it.each([
    ['off', 'Coach was off'],
    ['no-key', 'there was no OpenAI key'],
    ['held', 'Coach was waiting for your answer'],
    ['declined', 'they declined'],
    ['failed', 'OpenAI did not answer in time'],
    ['interrupted', 'the last check was interrupted'],
  ] as const)(
    'a record not checked to its end because of %s says from what time and why, and shows [not checked]',
    (why, reason) => {
      const rec = closed(
        { checkedUntilMs: at(59, 10), consent: { state: 'hold', sinceMs: at(59, 10), hostLine: 'a', answerLine: 'b' } },
        why,
      );
      const text = coachRecordFile(meeting, rec);
      expect(text.split('\n')[4]).toBe(
        `Checked by OpenAI (gpt-6.1-sol), 38 requests, nothing after 59:10 was checked: ${reason}.`,
      );
      expect(text).toContain('[not checked] Dated next step');
      expect(text).not.toContain('[not done]');
      expect(text).not.toContain('to the end of the call');
    },
  );

  it('a record checked to its end shows [not done] and never [not checked]', () => {
    const text = coachRecordFile(meeting, closed());
    expect(text).toContain('[not done]');
    expect(text).not.toContain('[not checked]');
  });

  it('uses the other provider’s name', () => {
    const text = coachRecordFile(meeting, closed({ provider: 'anthropic', model: 'claude-haiku-5-5' }));
    expect(text).toContain('Checked by Anthropic (claude-haiku-5-5), 38 requests, to the end of the call.');
  });

  it('counts every request made: answered, unreadable and failed', () => {
    const rec = closed({ counts: { ...base().counts, readable: 30, unreadable: 3, failures: 2 } });
    expect(coachRecordFile(meeting, rec)).toContain('35 requests');
  });

  it('lists an entry switched off during the call with the time, under the never-say slips', () => {
    const rec = closed({ patternsOff: [{ id: 'trial', sinceMs: at(12, 30) }] });
    const text = coachRecordFile(meeting, rec);
    expect(text).toContain('  Not checked after 12:30: The word "trial".');
    const onlyOff = closed({ patternSlips: [], patternsOff: [{ id: 'refund-window', sinceMs: at(12, 30) }] });
    expect(coachRecordFile(meeting, onlyOff)).toContain('Never-say slips\n  Not checked after 12:30: Refund window.\n');
  });

  it('lists a slip the model judged, and a slip with no right figure', () => {
    const rec = closed({
      patternSlips: [],
      ticks: { ...base().ticks, judgedSlips: [{ entry: 'trial', lineId: 'm1:mixed:3', text: 'x' }] },
    });
    expect(coachRecordFile(meeting, rec)).toContain('Never-say slips\n  [06:02] The word "trial".\n');
  });

  it('shows an entry switched off, a doubt dealt with later, and a doubt flag changed after the call', () => {
    const rec = closed();
    const flagged = {
      ...rec,
      ticks: { ...rec.ticks, doubts: rec.ticks.doubts.map((d) => ({ ...d, dealtWith: !d.dealtWith })) },
    };
    const text = coachRecordFile(meeting, flagged);
    expect(text).toContain('  [07:31] Worried about the monthly price\n');
    expect(text).toContain('  [09:48] Wants to ask a partner first (dealt with)\n');
  });

  it('shows hours in a long call, as the transcript does', () => {
    const rec = closed({ checkedUntilMs: at(61, 5) }, 'failed');
    expect(coachRecordFile(meeting, rec)).toContain('nothing after 1:01:05 was checked');
  });

  it('holds no line of the transcript, no key and no notes', () => {
    const text = coachRecordFile(meeting, closed({}, null, { hostShare: 68, questionsBunched: true }));
    expect(text).not.toContain('SECRETLINE');
    expect(text).not.toMatch(/sk-|api[_ -]?key|Notes/i);
  });

  it('writes no line a model wrote outside the doubts', () => {
    const text = coachRecordFile(
      meeting,
      closed({ suggestion: { text: 'SUGGESTED', lineId: null, lineText: null, fromNotes: true, shownAtMs: 1 } }),
    );
    expect(text).not.toContain('SUGGESTED');
  });
});

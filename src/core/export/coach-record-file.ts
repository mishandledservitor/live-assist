// The coach's record of a meeting as a text file of its own (023 FR-044, contracts/coach-record-file.md). Pure. It is never
// placed in the zip, the merged file or any transcript file, and it holds no line of the transcript, no key and no notes:
// the doubts are the model's own words and the heading says so, and nothing else in it is written by a model.
import type { CoachRecord, UncheckedWhy } from '../coach/record';
import { formatOffset, type Meeting } from '../transcript/model';
import { meetingBaseName } from './download-names';

const pad2 = (n: number) => String(n).padStart(2, '0');

const PROVIDERS: Record<string, string> = { openai: 'OpenAI', anthropic: 'Anthropic' };

/** Why the call was not checked to its end, as the file words it (contracts/coach-ui.md A3). */
const WHY: Record<UncheckedWhy, (provider: string) => string> = {
  off: () => 'Coach was off',
  'no-key': (provider) => `there was no ${provider} key`,
  held: () => 'Coach was waiting for your answer',
  declined: () => 'they declined',
  failed: (provider) => `${provider} did not answer in time`,
  interrupted: () => 'the last check was interrupted',
};

export function coachRecordFile(meeting: Pick<Meeting, 'startedAt'>, record: CoachRecord): string {
  const provider = PROVIDERS[record.provider] ?? record.provider;
  const confirmed = new Date(record.confirmedAt);
  const requests = record.counts.readable + record.counts.unreadable + record.counts.failures;
  const checked = record.unchecked
    ? `nothing after ${formatOffset(record.unchecked.fromMs)} was checked: ${WHY[record.unchecked.why](provider)}.`
    : 'to the end of the call.';
  const sections: string[][] = [
    [
      'Coach record',
      meetingBaseName(meeting.startedAt),
      `Checklist: ${record.checklist.name}`,
      `The host confirmed before Start, at ${pad2(confirmed.getHours())}:${pad2(confirmed.getMinutes())}, that they asked and the other party agreed.`,
      `Checked by ${provider} (${record.model}), ${requests} requests, ${checked}`,
    ],
  ];

  // Every point of the checklist, points without a group first, the groups in the order they first appear.
  const final = record.final;
  const stateOf = (id: string) => final?.items.find((i) => i.id === id);
  const groups: { name: string | null; rows: string[] }[] = [];
  for (const item of record.checklist.items) {
    const done = record.ticks.ticks[item.id];
    const finished = stateOf(item.id);
    const state = done
      ? done.lineId === null
        ? 'done before Start'
        : `done ${formatOffset(finished?.atMs ?? done.atMs)}`
      : finished?.state === 'not-done'
        ? 'not done'
        : 'not checked';
    const overdue = record.overdue[item.id] ?? finished?.overdueMinute ?? null;
    const row = `  [${state}] ${item.label}${overdue === null ? '' : ` (overdue from minute ${overdue})`}`;
    let group = groups.find((g) => g.name === item.group);
    if (!group) groups.push((group = { name: item.group, rows: [] }));
    group.rows.push(row);
  }
  groups.sort((a, b) => Number(b.name === null) - Number(a.name === null));
  for (const group of groups) sections.push(group.name === null ? group.rows : [group.name, ...group.rows]);

  const entry = (id: string) => record.checklist.neverSay.find((e) => e.id === id);
  const slips = [...(final?.slips ?? record.patternSlips.map((s) => ({ ...s, by: 'pattern' as const })))]
    .flatMap((s) => {
      const e = entry(s.entry);
      return e
        ? [{ at: s.atMs, text: `[${formatOffset(s.atMs)}] ${e.label}.${e.correct ? ` Correct: ${e.correct}.` : ''}` }]
        : [];
    })
    .sort((a, b) => a.at - b.at)
    .map((s) => `  ${s.text}`);
  const off = record.patternsOff.flatMap((p) => {
    const e = entry(p.id);
    return e ? [`  Not checked after ${formatOffset(p.sinceMs)}: ${e.label}.`] : [];
  });
  if (slips.length + off.length > 0) sections.push(['Never-say slips', ...slips, ...off]);

  const doubts = record.ticks.doubts
    .map((d) => ({ at: final?.doubts.find((f) => f.key === d.key)?.atMs ?? d.atMs, d }))
    .sort((a, b) => a.at - b.at)
    .map(({ at, d }) => `  [${formatOffset(at)}] ${d.text}${d.dealtWith ? ' (dealt with)' : ''}`);
  if (doubts.length > 0) sections.push(["Doubts (the coach's wording, not a quote)", ...doubts]);

  const after: string[] = [];
  if (final?.signals.hostShare != null)
    after.push(`  On the lines with a known speaker, you spoke about ${final.signals.hostShare}% of the words.`);
  if (final?.signals.questionsBunched) after.push('  Most of your questions came in the first third of the call.');
  if (after.length > 0) sections.push(['After the call', ...after]);

  return `${sections.map((s) => s.join('\n')).join('\n\n')}\n`;
}

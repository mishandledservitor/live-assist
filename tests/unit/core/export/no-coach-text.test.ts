// 023 T027 (FR-044, SC-008, constitution II): a meeting that has a coach record downloads no coach text in any
// transcript download form: the live transcript, Meet's captions, the zip of both and the merged transcript. None of
// these builders is given a record, so this pins that none of them reads one, and that the record file is the only place
// the coach's words go. Every sentence is invented. Passes when written (nothing in the downloads changed); the guard is
// against a later change that lets the coach into them.
import { describe, expect, it } from 'vitest';
import { coachRecordFile } from '@/core/export/coach-record-file';
import { captionsFile } from '@/core/export/captions-file';
import { meetingDownload, mergedMeetingDownload } from '@/core/export/meeting-download';
import { meetingFiles } from '@/core/export/meeting-files';
import { mergedTranscriptFile } from '@/core/export/merged-transcript';
import { transcriptFile } from '@/core/export/transcript-file';
import {
  meetingWithCaptions,
  spokenBy,
  storedCaptionTurn,
  storedCoachRecord,
  storedSegment,
} from '../../../support/stored-meetings';

const COACH_WORDS = ['COACHDOUBT the monthly price', 'COACHSLIP refund promise', 'Invented club call'];

const meeting = meetingWithCaptions({ id: 'm1' });
const segments = [
  storedSegment('m1', 0, { text: 'First line.', ...spokenBy('Jane') }),
  storedSegment('m1', 1, { text: 'Second line.', ...spokenBy('Jane') }),
];
const captionTurns = [storedCaptionTurn('m1', 1, { speakerName: 'Jane', text: 'first line second line' })];
const source = { meeting, segments, captionTurns };
const record = storedCoachRecord('m1', {
  phase: 'ended',
  ticks: {
    ...storedCoachRecord('m1').ticks,
    doubts: [{ key: 'k', text: COACH_WORDS[0]!, lineId: 'm1:mixed:1', lineText: 'x', atMs: 2000, dealtWith: false }],
  },
});
const AT = new Date(2026, 9, 12, 9, 41);

function expectNoCoach(text: string) {
  for (const word of COACH_WORDS) expect(text).not.toContain(word);
  expect(text).not.toMatch(/Coach record|coach/i);
}

describe('a meeting with a coach record downloads no coach text', () => {
  it('the record file holds the coach words, so the checks below can fail', () => {
    const file = coachRecordFile(meeting, record);
    expect(file).toContain(COACH_WORDS[0]);
    expect(file).toContain('Invented club call');
  });

  it('the transcript file', () => {
    expectNoCoach(transcriptFile(meeting, segments).body);
  });

  it('the captions file', () => {
    expectNoCoach(captionsFile(meeting, captionTurns).body);
  });

  it('meetingFiles, each file of it', () => {
    for (const file of meetingFiles(source)) expectNoCoach(file.name + file.body);
  });

  it('the single-file download and the zip of both', () => {
    const zip = meetingDownload(source, AT)!;
    expect(zip.type).toBe('application/zip');
    // The zip stores its entries uncompressed: its bytes read as text hold every name and body.
    expectNoCoach(new TextDecoder().decode(zip.data as Uint8Array));
    const single = meetingDownload({ meeting, segments }, AT)!;
    expectNoCoach(single.name + String(single.data));
  });

  it('the merged transcript, as a file and as a download', () => {
    const file = mergedTranscriptFile(meeting, segments, captionTurns);
    expectNoCoach(file.name + file.body);
    const download = mergedMeetingDownload(source, AT)!;
    expectNoCoach(download.name + String(download.data));
  });
});

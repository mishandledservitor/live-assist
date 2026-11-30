// `Download coach record` (023 FR-044, contracts/coach-ui.md A4): the coach's record of a meeting as one text file of its
// own, built on press from the stored record. It is the existing download button, so it saves as every download does; it
// never touches a transcript download. Absent while there is no closed record.
import type { CoachRecord } from '../../../core/coach/record';
import { coachRecordFile } from '../../../core/export/coach-record-file';
import { coachRecordFileName } from '../../../core/export/download-names';
import type { Meeting } from '../../../core/transcript/model';
import type { SaveBlob } from '../save-file';
import { DownloadButton } from './DownloadButton';

export interface DownloadCoachRecordProps {
  meeting: Pick<Meeting, 'startedAt'>;
  /** A closed record exists for the meeting. */
  available: boolean;
  /** The stored record, read on press; null or a rejection saves nothing. */
  load: () => Promise<CoachRecord | null>;
  save?: SaveBlob | undefined;
}

export function DownloadCoachRecord({ meeting, available, load, save }: DownloadCoachRecordProps) {
  return (
    <DownloadButton
      label="Download coach record"
      available={available}
      save={save}
      load={async () => {
        const record = await load();
        return record
          ? {
              name: coachRecordFileName(meeting.startedAt),
              type: 'text/plain;charset=utf-8',
              data: coachRecordFile(meeting, record),
            }
          : null;
      }}
    />
  );
}

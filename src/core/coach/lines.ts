// The lines the coach may read (022 research R1-R3, FR-009, FR-010, FR-012). Pure. A line counts only once the
// speaker attributor can no longer change it, and a speaker counts only when the label is confirmed: a guess is never
// a name (constitution II).
import { ATTRIBUTION } from '../speakers/attribution';
import { displayLabel, displayText, normaliseName } from '../transcript/labels';
import { formatOffset, type Meeting, type TranscriptSegment } from '../transcript/model';
import { sortSegments } from '../transcript/ordering';

/** The user running the call, the person they are talking to, or a speaker the transcript has not identified. */
export type SpeakerRole = 'host' | 'other' | 'unknown';

/** How a line with no confirmed speaker is sent, as in Ask (003 FR-002a). */
export const UNIDENTIFIED = 'Others';

export interface CoachLine {
  /** The segment id: what a tick is tied to. */
  id: string;
  /** What the model is shown and cites: `L12`, or `L12.w5` for a split piece. */
  ref: string;
  startMs: number;
  endMs: number;
  role: SpeakerRole;
  text: string;
  /** `L12 [00:31] Name: text`, exactly as sent. */
  rendered: string;
}

type MeetingLabels = Pick<Meeting, 'userName' | 'speakerRenames'>;

export function speakerRole(segment: TranscriptSegment, meeting: MeetingLabels): SpeakerRole {
  if (!displayLabel(segment, meeting).confirmed) return 'unknown';
  if (segment.labelOverride)
    return normaliseName(segment.labelOverride) === normaliseName(meeting.userName) ? 'host' : 'other';
  return segment.captionSelf ? 'host' : 'other';
}

/** The part of a segment id after its last colon: short, derived, and unique within a meeting. */
export function lineRef(segmentId: string): string {
  return `L${segmentId.slice(segmentId.lastIndexOf(':') + 1)}`;
}

/** A line reference as the model must write it. */
export const LINE_REF = /^L\d+(?:\.w\d+)?$/;

/**
 * The settled lines at `nowMs` on the meeting clock, in transcript order: past the resolve deadline (the 10 seconds
 * after which only a correction by hand changes a line) and not pending. `settleMs` is that deadline; only the e2e build
 * sets another (023 R13).
 */
export function coachLines(
  meeting: MeetingLabels,
  segments: readonly TranscriptSegment[],
  nowMs: number,
  settleMs: number = ATTRIBUTION.RESOLVE_DEADLINE_MS,
): CoachLine[] {
  return sortSegments(segments.filter((s) => !s.labelPending && nowMs >= s.endMs + settleMs)).map((segment) => {
    const shown = displayLabel(segment, meeting);
    const ref = lineRef(segment.id);
    const text = displayText(segment).replace(/\s*[\r\n]+\s*/g, ' ');
    return {
      id: segment.id,
      ref,
      startMs: segment.startMs,
      endMs: segment.endMs,
      role: speakerRole(segment, meeting),
      text,
      rendered: `${ref} [${formatOffset(segment.startMs)}] ${shown.confirmed ? shown.text : UNIDENTIFIED}: ${text}`,
    };
  });
}

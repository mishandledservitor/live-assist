// The coach record in IndexedDB (023 data-model.md "Coach record"). Written only by the service worker, only after the
// meeting has started, and only through one path (`update`, added with T034); the offscreen document and the side panel
// never write it. This repo has no `put`: a record is created and changed by `update` alone.
import type { CoachRecord } from '../core/coach/record';
import type { LiveAssistDb } from './db';

export class CoachRepo {
  constructor(private readonly db: LiveAssistDb) {}

  async get(meetingId: string): Promise<CoachRecord | undefined> {
    return this.db.get('coachRecords', meetingId);
  }

  /** The records whose phase is not `ended`: a running meeting's, an interrupted one's, a last check cut short (FR-051). */
  async listOpen(): Promise<CoachRecord[]> {
    return (await this.db.getAll('coachRecords')).filter((record) => record.phase !== 'ended');
  }
}

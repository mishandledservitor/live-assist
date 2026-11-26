// The coach record in IndexedDB (023 data-model.md "Coach record"). Written only by the service worker, only after the
// meeting has started, and only through one path: `create` once, then `update`, one read-modify-write transaction each
// (FR-060, research R15); the offscreen document and the side panel never write it. This repo has no `put`.
import type { CoachChange } from '../core/coach/changes';
import type { CoachRecord } from '../core/coach/record';
import type { LiveAssistDb } from './db';

export class CoachRepo {
  constructor(private readonly db: LiveAssistDb) {}

  async get(meetingId: string): Promise<CoachRecord | undefined> {
    return this.db.get('coachRecords', meetingId);
  }

  /**
   * Writes a new record, in one transaction with the check that its meeting exists and has no record yet. Resolves false,
   * writing nothing, otherwise: a start that failed, a meeting that was deleted, a record that is already there.
   */
  async create(record: CoachRecord): Promise<boolean> {
    const tx = this.db.transaction(['meetings', 'coachRecords'], 'readwrite');
    const exists = (await tx.objectStore('meetings').getKey(record.meetingId)) !== undefined;
    const store = tx.objectStore('coachRecords');
    const free = (await store.getKey(record.meetingId)) === undefined;
    if (exists && free) await store.add(record);
    await tx.done;
    return exists && free;
  }

  /**
   * The one way a record is changed: reads it, applies `change` to it as it now is and stores the result, all in one
   * read-write transaction, so another change (from this worker or a second one) is applied before or after, never
   * between. A change that makes no change writes nothing; a missing record is not made. Resolves the record as it now is.
   * `change.apply` must be synchronous: a transaction ends when nothing is pending.
   */
  async update(meetingId: string, change: CoachChange): Promise<CoachRecord | undefined> {
    const tx = this.db.transaction('coachRecords', 'readwrite');
    const current = await tx.store.get(meetingId);
    if (!current) {
      await tx.done;
      return undefined;
    }
    let next: CoachRecord | null;
    try {
      next = change.apply(current);
    } catch (error) {
      tx.abort();
      await tx.done.catch(() => undefined);
      throw error;
    }
    if (next !== null) await tx.store.put(next);
    await tx.done;
    return next ?? current;
  }

  /** The records whose phase is not `ended`: a running meeting's, an interrupted one's, a last check cut short (FR-051). */
  async listOpen(): Promise<CoachRecord[]> {
    return (await this.db.getAll('coachRecords')).filter((record) => record.phase !== 'ended');
  }
}

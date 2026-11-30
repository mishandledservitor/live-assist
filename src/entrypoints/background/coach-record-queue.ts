// One queue per meeting in front of the coach record's one write path (023 FR-060, research R15). `CoachRepo.update` is
// atomic in the database; this keeps this worker's own updates for one meeting in the order they were asked, so a beat's
// two updates and the commands that arrive between them never overlap. Two meetings never wait for each other, and a failed
// update is the failure of the one who asked: the ones behind it still run.
import type { CoachChange } from '../../core/coach/changes';
import type { CoachRecord } from '../../core/coach/record';
import type { CoachRepo } from '../../storage/coach-repo';

export type CoachStore = Pick<CoachRepo, 'get' | 'listOpen' | 'create' | 'update'>;

export interface CoachRecordQueue extends CoachStore {
  /** The meetings with an update running or waiting; for tests. */
  pending(): number;
}

export function createCoachRecordQueue(repo: CoachStore): CoachRecordQueue {
  const tails = new Map<string, Promise<unknown>>();

  return {
    get: (meetingId) => repo.get(meetingId),
    listOpen: () => repo.listOpen(),
    create: (record: CoachRecord) => repo.create(record),
    update(meetingId: string, change: CoachChange) {
      const behind = tails.get(meetingId) ?? Promise.resolve();
      const run = behind.then(() => repo.update(meetingId, change));
      const tail = run.catch(() => undefined);
      tails.set(meetingId, tail);
      void tail.then(() => {
        if (tails.get(meetingId) === tail) tails.delete(meetingId);
      });
      return run;
    },
    pending: () => tails.size,
  };
}

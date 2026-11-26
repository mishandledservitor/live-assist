// 023 T034 (FR-060, research R15): one queue per meeting in the service worker, so the changes to one record are applied one
// at a time, each to the record as it then is; two meetings never wait for each other; a failed change does not stop the
// ones behind it.
import { describe, expect, it } from 'vitest';
import { createCoachRecordQueue } from '@/entrypoints/background/coach-record-queue';
import type { CoachChange } from '@/core/coach/changes';

/** A repo that records when each update starts and ends, and holds each until the test lets it go. */
function fakeRepo() {
  const log: string[] = [];
  const gates = new Map<string, () => void>();
  return {
    log,
    release: (label: string) => gates.get(label)?.(),
    repo: {
      get: () => Promise.resolve(undefined),
      listOpen: () => Promise.resolve([]),
      create: () => Promise.resolve(true),
      async update(meetingId: string, change: CoachChange) {
        const label = `${meetingId}:${(change as unknown as { label: string }).label}`;
        log.push(`start ${label}`);
        await new Promise<void>((resolve) => gates.set(label, resolve));
        log.push(`end ${label}`);
        if (label.endsWith('boom')) throw new Error('store failed');
        return undefined;
      },
    },
  };
}
const change = (label: string) => ({ label, owner: 'beat', apply: () => null }) as unknown as CoachChange;
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

describe('the per-meeting queue', () => {
  it('runs the updates for one meeting one at a time, in the order they were asked', async () => {
    const f = fakeRepo();
    const queue = createCoachRecordQueue(f.repo);
    const first = queue.update('m1', change('a'));
    const second = queue.update('m1', change('b'));
    const third = queue.update('m1', change('c'));
    await tick();
    expect(f.log).toEqual(['start m1:a']);
    f.release('m1:a');
    await first;
    await tick();
    expect(f.log).toEqual(['start m1:a', 'end m1:a', 'start m1:b']);
    f.release('m1:b');
    await second;
    await tick();
    f.release('m1:c');
    await third;
    expect(f.log).toEqual(['start m1:a', 'end m1:a', 'start m1:b', 'end m1:b', 'start m1:c', 'end m1:c']);
  });

  it('does not make one meeting wait for another', async () => {
    const f = fakeRepo();
    const queue = createCoachRecordQueue(f.repo);
    void queue.update('m1', change('a'));
    void queue.update('m2', change('a'));
    await tick();
    expect(f.log).toEqual(['start m1:a', 'start m2:a']);
  });

  it('hands a failure to the caller that asked, and the next update still runs', async () => {
    const f = fakeRepo();
    const queue = createCoachRecordQueue(f.repo);
    const failing = queue.update('m1', change('boom'));
    const after = queue.update('m1', change('after'));
    const failed = expect(failing).rejects.toThrow('store failed');
    await tick();
    f.release('m1:boom');
    await failed;
    await tick();
    expect(f.log).toContain('start m1:after');
    f.release('m1:after');
    await expect(after).resolves.toBeUndefined();
  });

  it('passes reads and creation through without queueing them behind an update', async () => {
    const f = fakeRepo();
    const queue = createCoachRecordQueue(f.repo);
    void queue.update('m1', change('slow'));
    await tick();
    await expect(queue.get('m1')).resolves.toBeUndefined();
    await expect(queue.listOpen()).resolves.toEqual([]);
  });

  it('forgets a meeting’s queue once it is idle, so a long run holds nothing', async () => {
    const f = fakeRepo();
    const queue = createCoachRecordQueue(f.repo);
    const run = queue.update('m1', change('a'));
    await tick();
    expect(queue.pending()).toBe(1);
    f.release('m1:a');
    await run;
    await tick();
    expect(queue.pending()).toBe(0);
  });
});

// 023 T013 (FR-006): the imported checklist lives in chrome.storage.local under its own key, replaced whole and removed
// by its own control; a stored value that no longer validates reads as absent.
import { describe, expect, it } from 'vitest';
import { CoachChecklistStore, COACH_CHECKLIST_KEY } from '@/storage/coach-checklist-store';
import { FakeStorageArea } from '../../support/fake-chrome-storage';
import { parsed, RAW_CHECKLIST, RAW_CHECKLIST_V2 } from '../core/coach/support';

const entry = (raw: unknown = RAW_CHECKLIST, name = 'kite.json', importedAt = 5_000) => ({
  checklist: parsed(structuredClone(raw)),
  fileName: name,
  importedAt,
});

describe('CoachChecklistStore', () => {
  it('reads as absent before anything is imported', async () => {
    expect(await new CoachChecklistStore(new FakeStorageArea()).get()).toBeNull();
  });

  it('stores the checklist whole, with its file name and date, under its own key', async () => {
    const area = new FakeStorageArea();
    const store = new CoachChecklistStore(area);
    await store.set(entry());
    expect(area.writes).toEqual([{ op: 'set', keys: [COACH_CHECKLIST_KEY] }]);
    expect(await store.get()).toEqual(entry());
  });

  it('replaces the checklist whole at the next import', async () => {
    const store = new CoachChecklistStore(new FakeStorageArea());
    await store.set(entry());
    await store.set(entry(RAW_CHECKLIST_V2, 'kite-2.json', 9_000));
    const read = await store.get();
    expect(read?.fileName).toBe('kite-2.json');
    expect(read?.checklist.version).toBe(2);
    expect(read?.checklist.items.length).toBe(4);
  });

  it('removes it', async () => {
    const area = new FakeStorageArea();
    const store = new CoachChecklistStore(area);
    await store.set(entry());
    await store.remove();
    expect(await store.get()).toBeNull();
    expect(area.writes.at(-1)).toEqual({ op: 'remove', keys: [COACH_CHECKLIST_KEY] });
  });

  it('reads a stored value whose shape no longer validates as absent', async () => {
    const area = new FakeStorageArea();
    const good = entry();
    area.data.set(COACH_CHECKLIST_KEY, { ...good, checklist: { ...good.checklist, version: 7 } });
    expect(await new CoachChecklistStore(area).get()).toBeNull();
    area.data.set(COACH_CHECKLIST_KEY, 'junk');
    expect(await new CoachChecklistStore(area).get()).toBeNull();
    area.data.set(COACH_CHECKLIST_KEY, { ...good, importedAt: 'yesterday' });
    expect(await new CoachChecklistStore(area).get()).toBeNull();
    area.data.set(COACH_CHECKLIST_KEY, { ...good, fileName: 3 });
    expect(await new CoachChecklistStore(area).get()).toBeNull();
  });

  it('checks the shape on read without running a pattern', async () => {
    const area = new FakeStorageArea();
    // No approved line, so building the fixture itself (which runs the approved-lines rule) is quick.
    const raw = structuredClone(RAW_CHECKLIST) as unknown as {
      neverSay: Record<string, unknown>[];
      approvedLines: string[];
    };
    raw.neverSay = [{ id: 'slow', label: 'Slow', pattern: '(\\w+\\s?)+$' }];
    raw.approvedLines = [];
    const good = entry(raw);
    area.data.set(COACH_CHECKLIST_KEY, good);
    const started = performance.now();
    expect((await new CoachChecklistStore(area).get())?.checklist.neverSay[0]?.id).toBe('slow');
    expect(performance.now() - started).toBeLessThan(100);
  });
});

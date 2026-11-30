// The imported Coach checklist, in chrome.storage.local under its own key (023 FR-006, data-model.md "Imported
// checklist"). Replaced whole by the next import and removed by its own control; a stored value that no longer
// validates reads as absent. Reading checks the shape and runs no pattern.
import { checklistToFile, parseChecklistShape, type Checklist } from '../core/coach/checklist';
import type { StorageAreaLike } from './preferences-store';

export const COACH_CHECKLIST_KEY = 'coachChecklist';

export interface StoredChecklist {
  checklist: Checklist;
  fileName: string;
  importedAt: number;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export class CoachChecklistStore {
  constructor(private readonly area: StorageAreaLike) {}

  static fromChrome(): CoachChecklistStore {
    return new CoachChecklistStore(chrome.storage.local);
  }

  async get(): Promise<StoredChecklist | null> {
    const raw = (await this.area.get(COACH_CHECKLIST_KEY))[COACH_CHECKLIST_KEY];
    if (!isRecord(raw)) return null;
    if (typeof raw.fileName !== 'string' || typeof raw.importedAt !== 'number' || !Number.isFinite(raw.importedAt))
      return null;
    // The stored value is a parsed checklist: it is written back in the file's form and read by the same rules.
    const stored = raw.checklist as Checklist | undefined;
    if (!isRecord(stored) || !Array.isArray(stored.items) || !Array.isArray(stored.neverSay)) return null;
    let file: Record<string, unknown>;
    try {
      file = checklistToFile(stored);
    } catch {
      return null;
    }
    const shape = parseChecklistShape(file);
    return shape.ok ? { checklist: shape.checklist, fileName: raw.fileName, importedAt: raw.importedAt } : null;
  }

  async set(entry: StoredChecklist): Promise<void> {
    await this.area.set({ [COACH_CHECKLIST_KEY]: entry });
  }

  async remove(): Promise<void> {
    await this.area.remove(COACH_CHECKLIST_KEY);
  }
}

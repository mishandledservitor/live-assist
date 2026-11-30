// A CoachApi fake for 023's panel tests: an in-memory store of views keyed by meeting id, and a record of every call
// made. `live` commands are recorded and answer null, as the real api does (the view arrives on the live port).
import { vi, type Mock } from 'vitest';
import type { CoachChecklistInfo, CoachImportReply } from '@/core/messaging/protocol';
import type { CoachView } from '@/core/coach/view';
import type { CoachApi, CoachCommandOptions } from '@/entrypoints/sidepanel/coach-api';

/** A view of a running meeting with Coach on and one open point; any field can be replaced. */
export function coachViewFixture(over: Partial<CoachView> = {}): CoachView {
  return {
    meetingId: 'm1',
    status: 'on',
    provider: 'openai',
    answered: 0,
    limit: 360,
    waitingFromMs: null,
    unchecked: null,
    patternsOff: [],
    consentOff: false,
    groups: [
      {
        name: null,
        items: [
          {
            id: 'notice',
            label: 'Transcript notice',
            state: 'open',
            next: true,
            atMs: null,
            lineId: null,
            overdueMinute: null,
          },
        ],
      },
    ],
    slip: null,
    slipCount: 0,
    doubts: [],
    doubtsListed: false,
    suggestion: null,
    paused: null,
    namesWorking: true,
    final: null,
    ...over,
  };
}

export interface FakeCoachApi {
  importChecklist: Mock<(fileName: string, text: string) => Promise<CoachImportReply>>;
  removeChecklist: Mock<() => Promise<boolean>>;
  checklistInfo: Mock<() => Promise<CoachChecklistInfo>>;
  set: Mock<(meetingId: string, on: boolean, options?: CoachCommandOptions) => Promise<CoachView | null>>;
  ruling: Mock<
    (meetingId: string, answer: 'agreed' | 'declined', options?: CoachCommandOptions) => Promise<CoachView | null>
  >;
  doubt: Mock<
    (meetingId: string, key: string, dealtWith: boolean, options?: CoachCommandOptions) => Promise<CoachView | null>
  >;
  dismissSlip: Mock<(meetingId: string, options?: CoachCommandOptions) => Promise<CoachView | null>>;
  retry: Mock<(meetingId: string, options?: CoachCommandOptions) => Promise<CoachView | null>>;
  view: Mock<(meetingId: string) => Promise<CoachView | null>>;
}

export function fakeCoachApi(initial: { views?: Record<string, CoachView>; checklist?: CoachChecklistInfo } = {}) {
  const views: Record<string, CoachView> = { ...initial.views };
  let checklist: CoachChecklistInfo = initial.checklist ?? null;
  /** What a command not sent live answers: the stored view with the change a stored record may take. */
  const answer = (meetingId: string, options?: CoachCommandOptions) =>
    Promise.resolve(options?.live === true ? null : (views[meetingId] ?? null));
  const api = {
    importChecklist: vi.fn((fileName: string, _text: string): Promise<CoachImportReply> => {
      checklist = { name: fileName, items: 1, importedAt: 1 };
      return Promise.resolve({ ok: true, name: fileName, items: 1, importedAt: 1 });
    }),
    removeChecklist: vi.fn(() => {
      checklist = null;
      return Promise.resolve(true);
    }),
    checklistInfo: vi.fn(() => Promise.resolve(checklist)),
    set: vi.fn((meetingId: string, _on: boolean, options?: CoachCommandOptions) => answer(meetingId, options)),
    ruling: vi.fn((meetingId: string, _a: 'agreed' | 'declined', options?: CoachCommandOptions) =>
      answer(meetingId, options),
    ),
    doubt: vi.fn((meetingId: string, _key: string, _dealt: boolean, options?: CoachCommandOptions) =>
      answer(meetingId, options),
    ),
    dismissSlip: vi.fn((meetingId: string, options?: CoachCommandOptions) => answer(meetingId, options)),
    retry: vi.fn((meetingId: string, options?: CoachCommandOptions) => answer(meetingId, options)),
    view: vi.fn((meetingId: string) => Promise.resolve(views[meetingId] ?? null)),
  } satisfies FakeCoachApi & CoachApi;
  return {
    api,
    /** The view `coach/view` answers for a meeting from now on. */
    setView: (view: CoachView | null, meetingId = view?.meetingId ?? 'm1') => {
      if (view) views[meetingId] = view;
      else delete views[meetingId];
    },
  };
}

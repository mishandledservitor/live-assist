// The side panel's nine coach commands (023 contracts/coach-messages.md). Each change is one `CoachStore.update` to a field the
// commands own (data-model.md "Who owns what"); each for a meeting that has ended first closes a stale record as not checked,
// sending nothing; none ever causes a request (FR-062). Importing a checklist checks size, count and shape and runs no pattern.
import { commandChange } from '../../core/coach/changes';
import { importLimits } from '../../core/coach/import';
import type { CoachRecord } from '../../core/coach/record';
import type { CoachChecklistInfo, CoachImportReply, Command } from '../../core/messaging/protocol';
import type { CoachView } from '../../core/coach/view';
import type { StoredChecklist } from '../../storage/coach-checklist-store';
import type { MeetingRepo } from '../../storage/meeting-repo';
import type { CoachStore } from './coach-record-queue';
import type { CoachSession } from './coach-session';

export type CoachCommand = Extract<Command, { type: `coach/${string}` }>;

export interface CoachCommandsDeps {
  session: Pick<CoachSession, 'closeStale' | 'abandon' | 'view'>;
  records: Pick<CoachStore, 'get' | 'update'>;
  checklists: {
    get(): Promise<StoredChecklist | null>;
    set(entry: StoredChecklist): Promise<void>;
    remove(): Promise<void>;
  };
  meetings: Pick<MeetingRepo, 'getMeeting'>;
  /** Epoch ms. */
  now: () => number;
}

export interface CoachCommands {
  /** The reply for the panel: a view, a checklist reply or null. Never throws. */
  handle(command: CoachCommand): Promise<CoachView | CoachImportReply | CoachChecklistInfo | { ok: true } | null>;
}

export function createCoachCommands(deps: CoachCommandsDeps): CoachCommands {
  /**
   * One command on one meeting's record. `closedToo`: allowed once the record is closed (a doubt marked dealt with and a
   * slip dismissed, FR-040). `change` decides inside the update, on the record as it then is, and so does the phase: a
   * record that moved to `closing` or `ended` since the command was asked for is left exactly as Stop made it (FR-060).
   */
  async function act(
    meetingId: string,
    closedToo: boolean,
    change: (record: CoachRecord, nowMs: number) => ReturnType<typeof commandChange> | null,
    /**
     * Runs the moment the update has landed, before the view is read: what must reach the request that was in flight when
     * the change applied (`inFlight`, its token) and never one made afterwards.
     */
    applied?: (inFlight: string | null) => void,
  ): Promise<{ view: CoachView | null; applied: boolean }> {
    await deps.session.closeStale(meetingId);
    const record = await deps.records.get(meetingId);
    if (!record) return { view: null, applied: false };
    const meeting = await deps.meetings.getMeeting(meetingId);
    const nowMs = meeting ? Math.max(0, deps.now() - meeting.startedAt) : 0;
    let changed = false;
    let inFlight: string | null = null;
    await deps.records.update(meetingId, {
      owner: 'command',
      // `change` is asked once, on the record as the update finds it; a no-change answer writes nothing.
      apply: (r) => {
        if (r.phase !== 'running' && !closedToo) return null;
        const next = change(r, nowMs)?.apply(r) ?? null;
        changed = next !== null;
        inFlight = r.inFlight?.token ?? null;
        return next;
      },
    });
    if (changed) applied?.(inFlight);
    return { view: await deps.session.view(meetingId), applied: changed };
  }

  async function handle(command: CoachCommand) {
    switch (command.type) {
      case 'coach/import-checklist': {
        const checked = importLimits(command.fileName, command.text);
        if (!checked.ok) return { ok: false, errors: checked.errors } satisfies CoachImportReply;
        const importedAt = deps.now();
        await deps.checklists.set({ checklist: checked.checklist, fileName: command.fileName, importedAt });
        return { ok: true, name: checked.checklist.name, items: checked.checklist.items.length, importedAt };
      }
      case 'coach/remove-checklist':
        await deps.checklists.remove();
        return { ok: true as const };
      case 'coach/checklist-info': {
        const kept = await deps.checklists.get();
        return kept
          ? { name: kept.checklist.name, items: kept.checklist.items.length, importedAt: kept.importedAt }
          : null;
      }
      case 'coach/set': {
        // Only a command that switched Coach off aborts the request: one that changed nothing (the meeting is closing,
        // Coach was already off) leaves the request, such as the last check, alone (FR-061). It aborts the request that was
        // in flight when the change applied, at once, so that a slow reply can never reach a request made after Coach was
        // switched on again.
        const { view } = await act(
          command.meetingId,
          false,
          (record, nowMs) =>
            command.on
              ? record.switch === 'off' && record.consent.state !== 'declined'
                ? commandChange(() => ({ switch: 'on' }))
                : null
              : record.switch === 'on'
                ? // Off clears the request in flight in the same update, so a late answer can never be applied after Coach is on again.
                  commandChange(() => ({ switch: 'off', switchedOffAtMs: nowMs, inFlight: null }))
                : null,
          (token) => {
            if (!command.on && token !== null) deps.session.abandon(command.meetingId, token);
          },
        );
        return view;
      }
      case 'coach/ruling':
        return (
          await act(command.meetingId, false, (record) => {
            const { state, hostLine, answerLine } = record.consent;
            if (state !== 'hold' || hostLine === null || answerLine === null) return null;
            return commandChange(() => ({ hostRuling: { answer: command.answer, hostLine, answerLine } }));
          })
        ).view;
      case 'coach/doubt':
        return (
          await act(command.meetingId, true, () =>
            commandChange(() => ({ doubt: { key: command.key, dealtWith: command.dealtWith } })),
          )
        ).view;
      case 'coach/dismiss-slip': {
        const shown = (await deps.session.view(command.meetingId))?.slip ?? null;
        return (
          await act(command.meetingId, true, () =>
            shown ? commandChange(() => ({ dismissedSlip: { entry: shown.entry, lineId: shown.lineId } })) : null,
          )
        ).view;
      }
      case 'coach/retry':
        return (
          await act(command.meetingId, false, (record, nowMs) =>
            commandChange(() => ({ retryAskedAt: Math.max(nowMs, record.run.lastOutcomeAt + 1) })),
          )
        ).view;
      case 'coach/view':
        await deps.session.closeStale(command.meetingId);
        return deps.session.view(command.meetingId);
    }
  }

  return {
    async handle(command) {
      try {
        return await handle(command);
      } catch {
        return command.type === 'coach/import-checklist'
          ? { ok: false, errors: ["The checklist couldn't be saved. Try again."] }
          : command.type === 'coach/remove-checklist'
            ? { ok: true }
            : null;
      }
    },
  };
}

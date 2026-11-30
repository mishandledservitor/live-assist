// The panel's nine coach commands (023 contracts/coach-messages.md "Side panel → service worker"), behind one interface so
// the components are tested with fakes. Every command is checked on the way out (it must read as a command to the
// service worker's own parser, so a doubt's key and nothing else key-shaped passes) and every reply on the way in. The
// panel never reads or writes a coach record and runs no checklist pattern: the file's check is `checklist-check.ts`.
import {
  parseCoachImportReply,
  parseCoachInfoReply,
  parseCoachView,
  parseCommand,
  type CoachChecklistInfo,
  type CoachImportReply,
  type Command,
} from '../../core/messaging/protocol';
import type { CoachView } from '../../core/coach/view';

export interface CoachCommandOptions {
  /**
   * The meeting is running: the command goes over the live port to the offscreen host, which relays it to the service
   * worker and the reply to every open panel as `live/coach` (spec, "Two panels are open"). The call then answers null:
   * the view arrives on the port. With no port open it goes to the service worker and answers with the view.
   */
  live?: boolean;
}

export interface CoachApi {
  /** Sent only after the panel's worker passed the file (T033). */
  importChecklist(fileName: string, text: string): Promise<CoachImportReply>;
  /** True when the checklist was removed. */
  removeChecklist(): Promise<boolean>;
  checklistInfo(): Promise<CoachChecklistInfo>;
  set(meetingId: string, on: boolean, options?: CoachCommandOptions): Promise<CoachView | null>;
  ruling(meetingId: string, answer: 'agreed' | 'declined', options?: CoachCommandOptions): Promise<CoachView | null>;
  doubt(meetingId: string, key: string, dealtWith: boolean, options?: CoachCommandOptions): Promise<CoachView | null>;
  dismissSlip(meetingId: string, options?: CoachCommandOptions): Promise<CoachView | null>;
  retry(meetingId: string, options?: CoachCommandOptions): Promise<CoachView | null>;
  /** A stored meeting's view, or null with no record. It never causes a request (FR-062). */
  view(meetingId: string): Promise<CoachView | null>;
}

export interface CoachApiDeps {
  sendCommand(command: Command): Promise<unknown>;
  /** Posts on the open live port; false when there is none. */
  postLive(command: Command): boolean;
}

export function createCoachApi(deps: CoachApiDeps): CoachApi {
  /** A command that cannot be read as one is a mistake in the panel: it rejects and nothing is sent. */
  const checked = (command: Command): Command => {
    if (parseCommand(command) === null) throw new Error(`Not a valid command: ${command.type}`);
    return command;
  };
  /** A transport failure reads as no reply: the next beat, or the next read, brings the state. */
  const send = async (command: Command): Promise<unknown> => {
    try {
      return await deps.sendCommand(command);
    } catch {
      return undefined;
    }
  };
  const viewCommand = async (command: Command, options?: CoachCommandOptions): Promise<CoachView | null> => {
    checked(command);
    if (options?.live === true && deps.postLive(command)) return null;
    return parseCoachView(await send(command));
  };

  return {
    async importChecklist(fileName, text) {
      return parseCoachImportReply(await send(checked({ type: 'coach/import-checklist', fileName, text })));
    },
    async removeChecklist() {
      const reply = await send(checked({ type: 'coach/remove-checklist' }));
      return typeof reply === 'object' && reply !== null && (reply as { ok?: unknown }).ok === true;
    },
    async checklistInfo() {
      return parseCoachInfoReply(await send(checked({ type: 'coach/checklist-info' })));
    },
    set: (meetingId, on, options) => viewCommand({ type: 'coach/set', meetingId, on }, options),
    ruling: (meetingId, answer, options) => viewCommand({ type: 'coach/ruling', meetingId, answer }, options),
    doubt: (meetingId, key, dealtWith, options) =>
      viewCommand({ type: 'coach/doubt', meetingId, key, dealtWith }, options),
    dismissSlip: (meetingId, options) => viewCommand({ type: 'coach/dismiss-slip', meetingId }, options),
    retry: (meetingId, options) => viewCommand({ type: 'coach/retry', meetingId }, options),
    view: (meetingId) => viewCommand({ type: 'coach/view', meetingId }),
  };
}

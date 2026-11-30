// Import validation off every shared thread (023 T033, FR-005, FR-058, SC-011, research R11). This file runs on the side
// panel's own thread, so it never runs a pattern: it posts the file to a worker, times every entry from the worker's own
// `started` messages, and when one has not given way in time it stops the worker and refuses the file naming that entry.
// Types only from import.ts.
import type { CheckEvent, CheckRequest, ImportCheck } from '../../core/coach/import';
import { parseCoachImportReply, type CoachImportReply, type Command } from '../../core/messaging/protocol';

/** Each pattern may take this long on one stress input (FR-058, STRESS_LIMIT_MS), and the message from the worker this much more. */
const ENTRY_LIMIT_MS = 100;
const MESSAGE_SLACK_MS = 150;
/** Nothing at all from a worker for this long, or a whole check taking this long: the file is refused. */
const CHECK_LIMIT_MS = 10_000;

/** The part of a `Worker` the check uses. */
export interface CheckWorker {
  postMessage(request: CheckRequest): void;
  terminate(): void;
  onmessage: ((event: { data: CheckEvent }) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
}

export interface CheckDeps {
  spawn: () => CheckWorker;
  timers: { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(handle: unknown): void };
}

/** The panel's own worker: a module worker bundled from the extension's own origin. */
export const browserCheckDeps = (): CheckDeps => ({
  spawn: () =>
    new Worker(new URL('./checklist-check.worker.ts', import.meta.url), { type: 'module' }) as unknown as CheckWorker,
  timers: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as number) },
});

const refuse = (...errors: string[]): ImportCheck => ({ ok: false, errors });

/** The file as it passes the format, the limits, the stress inputs and the approved-lines rule, or every problem found. */
export function checkChecklistFile(
  fileName: string,
  text: string,
  deps: CheckDeps = browserCheckDeps(),
): Promise<ImportCheck> {
  return new Promise((resolve) => {
    let worker: CheckWorker;
    try {
      worker = deps.spawn();
    } catch {
      return resolve(refuse('The file could not be checked.'));
    }
    let timer: unknown = null;
    let settled = false;
    const finish = (result: ImportCheck) => {
      if (settled) return;
      settled = true;
      if (timer !== null) deps.timers.clearTimeout(timer);
      worker.terminate();
      resolve(result);
    };
    const arm = (ms: number, why: () => ImportCheck) => {
      if (timer !== null) deps.timers.clearTimeout(timer);
      timer = deps.timers.setTimeout(() => finish(why()), ms);
    };

    worker.onmessage = ({ data }) => {
      if (data.type === 'done') return finish(data.result);
      const entry = data.entry;
      arm(ENTRY_LIMIT_MS + MESSAGE_SLACK_MS, () =>
        refuse(`${entry}: the pattern is too slow on a long line. Make it simpler.`),
      );
    };
    worker.onerror = () => finish(refuse('The file could not be checked.'));
    arm(CHECK_LIMIT_MS, () => refuse('The file took too long to check. Try again, or simplify its patterns.'));
    try {
      worker.postMessage({ type: 'check', fileName, text });
    } catch {
      finish(refuse('The file could not be checked.'));
    }
  });
}

export interface ImportDeps {
  /** Checks the file; the default starts the panel's worker. */
  check: () => Promise<ImportCheck>;
  /** Sends a command to the service worker and resolves its reply. */
  send: (command: Command) => Promise<unknown>;
}

/**
 * Checks the file in the worker and, only if it passed, sends it to the service worker as `coach/import-checklist`. A
 * refused file sends nothing, and the problems come back to be shown (FR-005).
 */
export async function importChecklistFile(fileName: string, text: string, deps: ImportDeps): Promise<CoachImportReply> {
  const checked = await deps.check();
  if (!checked.ok) return { ok: false, errors: checked.errors };
  try {
    return parseCoachImportReply(await deps.send({ type: 'coach/import-checklist', fileName, text }));
  } catch {
    return { ok: false, errors: ["The checklist couldn't be saved. Try again."] };
  }
}

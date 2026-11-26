// The coach's clock in the offscreen document (023 FR-016, research R1). Every beat it hands the user's settled lines to the
// pattern worker, sends the totals to the service worker as `coach/beat`, and relays the view that comes back to the panels.
// It runs no pattern (the worker does), reads no key and writes no record; it never waits for the meeting's capture and
// nothing it does can throw into the host. Types only from the core's match.ts.
import type { LineMatches, MatchLine } from '../../core/coach/match';
import {
  parseCoachBeatReply,
  type CoachBeatMessage,
  type CoachBegin,
  type LiveEvent,
} from '../../core/messaging/protocol';
import type { CoachView } from '../../core/coach/view';
import type { Matcher } from './coach-matcher';

/** A beat unanswered for this long is given up on, and the next one may go (contracts/coach-messages.md). */
export const BEAT_UNANSWERED_MS = 40_000;

export interface CoachBeatDeps {
  meetingId: string;
  /** To the service worker; its reply is read here. */
  send: (message: CoachBeatMessage) => Promise<unknown>;
  /** To every panel on the live port. */
  broadcast: (event: LiveEvent) => void;
  matcher: Pick<Matcher, 'update' | 'totals' | 'stop'>;
  /** The user's lines: the settled ones now, or (final) every one that is not pending. Ids and texts only. */
  lines: (final: boolean) => MatchLine[];
  /** Speaker names are working (002): the view says so, taken from this document's own status (FR-038). */
  namesWorking: () => boolean;
  /** From `offscreen/begin`, never from storage. */
  timing: CoachBegin['timing'];
}

export interface CoachBeat {
  start(): void;
  /** The latest view, for a panel that connects. */
  latestView(): CoachView | null;
  /** A command's reply, relayed to every panel; null is ignored. */
  relay(view: CoachView | null): void;
  /** The meeting ended: matches every line one last time, stops everything and returns the totals. */
  finish(): Promise<LineMatches>;
  /** Stops the clock and the worker with nothing more to say. */
  stop(): void;
}

export function createCoachBeat(deps: CoachBeatDeps): CoachBeat {
  let timer: ReturnType<typeof setInterval> | null = null;
  let stopped = false;
  let latest: CoachView | null = null;
  /** The beat awaiting its answer: its number and when it went. */
  let pending: { id: number; at: number } | null = null;
  let counter = 0;
  let finished: Promise<LineMatches> | null = null;

  const publish = (view: CoachView) => {
    if (view.meetingId !== deps.meetingId) return;
    latest = { ...view, namesWorking: deps.namesWorking() };
    try {
      deps.broadcast({ type: 'live/coach', meetingId: deps.meetingId, view: latest });
    } catch {
      // A panel that went away between our check and the post.
    }
  };

  const totalsOf = (): LineMatches => {
    try {
      return deps.matcher.totals();
    } catch {
      return { slips: [], asked: [], off: [], consentOff: false };
    }
  };

  async function matchNow(final: boolean): Promise<LineMatches> {
    try {
      return await deps.matcher.update(deps.lines(final));
    } catch {
      return totalsOf();
    }
  }

  async function beat(): Promise<void> {
    if (stopped) return;
    const now = Date.now();
    if (pending && now - pending.at < BEAT_UNANSWERED_MS) return;
    const mine = { id: (counter += 1), at: now };
    pending = mine;
    try {
      const matches = await matchNow(false);
      if (stopped || pending !== mine) return;
      const reply = parseCoachBeatReply(await deps.send({ type: 'coach/beat', meetingId: deps.meetingId, matches }));
      // An answer to a beat that was given up on is not relayed over a newer one.
      if (stopped || pending !== mine || !reply) return;
      if (reply.view) publish(reply.view);
      if (reply.stop) stop();
    } catch {
      // The service worker was asleep or the port closed: the next beat tries again.
    } finally {
      if (pending === mine) pending = null;
    }
  }

  function stop() {
    stopped = true;
    if (timer !== null) clearInterval(timer);
    timer = null;
  }

  return {
    start() {
      if (timer !== null || stopped) return;
      timer = setInterval(() => void beat(), deps.timing.beatMs);
    },
    latestView: () => latest,
    relay(view) {
      if (view) publish(view);
    },
    finish() {
      finished ??= (async () => {
        stop();
        // After the runtime has ended and before the worker is stopped, under the same per-entry limit (contracts).
        const matches = await matchNow(true);
        try {
          deps.matcher.stop();
        } catch {
          // Already gone.
        }
        return matches;
      })();
      return finished;
    },
    stop() {
      stop();
      try {
        deps.matcher.stop();
      } catch {
        // Already gone.
      }
    },
  };
}

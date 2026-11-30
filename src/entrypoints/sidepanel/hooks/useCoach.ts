// The panel's coach view (023 T020). While a meeting runs the view is the one the live port gives (the snapshot and
// `live/coach`, passed on by useLive); for a stored meeting it is read with `coach/view`, which never causes a request,
// and read again, for a bounded time, until the record is closed (`ended`). A command for
// a running meeting goes over the live port so every open panel sees the reply; for a stopped one it goes to the service
// worker and its reply is the view. No view means nothing to draw.
import { useEffect, useRef, useState } from 'react';
import type { CoachView } from '../../../core/coach/view';
import type { Meeting } from '../../../core/transcript/model';
import type { CoachApi } from '../coach-api';

/** What the hook needs of useLive's state. */
export interface CoachLive {
  meeting: Pick<Meeting, 'id' | 'endedAt'> | null;
  connected: boolean;
  coach: CoachView | null;
}

export interface CoachState {
  view: CoachView | null;
  set(on: boolean): Promise<void>;
  ruling(answer: 'agreed' | 'declined'): Promise<void>;
  doubt(key: string, dealtWith: boolean): Promise<void>;
  dismissSlip(): Promise<void>;
  retry(): Promise<void>;
  /**
   * Start has just succeeded for this meeting: read its record once, so the strip draws before the first beat (about 15
   * seconds). A read, never a request; nothing is sent for a meeting that has no coach record.
   */
  started(meetingId: string): Promise<void>;
}

/** The last check takes up to 30 seconds (A5); read again this often until the record is closed. */
const CLOSING_POLL_MS = 2000;
/** A stopped meeting's record is read again for at most this long: it is closed within 30 seconds, or by the next read. */
const CLOSING_POLL_LIMIT_MS = 60_000;

export function useCoach(
  api: CoachApi | undefined,
  live: CoachLive,
  options: {
    pollMs?: number;
    /** Whether a stored meeting has a coach record (the panel's own read, no message). Absent: every stored meeting is read. */
    recordExists?: (meetingId: string) => Promise<boolean>;
  } = {},
): CoachState {
  const pollMs = options.pollMs ?? CLOSING_POLL_MS;
  const recordExists = options.recordExists;
  const meetingId = live.meeting?.id ?? null;
  const running = live.connected && live.meeting !== null && live.meeting.endedAt === null;
  const fromPort = running && live.coach !== null && live.coach.meetingId === meetingId ? live.coach : null;

  // The latest view the panel holds: each view from the port, then a read or a command's reply until the port gives a newer
  // one. `source` is the port view it was held beside, so a new port view replaces a reply. Only shown for its meeting.
  const [held, setHeld] = useState<{ view: CoachView; source: CoachView | null } | null>(null);
  if (fromPort !== null && held?.source !== fromPort) setHeld({ view: fromPort, source: fromPort });
  // The port now gives no view for this meeting (a snapshot without one, as useLive reads it): what it gave before goes.
  else if (running && fromPort === null && held?.source != null) setHeld(null);
  const view = api && held !== null && held.view.meetingId === meetingId ? held.view : null;

  // A stored meeting, or one that has just stopped here: read the record, but only for a meeting that has one. Asking the
  // service worker about a meeting without Coach would still make it look at (and close) records; whether a record exists is
  // answered by the panel's own read of the local database, which sends nothing and changes nothing.
  useEffect(() => {
    if (!api || meetingId === null || running) return;
    let current = true;
    void (async () => {
      if (recordExists && !(await recordExists(meetingId))) return;
      const next = await api.view(meetingId);
      if (current && next) setHeld({ view: next, source: null });
    })().catch(() => undefined);
    return () => {
      current = false;
    };
    // `recordExists` is the caller's function of the meeting alone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, meetingId, running]);

  // Stop is not one event for the panel: the offscreen document sends the ended snapshot before the service worker has moved
  // the record to `closing`, so the first read can find the record still running. Read again, for a bounded time, until the
  // record is closed (`ended`); the last check itself takes up to 30 seconds (A5) and a stale record is closed by the worker.
  const reading = !running && view !== null && view.status !== 'ended';
  useEffect(() => {
    if (!api || meetingId === null || !reading) return;
    let current = true;
    let polls = 0;
    const timer = setInterval(() => {
      if (++polls > Math.ceil(CLOSING_POLL_LIMIT_MS / pollMs)) {
        clearInterval(timer);
        return;
      }
      void api.view(meetingId).then(
        (next) => current && next && setHeld({ view: next, source: null }),
        () => undefined,
      );
    }, pollMs);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [api, meetingId, reading, pollMs]);

  // Over the live port only while the meeting runs and its record is open: after Stop the host has nothing to relay.
  const overPort = running && view?.status !== 'closing' && view?.status !== 'ended';
  // The meeting shown now, for a reply that comes back after the panel has moved on to another one.
  const shown = useRef(meetingId);
  useEffect(() => {
    shown.current = meetingId;
  }, [meetingId]);
  const run = async (call: (a: CoachApi, id: string, o: { live: boolean }) => Promise<CoachView | null>) => {
    if (!api || meetingId === null) return;
    const reply = await call(api, meetingId, { live: overPort }).catch(() => null);
    // A reply is the view of the meeting it was sent for: it is used only while that meeting is still the one shown.
    if (reply && reply.meetingId === meetingId && shown.current === meetingId)
      setHeld({ view: reply, source: fromPort });
  };

  const started = async (id: string) => {
    if (!api) return;
    try {
      if (recordExists && !(await recordExists(id))) return;
      const next = await api.view(id);
      // Shown once the panel's own meeting is this one; a port view that arrives later replaces it.
      if (next && next.meetingId === id) setHeld({ view: next, source: null });
    } catch {
      // The first beat brings the view.
    }
  };

  return {
    view,
    started,
    set: (on) => run((a, id, o) => a.set(id, on, o)),
    ruling: (answer) => run((a, id, o) => a.ruling(id, answer, o)),
    doubt: (key, dealtWith) => run((a, id, o) => a.doubt(id, key, dealtWith, o)),
    dismissSlip: () => run((a, id, o) => a.dismissSlip(id, o)),
    retry: () => run((a, id, o) => a.retry(id, o)),
  };
}

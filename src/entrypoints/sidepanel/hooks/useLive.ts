// Live meeting state for the side panel (contracts/extension-messages.md "Live updates"): follows the offscreen
// runtime over the `live` port; when no runtime answers (nothing running, or it just ended), or it first answers with a
// meeting that has already ended (the offscreen document lingers after a self-inflicted end), shows the most recent
// stored meeting the main view may show, read straight from IndexedDB.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CoachView } from '../../../core/coach/view';
import { parseLive, type PartialLine } from '../../../core/messaging/protocol';
import { initialStatus, type StatusSnapshot } from '../../../core/status/status';
import type { Meeting, StreamId, TranscriptSegment } from '../../../core/transcript/model';

export interface LiveApi {
  /** Opens the live port. onDisconnect fires when the other end goes away (or never existed). Returns a closer. */
  connect(onEvent: (raw: unknown) => void, onDisconnect: () => void): () => void;
  /**
   * The most recent stored meeting the main view may show, or null. `opening` (014): this is the panel's first look and
   * no meeting runs, so a stopped meeting is not shown; the main view opens clean.
   */
  latestStored(options?: { opening?: boolean }): Promise<{ meeting: Meeting; segments: TranscriptSegment[] } | null>;
}

export interface LiveState {
  meeting: Meeting | null;
  segments: TranscriptSegment[];
  partials: PartialLine[];
  status: StatusSnapshot;
  /** True while a running meeting is feeding this panel. */
  connected: boolean;
  /** 023: the latest coach view of the running meeting, from the snapshot and `live/coach`; null without one. */
  coach: CoachView | null;
}

const EMPTY: LiveState = {
  meeting: null,
  segments: [],
  partials: [],
  status: initialStatus(),
  connected: false,
  coach: null,
};

function setPartial(partials: PartialLine[], stream: StreamId, text: string): PartialLine[] {
  const rest = partials.filter((p) => p.stream !== stream);
  return text === '' ? rest : [...rest, { stream, text }];
}

export function useLive(api: LiveApi): LiveState & { refresh: () => void } {
  const [state, setState] = useState<LiveState>(EMPTY);
  const generation = useRef(0);
  const close = useRef<(() => void) | null>(null);
  // 014 FR-004, FR-005 (research R2): true until the live port first answers in a current generation. A disconnect then
  // means no meeting runs and this is the panel's first look, so a stopped meeting is not shown; a snapshot means one
  // runs, and it stays on the main view after it stops while the panel stays open.
  const opening = useRef(true);

  const open = useCallback(() => {
    close.current?.();
    const gen = ++generation.current;
    const current = () => gen === generation.current;

    // No meeting runs: show what the main view may show from storage, as the panel's first look if it is one. `ended` is
    // the stopped meeting the lingering offscreen document answered with, if any.
    const showStored = (ended?: { meetingId: string; status: StatusSnapshot }) => {
      setState((s) => ({ ...s, connected: false, partials: [] }));
      const first = opening.current;
      opening.current = false;
      void api.latestStored(first ? { opening: true } : undefined).then((stored) => {
        if (!current()) return;
        // The same meeting just ended: keep its last status so the reason it stopped stays visible (FR-022), whether
        // this panel saw it end or learns it from the lingering document (e.g. a Start that failed at once).
        setState((s) => ({
          ...EMPTY,
          meeting: stored?.meeting ?? null,
          segments: stored?.segments ?? [],
          status:
            stored && ended?.meetingId === stored.meeting.id
              ? ended.status
              : stored && s.meeting?.id === stored.meeting.id
                ? s.status
                : EMPTY.status,
        }));
      });
    };
    let answered = false;

    close.current = api.connect(
      (raw) => {
        if (!current()) return;
        const e = parseLive(raw);
        if (!e) return;
        if (e.type === 'live/snapshot' && !answered) {
          answered = true;
          // 014 fix: after a meeting ends by itself the offscreen document lingers and answers a new port with the
          // stopped meeting. That is no meeting running, so Close and the opening clear hold. A panel connected before
          // the end gets the end as a later snapshot, handled below, and keeps showing it (FR-022).
          if (e.meeting === null || e.meeting.endedAt !== null) {
            close.current?.();
            close.current = null;
            showStored(e.meeting === null ? undefined : { meetingId: e.meeting.id, status: e.status });
            return;
          }
        }
        if (e.type === 'live/snapshot') opening.current = false;
        setState((s) => {
          switch (e.type) {
            case 'live/snapshot':
              return {
                meeting: e.meeting,
                segments: e.segments,
                partials: e.partials,
                status: e.status,
                connected: true,
                coach: e.coach ?? null,
              };
            case 'live/segment':
              if (s.segments.some((x) => x.id === e.segment.id)) return s;
              return { ...s, segments: [...s.segments, e.segment] };
            case 'live/partial':
              return { ...s, partials: setPartial(s.partials, e.stream, e.text) };
            case 'live/status':
              return { ...s, status: e.status };
            case 'live/segment-updated': {
              // Replace in place; every other line keeps its object so memoised lines do not re-render.
              const i = s.segments.findIndex((x) => x.id === e.segment.id);
              if (i < 0) return s;
              const segments = [...s.segments];
              segments[i] = e.segment;
              return { ...s, segments };
            }
            case 'live/labels':
              if (s.meeting?.id !== e.meetingId) return s;
              return { ...s, meeting: { ...s.meeting, speakerRenames: e.speakerRenames } };
            case 'live/captions-kept':
              // 013: the running meeting has kept captions. The panel learns that much and never their text.
              if (s.meeting?.id !== e.meetingId || s.meeting.hasCaptions === true) return s;
              return { ...s, meeting: { ...s.meeting, hasCaptions: true } };
            case 'live/coach':
              // 023: passed on to the coach hook; a view of another meeting is not shown.
              if (s.meeting?.id !== e.meetingId) return s;
              return { ...s, coach: e.view };
          }
        });
      },
      () => {
        if (current()) showStored();
      },
    );
  }, [api]);

  useEffect(() => {
    open();
    return () => {
      generation.current += 1;
      close.current?.();
      close.current = null;
    };
  }, [open]);

  return { ...state, refresh: open };
}

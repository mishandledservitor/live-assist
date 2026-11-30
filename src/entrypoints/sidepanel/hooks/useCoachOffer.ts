// What the main view needs to offer `Coach this call` (023 FR-007, FR-008, FR-009; research R16): Coach's setting, the
// stored checklist's presence, a key for the chat provider and what the panel can read of the active tab's address. The
// panel only reads: a refusal at Start by the service worker is the rule (FR-009).
import { useCallback, useEffect, useState } from 'react';
import type { ChatKeyHintsReply, CoachChecklistInfo } from '../../../core/messaging/protocol';
import { isMeetCallUrl } from '../../../core/platform/meet-url';
import type { Settings } from '../../../core/settings/schema';
import type { CoachApi } from '../coach-api';
import type { MeetingApi } from '../meeting-api';
import type { CoachStart } from '../components/StartControls';

export interface CoachOffer {
  /** Absent when Coach has no api or its setting is off: Start is then as before. */
  start: CoachStart | undefined;
  /** The checklist was imported, replaced or removed in Settings. */
  checklistChanged: (info: CoachChecklistInfo) => void;
  /** Read the stored checklist again (a refused Start says the panel's view may be stale); settles once it has. */
  recheck: () => Promise<void>;
}

export function useCoachOffer(
  coach: CoachApi | undefined,
  meetings: Pick<MeetingApi, 'activeTabUrl' | 'onActiveTabChanged'>,
  settings: Pick<Settings, 'coach' | 'chat'>,
  keyHints: ChatKeyHintsReply,
  /** Changes when the main view comes back, so the checklist is read again. */
  reloadKey: unknown,
): CoachOffer {
  const [checklist, setChecklist] = useState<CoachChecklistInfo | undefined>(undefined);
  const [address, setAddress] = useState<'meet' | 'other' | 'unknown'>('unknown');
  const recheck = useCallback(async () => {
    if (!coach) return;
    try {
      setChecklist(await coach.checklistInfo());
    } catch {
      // The panel's view stays as it was.
    }
  }, [coach]);
  const on = coach !== undefined && settings.coach.enabled;

  useEffect(() => {
    if (!coach || !on) return;
    let current = true;
    void coach.checklistInfo().then(
      (info) => {
        if (current) setChecklist(info);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [coach, on, reloadKey]);

  useEffect(() => {
    if (!on) return;
    let current = true;
    const read = () =>
      void meetings.activeTabUrl().then((url) => {
        if (current) setAddress(url === null ? 'unknown' : isMeetCallUrl(url) ? 'meet' : 'other');
      });
    read();
    const off = meetings.onActiveTabChanged(read);
    window.addEventListener('focus', read);
    return () => {
      current = false;
      off();
      window.removeEventListener('focus', read);
    };
  }, [meetings, on]);

  const provider = settings.chat.provider;
  const hasKey = keyHints[provider] !== null;
  const start: CoachStart | undefined = on
    ? {
        provider,
        address,
        available: checklist != null && hasKey,
        missing: checklist === null ? 'checklist' : !hasKey ? 'key' : null,
      }
    : undefined;
  return { start, checklistChanged: setChecklist, recheck };
}

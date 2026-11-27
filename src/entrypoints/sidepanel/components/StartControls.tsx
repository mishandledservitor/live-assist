// Start / Stop (FR-006, FR-017) in the header (006), with what they say between the header and the status line: the
// consent reminder, the not-ready line and start failures with the next step; a meeting already running elsewhere can
// be stopped from here. The language choice (US4) applies to the next meeting only.
import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import type { ChatProviderId } from '../../../core/chat/models';
import type { StartError } from '../../../core/messaging/protocol';
import type { LanguageMode, Meeting } from '../../../core/transcript/model';
import type { MeetingApi } from '../meeting-api';
import { coachNeedsLine, providerName } from '../coach-lines';
import { startSteps } from '../start-flow';
import { startErrorMessage } from '../start-messages';
import { CoachSwitch } from './CoachSwitch';
import { ConsentDialog } from './ConsentDialog';
import { LanguagePicker } from './LanguagePicker';
import { PanelHeader } from './PanelHeader';

/**
 * What Start needs to know about Coach (023): present when Coach's setting is on and the panel has a CoachApi. The box is
 * offered while `available` (a checklist and a key for the chat provider) and the tab is not known to be something else
 * than a Meet call; `address` is what the panel could read of the active tab (research R16, T035).
 */
export interface CoachStart {
  provider: ChatProviderId;
  address: 'meet' | 'other' | 'unknown';
  available: boolean;
  /** What S9 or S10 would say is missing, for a refusal. */
  missing: 'checklist' | 'key' | null;
}

export interface StartControlsProps {
  api: Pick<MeetingApi, 'start' | 'stop'>;
  ready: boolean;
  notReadyReason: string | null;
  running: boolean;
  /** The meeting shown in the panel (running or most recent stored), if any. */
  meeting: Meeting | null;
  /** Something started or stopped: the panel reconnects / reloads. */
  onChanged: () => void;
  /** 023: a meeting started successfully; Coach reads its record so the strip draws at once. */
  onStarted?: ((meetingId: string) => void) | undefined;
  /** Settings: show the consent reminder on every Start (FR-007). */
  consentReminder: boolean;
  /** 006: false while another screen shows; an open consent reminder is cancelled then (nothing starts). */
  active?: boolean;
  /** 006: the credits badge, shown in the header. */
  badge?: ReactNode;
  /** 012: the header's Transcripts control. */
  onOpenTranscripts?: (() => void) | undefined;
  transcriptsRef?: Ref<HTMLButtonElement> | undefined;
  /** 006: the header's gear. */
  onOpenSettings?: (() => void) | undefined;
  gearRef?: Ref<HTMLButtonElement> | undefined;
  /**
   * 008: the next meeting's notes, after the language picker; shown only while nothing runs. A function is told whether
   * `Coach this call` is ticked, which shows the notes control even with Ask off (023 FR-010).
   */
  notes?: ReactNode | ((coachTicked: boolean) => ReactNode);
  /** 023: Coach; absent, Start is as before. */
  coach?: CoachStart | undefined;
  /**
   * 023: Start was refused for Coach (`coach-unavailable`): the panel reads the checklist and the key status again, and
   * the refusal is worded once it has (S9 or S10 if it now knows, the general Start-failure text if not).
   */
  onCoachRefused?: ((error: 'coach-unavailable') => void | Promise<void>) | undefined;
  /** 023: the moment of the user's confirmation; tests set it. */
  now?: () => number;
}

export function StartControls({
  api,
  ready,
  notReadyReason,
  running,
  meeting,
  onChanged,
  onStarted,
  consentReminder,
  active = true,
  badge,
  onOpenTranscripts,
  transcriptsRef,
  onOpenSettings,
  gearRef,
  notes,
  coach,
  onCoachRefused,
  now = Date.now,
}: StartControlsProps) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ error: StartError; runningTabTitle?: string } | null>(null);
  const [language, setLanguage] = useState<LanguageMode>({ kind: 'auto' });
  const [askingConsent, setAskingConsent] = useState(false);
  if (!active && askingConsent) setAskingConsent(false);
  // 023 FR-008: `Coach this call` is never remembered: unticked after every meeting, and when it cannot be offered.
  const [coachTicked, setCoachTicked] = useState(false);
  const offered = coach !== undefined && coach.available && coach.address !== 'other';
  if (coachTicked && !offered) setCoachTicked(false);
  const coaching = coachTicked && offered;
  // Keyboard users land back where they were when a reminder or confirmation is dismissed (T092).
  const startButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    startButton.current?.focus();
  });

  // Each meeting's choice is its own: once one ends, the next starts on Automatic again (US4-3).
  const [wasRunning, setWasRunning] = useState(running);
  if (running !== wasRunning) {
    setWasRunning(running);
    if (!running) {
      setLanguage({ kind: 'auto' });
      setCoachTicked(false);
    }
  }

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  }

  /** Start pressed: run the start-flow steps first; nothing is sent until they pass. */
  const requestStart = () => {
    setFailure(null);
    if (startSteps({ consentReminder, coach: coaching }).length > 0) setAskingConsent(true);
    else void start();
  };

  /** `confirmedAt` is the user's confirmation in the consent step (023 FR-012); a meeting without Coach sends none. */
  const start = (confirmedAt?: number) =>
    act(async () => {
      setAskingConsent(false);
      setFailure(null);
      const result = await (confirmedAt === undefined ? api.start(language) : api.start(language, { confirmedAt }));
      if (result.ok) {
        onChanged();
        onStarted?.(result.meetingId);
      } else {
        if (result.error === 'coach-unavailable') await onCoachRefused?.(result.error);
        setFailure(result.runningTabTitle === undefined ? { error: result.error } : result);
      }
    });

  const stop = () =>
    act(async () => {
      setFailure(null);
      await api.stop();
      onChanged();
    });

  const failureText = failure
    ? startErrorMessage(
        failure.error,
        failure.runningTabTitle,
        coach ? coachNeedsLine(coach.missing, coach.provider) : null,
      )
    : null;

  return (
    <>
      <PanelHeader
        primary={
          running ? (
            <button type="button" className="primary" onClick={() => void stop()} disabled={busy}>
              Stop
            </button>
          ) : (
            <button
              type="button"
              className="primary"
              ref={startButton}
              onClick={requestStart}
              disabled={!ready || busy || askingConsent}
            >
              Start
            </button>
          )
        }
        language={
          <>
            <LanguagePicker
              value={running && meeting ? meeting.languageMode : language}
              onChange={setLanguage}
              disabled={running || busy}
            />
            {!running && (typeof notes === 'function' ? notes(coaching) : notes)}
            {!running && coach?.available && (
              <CoachSwitch ticked={coaching} disabled={!offered} onTick={setCoachTicked} />
            )}
          </>
        }
        badge={badge}
        onOpenTranscripts={onOpenTranscripts}
        transcriptsRef={transcriptsRef}
        onOpenSettings={onOpenSettings}
        gearRef={gearRef}
      />
      <div className="notices">
        {askingConsent && !running && (
          <ConsentDialog
            coach={coaching && coach ? { provider: providerName(coach.provider) } : undefined}
            onAcknowledge={() => void (coaching ? start(now()) : start())}
            onCancel={() => {
              setAskingConsent(false);
              refocus.current = true;
            }}
          />
        )}
        {!ready && !running && notReadyReason && <p className="notice">{notReadyReason}</p>}
        {!running && coach?.available && coach.address === 'other' && (
          <p className="notice">{startErrorMessage('coach-not-meet')}</p>
        )}

        {failureText !== null && failure && (
          <div role="alert" className="notice notice-error">
            <p>{failureText}</p>
            {failure.error === 'already-running' && (
              <button type="button" onClick={() => void stop()} disabled={busy}>
                Stop that one
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}

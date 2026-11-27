// Consent reminder on Start (US5, FR-007, Constitution I): capture begins only after the user acknowledges it.
// With Coach ticked (023 FR-011, contracts/coach-ui.md C1 to C3, decision 132) the same dialog element is the consent
// step: whatever the reminder setting, it names the provider that will receive the transcript and the notes and holds
// one tick box, the user's own statement that they asked and the other party agreed; its Start stays disabled until it is
// ticked. The extension did not hear the answer and does not claim to have.
import { useState } from 'react';

export interface ConsentDialogProps {
  onAcknowledge: () => void;
  onCancel: () => void;
  /** Coach is ticked: the step of C1 to C3, with the provider's name (`OpenAI` or `Anthropic`). */
  coach?: { provider: string } | undefined;
}

export function ConsentDialog({ onAcknowledge, onCancel, coach }: ConsentDialogProps) {
  const [confirmed, setConfirmed] = useState(false);
  const cancelOnEscape = (e: { key: string }) => {
    if (e.key === 'Escape') onCancel();
  };
  if (coach)
    return (
      <div
        role="alertdialog"
        aria-labelledby="consent-text"
        aria-describedby="consent-text"
        className="notice consent"
        onKeyDown={cancelOnEscape}
      >
        <p id="consent-text">
          {`Ask everyone in the meeting before you start: the call is transcribed and read by AI. Their voices are sent to ElevenLabs. During the call the transcript and your notes are sent to ${coach.provider}. The transcript is kept on this computer.`}
        </p>
        <label className="setting-row">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} autoFocus /> I
          asked, and they agreed
        </label>
        <button type="button" onClick={onAcknowledge} disabled={!confirmed}>
          Start
        </button>{' '}
        <button type="button" className="secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    );
  return (
    <div
      role="alertdialog"
      aria-label="Consent reminder"
      aria-describedby="consent-text"
      className="notice consent"
      onKeyDown={cancelOnEscape}
    >
      <p id="consent-text">
        Tell everyone in the meeting that it is being transcribed before you start. Their voices are sent to ElevenLabs
        and the transcript is kept on this computer. You can turn this reminder off in Settings.
      </p>
      <button type="button" onClick={onAcknowledge} autoFocus>
        I&apos;ve told them — start
      </button>{' '}
      <button type="button" className="secondary" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

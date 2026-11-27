// What the panel says when Start fails (spec edge cases, FR-022). Plain language, each with the next step.
import type { StartError } from '../../core/messaging/protocol';

/**
 * The words for a refused Start, or null when the contract gives none. `coachNeed` is S9 or S10 as the panel knows it
 * (coach-ui.md): the service worker's `coach-unavailable` does not say which of the checklist or the key is missing.
 */
export function startErrorMessage(
  error: StartError,
  runningTabTitle?: string,
  coachNeed?: string | null,
): string | null {
  switch (error) {
    case 'settings-incomplete':
      return 'Finish setup first: add your name and a working ElevenLabs key in Settings.';
    case 'not-invoked':
      // Research R5 (revised after T012): capture works only on the tab where the toolbar icon was last clicked.
      return 'live-assist cannot hear this tab yet. Click the live-assist icon in the Chrome toolbar while you are on the meeting tab, then press Start again.';
    case 'tab-not-capturable':
      return "This tab can't be captured. Go to your meeting tab, click the live-assist icon there, then press Start.";
    case 'already-running':
      return `Already transcribing ${runningTabTitle ? `“${runningTabTitle}”` : 'another tab'}.`;
    // 023: M2 for a tab that is not a Meet call (when the box could not tell, research R16); S9 or S10 for a Coach that is
    // not available. For a refusal the panel cannot place (the contract has no wording for it) there is no line.
    case 'coach-not-meet':
      return 'Coach works on Google Meet calls only.';
    case 'coach-unavailable':
      return coachNeed ?? null;
    case 'offscreen-failed':
      return "Transcription couldn't start because the audio capture failed. Press Start to try again; if it keeps failing, reload live-assist in chrome://extensions.";
  }
}

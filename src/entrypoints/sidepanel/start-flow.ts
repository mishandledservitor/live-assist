// What happens between pressing Start and asking the service worker to start (FR-007). Each step must be passed
// before anything is captured; deferred FR-028's headphones notice would be another step here.

export type StartStep = 'consent';

/**
 * The steps depend only on the reminder setting. Coach adds none: with `Coach this call` ticked Start shows the ordinary
 * reminder when the setting is on, and nothing when it is off (023 decision 133, the owner's "(a) Follow my setting
 * exactly", 2026-11-27).
 */
export function startSteps(settings: { consentReminder: boolean; coach?: boolean }): StartStep[] {
  return settings.consentReminder ? ['consent'] : [];
}

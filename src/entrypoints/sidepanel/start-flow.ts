// What happens between pressing Start and asking the service worker to start (FR-007). Each step must be passed
// before anything is captured; deferred FR-028's headphones notice would be another step here.

export type StartStep = 'consent' | 'coach-consent';

/**
 * 023 (decision 132): with Coach ticked the one step is Coach's consent step, whatever the reminder setting; the reminder
 * setting is respected and decides only whether a meeting without Coach shows the reminder.
 */
export function startSteps(settings: { consentReminder: boolean; coach?: boolean }): StartStep[] {
  if (settings.coach === true) return ['coach-consent'];
  return settings.consentReminder ? ['consent'] : [];
}

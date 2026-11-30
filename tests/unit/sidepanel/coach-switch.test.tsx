// 023 T023 (FR-008 to FR-013; contracts/coach-ui.md M1, M2; research R16, T035; decisions 131, 133): the
// `Coach this call` tick box before Start, what Start asks (the reminder setting's own reminder, nothing of Coach's), and what is passed on.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StartResult } from '@/core/messaging/protocol';
import { startErrorMessage } from '@/entrypoints/sidepanel/start-messages';
import { CoachSwitch } from '@/entrypoints/sidepanel/components/CoachSwitch';
import {
  StartControls,
  type CoachStart,
  type StartControlsProps,
} from '@/entrypoints/sidepanel/components/StartControls';

afterEach(cleanup);

const NOW = 1_780_000_000_000;
const MEET: CoachStart = { provider: 'openai', address: 'meet', available: true, missing: null };

function setup(props: Partial<StartControlsProps> = {}, result: StartResult = { ok: true, meetingId: 'm9' }) {
  const api = {
    start: vi.fn((..._a: unknown[]) => Promise.resolve(result)),
    stop: vi.fn(() => Promise.resolve({ ok: true as const })),
  };
  const onChanged = vi.fn();
  const onStarted = vi.fn();
  const all: StartControlsProps = {
    api,
    ready: true,
    notReadyReason: null,
    running: false,
    meeting: null,
    onChanged,
    onStarted,
    consentReminder: false,
    coach: MEET,
    now: () => NOW,
    ...props,
  };
  const view = render(<StartControls {...all} />);
  return { api, onChanged, onStarted, view, all };
}

const box = () => screen.queryByRole<HTMLInputElement>('checkbox', { name: 'Coach this call' });
const dialog = () => screen.queryByRole('alertdialog');
const pressStart = () => fireEvent.click(screen.getByRole('button', { name: 'Start' }));
const M2 = 'Coach works on Google Meet calls only.';
const K1 = /Tell everyone in the meeting that it is being transcribed/;
/** The ordinary reminder's acknowledge button. */
const acknowledge = () => within(dialog()!).getByRole('button', { name: "I've told them — start" });

describe('CoachSwitch (M1)', () => {
  it('is a tick box named `Coach this call`', () => {
    const onTick = vi.fn();
    render(<CoachSwitch ticked={false} disabled={false} onTick={onTick} />);
    const b = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Coach this call' });
    expect(b.checked).toBe(false);
    fireEvent.click(b);
    expect(onTick).toHaveBeenCalledWith(true);
  });

  it('can be disabled', () => {
    render(<CoachSwitch ticked={false} disabled onTick={vi.fn()} />);
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Coach this call' }).disabled).toBe(true);
  });
});

describe('before Start (FR-008, M1, M2)', () => {
  it('shows the box, unticked, beside the notes control, only while Coach is available and nothing runs', () => {
    setup({ notes: <button type="button">Add notes for the next meeting</button> });
    expect(box()?.checked).toBe(false);
    const notes = screen.getByRole('button', { name: 'Add notes for the next meeting' });
    expect(notes.compareDocumentPosition(box()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();
    setup({ running: true });
    expect(box()).toBeNull();
  });

  it('is not there when Coach is not available (setting off, or no checklist, or no key), or has no api', () => {
    setup({ coach: { ...MEET, available: false, missing: 'checklist' } });
    expect(box()).toBeNull();
    cleanup();
    setup({ coach: undefined });
    expect(box()).toBeNull();
  });

  it('on a tab that is not a Meet call: the box is disabled and M2 says why', () => {
    setup({ coach: { ...MEET, address: 'other' } });
    expect(box()?.disabled).toBe(true);
    expect(screen.getByText(M2)).toBeTruthy();
  });

  it('on a Meet call, or when the address cannot be read: enabled, and M2 is not shown (R16, T035)', () => {
    setup();
    expect(box()?.disabled).toBe(false);
    expect(screen.queryByText(M2)).toBeNull();
    cleanup();
    setup({ coach: { ...MEET, address: 'unknown' } });
    expect(box()?.disabled).toBe(false);
    expect(screen.queryByText(M2)).toBeNull();
  });

  it('hands the notes control to the caller with whether the box is ticked', () => {
    const notes = vi.fn((ticked: boolean) => <p>{ticked ? 'notes (Coach ticked)' : 'notes'}</p>);
    setup({ notes });
    expect(screen.getByText('notes')).toBeTruthy();
    fireEvent.click(box()!);
    expect(screen.getByText('notes (Coach ticked)')).toBeTruthy();
  });

  it('is unticked again after a meeting, and a ticked box does not survive the meeting it started', () => {
    const { view, all } = setup();
    fireEvent.click(box()!);
    expect(box()?.checked).toBe(true);
    view.rerender(<StartControls {...all} running />);
    expect(box()).toBeNull();
    view.rerender(<StartControls {...all} running={false} />);
    expect(box()?.checked).toBe(false);
  });

  it('a box that was ticked is dropped when Coach stops being available or the tab stops being a Meet call', () => {
    const { view, all } = setup();
    fireEvent.click(box()!);
    view.rerender(<StartControls {...all} coach={{ ...MEET, address: 'other' }} />);
    expect(box()?.checked).toBe(false);
    view.rerender(<StartControls {...all} coach={MEET} />);
    expect(box()?.checked).toBe(false);
  });
});

// Decision 133 (owner 2026-11-27, "(a) Follow my setting exactly"): Coach has no consent step of its own. Start shows
// the ordinary reminder when the setting is on, once, and nothing when it is off; `confirmedAt` is when Start went ahead.
describe('Start with Coach follows the reminder setting (FR-011, FR-012, decision 133)', () => {
  it('with the reminder setting off and Coach ticked, Start asks nothing and starts with Coach and the time', async () => {
    const { api, onChanged, onStarted } = setup({ consentReminder: false });
    fireEvent.click(box()!);
    pressStart();
    expect(dialog()).toBeNull();
    await waitFor(() => expect(api.start).toHaveBeenCalledTimes(1));
    expect(api.start).toHaveBeenCalledWith({ kind: 'auto' }, { confirmedAt: NOW });
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(onStarted).toHaveBeenCalledWith('m9');
  });

  it('with the reminder setting on and Coach ticked, the ordinary reminder shows once, with nothing coach-specific', () => {
    const { api } = setup({ consentReminder: true });
    fireEvent.click(box()!);
    pressStart();
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    expect(dialog()!.getAttribute('aria-label')).toBe('Consent reminder');
    expect(dialog()!.textContent).toMatch(K1);
    expect(within(dialog()!).queryByRole('checkbox')).toBeNull();
    expect(dialog()!.textContent).not.toMatch(/OpenAI|Anthropic|notes are sent|I asked/);
    expect(api.start).not.toHaveBeenCalled();
  });

  it('acknowledging the ordinary reminder starts once, with Coach and the moment Start went ahead', async () => {
    let clock = 1;
    const { api, onStarted } = setup({ consentReminder: true, now: () => clock++ });
    fireEvent.click(box()!);
    pressStart();
    clock = NOW;
    fireEvent.click(acknowledge());
    await waitFor(() => expect(api.start).toHaveBeenCalledTimes(1));
    expect(api.start).toHaveBeenCalledWith({ kind: 'auto' }, { confirmedAt: NOW });
    await waitFor(() => expect(onStarted).toHaveBeenCalledWith('m9'));
    expect(dialog()).toBeNull();
  });

  it('Cancel, and Escape, on the reminder start nothing', async () => {
    const { api } = setup({ consentReminder: true });
    fireEvent.click(box()!);
    pressStart();
    fireEvent.click(within(dialog()!).getByRole('button', { name: 'Cancel' }));
    expect(dialog()).toBeNull();
    pressStart();
    fireEvent.keyDown(dialog()!, { key: 'Escape' });
    expect(dialog()).toBeNull();
    await Promise.resolve();
    expect(api.start).not.toHaveBeenCalled();
  });

  it('Start without the box ticked is as before: nothing with the reminder off, the reminder with it on; start has no Coach', async () => {
    const { api } = setup({ consentReminder: false });
    pressStart();
    expect(dialog()).toBeNull();
    await waitFor(() => expect(api.start).toHaveBeenCalledWith({ kind: 'auto' }));
    expect(api.start.mock.calls[0]).toHaveLength(1);
    cleanup();
    const on = setup({ consentReminder: true });
    pressStart();
    expect(dialog()!.textContent).toMatch(K1);
    fireEvent.click(acknowledge());
    await waitFor(() => expect(on.api.start).toHaveBeenCalledTimes(1));
    expect(on.api.start.mock.calls[0]).toHaveLength(1);
  });

  it('the language chosen goes with it', async () => {
    const { api } = setup();
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'eng' } });
    fireEvent.click(box()!);
    pressStart();
    await waitFor(() => expect(api.start).toHaveBeenCalledWith({ kind: 'fixed', code: 'eng' }, { confirmedAt: NOW }));
  });

  it('is cancelled when the panel leaves the main view', () => {
    const { view, all } = setup({ consentReminder: true });
    fireEvent.click(box()!);
    pressStart();
    expect(dialog()).not.toBeNull();
    view.rerender(<StartControls {...all} active={false} />);
    expect(dialog()).toBeNull();
  });
});

describe('a refused Start (contracts/coach-messages.md; M2, S9, S10)', () => {
  async function refused(error: 'coach-not-meet' | 'coach-unavailable', props: Partial<StartControlsProps> = {}) {
    const f = setup(props, { ok: false, error });
    fireEvent.click(box()!);
    await act(() => {
      pressStart();
      return Promise.resolve();
    });
    return f;
  }

  it('coach-not-meet says M2, as the line the box would have shown', async () => {
    await refused('coach-not-meet', { coach: { ...MEET, address: 'unknown' } });
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', M2);
  });

  it('coach-unavailable says which is missing, with the existing lines S9 and S10', async () => {
    await refused('coach-unavailable', { coach: { ...MEET, missing: 'checklist' } });
    expect((await screen.findByRole('alert')).textContent).toBe('Add a checklist to use Coach.');
    cleanup();
    await refused('coach-unavailable', { coach: { ...MEET, provider: 'anthropic', missing: 'key' } });
    expect((await screen.findByRole('alert')).textContent).toBe('Add an Anthropic key to use Coach.');
  });

  it('coach-unavailable the panel still cannot place says the general Start-failure text, as for an offscreen failure', async () => {
    const { api } = await refused('coach-unavailable', { coach: { ...MEET, missing: null } });
    expect(api.start).toHaveBeenCalledTimes(1);
    expect((await screen.findByRole('alert')).textContent).toBe(startErrorMessage('offscreen-failed'));
  });

  it('coach-unavailable waits for the panel to read the checklist and the key again before it says anything', async () => {
    let finish: () => void = () => undefined;
    const onCoachRefused = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const f = await refused('coach-unavailable', { coach: { ...MEET, missing: null }, onCoachRefused });
    expect(screen.queryByRole('alert')).toBeNull();
    f.view.rerender(<StartControls {...f.all} coach={{ ...MEET, missing: 'key' }} onCoachRefused={onCoachRefused} />);
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    expect((await screen.findByRole('alert')).textContent).toBe('Add an OpenAI key to use Coach.');
  });

  it('tells the panel, so it can read the checklist again', async () => {
    const onCoachRefused = vi.fn();
    await refused('coach-unavailable', { onCoachRefused });
    expect(onCoachRefused).toHaveBeenCalledWith('coach-unavailable');
  });
});

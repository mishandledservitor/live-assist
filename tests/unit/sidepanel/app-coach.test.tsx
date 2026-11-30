// 023 T024 (FR-028; contracts/coach-ui.md "Surfaces"): the strip sits between the status line and the transcript for a
// meeting with a coach record, and nowhere else; with no view the panel renders exactly as without Coach.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoachView } from '@/core/coach/view';
import { initialStatus, reduceStatus } from '@/core/status/status';
import type { Meeting, TranscriptSegment } from '@/core/transcript/model';
import { App } from '@/entrypoints/sidepanel/App';
import { saveBlob } from '@/entrypoints/sidepanel/save-file';
import { storedCoachRecord, storedMeeting, storedSegment } from '../../support/stored-meetings';
import { coachViewFixture, fakeCoachApi } from './fake-coach-api';
import { fakeMeetingApi } from './fake-meeting-api';
import { fakeSettingsApi } from './fake-settings-api';
import { fakeTranscriptsApi } from './fake-transcripts-api';

vi.mock('@/entrypoints/sidepanel/save-file', async (original) => ({
  ...(await original<typeof import('@/entrypoints/sidepanel/save-file')>()),
  saveBlob: vi.fn(),
}));
const saved = vi.mocked(saveBlob);

beforeEach(() => saved.mockClear());
afterEach(cleanup);

const ready = () => fakeSettingsApi({ userName: 'Alex', firstRunComplete: true }, 'a1b2').api;
const lines = (id = 'm1'): TranscriptSegment[] => [
  storedSegment(id, 0, { text: 'First line.' }),
  storedSegment(id, 1, { text: 'Second line.' }),
];

/** A running meeting: the live port is driven by the test. */
function running(coach: CoachView | null, over: { segments?: TranscriptSegment[] } = {}) {
  let emit: (e: unknown) => void = () => undefined;
  const meeting: Meeting = storedMeeting({ endedAt: null, endReason: null });
  const fake = fakeMeetingApi({ meeting, segments: lines() });
  const meetings = {
    ...fake.api,
    connect: vi.fn((onEvent: (e: unknown) => void) => {
      emit = onEvent;
      return () => undefined;
    }),
  };
  const status = reduceStatus(initialStatus(), { type: 'capture', state: 'starting' });
  const snapshot = (view: CoachView | null) =>
    emit({
      type: 'live/snapshot',
      meeting,
      segments: over.segments ?? lines(),
      partials: [],
      status,
      ...(view ? { coach: view } : {}),
    });
  return { meetings, snapshot, emit: (e: unknown) => emit(e), coach };
}

describe('App: the coach strip (FR-028)', () => {
  it('sits between the status line and the transcript while a meeting with a record runs', async () => {
    const r = running(coachViewFixture());
    const { api } = fakeCoachApi();
    render(<App api={ready()} meetings={r.meetings} coach={api} />);
    await waitFor(() => expect(r.meetings.connect).toHaveBeenCalled());
    act(() => r.snapshot(coachViewFixture()));
    const status = screen.getByRole('region', { name: 'Status' });
    const strip = screen.getByRole('region', { name: 'Coach' });
    const transcript = screen.getByRole('region', { name: 'Transcript' });
    expect(status.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(strip.compareDocumentPosition(transcript) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(strip.parentElement).toBe(status.parentElement);
    expect(screen.getAllByRole('region', { name: 'Coach' })).toHaveLength(1);
  });

  it('follows each live/coach after the snapshot', async () => {
    const r = running(null);
    const { api } = fakeCoachApi();
    render(<App api={ready()} meetings={r.meetings} coach={api} />);
    await waitFor(() => expect(r.meetings.connect).toHaveBeenCalled());
    act(() => r.snapshot(null));
    expect(screen.queryByRole('region', { name: 'Coach' })).toBeNull();
    act(() => r.emit({ type: 'live/coach', meetingId: 'm1', view: coachViewFixture({ answered: 7 }) }));
    expect(within(screen.getByRole('region', { name: 'Coach' })).getByText('7 of 360 checks')).toBeTruthy();
  });

  it('unticking in the strip sends coach/set for the running meeting over the live port', async () => {
    const r = running(coachViewFixture());
    const { api } = fakeCoachApi();
    render(<App api={ready()} meetings={r.meetings} coach={api} />);
    await waitFor(() => expect(r.meetings.connect).toHaveBeenCalled());
    act(() => r.snapshot(coachViewFixture()));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Coach' }));
    await waitFor(() => expect(api.set).toHaveBeenCalledWith('m1', false, { live: true }));
  });

  it('a time link scrolls the transcript to its line and highlights it', async () => {
    const r = running(null);
    const { api } = fakeCoachApi();
    render(<App api={ready()} meetings={r.meetings} coach={api} />);
    await waitFor(() => expect(r.meetings.connect).toHaveBeenCalled());
    const segs = lines();
    const view = coachViewFixture({
      groups: [
        {
          name: null,
          items: [
            {
              id: 'a',
              label: 'Alpha',
              state: 'done',
              next: false,
              atMs: 2000,
              lineId: segs[1]!.id,
              overdueMinute: null,
            },
          ],
        },
      ],
    });
    act(() => r.snapshot(view));
    fireEvent.click(screen.getByRole('link', { name: 'done at 00:02' }));
    const line = document.querySelector(`[data-segment-id="${CSS.escape(segs[1]!.id)}"]`)!;
    expect(line.classList.contains('line-cited')).toBe(true);
  });

  it('the status line gets the Coach dot while the meeting runs, and Try again retries over the live port', async () => {
    const r = running(null);
    const { api } = fakeCoachApi();
    render(<App api={ready()} meetings={r.meetings} coach={api} />);
    await waitFor(() => expect(r.meetings.connect).toHaveBeenCalled());
    act(() => r.snapshot(coachViewFixture()));
    expect(
      within(screen.getByRole('region', { name: 'Status' })).getByText('Coach: on, sending to OpenAI'),
    ).toBeTruthy();
    act(() =>
      r.emit({
        type: 'live/coach',
        meetingId: 'm1',
        view: coachViewFixture({ status: 'waiting-for-you', paused: { reason: 'billing', retry: true } }),
      }),
    );
    fireEvent.click(within(screen.getByRole('region', { name: 'Status' })).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(api.retry).toHaveBeenCalledWith('m1', { live: true }));
  });

  it('Dismiss, They agreed and Dealt with reach the api for the running meeting, over the live port', async () => {
    const r = running(null);
    const { api } = fakeCoachApi();
    render(<App api={ready()} meetings={r.meetings} coach={api} />);
    await waitFor(() => expect(r.meetings.connect).toHaveBeenCalled());
    const view = coachViewFixture({
      status: 'hold',
      slip: { entry: 'e', label: 'Slip label', correct: null, lineId: 'm1:mixed:1', atMs: 2000 },
      slipCount: 1,
      doubts: [{ key: 'm1:mixed:1 words', text: 'A doubt', lineId: 'm1:mixed:1', atMs: 2000, dealtWith: false }],
    });
    act(() => r.snapshot(view));
    const strip = within(screen.getByRole('region', { name: 'Coach' }));
    fireEvent.click(strip.getByRole('button', { name: 'Dismiss' }));
    fireEvent.click(strip.getByRole('button', { name: 'They agreed' }));
    fireEvent.click(strip.getByRole('button', { name: 'Doubts: 1' }));
    fireEvent.click(strip.getByRole('button', { name: 'Dealt with' }));
    await waitFor(() => expect(api.doubt).toHaveBeenCalled());
    expect(api.dismissSlip).toHaveBeenCalledWith('m1', { live: true });
    expect(api.ruling).toHaveBeenCalledWith('m1', 'agreed', { live: true });
    expect(api.doubt).toHaveBeenCalledWith('m1', 'm1:mixed:1 words', true, { live: true });
  });

  it('a stopped meeting shows the strip from coach/view', async () => {
    const view = coachViewFixture({ status: 'ended' });
    const { api } = fakeCoachApi({ views: { m1: view } });
    const meetings = fakeMeetingApi({ meeting: storedMeeting(), segments: lines() });
    render(<App api={ready()} meetings={meetings.api} coach={api} />);
    expect(await screen.findByRole('region', { name: 'Coach' })).toBeTruthy();
    expect(api.view).toHaveBeenCalledWith('m1');
  });
});

describe('App: no coach, no change (FR-028, with Coach off the panel renders as before)', () => {
  it('a running meeting with no record has no strip and no Coach dot', async () => {
    const r = running(null);
    const { api } = fakeCoachApi();
    render(<App api={ready()} meetings={r.meetings} coach={api} />);
    await waitFor(() => expect(r.meetings.connect).toHaveBeenCalled());
    act(() => r.snapshot(null));
    expect(screen.queryByRole('region', { name: 'Coach' })).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Status' })).queryByText('Coach')).toBeNull();
  });

  it('a stopped meeting with no record has no strip', async () => {
    const { api } = fakeCoachApi();
    const meetings = fakeMeetingApi({ meeting: storedMeeting(), segments: lines() });
    render(<App api={ready()} meetings={meetings.api} coach={api} />);
    await screen.findByRole('button', { name: 'Download transcript' });
    await waitFor(() => expect(api.view).toHaveBeenCalled());
    expect(screen.queryByRole('region', { name: 'Coach' })).toBeNull();
  });

  it('the page is the same, to the character, with a coach api that has no view as with none, running and stopped', async () => {
    const html = async (withCoach: boolean, live: boolean) => {
      cleanup();
      const { api } = fakeCoachApi();
      if (live) {
        const r = running(null);
        render(<App api={ready()} meetings={r.meetings} {...(withCoach ? { coach: api } : {})} />);
        await waitFor(() => expect(r.meetings.connect).toHaveBeenCalled());
        act(() => r.snapshot(null));
      } else {
        const meetings = fakeMeetingApi({ meeting: storedMeeting(), segments: lines() });
        render(<App api={ready()} meetings={meetings.api} {...(withCoach ? { coach: api } : {})} />);
        await screen.findByRole('button', { name: 'Download transcript' });
      }
      // 023 T021: with a CoachApi Settings has its Coach group (one heading and one tick box, FR-001), the one thing Coach
      // adds with its setting off; coach-off-as-before.test.tsx compares the rest against baselines taken before the feature.
      document.querySelector('#settings-coach')?.closest('section')?.remove();
      // React's generated ids count up across renders: they name no content.
      return document.body.innerHTML.replace(/_r_[0-9a-z]+_/g, '_r_');
    };
    for (const live of [true, false]) expect(await html(true, live)).toBe(await html(false, live));
  });

  it('without a coach api the panel never asks for a coach view', async () => {
    const view = coachViewFixture({ status: 'ended' });
    const { api } = fakeCoachApi({ views: { m1: view } });
    const meetings = fakeMeetingApi({ meeting: storedMeeting(), segments: lines() });
    render(<App api={ready()} meetings={meetings.api} />);
    await screen.findByRole('button', { name: 'Download transcript' });
    expect(api.view).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Coach' })).toBeNull();
  });
});

describe('App: Start with a coach record', () => {
  it('reads the record once Start succeeds, so the strip draws before the first beat, and calls nothing else', async () => {
    const meeting: Meeting = storedMeeting({ id: 'm-new', endedAt: null, endReason: null });
    const fake = fakeMeetingApi(null);
    let emit: (e: unknown) => void = () => undefined;
    const meetings = {
      ...fake.api,
      connect: vi.fn((onEvent: (e: unknown) => void) => {
        emit = onEvent;
        return () => undefined;
      }),
    };
    const { api } = fakeCoachApi({ views: { 'm-new': coachViewFixture({ meetingId: 'm-new', answered: 0 }) } });
    const transcripts = fakeTranscriptsApi([{ meeting, segments: lines('m-new'), coach: storedCoachRecord('m-new') }]);
    const settings = fakeSettingsApi({ userName: 'Alex', firstRunComplete: true, consentReminder: false }, 'a1b2').api;
    render(<App api={settings} meetings={meetings} coach={api} transcripts={transcripts.api} />);
    await waitFor(() => expect(meetings.connect).toHaveBeenCalled());
    fireEvent.click(await screen.findByRole('button', { name: /^start$/i }));
    await waitFor(() => expect(api.view).toHaveBeenCalledWith('m-new'));
    // The meeting is now running, but the live port has no coach view yet (the first beat is about 15 seconds away).
    const status = reduceStatus(initialStatus(), { type: 'capture', state: 'starting' });
    act(() => emit({ type: 'live/snapshot', meeting, segments: lines('m-new'), partials: [], status }));
    await within(await screen.findByRole('region', { name: 'Coach' })).findByText('0 of 360 checks');
    expect(api.view).toHaveBeenCalledTimes(1);
    for (const call of [api.set, api.ruling, api.doubt, api.dismissSlip, api.retry])
      expect(call).not.toHaveBeenCalled();
  });
});

describe('App: a stored meeting without Coach', () => {
  it('sends the service worker nothing for a meeting that has no coach record, whatever Coach’s setting is', async () => {
    const meeting = storedMeeting();
    const { api } = fakeCoachApi({ views: { m1: coachViewFixture({ status: 'ended' }) } });
    const transcripts = fakeTranscriptsApi([{ meeting, segments: lines() }]);
    const meetings = fakeMeetingApi({ meeting, segments: lines() });
    render(<App api={ready()} meetings={meetings.api} coach={api} transcripts={transcripts.api} />);
    await screen.findByRole('button', { name: 'Download transcript' });
    await waitFor(() => expect(transcripts.api.coachRecord).toHaveBeenCalled());
    await act(() => Promise.resolve());
    expect(api.view).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Coach' })).toBeNull();
  });
});

describe('App: after Stop (T027)', () => {
  it('a closed record has Download coach record in the strip, which saves the coach file and nothing of the transcript', async () => {
    const meeting = storedMeeting();
    const record = storedCoachRecord('m1', { phase: 'ended' });
    const { api } = fakeCoachApi({ views: { m1: coachViewFixture({ status: 'ended' }) } });
    const transcripts = fakeTranscriptsApi([{ meeting, segments: lines(), coach: record }]);
    const meetings = fakeMeetingApi({ meeting, segments: lines() });
    render(<App api={ready()} meetings={meetings.api} coach={api} transcripts={transcripts.api} />);
    const strip = await screen.findByRole('region', { name: 'Coach' });
    fireEvent.click(await within(strip).findByRole('button', { name: 'Download coach record' }));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(saved.mock.calls[0]![0]).toBe('Meeting — 07-10-2026 at 14h30 — Coach.txt');
    expect(saved.mock.calls[0]![1] as string).not.toContain('First line.');
  });

  it('while the last check runs there is no download, and a running meeting has none', async () => {
    const meeting = storedMeeting();
    const { api } = fakeCoachApi({ views: { m1: coachViewFixture({ status: 'closing' }) } });
    const transcripts = fakeTranscriptsApi([{ meeting, segments: lines(), coach: storedCoachRecord('m1') }]);
    const meetings = fakeMeetingApi({ meeting, segments: lines() });
    render(<App api={ready()} meetings={meetings.api} coach={api} transcripts={transcripts.api} />);
    const strip = await screen.findByRole('region', { name: 'Coach' });
    expect(strip.textContent).toContain('Checking the last lines.');
    expect(within(strip).queryByRole('button', { name: 'Download coach record' })).toBeNull();
  });
});

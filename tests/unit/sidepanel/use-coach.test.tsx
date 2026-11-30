// 023 T020: the panel's coach state. While a meeting runs the view is the one the live port gives (the snapshot and
// `live/coach`); for a stored meeting it is read with `coach/view`, and read again while the last check runs. A command
// for a running meeting goes over the live port; for a stopped one to the service worker, and its reply becomes the view.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { initialStatus, reduceStatus } from '@/core/status/status';
import type { Meeting } from '@/core/transcript/model';
import { useCoach } from '@/entrypoints/sidepanel/hooks/useCoach';
import { useLive, type LiveApi } from '@/entrypoints/sidepanel/hooks/useLive';
import { coachViewFixture, fakeCoachApi } from './fake-coach-api';

afterEach(cleanup);

const meeting = (over: Partial<Meeting> = {}): Meeting => ({
  id: 'm1',
  startedAt: 1,
  endedAt: null,
  endReason: null,
  source: { url: 'https://meet.google.com/x', title: 'Call', platform: 'generic' },
  languageMode: { kind: 'auto' },
  userName: 'Alex',
  speakerRenames: {},
  schemaVersion: 1,
  ...over,
});

type Input = Parameters<typeof useCoach>[1];
const runningInput = (over: Partial<Input> = {}): Input => ({
  meeting: meeting(),
  connected: true,
  coach: null,
  ...over,
});

describe('useCoach: a running meeting', () => {
  it('shows the view the live port gave, and asks the service worker for nothing', () => {
    const { api } = fakeCoachApi();
    const view = coachViewFixture();
    const { result } = renderHook(() => useCoach(api, runningInput({ coach: view })));
    expect(result.current.view).toEqual(view);
    expect(api.view).not.toHaveBeenCalled();
  });

  it('shows nothing when the live port has no view, and ignores a view of another meeting', () => {
    const { api } = fakeCoachApi();
    const none = renderHook(() => useCoach(api, runningInput()));
    expect(none.result.current.view).toBeNull();
    const foreign = coachViewFixture({ meetingId: 'other' });
    const other = renderHook(() => useCoach(api, runningInput({ coach: foreign })));
    expect(other.result.current.view).toBeNull();
  });

  it('follows each new view', () => {
    const { api } = fakeCoachApi();
    const first = coachViewFixture({ answered: 1 });
    const second = coachViewFixture({ answered: 2 });
    const { result, rerender } = renderHook((p: Input) => useCoach(api, p), {
      initialProps: runningInput({ coach: first }),
    });
    rerender(runningInput({ coach: second }));
    expect(result.current.view?.answered).toBe(2);
  });

  it('a snapshot with no coach view takes the held view away, as it does in useLive', () => {
    const { api } = fakeCoachApi();
    const { result, rerender } = renderHook((p: Input) => useCoach(api, p), {
      initialProps: runningInput({ coach: coachViewFixture({ answered: 3 }) }),
    });
    expect(result.current.view?.answered).toBe(3);
    rerender(runningInput({ coach: null }));
    expect(result.current.view).toBeNull();
  });

  it('sends a command over the live port and leaves the view to arrive there', async () => {
    const { api } = fakeCoachApi();
    const view = coachViewFixture();
    const { result } = renderHook(() => useCoach(api, runningInput({ coach: view })));
    await act(() => result.current.set(false));
    await act(() => result.current.ruling('agreed'));
    await act(() => result.current.doubt('k1', true));
    await act(() => result.current.dismissSlip());
    await act(() => result.current.retry());
    expect(api.set).toHaveBeenCalledWith('m1', false, { live: true });
    expect(api.ruling).toHaveBeenCalledWith('m1', 'agreed', { live: true });
    expect(api.doubt).toHaveBeenCalledWith('m1', 'k1', true, { live: true });
    expect(api.dismissSlip).toHaveBeenCalledWith('m1', { live: true });
    expect(api.retry).toHaveBeenCalledWith('m1', { live: true });
    expect(result.current.view?.status).toBe('on');
  });

  it('a command whose live post was not possible shows the view the service worker answered with', async () => {
    const off = coachViewFixture({ status: 'off' });
    const { api } = fakeCoachApi();
    api.set.mockResolvedValueOnce(off);
    const view = coachViewFixture();
    const { result } = renderHook(() => useCoach(api, runningInput({ coach: view })));
    await act(() => result.current.set(false));
    expect(result.current.view?.status).toBe('off');
  });

  it('started(): once Start has succeeded the record is read at once, so the strip draws before the first beat, and asks for no request', async () => {
    const view = coachViewFixture({ answered: 0 });
    const { api } = fakeCoachApi({ views: { m1: view } });
    const { result } = renderHook(() => useCoach(api, runningInput(), { recordExists: () => Promise.resolve(true) }));
    expect(result.current.view).toBeNull();
    await act(() => result.current.started('m1'));
    expect(api.view).toHaveBeenCalledExactlyOnceWith('m1');
    expect(result.current.view).toEqual(view);
    for (const call of [api.set, api.ruling, api.doubt, api.dismissSlip, api.retry])
      expect(call).not.toHaveBeenCalled();
  });

  it('started(): a meeting that has no coach record is not asked about, and the port view that follows replaces the read one', async () => {
    const { api } = fakeCoachApi({ views: { m1: coachViewFixture({ answered: 0 }) } });
    const none = renderHook(() => useCoach(api, runningInput(), { recordExists: () => Promise.resolve(false) }));
    await act(() => none.result.current.started('m1'));
    expect(api.view).not.toHaveBeenCalled();
    expect(none.result.current.view).toBeNull();
    const some = renderHook((p: Input) => useCoach(api, p, { recordExists: () => Promise.resolve(true) }), {
      initialProps: runningInput(),
    });
    await act(() => some.result.current.started('m1'));
    expect(some.result.current.view?.answered).toBe(0);
    some.rerender(runningInput({ coach: coachViewFixture({ answered: 1 }) }));
    expect(some.result.current.view?.answered).toBe(1);
  });

  it('with no coach api there is no view and no call', () => {
    const view = coachViewFixture();
    const { result } = renderHook(() => useCoach(undefined, runningInput({ coach: view })));
    expect(result.current.view).toBeNull();
  });
});

describe('useCoach: a stored meeting', () => {
  const stored = (over: Partial<Input> = {}): Input => ({
    meeting: meeting({ endedAt: 9 }),
    connected: false,
    coach: null,
    ...over,
  });

  it('reads the view with coach/view', async () => {
    const view = coachViewFixture({ status: 'ended' });
    const { api } = fakeCoachApi({ views: { m1: view } });
    const { result } = renderHook(() => useCoach(api, stored()));
    await waitFor(() => expect(result.current.view).toEqual(view));
    expect(api.view).toHaveBeenCalledWith('m1');
  });

  it('shows nothing for a meeting with no record, and reads again for another meeting', async () => {
    const { api, setView } = fakeCoachApi();
    const { result, rerender } = renderHook((p: Input) => useCoach(api, p), { initialProps: stored() });
    await waitFor(() => expect(api.view).toHaveBeenCalledTimes(1));
    expect(result.current.view).toBeNull();
    setView(coachViewFixture({ meetingId: 'm2', status: 'ended' }));
    rerender(stored({ meeting: meeting({ id: 'm2', endedAt: 9 }) }));
    await waitFor(() => expect(result.current.view?.meetingId).toBe('m2'));
  });

  it('never shows the view of a meeting that is no longer the one shown', async () => {
    const { api } = fakeCoachApi({ views: { m1: coachViewFixture({ status: 'ended' }) } });
    const { result, rerender } = renderHook((p: Input) => useCoach(api, p), { initialProps: stored() });
    await waitFor(() => expect(result.current.view).not.toBeNull());
    rerender(stored({ meeting: meeting({ id: 'm9', endedAt: 9 }) }));
    expect(result.current.view).toBeNull();
  });

  it('reads the stored view again at once when a meeting that was running stops, and keeps the last live view until it lands', async () => {
    const live = coachViewFixture({ answered: 4 });
    const ended = coachViewFixture({ status: 'ended', answered: 5 });
    const { api } = fakeCoachApi({ views: { m1: ended } });
    const { result, rerender } = renderHook((p: Input) => useCoach(api, p), {
      initialProps: runningInput({ coach: live }),
    });
    expect(api.view).not.toHaveBeenCalled();
    rerender(stored({ coach: live }));
    expect(result.current.view?.answered).toBe(4);
    await waitFor(() => expect(result.current.view?.answered).toBe(5));
  });

  it('reads again every poll interval while the last check runs, and stops once the record is closed', async () => {
    vi.useFakeTimers();
    try {
      const closing = coachViewFixture({ status: 'closing' });
      const ended = coachViewFixture({ status: 'ended' });
      const { api } = fakeCoachApi({ views: { m1: closing } });
      const { result } = renderHook(() => useCoach(api, stored(), { pollMs: 1000 }));
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(result.current.view?.status).toBe('closing');
      api.view.mockResolvedValue(ended);
      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(result.current.view?.status).toBe('ended');
      const calls = api.view.mock.calls.length;
      await act(() => vi.advanceTimersByTimeAsync(5000));
      expect(api.view.mock.calls.length).toBe(calls);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a stored meeting with no coach record is never asked about: no coach/view, so nothing happens in the worker', async () => {
    const { api } = fakeCoachApi({ views: { m1: coachViewFixture({ status: 'ended' }) } });
    const recordExists = vi.fn(() => Promise.resolve(false));
    const { result } = renderHook(() => useCoach(api, stored(), { recordExists }));
    await waitFor(() => expect(recordExists).toHaveBeenCalledWith('m1'));
    await act(() => Promise.resolve());
    expect(api.view).not.toHaveBeenCalled();
    expect(result.current.view).toBeNull();
  });

  it('a stored meeting with a coach record is read, and a record that cannot be checked is not asked about', async () => {
    const view = coachViewFixture({ status: 'ended' });
    const { api } = fakeCoachApi({ views: { m1: view } });
    const { result } = renderHook(() => useCoach(api, stored(), { recordExists: () => Promise.resolve(true) }));
    await waitFor(() => expect(result.current.view).toEqual(view));
    const failing = fakeCoachApi({ views: { m1: view } });
    renderHook(() => useCoach(failing.api, stored(), { recordExists: () => Promise.reject(new Error('no db')) }));
    await act(() => Promise.resolve());
    expect(failing.api.view).not.toHaveBeenCalled();
  });

  it('a slow command reply for one meeting never replaces the view of the meeting shown now', async () => {
    const first = coachViewFixture({ status: 'ended', answered: 1 });
    const second = coachViewFixture({ meetingId: 'm2', status: 'ended', answered: 2 });
    const { api } = fakeCoachApi({ views: { m1: first, m2: second } });
    let release: (v: ReturnType<typeof coachViewFixture>) => void = () => undefined;
    api.dismissSlip.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    const { result, rerender } = renderHook((p: Input) => useCoach(api, p), { initialProps: stored() });
    await waitFor(() => expect(result.current.view?.answered).toBe(1));
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = result.current.dismissSlip();
    });
    rerender(stored({ meeting: meeting({ id: 'm2', endedAt: 9 }) }));
    await waitFor(() => expect(result.current.view?.meetingId).toBe('m2'));
    await act(async () => {
      release(coachViewFixture({ status: 'ended', answered: 99 }));
      await pending;
    });
    expect(result.current.view?.meetingId).toBe('m2');
    expect(result.current.view?.answered).toBe(2);
  });

  it('a meeting that has just stopped is read until its record is closed: running, then closing, then ended', async () => {
    vi.useFakeTimers();
    try {
      const { api } = fakeCoachApi();
      api.view
        .mockResolvedValueOnce(coachViewFixture({ status: 'on' }))
        .mockResolvedValueOnce(coachViewFixture({ status: 'closing' }))
        .mockResolvedValue(coachViewFixture({ status: 'ended' }));
      const { result } = renderHook(() => useCoach(api, stored(), { pollMs: 1000 }));
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(result.current.view?.status).toBe('on');
      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(result.current.view?.status).toBe('closing');
      await act(() => vi.advanceTimersByTimeAsync(1000));
      expect(result.current.view?.status).toBe('ended');
      const calls = api.view.mock.calls.length;
      await act(() => vi.advanceTimersByTimeAsync(5000));
      expect(api.view.mock.calls.length).toBe(calls);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops reading a stored meeting whose record never closes, after a bounded time', async () => {
    vi.useFakeTimers();
    try {
      const { api } = fakeCoachApi({ views: { m1: coachViewFixture({ status: 'on' }) } });
      renderHook(() => useCoach(api, stored(), { pollMs: 1000 }));
      await act(() => vi.advanceTimersByTimeAsync(0));
      await act(() => vi.advanceTimersByTimeAsync(120_000));
      const calls = api.view.mock.calls.length;
      expect(calls).toBeGreaterThan(5);
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      expect(api.view.mock.calls.length).toBe(calls);
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends a command for a stopped meeting to the service worker and shows the reply', async () => {
    const ended = coachViewFixture({ status: 'ended' });
    const changed = coachViewFixture({ status: 'ended', slipCount: 0, doubts: [] });
    const { api } = fakeCoachApi({ views: { m1: ended } });
    const { result } = renderHook(() => useCoach(api, stored()));
    await waitFor(() => expect(result.current.view).not.toBeNull());
    api.dismissSlip.mockResolvedValueOnce({ ...changed, slipCount: 3 });
    await act(() => result.current.dismissSlip());
    expect(api.dismissSlip).toHaveBeenCalledWith('m1', { live: false });
    expect(result.current.view?.slipCount).toBe(3);
  });

  it('a meeting that just stopped but whose view is closing is no longer addressed over the live port', async () => {
    const { api } = fakeCoachApi({ views: { m1: coachViewFixture({ status: 'closing' }) } });
    const closing = coachViewFixture({ status: 'closing' });
    // Still running by its meeting's own fields (no endedAt), whose record has moved to closing: not addressed over the port.
    const { result } = renderHook(() => useCoach(api, runningInput({ coach: closing })));
    await act(() => result.current.doubt('k1', true));
    expect(api.doubt).toHaveBeenCalledWith('m1', 'k1', true, { live: false });
  });
});

describe('useLive passes the coach events on', () => {
  function liveApi() {
    const ports: { emit: (e: unknown) => void }[] = [];
    const api: LiveApi = {
      connect: vi.fn((onEvent: (e: unknown) => void) => {
        ports.push({ emit: onEvent });
        return () => undefined;
      }),
      latestStored: vi.fn(() => Promise.resolve(null)),
    };
    return { api, ports };
  }
  const status = reduceStatus(initialStatus(), { type: 'capture', state: 'starting' });

  it("takes the snapshot's view and each live/coach after it, and ignores a view of another meeting", () => {
    const { api, ports } = liveApi();
    const { result } = renderHook(() => useLive(api));
    const first = coachViewFixture({ answered: 1 });
    act(() =>
      ports[0]!.emit({ type: 'live/snapshot', meeting: meeting(), segments: [], partials: [], status, coach: first }),
    );
    expect(result.current.coach).toEqual(first);
    const second = coachViewFixture({ answered: 2 });
    act(() => ports[0]!.emit({ type: 'live/coach', meetingId: 'm1', view: second }));
    expect(result.current.coach).toEqual(second);
    act(() =>
      ports[0]!.emit({ type: 'live/coach', meetingId: 'zz', view: coachViewFixture({ meetingId: 'zz', answered: 9 }) }),
    );
    expect(result.current.coach?.answered).toBe(2);
  });

  it('has no view for a snapshot without one, and a later snapshot without one clears the view', () => {
    const { api, ports } = liveApi();
    const { result } = renderHook(() => useLive(api));
    act(() => ports[0]!.emit({ type: 'live/snapshot', meeting: meeting(), segments: [], partials: [], status }));
    expect(result.current.coach).toBeNull();
    act(() => ports[0]!.emit({ type: 'live/coach', meetingId: 'm1', view: coachViewFixture() }));
    expect(result.current.coach).not.toBeNull();
    act(() => ports[0]!.emit({ type: 'live/snapshot', meeting: meeting(), segments: [], partials: [], status }));
    expect(result.current.coach).toBeNull();
  });
});

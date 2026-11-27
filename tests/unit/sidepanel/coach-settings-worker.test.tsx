// 023 T021, T023 (FR-005, FR-058, SC-011; research R11): no checklist pattern runs on the panel's main thread. The
// import goes through the real `checkChecklistFile`, whose `Worker` is a stand-in that answers at once without running
// anything; the file holds a pattern that would hang a thread that ran it, and the test watches every `RegExp` the main
// thread makes while the file is imported.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Settings as SettingsPanel } from '@/entrypoints/sidepanel/components/Settings';
import { fakeCoachApi } from './fake-coach-api';
import { fakeSettingsApi } from './fake-settings-api';

const SLOW_PATTERN = '(\\w+\\s?)+$';
const FILE = JSON.stringify({
  version: 1,
  name: 'Slow',
  items: [{ id: 'a', label: 'A', description: 'a' }],
  neverSay: [{ id: 'x', label: 'X', pattern: SLOW_PATTERN }],
});

const spawned: { url: string; messages: unknown[] }[] = [];
const constructed: string[] = [];
const RealRegExp = RegExp;

beforeEach(() => {
  spawned.length = 0;
  constructed.length = 0;
  class FakeWorker {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror: unknown = null;
    private readonly record: { url: string; messages: unknown[] };
    constructor(url: URL | string) {
      this.record = { url: String(url), messages: [] };
      spawned.push(this.record);
    }
    postMessage(m: unknown) {
      this.record.messages.push(m);
      queueMicrotask(() => this.onmessage?.({ data: { type: 'done', result: { ok: true } } }));
    }
    terminate() {}
  }
  vi.stubGlobal('Worker', FakeWorker);
  // Everything the main thread builds from a string is noted; a pattern from the file is the thing under watch.
  vi.stubGlobal(
    'RegExp',
    new Proxy(RealRegExp, {
      construct(target, args: [string | RegExp, string?], newTarget) {
        if (typeof args[0] === 'string') constructed.push(args[0]);
        return Reflect.construct(target, args, newTarget) as RegExp;
      },
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

describe('importing a checklist (no pattern on the panel thread)', () => {
  it('posts the file to the panel worker, sends it on when the worker passes it, and builds no pattern itself', async () => {
    const f = fakeSettingsApi({ userName: 'Alex', firstRunComplete: true, coach: { enabled: true } }, 'a1b2');
    const coach = fakeCoachApi();
    render(
      <SettingsPanel
        api={f.api}
        loaded={{ settings: f.state.settings, keyHint: f.state.keyHint, chatKeyHints: f.state.chatKeyHints }}
        onChange={vi.fn()}
        coach={coach.api}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    const group = screen.getByRole('region', { name: 'Coach' });
    const input = group.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File([FILE], 'slow.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: () => Promise.resolve(FILE) });
    constructed.length = 0;
    await act(async () => {
      fireEvent.change(input, { target: { files: [file] } });
      await Promise.resolve();
    });
    await waitFor(() => expect(coach.api.importChecklist).toHaveBeenCalledWith('slow.json', FILE));
    expect(spawned).toHaveLength(1);
    expect(spawned[0]!.url).toContain('checklist-check.worker');
    expect(spawned[0]!.messages).toEqual([{ type: 'check', fileName: 'slow.json', text: FILE }]);
    expect(constructed).not.toContain(SLOW_PATTERN);
    expect(within(group).getByText(/slow\.json · 1 points · imported/)).toBeTruthy();
  });

  it('a file the worker refuses is never sent on and builds no pattern either', async () => {
    vi.stubGlobal(
      'Worker',
      class {
        onmessage: ((e: { data: unknown }) => void) | null = null;
        onerror: unknown = null;
        postMessage() {
          queueMicrotask(() =>
            this.onmessage?.({ data: { type: 'done', result: { ok: false, errors: ['neverSay[0]: too slow.'] } } }),
          );
        }
        terminate() {}
      },
    );
    const f = fakeSettingsApi({ userName: 'Alex', firstRunComplete: true, coach: { enabled: true } }, 'a1b2');
    const coach = fakeCoachApi();
    render(
      <SettingsPanel
        api={f.api}
        loaded={{ settings: f.state.settings, keyHint: f.state.keyHint, chatKeyHints: f.state.chatKeyHints }}
        onChange={vi.fn()}
        coach={coach.api}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    const group = screen.getByRole('region', { name: 'Coach' });
    const file = new File([FILE], 'slow.json');
    Object.defineProperty(file, 'text', { value: () => Promise.resolve(FILE) });
    constructed.length = 0;
    await act(async () => {
      fireEvent.change(group.querySelector('input[type="file"]')!, { target: { files: [file] } });
      await Promise.resolve();
    });
    expect(await within(group).findByText('neverSay[0]: too slow.')).toBeTruthy();
    expect(coach.api.importChecklist).not.toHaveBeenCalled();
    expect(constructed).not.toContain(SLOW_PATTERN);
  });
});

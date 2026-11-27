// 023 T021 (FR-001 to FR-007; contracts/coach-ui.md S1 to S12; decisions 130, 131). Settings → Coach: one tick box, off
// by default; on, the checklist control and the two missing lines. The chat provider choice and its key block are the
// existing ones under Questions, shown once whenever Ask or Coach is on. A file is checked in the panel's worker
// (T033) before anything is sent; a refused file lists every problem and stores nothing.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatKeyHintsReply, CoachChecklistInfo } from '@/core/messaging/protocol';
import type { Settings } from '@/core/settings/schema';
import { Settings as SettingsPanel } from '@/entrypoints/sidepanel/components/Settings';
import { checkChecklistFile } from '@/entrypoints/sidepanel/checklist-check';
import { fakeCoachApi } from './fake-coach-api';
import { fakeSettingsApi } from './fake-settings-api';

vi.mock('@/entrypoints/sidepanel/checklist-check', () => ({ checkChecklistFile: vi.fn() }));
const check = vi.mocked(checkChecklistFile);

beforeEach(() => check.mockReset().mockResolvedValue({ ok: true } as never));
afterEach(cleanup);

const IMPORTED = new Date(2026, 10, 27, 12).getTime();
const stored = (over: Partial<NonNullable<CoachChecklistInfo>> = {}): CoachChecklistInfo => ({
  name: 'Discovery call',
  items: 12,
  importedAt: IMPORTED,
  ...over,
});

async function renderSettings(
  opts: {
    coach?: boolean;
    ask?: boolean;
    checklist?: CoachChecklistInfo;
    hints?: ChatKeyHintsReply;
    provider?: 'openai' | 'anthropic';
    withApi?: boolean;
  } = {},
) {
  const initial: Partial<Settings> = {
    userName: 'Alex',
    firstRunComplete: true,
    askEnabled: opts.ask ?? true,
    coach: { enabled: opts.coach ?? false },
  };
  const f = fakeSettingsApi(initial, 'a1b2', opts.hints ?? { anthropic: 'wxyz', openai: 'abcd' });
  if (opts.provider)
    f.state.settings = { ...f.state.settings, chat: { ...f.state.settings.chat, provider: opts.provider } };
  const c = fakeCoachApi({ checklist: opts.checklist ?? null });
  const view = render(
    <SettingsPanel
      api={f.api}
      loaded={{ settings: f.state.settings, keyHint: f.state.keyHint, chatKeyHints: f.state.chatKeyHints }}
      onChange={vi.fn()}
      {...(opts.withApi === false ? {} : { coach: c.api })}
    />,
  );
  // The group reads the stored checklist when it mounts.
  await act(async () => {
    await Promise.resolve();
  });
  return { ...f, coachApi: c.api, setView: c.setView, view };
}

const group = () => screen.getByRole('region', { name: 'Coach' });
const tick = () =>
  within(group()).getByRole<HTMLInputElement>('checkbox', { name: 'Follow a checklist during the call' });
const questions = () => screen.getByRole('region', { name: 'Questions' });
const fileInput = () => group().querySelector<HTMLInputElement>('input[type="file"]')!;
const jsonFile = (name: string, text = '{"version":1}') => new File([text], name, { type: 'application/json' });

const texts = new WeakMap<File, string>();

async function choose(file: File) {
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(texts.get(file) ?? '{"version":1}') });
  await act(async () => {
    fireEvent.change(fileInput(), { target: { files: [file] } });
    await Promise.resolve();
  });
}

describe('Settings → Coach: the switch (FR-001)', () => {
  it('is a group named Coach after Questions, with the tick box unticked and nothing else while it is off', async () => {
    await renderSettings();
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings.indexOf('Coach')).toBe(headings.indexOf('Questions') + 1);
    expect(tick().checked).toBe(false);
    const g = group();
    expect(within(g).queryByRole('button')).toBeNull();
    expect(g.querySelector('input[type="file"]')).toBeNull();
    expect(g.textContent?.replace(/\s+/g, ' ').trim()).toBe('Coach Follow a checklist during the call');
  });

  it('is not drawn at all when the panel has no CoachApi', async () => {
    await renderSettings({ withApi: false });
    expect(screen.queryByRole('region', { name: 'Coach' })).toBeNull();
  });

  it('saves the setting as `coach.enabled` and nothing else: no provider is ever saved (decision 130)', async () => {
    const { api } = await renderSettings();
    fireEvent.click(tick());
    await waitFor(() => expect(api.saveSettings).toHaveBeenCalledWith({ coach: { enabled: true } }));
    expect(api.saveChatSettings).not.toHaveBeenCalled();
    fireEvent.click(tick());
    await waitFor(() => expect(api.saveSettings).toHaveBeenLastCalledWith({ coach: { enabled: false } }));
  });
});

describe('Settings → Coach: what is shown while it is on (FR-002, FR-007)', () => {
  it('with no checklist: the import button and S9; with no key for the chat provider: S10 naming it', async () => {
    await renderSettings({ coach: true, hints: { anthropic: 'wxyz', openai: null } });
    const g = within(group());
    expect(g.getByRole('heading', { name: 'Checklist' })).toBeTruthy();
    expect(g.getByRole('button', { name: 'Import checklist' })).toBeTruthy();
    expect(g.getByText('Add a checklist to use Coach.')).toBeTruthy();
    expect(g.getByText('Add an OpenAI key to use Coach.')).toBeTruthy();
  });

  it('names Anthropic, not Claude, when the chat provider is Anthropic and its key is missing', async () => {
    await renderSettings({ coach: true, provider: 'anthropic', hints: { anthropic: null, openai: 'abcd' } });
    expect(within(group()).getByText('Add an Anthropic key to use Coach.')).toBeTruthy();
  });

  it('says nothing about a key that is there, and nothing about a checklist that is there', async () => {
    await renderSettings({ coach: true, checklist: stored() });
    expect(within(group()).queryByText(/to use Coach/)).toBeNull();
  });

  it('only the missing key is named when the checklist is there', async () => {
    await renderSettings({ coach: true, checklist: stored(), hints: { anthropic: null, openai: null } });
    const g = within(group());
    expect(g.getByText('Add an OpenAI key to use Coach.')).toBeTruthy();
    expect(g.queryByText('Add a checklist to use Coach.')).toBeNull();
  });

  it('says `1 point` for one point and `{n} points` for two or more (S6, ruled 2026-11-27)', async () => {
    await renderSettings({ coach: true, checklist: stored({ items: 1 }) });
    expect(within(group()).getByText('Discovery call · 1 point · imported Nov 27, 2026')).toBeTruthy();
    cleanup();
    await renderSettings({ coach: true, checklist: stored({ items: 2 }) });
    expect(within(group()).getByText('Discovery call · 2 points · imported Nov 27, 2026')).toBeTruthy();
  });

  it('shows the name, the number of points and the date, with Replace and Remove (S6, S7)', async () => {
    await renderSettings({ coach: true, checklist: stored() });
    const g = within(group());
    expect(g.getByText('Discovery call · 12 points · imported Nov 27, 2026')).toBeTruthy();
    expect(g.getByRole('button', { name: 'Replace' })).toBeTruthy();
    expect(g.getByRole('button', { name: 'Remove' })).toBeTruthy();
    expect(g.queryByRole('button', { name: 'Import checklist' })).toBeNull();
  });
});

describe('Settings: the chat provider choice and its key, once, when Ask or Coach is on (decision 131)', () => {
  const choice = () => screen.queryByRole('radiogroup', { name: 'Answers from' });
  const keyHeading = () => screen.queryAllByRole('heading', { name: 'OpenAI key' });
  const keeps = () => screen.queryByText('What OpenAI keeps', { selector: 'summary' });
  const model = () => screen.queryByRole('combobox', { name: 'Model' });

  it('Ask on, Coach off: as before (provider, model, key, what it keeps)', async () => {
    await renderSettings({ ask: true, coach: false });
    expect(choice()).toBeTruthy();
    expect(model()).toBeTruthy();
    expect(keyHeading()).toHaveLength(1);
    expect(keeps()).toBeTruthy();
  });

  it('Ask off, Coach off: none of them', async () => {
    await renderSettings({ ask: false, coach: false });
    expect(choice()).toBeNull();
    expect(model()).toBeNull();
    expect(keyHeading()).toHaveLength(0);
    expect(keeps()).toBeNull();
  });

  it('Ask off, Coach on: the provider choice, the key and what it keeps are reachable, but no model list', async () => {
    await renderSettings({ ask: false, coach: true });
    expect(within(questions()).getByRole('checkbox', { name: 'Ask questions about the meeting' })).toHaveProperty(
      'checked',
      false,
    );
    expect(choice()).toBeTruthy();
    expect(keyHeading()).toHaveLength(1);
    expect(keeps()).toBeTruthy();
    expect(model()).toBeNull();
  });

  it('Ask on, Coach on: one key block, not two', async () => {
    await renderSettings({ ask: true, coach: true });
    expect(keyHeading()).toHaveLength(1);
    expect(screen.queryAllByRole('radiogroup', { name: 'Answers from' })).toHaveLength(1);
    expect(screen.queryAllByText('What OpenAI keeps', { selector: 'summary' })).toHaveLength(1);
  });

  it('with Ask off, ticking Coach shows them at once and unticking hides them again', async () => {
    await renderSettings({ ask: false, coach: false });
    fireEvent.click(tick());
    await waitFor(() => expect(choice()).toBeTruthy());
    fireEvent.click(tick());
    await waitFor(() => expect(choice()).toBeNull());
  });

  it('with Ask off and Coach on, choosing the other provider saves the chat provider and S10 follows it', async () => {
    const { api } = await renderSettings({ ask: false, coach: true, hints: { anthropic: null, openai: 'abcd' } });
    expect(within(group()).queryByText(/Add an .* key/)).toBeNull();
    fireEvent.click(within(choice()!).getByRole('radio', { name: 'Claude' }));
    await waitFor(() => expect(api.saveChatSettings).toHaveBeenCalledWith({ provider: 'anthropic' }));
    expect(await within(group()).findByText('Add an Anthropic key to use Coach.')).toBeTruthy();
  });
});

describe('Settings → Coach: importing a checklist (FR-005, FR-006)', () => {
  it('checks the file in the panel first and only then sends it; the group then shows what was stored', async () => {
    const { coachApi } = await renderSettings({ coach: true });
    const file = jsonFile('discovery.json');
    texts.set(file, '{"version":1,"name":"x"}');
    const order: string[] = [];
    check.mockImplementation(() => {
      order.push('check');
      return Promise.resolve({ ok: true } as never);
    });
    coachApi.importChecklist.mockImplementation(() => {
      order.push('send');
      return Promise.resolve({ ok: true, name: 'Discovery call', items: 12, importedAt: IMPORTED });
    });
    await choose(file);
    await waitFor(() =>
      expect(coachApi.importChecklist).toHaveBeenCalledWith('discovery.json', '{"version":1,"name":"x"}'),
    );
    expect(check).toHaveBeenCalledWith('discovery.json', '{"version":1,"name":"x"}');
    expect(order).toEqual(['check', 'send']);
    expect(await within(group()).findByText('Discovery call · 12 points · imported Nov 27, 2026')).toBeTruthy();
    expect(within(group()).queryByText('Add a checklist to use Coach.')).toBeNull();
  });

  it('a refused file lists every problem under S8, sends nothing and stores nothing; an earlier checklist stays', async () => {
    const { coachApi } = await renderSettings({ coach: true, checklist: stored() });
    check.mockResolvedValue({
      ok: false,
      errors: ['items[0]: no label.', 'neverSay[1]: the pattern is too long.'],
    } as never);
    await choose(jsonFile('bad.json'));
    const g = within(group());
    await g.findByText("This file can't be used as a checklist:");
    expect(g.getByText('items[0]: no label.')).toBeTruthy();
    expect(g.getByText('neverSay[1]: the pattern is too long.')).toBeTruthy();
    expect(coachApi.importChecklist).not.toHaveBeenCalled();
    expect(g.getByText('Discovery call · 12 points · imported Nov 27, 2026')).toBeTruthy();
  });

  it('a file the service worker refuses shows its problems the same way', async () => {
    const { coachApi } = await renderSettings({ coach: true });
    coachApi.importChecklist.mockResolvedValue({ ok: false, errors: ["The checklist couldn't be saved. Try again."] });
    await choose(jsonFile('x.json'));
    expect(await within(group()).findByText("This file can't be used as a checklist:")).toBeTruthy();
    expect(within(group()).getByText("The checklist couldn't be saved. Try again.")).toBeTruthy();
    expect(within(group()).getByText('Add a checklist to use Coach.')).toBeTruthy();
  });

  it('a later good file clears the list of problems', async () => {
    await renderSettings({ coach: true });
    check.mockResolvedValueOnce({ ok: false, errors: ['one problem'] } as never);
    await choose(jsonFile('bad.json'));
    await within(group()).findByText('one problem');
    await choose(jsonFile('good.json'));
    await waitFor(() => expect(within(group()).queryByText('one problem')).toBeNull());
    expect(within(group()).queryByText("This file can't be used as a checklist:")).toBeNull();
  });

  it('Replace imports a file the same way; Remove takes the checklist away and S5 and S9 come back', async () => {
    const { coachApi } = await renderSettings({ coach: true, checklist: stored() });
    const g = within(group());
    await choose(jsonFile('next.json'));
    await waitFor(() => expect(coachApi.importChecklist).toHaveBeenCalledWith('next.json', expect.any(String)));
    fireEvent.click(g.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(coachApi.removeChecklist).toHaveBeenCalled());
    expect(await g.findByRole('button', { name: 'Import checklist' })).toBeTruthy();
    expect(g.getByText('Add a checklist to use Coach.')).toBeTruthy();
  });

  it('the button opens the file chooser (a .json file)', async () => {
    await renderSettings({ coach: true });
    const click = vi.spyOn(fileInput(), 'click');
    fireEvent.click(within(group()).getByRole('button', { name: 'Import checklist' }));
    expect(click).toHaveBeenCalled();
    expect(fileInput().accept).toContain('.json');
  });
});

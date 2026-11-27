// 017 T004, T005 (US1; FR-001 to FR-007, FR-009; design decision 103): the tick box `Ask questions about the meeting`
// under Settings → Questions turns Ask off. Off, the main view has no Ask or notes element in any state, Settings shows
// no provider, key or retention text, nothing is asked, and an answer still arriving is stopped.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatKeyHintsReply } from '@/core/messaging/protocol';
import type { Settings } from '@/core/settings/schema';
import { initialStatus, reduceStatus } from '@/core/status/status';
import { App } from '@/entrypoints/sidepanel/App';
import { notesKey } from '@/entrypoints/sidepanel/notes-api';
import { readChatMeeting } from '../../support/chat-meetings';
import { storedCoachRecord, storedMeeting, storedSegment } from '../../support/stored-meetings';
import { chatTurnView, fakeChatApi } from './fake-chat-api';
import { coachViewFixture, fakeCoachApi } from './fake-coach-api';
import { fakeMeetingApi } from './fake-meeting-api';
import { fakeNotesApi } from './fake-notes-api';
import { fakeSettingsApi } from './fake-settings-api';
import { fakeTranscriptsApi } from './fake-transcripts-api';

const standup = readChatMeeting('standup-en');
const ASK = 'Ask questions about the meeting';

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

function settings(over: Partial<Settings> = {}, chatKeyHints: ChatKeyHintsReply = { anthropic: null, openai: null }) {
  return fakeSettingsApi(
    {
      userName: 'Alex',
      firstRunComplete: true,
      consentReminder: false,
      chat: {
        provider: 'openai',
        models: { anthropic: 'claude-sonnet-5-5', openai: 'gpt-6-luna' },
        setupComplete: true,
      },
      ...over,
    },
    'a1b2',
    chatKeyHints,
  );
}

async function open(
  opts: {
    over?: Partial<Settings>;
    meetings?: ReturnType<typeof fakeMeetingApi>;
    keys?: { anthropic: string | null; openai: string | null };
    /** 023: the panel's CoachApi, when the test is about Coach. */
    coach?: ReturnType<typeof fakeCoachApi>['api'];
    transcripts?: ReturnType<typeof fakeTranscriptsApi>['api'];
  } = {},
) {
  const s = settings(opts.over, opts.keys);
  const meetings = opts.meetings ?? fakeMeetingApi(standup);
  const chat = fakeChatApi({
    [standup.meeting.id]: [chatTurnView({ seq: 0, meetingId: standup.meeting.id, question: 'Earlier question?' })],
  });
  const notes = fakeNotesApi({
    [standup.meeting.id]: { name: 'agenda.md', source: 'file' },
    [notesKey({ kind: 'next' })]: { name: 'plan.md', source: 'file' },
  });
  render(
    <App
      api={s.api}
      meetings={meetings.api}
      chat={chat.api}
      notes={notes.api}
      transcripts={opts.transcripts ?? fakeTranscriptsApi([]).api}
      {...(opts.coach ? { coach: opts.coach } : {})}
    />,
  );
  await screen.findByRole('button', { name: 'Settings' });
  return { settings: s, meetings, chat, notes };
}

const mainView = () => document.querySelector<HTMLElement>('.main-view')!;
const onMain = () => within(mainView());
const settingsScreen = () => within(screen.getByRole('region', { name: 'Settings' }));

/** No Ask or notes element anywhere on the main view (FR-002, SC-001). */
function expectNoAsk() {
  const view = onMain();
  expect(view.queryByRole('textbox', { name: 'Question' })).toBeNull();
  expect(view.queryByRole('button', { name: 'Ask' })).toBeNull();
  expect(view.queryByRole('region', { name: 'Questions and answers' })).toBeNull();
  expect(view.queryByText(/key in Settings to ask questions/)).toBeNull();
  expect(view.queryByText('GPT-6 Luna')).toBeNull();
  expect(view.queryByRole('button', { name: /notes/i })).toBeNull();
  expect(mainView().querySelector('.ask-area, .ask-dock')).toBeNull();
}

async function openSettings() {
  fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
}

const back = () => fireEvent.click(screen.getByRole('button', { name: 'Back' }));

// 023 decision 131 (owner, 2026-11-27: "Both off by default"; amends 017 FR-001 and decision 103). The fake settings API
// gives an install whose first run is done no stored Ask choice, so Ask is on, as the real parse reads such an install;
// a new install gets the default, and its first-run setup stores the choice.
describe('a new install: Ask and Coach both off (decision 131)', () => {
  it('Settings shows both tick boxes unticked and nothing of the provider, and the main view has no Ask', async () => {
    const f = fakeSettingsApi();
    render(<App api={f.api} meetings={fakeMeetingApi().api} chat={fakeChatApi({}).api} coach={fakeCoachApi().api} />);
    fireEvent.change(await screen.findByLabelText('Your name'), { target: { value: 'Alex' } });
    fireEvent.change(screen.getByLabelText('ElevenLabs API key'), { target: { value: 'sk_test_fixture_app_1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check keys and save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    expect(f.state.settings).toMatchObject({ askEnabled: false, coach: { enabled: false } });
    expectNoAsk();
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
    expect(settingsScreen().getByRole<HTMLInputElement>('checkbox', { name: ASK }).checked).toBe(false);
    expect(
      settingsScreen().getByRole<HTMLInputElement>('checkbox', { name: 'Follow a checklist during the call' }).checked,
    ).toBe(false);
    expect(settingsScreen().queryByRole('radiogroup', { name: 'Answers from' })).toBeNull();
    expect(settingsScreen().queryByRole('combobox', { name: 'Model' })).toBeNull();
    // No dead end: either switch can be turned on from here.
    fireEvent.click(settingsScreen().getByRole('checkbox', { name: ASK }));
    expect(f.api.saveSettings).toHaveBeenLastCalledWith({ askEnabled: true });
    await settingsScreen().findByRole('radiogroup', { name: 'Answers from' });
  });

  it('a first run finished with a chat key leaves Ask on and Coach off', async () => {
    const f = fakeSettingsApi();
    render(<App api={f.api} meetings={fakeMeetingApi().api} chat={fakeChatApi({}).api} coach={fakeCoachApi().api} />);
    fireEvent.change(await screen.findByLabelText('Your name'), { target: { value: 'Alex' } });
    fireEvent.change(screen.getByLabelText('ElevenLabs API key'), { target: { value: 'sk_test_fixture_app_1234' } });
    fireEvent.change(screen.getByLabelText('OpenAI API key'), { target: { value: 'test-fixture-chat-key' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check keys and save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    expect(f.state.settings).toMatchObject({ askEnabled: true, coach: { enabled: false } });
  });

  it('an explicit stored choice is respected either way', () => {
    for (const askEnabled of [true, false]) {
      const f = fakeSettingsApi({ userName: 'Alex', firstRunComplete: true, askEnabled });
      expect(f.state.settings.askEnabled).toBe(askEnabled);
    }
  });
});

describe('the Ask setting in Settings (017 FR-001, FR-003, FR-005)', () => {
  it('is the first control under Questions, ticked for an install that finished setup before decision 131 and stored no choice', async () => {
    await open();
    await openSettings();
    const box = settingsScreen().getByRole<HTMLInputElement>('checkbox', { name: ASK });
    expect(box.checked).toBe(true);
    const heading = settingsScreen().getByRole('heading', { name: 'Questions' });
    const radios = settingsScreen().getByRole('radiogroup', { name: 'Answers from' });
    expect(heading.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(box.compareDocumentPosition(radios) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('unticked, hides the provider, model, keys and retention text and saves at once; ticked, brings them back', async () => {
    const { settings: s } = await open({ keys: { anthropic: 'wxyz', openai: 'abcd' } });
    await openSettings();
    fireEvent.click(settingsScreen().getByRole('checkbox', { name: ASK }));
    expect(s.api.saveSettings).toHaveBeenCalledWith({ askEnabled: false });
    await waitFor(() => expect(settingsScreen().queryByRole('radiogroup', { name: 'Answers from' })).toBeNull());
    expect(settingsScreen().getByRole('heading', { name: 'Questions' })).toBeTruthy();
    expect(settingsScreen().getByRole<HTMLInputElement>('checkbox', { name: ASK }).checked).toBe(false);
    expect(settingsScreen().queryByRole('combobox', { name: 'Model' })).toBeNull();
    expect(settingsScreen().queryByRole('region', { name: 'OpenAI key' })).toBeNull();
    expect(settingsScreen().queryByRole('region', { name: 'Claude key' })).toBeNull();
    expect(settingsScreen().queryByText('What OpenAI keeps')).toBeNull();

    fireEvent.click(settingsScreen().getByRole('checkbox', { name: ASK }));
    expect(s.api.saveSettings).toHaveBeenLastCalledWith({ askEnabled: true });
    const openai = await settingsScreen().findByRole('region', { name: 'OpenAI key' });
    expect(within(openai).getByText('abcd', { exact: false })).toBeTruthy();
    expect(settingsScreen().getByText('What OpenAI keeps', { selector: 'summary' })).toBeTruthy(); // 018 decision 109
    expect(s.api.removeChatKey).not.toHaveBeenCalled();
  });

  it('a panel opened with Ask off shows the tick box unticked and no provider or key', async () => {
    await open({ over: { askEnabled: false } });
    await openSettings();
    expect(settingsScreen().getByRole<HTMLInputElement>('checkbox', { name: ASK }).checked).toBe(false);
    expect(settingsScreen().queryByRole('radiogroup', { name: 'Answers from' })).toBeNull();
    expect(settingsScreen().queryByText('What OpenAI keeps')).toBeNull();
  });
});

describe('the main view with Ask off (017 FR-002, FR-009, SC-001)', () => {
  // The meeting's own Stop beside Start is not Ask's: `expectNoAsk` checks for no Ask area at all instead.
  it('with no meeting: no notes control beside Start', async () => {
    await open({ over: { askEnabled: false }, meetings: fakeMeetingApi(null) });
    await onMain().findByRole('button', { name: 'Start' });
    await act(async () => {});
    expectNoAsk();
  });

  it('with a stopped meeting: the transcript and its actions, no Ask; after Close transcript, still none', async () => {
    const { chat, notes } = await open({ over: { askEnabled: false } });
    await onMain().findByRole('button', { name: 'Close transcript' });
    expectNoAsk();
    for (const name of ['Download transcript', 'Close transcript', 'Delete transcript', 'Transcripts'])
      expect(onMain().getByRole('button', { name })).toBeTruthy();
    fireEvent.click(onMain().getByRole('button', { name: 'Close transcript' }));
    await waitFor(() => expect(onMain().queryByRole('button', { name: 'Close transcript' })).toBeNull());
    expectNoAsk();
    expect(chat.api.listTurns).not.toHaveBeenCalled();
    expect(notes.api.get).not.toHaveBeenCalled();
  });

  it('from Start to Stop: no Ask while running or after, and nothing is asked or read', async () => {
    const meetings = fakeMeetingApi(null);
    let emit: (e: unknown) => void = () => undefined;
    meetings.api.connect.mockImplementation((onEvent: (e: unknown) => void, onDisconnect: () => void) => {
      emit = onEvent;
      queueMicrotask(onDisconnect);
      return () => undefined;
    });
    const { chat, notes } = await open({ over: { askEnabled: false }, meetings });
    fireEvent.click(await onMain().findByRole('button', { name: 'Start' }));
    await waitFor(() => expect(meetings.api.start).toHaveBeenCalled());
    const running = storedMeeting({ id: 'live', endedAt: null, endReason: null });
    const starting = reduceStatus(initialStatus(), { type: 'capture', state: 'starting' });
    const lines = [storedSegment('live', 0, { text: 'Running line.' })];
    act(() => emit({ type: 'live/snapshot', meeting: running, segments: lines, partials: [], status: starting }));
    expect(onMain().getByText('Running line.')).toBeTruthy();
    expectNoAsk();
    act(() =>
      emit({
        type: 'live/snapshot',
        meeting: { ...running, endedAt: running.startedAt + 60_000, endReason: 'user-stop' },
        segments: lines,
        partials: [],
        status: reduceStatus(starting, { type: 'capture', state: 'stopped' }),
      }),
    );
    await onMain().findByRole('button', { name: 'Close transcript' });
    expectNoAsk();
    expect(chat.api.ask).not.toHaveBeenCalled();
    expect(chat.api.listTurns).not.toHaveBeenCalled();
    expect(notes.api.get).not.toHaveBeenCalled();
  });
});

describe('turning Ask off and on in the open panel (017 FR-005, FR-006)', () => {
  it('applies to the main view at once, and turning it on brings back the earlier answers and notes', async () => {
    const { chat } = await open({ keys: { anthropic: null, openai: 'abcd' } });
    await onMain().findByRole('textbox', { name: 'Question' });
    await onMain().findByText('Earlier question?');
    await onMain().findByRole('button', { name: 'Notes: agenda.md' });
    await openSettings();
    fireEvent.click(settingsScreen().getByRole('checkbox', { name: ASK }));
    back();
    await waitFor(expectNoAsk);

    await openSettings();
    fireEvent.click(settingsScreen().getByRole('checkbox', { name: ASK }));
    back();
    expect(await onMain().findByRole('textbox', { name: 'Question' })).toBeTruthy();
    expect(await onMain().findByText('Earlier question?')).toBeTruthy();
    expect(await onMain().findByRole('button', { name: 'Notes: agenda.md' })).toBeTruthy();
    expect(onMain().getByText('GPT-6 Luna')).toBeTruthy();
    expect(chat.api.listTurns).toHaveBeenCalledTimes(2);
  });
});

describe('an answer arriving when Ask is turned off (017 FR-007)', () => {
  it('is stopped as its own Stop would, the waiting question is never sent, and unsent text is dropped', async () => {
    const { chat } = await open({ keys: { anthropic: null, openai: 'abcd' } });
    const box = await onMain().findByRole('textbox', { name: 'Question' });
    fireEvent.change(box, { target: { value: 'First?' } });
    fireEvent.click(onMain().getByRole('button', { name: 'Ask' }));
    const turn = chatTurnView({ seq: 1, meetingId: standup.meeting.id, question: 'First?' });
    act(() => chat.emit({ type: 'chat/turn', turn: { ...turn, answer: '', status: 'streaming', answeredBy: null } }));
    act(() => chat.emit({ type: 'chat/delta', turnId: turn.id, text: 'Partly ' }));
    fireEvent.change(box, { target: { value: 'Second?' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    fireEvent.change(box, { target: { value: 'Never sent' } });
    expect(chat.api.ask).toHaveBeenCalledTimes(1);

    await openSettings();
    fireEvent.click(settingsScreen().getByRole('checkbox', { name: ASK }));
    await waitFor(() => expect(chat.api.stop).toHaveBeenCalledTimes(1));
    expect(chat.api.stop).toHaveBeenCalledWith(turn.id);
    act(() => chat.emit({ type: 'chat/end', turnId: turn.id, status: 'stopped', error: null }));
    expect(chat.api.ask).toHaveBeenCalledTimes(1);

    fireEvent.click(settingsScreen().getByRole('checkbox', { name: ASK }));
    back();
    const again = await onMain().findByRole<HTMLTextAreaElement>('textbox', { name: 'Question' });
    expect(again.value).toBe('');
    expect(chat.api.ask).toHaveBeenCalledTimes(1);
  });
});

// 023 T021 (decisions 128, 131; owner 2026-11-27, "(a) Two switches"): Coach has its own switch and works with Ask off.
// With Ask off and Coach on, the chat provider choice, its key and what it keeps are reachable in Settings (once), and no
// Ask element appears on the main view; nothing is asked of the chat.
describe('Coach on with Ask off: Settings (023 T021)', () => {
  const choice = () => settingsScreen().queryByRole('radiogroup', { name: 'Answers from' });

  it('shows the provider choice, the key and what it keeps, once, and the Ask box stays unticked', async () => {
    const { chat } = await open({
      over: { askEnabled: false, coach: { enabled: true } },
      coach: fakeCoachApi().api,
      keys: { anthropic: 'wxyz', openai: 'abcd' },
    });
    await openSettings();
    expect(choice()).toBeTruthy();
    expect(settingsScreen().getAllByRole('region', { name: 'OpenAI key' })).toHaveLength(1);
    expect(settingsScreen().getByText('What OpenAI keeps', { selector: 'summary' })).toBeTruthy();
    expect(settingsScreen().queryByRole('combobox', { name: 'Model' })).toBeNull();
    expect(settingsScreen().getByRole<HTMLInputElement>('checkbox', { name: ASK }).checked).toBe(false);
    expectNoAsk();
    expect(chat.api.ask).not.toHaveBeenCalled();
    expect(chat.api.listTurns).not.toHaveBeenCalled();
  });

  it('ticking Coach in the open panel brings them and saves only the setting; unticking takes them away', async () => {
    const { settings: s } = await open({ over: { askEnabled: false }, coach: fakeCoachApi().api });
    await openSettings();
    expect(choice()).toBeNull();
    fireEvent.click(settingsScreen().getByRole('checkbox', { name: 'Follow a checklist during the call' }));
    expect(s.api.saveSettings).toHaveBeenCalledWith({ coach: { enabled: true } });
    await waitFor(() => expect(choice()).toBeTruthy());
    fireEvent.click(settingsScreen().getByRole('checkbox', { name: 'Follow a checklist during the call' }));
    await waitFor(() => expect(choice()).toBeNull());
    expect(s.api.saveChatSettings).not.toHaveBeenCalled();
  });
});

// 023 T023 (FR-008 to FR-013; decisions 131, 133): with Ask off and Coach on the panel offers `Coach this call`, shows
// the notes control while it is ticked, asks only what the reminder setting asks (decision 133), starts with Coach, and
// shows no element of Ask and asks the chat nothing.
describe('Coach on with Ask off: the main view and Start (023 T023)', () => {
  const MEET_URL = 'https://meet.google.com/abc-defg-hij';
  const box = () => onMain().queryByRole<HTMLInputElement>('checkbox', { name: 'Coach this call' });
  const CHECKLIST = { name: 'Discovery call', items: 12, importedAt: 1_780_000_000_000 };
  const M2 = 'Coach works on Google Meet calls only.';

  async function coachPanel(
    over: Partial<Settings> = {},
    opts: {
      url?: string | null;
      checklist?: typeof CHECKLIST | null;
      keys?: { anthropic: string | null; openai: string | null };
      meetings?: ReturnType<typeof fakeMeetingApi>;
      transcripts?: ReturnType<typeof fakeTranscriptsApi>['api'];
    } = {},
  ) {
    const meetings = opts.meetings ?? fakeMeetingApi(null);
    meetings.setTabUrl(opts.url === undefined ? MEET_URL : opts.url);
    const coach = fakeCoachApi(opts.checklist === null ? {} : { checklist: opts.checklist ?? CHECKLIST });
    const f = await open({
      over: { askEnabled: false, coach: { enabled: true }, ...over },
      meetings,
      coach: coach.api,
      keys: opts.keys ?? { anthropic: 'wxyz', openai: 'abcd' },
      ...(opts.transcripts ? { transcripts: opts.transcripts } : {}),
    });
    await onMain().findByRole('button', { name: 'Start' });
    return { ...f, meetings, coach };
  }

  it('offers the box, unticked, with no Ask element; ticking it shows the notes control and nothing of Ask', async () => {
    const { chat } = await coachPanel();
    await waitFor(() => expect(box()).not.toBeNull());
    expect(box()!.checked).toBe(false);
    expect(onMain().queryByRole('button', { name: 'Add notes for the next meeting' })).toBeNull();
    fireEvent.click(box()!);
    expect(await onMain().findByRole('button', { name: 'Add notes for the next meeting' })).toBeTruthy();
    expect(mainView().querySelector('.ask-area, .ask-dock')).toBeNull();
    expect(onMain().queryByRole('textbox', { name: 'Question' })).toBeNull();
    expect(onMain().queryByRole('button', { name: 'Ask' })).toBeNull();
    expect(chat.api.ask).not.toHaveBeenCalled();
    expect(chat.api.listTurns).not.toHaveBeenCalled();
    fireEvent.click(box()!);
    await waitFor(() => expect(onMain().queryByRole('button', { name: 'Add notes for the next meeting' })).toBeNull());
  });

  it('with the reminder setting off, Start asks nothing and starts with Coach', async () => {
    const started = storedMeeting({ id: 'm-new', endedAt: null, endReason: null });
    const transcripts = fakeTranscriptsApi([{ meeting: started, segments: [], coach: storedCoachRecord('m-new') }]);
    const { meetings, coach, chat } = await coachPanel({ consentReminder: false }, { transcripts: transcripts.api });
    coach.setView(coachViewFixture({ meetingId: 'm-new' }));
    await waitFor(() => expect(box()).not.toBeNull());
    fireEvent.click(box()!);
    fireEvent.click(onMain().getByRole('button', { name: 'Start' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(meetings.api.start).toHaveBeenCalledTimes(1));
    const [language, coachArg] = meetings.api.start.mock.calls[0]!;
    expect(language).toEqual({ kind: 'auto' });
    expect(typeof coachArg?.confirmedAt).toBe('number');
    expect(coachArg?.confirmedAt).toBeGreaterThan(0);
    await waitFor(() => expect(coach.api.view).toHaveBeenCalledWith('m-new'));
    expect(chat.api.ask).not.toHaveBeenCalled();
    expect(chat.api.listTurns).not.toHaveBeenCalled();
    expectNoAskArea();
  });

  it('with the reminder setting on, Start shows the ordinary reminder once; acknowledging it starts with Coach, Cancel starts nothing', async () => {
    const { meetings } = await coachPanel({ consentReminder: true });
    await waitFor(() => expect(box()).not.toBeNull());
    fireEvent.click(box()!);
    fireEvent.click(onMain().getByRole('button', { name: 'Start' }));
    const reminder = await screen.findByRole('alertdialog', { name: 'Consent reminder' });
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    expect(reminder.textContent).toContain('Tell everyone in the meeting that it is being transcribed');
    expect(within(reminder).queryByRole('checkbox')).toBeNull();
    expect(meetings.api.start).not.toHaveBeenCalled();
    fireEvent.click(within(reminder).getByRole('button', { name: 'Cancel' }));
    expect(meetings.api.start).not.toHaveBeenCalled();
    fireEvent.click(onMain().getByRole('button', { name: 'Start' }));
    fireEvent.click(await screen.findByRole('button', { name: "I've told them — start" }));
    await waitFor(() => expect(meetings.api.start).toHaveBeenCalledTimes(1));
    const [, coachArg] = meetings.api.start.mock.calls[0]!;
    expect(coachArg?.confirmedAt).toBeGreaterThan(0);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('with the box unticked Start is as before: no dialog, and the call carries no Coach', async () => {
    const { meetings } = await coachPanel({ consentReminder: false });
    await waitFor(() => expect(box()).not.toBeNull());
    fireEvent.click(onMain().getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(meetings.api.start).toHaveBeenCalledTimes(1));
    expect(meetings.api.start.mock.calls[0]).toEqual([{ kind: 'auto' }]);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('is not offered with the setting off, with no checklist, or with no key for the chat provider', async () => {
    await coachPanel({ coach: { enabled: false } });
    expect(box()).toBeNull();
    cleanup();
    await coachPanel({}, { checklist: null });
    await waitFor(() => expect(settingsLoaded()).toBe(true));
    expect(box()).toBeNull();
    cleanup();
    await coachPanel({}, { keys: { anthropic: 'wxyz', openai: null } });
    await waitFor(() => expect(settingsLoaded()).toBe(true));
    expect(box()).toBeNull();
  });

  it('on a tab that is not a Meet call the box is disabled and says why; when the address cannot be read it is enabled', async () => {
    const { meetings } = await coachPanel({}, { url: 'https://example.com/' });
    await waitFor(() => expect(box()?.disabled).toBe(true));
    expect(onMain().getByText(M2)).toBeTruthy();
    act(() => meetings.setTabUrl(MEET_URL));
    await waitFor(() => expect(box()?.disabled).toBe(false));
    expect(onMain().queryByText(M2)).toBeNull();
    act(() => meetings.setTabUrl(null));
    await waitFor(() => expect(box()?.disabled).toBe(false));
    expect(onMain().queryByText(M2)).toBeNull();
  });

  it('a running meeting with Coach shows its notes control with Ask off; without a coach record it shows none', async () => {
    const meetings = fakeMeetingApi(null);
    let emit: (e: unknown) => void = () => undefined;
    meetings.api.connect.mockImplementation((onEvent: (e: unknown) => void, onDisconnect: () => void) => {
      emit = onEvent;
      queueMicrotask(onDisconnect);
      return () => undefined;
    });
    const { notes } = await coachPanel({}, { meetings });
    const running = storedMeeting({ id: 'live', endedAt: null, endReason: null });
    notes.api.get.mockImplementation((target) =>
      Promise.resolve(
        target.kind === 'meeting' && target.meetingId === 'live'
          ? { name: 'agenda.md', source: 'file' as const }
          : null,
      ),
    );
    const status = reduceStatus(initialStatus(), { type: 'capture', state: 'starting' });
    const snapshot = (coachView?: ReturnType<typeof coachViewFixture>) =>
      act(() =>
        emit({
          type: 'live/snapshot',
          meeting: running,
          segments: [storedSegment('live', 0, { text: 'Running line.' })],
          partials: [],
          status,
          ...(coachView ? { coach: coachView } : {}),
        }),
      );
    snapshot();
    expect(onMain().getByText('Running line.')).toBeTruthy();
    expect(onMain().queryByRole('button', { name: /notes/i })).toBeNull();
    snapshot(coachViewFixture({ meetingId: 'live' }));
    expect(await onMain().findByRole('button', { name: 'Notes: agenda.md' })).toBeTruthy();
    expectNoAskArea();
  });
});

const settingsLoaded = () => document.querySelector('.settings-screen') !== null;
/** The Ask area and its dock, whatever else is on the main view. */
function expectNoAskArea() {
  expect(mainView().querySelector('.ask-area, .ask-dock')).toBeNull();
  expect(onMain().queryByRole('textbox', { name: 'Question' })).toBeNull();
}

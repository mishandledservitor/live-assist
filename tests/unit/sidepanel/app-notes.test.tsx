// 008 T034: where the notes controls sit (contracts/notes-ui.md "Placement"): beside Start for the next meeting while
// nothing runs, and at the top of the Ask dock for the meeting shown; without a notes API nothing changes.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/entrypoints/sidepanel/App';
import { StartControls } from '@/entrypoints/sidepanel/components/StartControls';
import { readChatMeeting } from '../../support/chat-meetings';
import { fakeChatApi } from './fake-chat-api';
import { fakeCoachApi } from './fake-coach-api';
import { fakeMeetingApi } from './fake-meeting-api';
import { fakeNotesApi } from './fake-notes-api';
import { fakeSettingsApi } from './fake-settings-api';

const standup = readChatMeeting('standup-en');

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

const settings = () =>
  fakeSettingsApi(
    {
      userName: 'Alex',
      firstRunComplete: true,
      chat: {
        provider: 'openai',
        models: { anthropic: 'claude-sonnet-5-5', openai: 'gpt-6-luna' },
        setupComplete: true,
      },
    },
    'a1b2',
  ).api;

describe('notes on the main view', () => {
  it('beside Start for the next meeting, and in the Ask dock for the stopped meeting shown', async () => {
    const notes = fakeNotesApi({ [standup.meeting.id]: { name: 'agenda.md', source: 'file' } });
    render(
      <App
        api={settings()}
        meetings={fakeMeetingApi(standup).api}
        chat={fakeChatApi({ [standup.meeting.id]: [] }).api}
        notes={notes.api}
      />,
    );
    await screen.findByRole('textbox', { name: 'Question' });
    const view = document.querySelector<HTMLElement>('.main-view')!;
    const forNext = await within(view).findByRole('button', { name: 'Add notes for the next meeting' });
    const start = within(view).getByRole('button', { name: 'Start' });
    expect(start.compareDocumentPosition(forNext) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const chip = await within(view).findByRole('button', { name: 'Notes: agenda.md' });
    expect(chip.closest('.ask-dock')).not.toBeNull();
    expect(notes.api.get).toHaveBeenCalledWith({ kind: 'meeting', meetingId: standup.meeting.id });
  });

  it('without a notes API the main view has no notes controls', async () => {
    render(
      <App
        api={settings()}
        meetings={fakeMeetingApi(standup).api}
        chat={fakeChatApi({ [standup.meeting.id]: [] }).api}
      />,
    );
    await screen.findByRole('textbox', { name: 'Question' });
    expect(screen.queryByRole('button', { name: /Add notes/ })).toBeNull();
  });
});

describe('StartControls notes slot', () => {
  const props = {
    api: { start: vi.fn(), stop: vi.fn() },
    ready: true,
    notReadyReason: null,
    meeting: null,
    onChanged: vi.fn(),
    consentReminder: false,
    notes: <button type="button">notes-slot</button>,
  };

  it('shows the slot after the language picker while nothing runs', () => {
    render(<StartControls {...props} running={false} />);
    const slot = screen.getByRole('button', { name: 'notes-slot' });
    const language = screen.getByRole('combobox');
    expect(language.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('hides it while a meeting runs', () => {
    render(<StartControls {...props} running />);
    expect(screen.queryByRole('button', { name: 'notes-slot' })).toBeNull();
  });
});

// 023 T023 (FR-010; contracts/coach-ui.md "Before Start"): while `Coach this call` is ticked the notes control is shown
// beside Start; with Ask on it is the one control, not a second one.
describe('notes beside Start with Coach ticked (023)', () => {
  it('with Ask on there is one notes control for the next meeting, ticked or not', async () => {
    const notes = fakeNotesApi({});
    const meetings = fakeMeetingApi(null);
    meetings.setTabUrl('https://meet.google.com/abc-defg-hij');
    const s = fakeSettingsApi({ userName: 'Alex', firstRunComplete: true, coach: { enabled: true } }, 'a1b2', {
      anthropic: 'wxyz',
      openai: 'abcd',
    });
    render(
      <App
        api={s.api}
        meetings={meetings.api}
        chat={fakeChatApi({}).api}
        notes={notes.api}
        coach={fakeCoachApi({ checklist: { name: 'Discovery call', items: 3, importedAt: 1 } }).api}
      />,
    );
    await screen.findByRole('button', { name: 'Settings' });
    const view = document.querySelector<HTMLElement>('.main-view')!;
    const tick = await within(view).findByRole('checkbox', { name: 'Coach this call' });
    expect(within(view).getAllByRole('button', { name: 'Add notes for the next meeting' })).toHaveLength(1);
    fireEvent.click(tick);
    expect(within(view).getAllByRole('button', { name: 'Add notes for the next meeting' })).toHaveLength(1);
  });
});

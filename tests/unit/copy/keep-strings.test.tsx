// 006 T046 (FR-017, US5-3): every copy-review Keep string (K1–K51) still reads exactly as before. Strings the panel
// shows are checked on the rendered screen in the state that shows them; reasons produced deeper down (Meet, runtime,
// provider) and the manifest are checked as the literals that produce them.
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ACCOUNT_ERROR_MESSAGES, describeAccount } from '@/core/account/usage';
import { MEET_REASONS } from '@/core/messaging/meet-bridge';
import {
  MUTE_CHECKING_REASON,
  MUTE_UNREADABLE_REASON,
  MUTED_REASON,
  initialStatus,
  reduceStatus,
} from '@/core/status/status';
import type { Meeting, TranscriptSegment } from '@/core/transcript/model';
import { segmentId } from '@/core/transcript/model';
import { MIC_PERMISSION_TEXT } from '@/entrypoints/mic-permission/permission';
import { App } from '@/entrypoints/sidepanel/App';
import { Transcript } from '@/entrypoints/sidepanel/components/Transcript';
import { TranscriptsScreen } from '@/entrypoints/sidepanel/components/TranscriptsScreen';
import { KEY_ERROR_MESSAGES } from '@/entrypoints/sidepanel/key-messages';
import { startErrorMessage } from '@/entrypoints/sidepanel/start-messages';
import { statusDots } from '@/entrypoints/sidepanel/status-view';
import { captionsFileName, downloadZipName, transcriptDownloadName } from '@/core/export/download-names';
import { collectProjectStrings } from '../../support/copy-scan';
import { coachViewFixture, fakeCoachApi } from '../sidepanel/fake-coach-api';
import { parseChecklist } from '@/core/coach/checklist';
import { importLimits, MAX_ITEMS } from '@/core/coach/import';
import type { CoachView } from '@/core/coach/view';
import { coachRecordFile } from '@/core/export/coach-record-file';
import { CoachSettings } from '@/entrypoints/sidepanel/components/CoachSettings';
import { CoachStrip } from '@/entrypoints/sidepanel/components/CoachStrip';
import { CoachSwitch } from '@/entrypoints/sidepanel/components/CoachSwitch';
import { ConsentDialog } from '@/entrypoints/sidepanel/components/ConsentDialog';
import { ChatRetention } from '@/entrypoints/sidepanel/components/ChatRetention';
import { DownloadCoachRecord } from '@/entrypoints/sidepanel/components/DownloadCoachRecord';
import { StatusLine } from '@/entrypoints/sidepanel/components/StatusLine';
import { storedCoachRecord } from '../../support/stored-meetings';
import { meetingWithCaptions } from '../../support/stored-meetings';
import {
  spokenBy,
  spokenBySelf,
  storedMeeting,
  storedSegment,
  STORED_START,
  titled,
} from '../../support/stored-meetings';
import { fakeChatApi } from '../sidepanel/fake-chat-api';
import { fakeMeetingApi } from '../sidepanel/fake-meeting-api';
import { fakeNotesApi } from '../sidepanel/fake-notes-api';
import { notesErrorText } from '@/core/chat/notes-messages';
import type { ChatTurnView } from '@/core/chat/turn';
import { fakeSettingsApi } from '../sidepanel/fake-settings-api';
import { fakeTranscriptsApi, summarised, type FakeStoredMeeting } from '../sidepanel/fake-transcripts-api';

afterEach(cleanup);

const ROOT = join(import.meta.dirname, '../../..');
const body = () => document.body.textContent ?? '';
const shown = (text: string) => expect(body()).toContain(text);

const meeting = (endedAt: number | null): Meeting => ({
  id: 'm1',
  startedAt: 1,
  endedAt,
  endReason: endedAt === null ? null : 'user-stop',
  source: { url: 'https://meet.google.com/x', title: 'Standup', platform: 'meet' },
  languageMode: { kind: 'auto' },
  userName: 'Alex',
  speakerRenames: {},
  schemaVersion: 1,
});

const seg = (seq: number, speakerLabel = 'Others', labelSource: TranscriptSegment['labelSource'] = 'fallback') =>
  ({
    id: segmentId('m1', 'mixed', seq),
    meetingId: 'm1',
    stream: 'mixed',
    seq,
    startMs: seq * 1000,
    endMs: seq * 1000 + 500,
    text: `line ${seq}`,
    language: null,
    speakerLabel,
    labelSource,
    captionName: labelSource === 'caption' ? speakerLabel : null,
    captionSelf: false,
    labelOverride: null,
    textOverride: null,
    schemaVersion: 2,
    words: [],
    timing: 'words',
    sessionId: 's',
    createdAt: 0,
  }) satisfies TranscriptSegment;

const RETENTION_SUMMARY =
  "Audio is sent to ElevenLabs for transcription. ElevenLabs may keep audio and transcripts under your account's settings and may use them to improve its models.";
const K15 =
  'To stop your audio being used for training, sign in to ElevenLabs, open your account settings and turn off “Improve the models for everyone”. Details: ElevenLabs privacy policy.';

describe('Keep strings: setup (K8–K11, K14–K16, K29)', () => {
  it('first-run screen', async () => {
    const { api } = fakeSettingsApi();
    render(<App api={api} meetings={fakeMeetingApi().api} />);
    shown('Loading…');
    await screen.findByRole('region', { name: 'Set up live-assist' });
    for (const text of [
      'Set up live-assist',
      'Your name',
      'ElevenLabs API key',
      'Check keys and save', // 006 R28
      'Your own lines are labelled with this name.',
      'Stored only in this browser on this computer (never synced). It needs Speech to Text access.',
      'What ElevenLabs keeps',
      RETENTION_SUMMARY,
      'ElevenLabs bills about the length of each meeting.',
      K15,
    ])
      shown(text);
    expect(screen.getByRole('heading', { level: 1, name: 'live-assist' })).toBeTruthy();
  });

  it('after the key is saved', async () => {
    const { api } = fakeSettingsApi();
    render(<App api={api} meetings={fakeMeetingApi().api} />);
    fireEvent.change(await screen.findByLabelText('Your name'), { target: { value: 'Alex' } });
    fireEvent.change(screen.getByLabelText('ElevenLabs API key'), { target: { value: 'sk_test_fixture_keep_0001' } });
    fireEvent.change(screen.getByLabelText('OpenAI API key'), { target: { value: 'test-fixture-keep-0002' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check keys and save' }));
    await screen.findByRole('button', { name: 'Done' });
    shown(
      'live-assist also transcribes your microphone. Chrome asks for microphone access once, in a separate tab; after that it is used only while you transcribe.',
    );
    expect(screen.getByRole('button', { name: 'Allow microphone' })).toBeTruthy();
  });

  it('key errors (K12)', () => {
    expect(Object.values(KEY_ERROR_MESSAGES)).toEqual(
      expect.arrayContaining([
        'Enter your ElevenLabs API key.',
        'ElevenLabs rejected this key. Check that you copied the whole key, or create a new one in your ElevenLabs account.',
        'This key is not allowed to use speech-to-text. In your ElevenLabs account, edit the key and enable Speech to Text, then try again.',
        'Could not reach ElevenLabs. Check your internet connection and try again.',
        'ElevenLabs is limiting requests right now. Wait a minute and try again.',
        'ElevenLabs returned an unexpected response. Try again in a moment.',
      ]),
    );
  });
});

describe('Keep strings: main view (K1–K7, K27, K32)', () => {
  const ready = (consentReminder = true, keyHint: string | null = 'a1b2') =>
    fakeSettingsApi({ userName: 'Alex', firstRunComplete: true, consentReminder }, keyHint).api;

  it('idle, with the consent reminder', async () => {
    render(<App api={ready()} meetings={fakeMeetingApi().api} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Consent reminder' });
    expect(dialog.textContent).toContain(
      'Tell everyone in the meeting that it is being transcribed before you start. Their voices are sent to ElevenLabs and the transcript is kept on this computer. You can turn this reminder off in Settings.',
    );
    expect(within(dialog).getByRole('button', { name: "I've told them — start" })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Language' })).toBeTruthy();
    shown('No transcript yet.');
  });

  it('not ready (K3)', async () => {
    render(<App api={ready(true, null)} meetings={fakeMeetingApi().api} />);
    expect(await screen.findByText('Add your ElevenLabs API key in Settings to start.')).toBeTruthy();
  });

  it('start errors (K4, K5)', async () => {
    expect(startErrorMessage('settings-incomplete')).toBe(
      'Finish setup first: add your name and a working ElevenLabs key in Settings.',
    );
    expect(startErrorMessage('not-invoked')).toBe(
      'live-assist cannot hear this tab yet. Click the live-assist icon in the Chrome toolbar while you are on the meeting tab, then press Start again.',
    );
    expect(startErrorMessage('offscreen-failed')).toBe(
      "Transcription couldn't start because the audio capture failed. Press Start to try again; if it keeps failing, reload live-assist in chrome://extensions.",
    );
    const meetings = fakeMeetingApi();
    meetings.failNextStart({ ok: false, error: 'already-running', runningTabTitle: 'Weekly sync' });
    render(<App api={ready(false)} meetings={meetings.api} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start' }));
    expect(await screen.findByRole('button', { name: 'Stop that one' })).toBeTruthy();
  });

  it('a stopped meeting with its delete confirmation (K6)', async () => {
    render(<App api={ready()} meetings={fakeMeetingApi({ meeting: meeting(5), segments: [seg(1)] }).api} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete transcript' }));
    const confirm = screen.getByRole('group', { name: 'Confirm delete' });
    expect(confirm.textContent).toContain('Delete this transcript permanently? It cannot be recovered.');
    expect(within(confirm).getByRole('button', { name: 'Delete permanently' })).toBeTruthy();
    expect(within(confirm).getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });

  it('the transcript footer of a stopped meeting: Download, Close, then Delete, nothing else (K40, 007; K46, 014)', async () => {
    render(<App api={ready()} meetings={fakeMeetingApi({ meeting: meeting(5), segments: [seg(1)] }).api} />);
    const download = await screen.findByRole('button', { name: 'Download transcript' });
    expect(download.textContent).toBe('Download transcript');
    expect(document.querySelector('.transcript-footer')!.textContent).toBe(
      'Download transcriptClose transcriptDelete transcript',
    );
  });
});

// 014 T008 (FR-010; copy-review K46, spec "Proposed copy" X1, X2): `Close transcript` and its failure, and nothing
// else: the clean main view it leaves shows only K27.
describe('Keep strings: Close transcript (K46, 014)', () => {
  const ready = () => fakeSettingsApi({ userName: 'Alex', firstRunComplete: true }, 'a1b2').api;

  it('X1 under a stopped meeting; afterwards the main view shows only K27', async () => {
    render(<App api={ready()} meetings={fakeMeetingApi({ meeting: meeting(5), segments: [seg(1)] }).api} />);
    const close = await screen.findByRole('button', { name: 'Close transcript' });
    expect(close.textContent).toBe('Close transcript');
    fireEvent.click(close);
    await waitFor(() =>
      expect(screen.getByRole('log', { name: 'Transcript lines' }).textContent).toBe('No transcript yet.'),
    );
    expect(document.querySelector('.transcript-footer')).toBeNull();
    expect(screen.queryByRole('status', { name: /closed/i })).toBeNull();
  });

  it('X2 after a close that cannot be remembered', async () => {
    const meetings = fakeMeetingApi({ meeting: meeting(5), segments: [seg(1)] });
    meetings.api.clearMainView.mockImplementationOnce(() => Promise.reject(new Error('quota')));
    render(<App api={ready()} meetings={meetings.api} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Close transcript' }));
    expect((await screen.findByRole('alert')).textContent).toBe("Couldn't close this transcript. Try again.");
  });
});

describe('Keep strings: Settings screen (K13, K14–K20, K24–K26; 018 D13–D20, R32–R39, K49)', () => {
  it('shows every Keep string of the screen', async () => {
    const usage = { tier: 'creator', creditsUsed: 19_360, creditsLimit: 121_000, resetAt: null };
    const { api } = fakeSettingsApi({ userName: 'Alex', firstRunComplete: true }, 'a1b2');
    render(
      <App
        api={api}
        meetings={fakeMeetingApi().api}
        account={{ usage: () => Promise.resolve({ ok: true as const, usage }) }}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
    await screen.findByText(describeAccount(usage, Date.now()).line);
    for (const text of [
      'Settings',
      // K49 (018, design decision 105): the three group headings.
      'Transcription',
      'Speaker names',
      'Questions',
      // R36, D17 (018, design decision 108): the key's heading, and the masked key alone.
      'ElevenLabs key',
      '••••a1b2',
      // R33 (018, design decision 106).
      'Replace',
      'Save name',
      // R32 (018): the refresh control's visible label.
      'Check again',
      '19,360 of 121,000 credits used · 101,640 left',
      'The percentage is of your plan’s credits, shared by everything you use ElevenLabs for, not only live-assist.',
      'Key terms',
      // R37 (018, design decision 108).
      'Up to 50, 20 characters each. Used from the next Start.',
      // K17a (001 FR-004a), R38 (018, decision 108): the field takes a list.
      'Add terms, separated by commas',
      'Add terms',
      // R39 (018, design decision 108).
      'Remind me to tell people before I start',
      // K39 (design decision 41).
      'Leave out fillers and false starts',
      // K42 (design decision 61, 002 FR-028).
      'Show Meet captions',
      // K48 (017 FR-001, design decision 103).
      'Ask questions about the meeting',
      'Allow microphone',
      // K14 (decision 109): the summary of a closed disclosure; its text below is unchanged.
      'What ElevenLabs keeps',
      RETENTION_SUMMARY,
      'ElevenLabs bills about the length of each meeting.',
      K15,
    ])
      shown(text);
    const settings = screen.getByRole('region', { name: 'Settings' });
    // 018 D19 (decision 108): no remembered names, no section; with one, K19's heading and timing line.
    await waitFor(() => expect(api.listSpeakerNames).toHaveBeenCalled());
    for (const gone of ['No remembered names yet', 'Remembered names', 'Changes here apply from the next meeting.'])
      expect(settings.textContent).not.toContain(gone);
    await api.rememberSpeakerName('Emma Jones', 'Emma');
    await waitFor(() => shown('Remembered names'));
    shown('Changes here apply from the next meeting.');
    // 018 D17, D18: no `Saved key:`, no `ElevenLabs account` heading (the section keeps it as its name).
    expect(settings.textContent).not.toContain('Saved key');
    expect(within(settings).queryByRole('heading', { name: 'ElevenLabs account' })).toBeNull();
    expect(within(settings).getByRole('region', { name: 'ElevenLabs account' })).toBeTruthy();
    // 018 D20 (decision 109): the retention text is closed until opened.
    expect(within(settings).getByText('What ElevenLabs keeps', { selector: 'summary' }).closest('details')!.open).toBe(
      false,
    );
    // 018 D13–D15: no heading over a single control; D16: the sentence about renaming; R32–R34: the old labels.
    const headings = within(settings)
      .getAllByRole('heading')
      .map((h) => h.textContent);
    for (const gone of ['Consent reminder', 'Clean transcript', 'Microphone']) expect(headings).not.toContain(gone);
    for (const gone of ['later meetings too', 'Check and replace key', 'Remove key', '\u21bb'])
      expect(settings.textContent).not.toContain(gone);
    expect(within(settings).queryByLabelText('New key')).toBeNull();
    expect(within(settings).queryByRole('button', { name: 'Refresh account status' })).toBeNull();
    expect(within(settings).getByRole('button', { name: 'Check again' })).toBeTruthy();
    const eleven = within(screen.getByRole('region', { name: 'ElevenLabs key' }));
    fireEvent.click(eleven.getByRole('button', { name: 'Replace' }));
    expect(eleven.getByRole('button', { name: 'Check and save' })).toBeTruthy();
    expect(eleven.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    fireEvent.click(eleven.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(eleven.getByRole('button', { name: 'Remove' }));
    shown('Remove the saved key? Transcription cannot start without one.');
    expect(screen.getByRole('button', { name: 'Yes, remove' })).toBeTruthy();
  });

  it('account errors (K26, R32)', () => {
    expect(Object.values(ACCOUNT_ERROR_MESSAGES)).toEqual([
      'No ElevenLabs API key is saved, so your plan cannot be checked.',
      "API key lacks the 'User: Read' permission — enable it on the key at elevenlabs.io",
      'ElevenLabs rejected the API key, so your plan cannot be checked.',
      "Couldn't reach ElevenLabs to check your plan.",
      'ElevenLabs is rate-limiting requests; refresh again in a minute.',
      'ElevenLabs gave an unexpected answer about your plan.',
    ]);
  });
});

describe('Keep strings: transcript and label editor (K28)', () => {
  it('labels and the editor', () => {
    render(
      <Transcript
        segments={[seg(1, 'Emma Jones', 'caption'), seg(2)]}
        partials={[]}
        meeting={{ speakerRenames: {} }}
        onRenameSpeaker={vi.fn()}
        onOverrideLine={vi.fn()}
      />,
    );
    const emma = screen.getByRole('button', { name: /^Emma Jones/ });
    expect(emma.getAttribute('title')).toBe('Confirmed speaker — change the name');
    fireEvent.click(emma);
    const editor = screen.getByRole('dialog', { name: 'Edit speaker name' });
    expect(within(editor).getByRole('combobox', { name: 'Speaker name' })).toBeTruthy();
    expect(within(editor).getByRole('button', { name: 'Rename “Emma Jones” everywhere' })).toBeTruthy();
    expect(within(editor).getByRole('button', { name: 'Just this line' })).toBeTruthy();
    expect(within(editor).getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Transcript' })).toBeTruthy();
    expect(screen.getByRole('log', { name: 'Transcript lines' })).toBeTruthy();
    expect(body()).toContain('Others');
  });
});

// T112 (design decision 37, 002 FR-026): the pending placeholder and its accessible name.
describe('Keep strings: pending placeholder (K35)', () => {
  it('a line whose name is not settled and the in-progress line show "…", read as "Speaker pending"', () => {
    render(
      <Transcript
        segments={[{ ...seg(1), labelPending: true }]}
        partials={[{ stream: 'mixed', text: 'and then' }]}
        meeting={{ speakerRenames: {} }}
      />,
    );
    const marks = document.querySelectorAll('[data-label-pending]');
    expect(marks).toHaveLength(2);
    for (const mark of marks) {
      expect(mark.querySelector('[aria-hidden="true"]')?.textContent).toBe('…');
      expect(mark.textContent).toBe('…Speaker pending');
      expect(mark.getAttribute('title')).toBe('Speaker pending');
    }
  });
});

describe('Keep strings: status (K21, K22, K23, K33)', () => {
  it('state words and labels', () => {
    const words = new Set<string>();
    const add = (s = initialStatus(), running = true) =>
      statusDots(s, { running }).dots.forEach((d) => {
        words.add(d.label);
        words.add(d.text);
      });
    add(initialStatus(), false);
    add(reduceStatus(initialStatus(), { type: 'capture', state: 'starting' }));
    expect([...words]).toEqual(
      expect.arrayContaining([
        'Capture',
        'Transcription',
        'Speaker names',
        'Microphone',
        'Not capturing',
        'Starting…',
        'Not running',
        'Off',
      ]),
    );
    expect([MUTED_REASON, MUTE_CHECKING_REASON, MUTE_UNREADABLE_REASON]).toEqual([
      'Muted in Meet — not sent',
      "Checking Meet's mute state — not sent",
      "Not sent — can't see Meet's mute button",
    ]);
  });

  it('Meet reasons (K22)', () => {
    expect(Object.values(MEET_REASONS)).toEqual([
      'Turning on Meet captions…',
      'Join the call to get speaker names',
      "Couldn't turn on Meet captions",
      'Captions were turned off',
      'Connecting to the Meet page…',
      "Couldn't connect to the Meet page — reload the Meet tab",
      'The Meet page reloaded — reconnecting…',
    ]);
  });

  it('state words, runtime and provider reasons are still literals in src (K21, K23)', () => {
    const all = [...collectProjectStrings(ROOT).values()].flat();
    for (const literal of [
      'Capturing the meeting tab',
      'Connecting…',
      'Reconnecting…',
      'Stopped working',
      'Muted — not sent',
      'Not available',
      'Failed',
      'Stopped',
      'The meeting tab could not be transcribed: ',
      'Could not reach ElevenLabs: ',
      'No microphone found — connect one and press Start again. ',
      'Only the meeting tab is being transcribed; your own speech is not.',
      'About ',
      ' s of audio during the reconnect could not be transcribed.',
      'Connection closed (code ',
      'Could not connect to ElevenLabs (code ',
    ])
      expect(
        all.some((s) => s.includes(literal)),
        literal,
      ).toBe(true);
  });
});

describe('Keep strings: microphone page and manifest (K30, K31)', () => {
  it('mic page', () => {
    expect(MIC_PERMISSION_TEXT.title).toBe('Microphone access for live-assist');
    expect(MIC_PERMISSION_TEXT.result).toEqual({
      granted: 'Microphone allowed. You can close this tab and go back to the side panel.',
      denied:
        'Microphone blocked. Click the icon at the left of the address bar, open Site settings, set Microphone to Allow, then press "Ask again". Until then only the meeting audio is transcribed.',
      'no-device':
        'No microphone was found. Connect one (or check System Settings → Sound → Input), then press "Ask again".',
      busy: 'The microphone is in use by another app or could not be started. Close the other app, then press "Ask again".',
      error: 'Chrome could not open the microphone. Try again; if it keeps failing, restart Chrome.',
    });
    const all = [...collectProjectStrings(ROOT).values()].flat();
    for (const literal of ['live-assist: microphone access', 'Asking Chrome for microphone access…', 'Ask again'])
      expect(
        all.some((s) => s.includes(literal)),
        literal,
      ).toBe(true);
  });

  it('manifest name and action title', () => {
    const config = collectProjectStrings(ROOT).get(join(ROOT, 'wxt.config.ts')) ?? [];
    expect(config).toEqual(expect.arrayContaining(['live-assist', 'Open live-assist']));
  });
});

describe('Keep strings: Ask the transcript (003, K36–K38)', () => {
  const ANTHROPIC_KEEPS =
    'Each question sends the transcript so far, any notes you added to the meeting and this meeting’s questions and answers to Anthropic. Anthropic deletes API requests and answers within 30 days, keeps content its safety systems flag for up to 2 years, and does not train its models on API data by default.';
  const OPENAI_KEEPS =
    'Each question sends the transcript so far, any notes you added to the meeting and this meeting’s questions and answers to OpenAI, with storage turned off. OpenAI keeps API requests for abuse monitoring for up to 30 days and does not train its models on API data by default.';

  it('the setup chat step (K36, K37)', async () => {
    render(<App api={fakeSettingsApi().api} meetings={fakeMeetingApi().api} />);
    await screen.findByRole('region', { name: 'Set up live-assist' });
    for (const text of [
      'Answers from',
      'Claude',
      'OpenAI',
      'OpenAI API key',
      'Stored only in this browser on this computer (never synced).',
      'What OpenAI keeps',
      OPENAI_KEEPS,
      'OpenAI data controls',
    ])
      shown(text);
    fireEvent.click(screen.getByRole('radio', { name: 'Claude' }));
    for (const text of ['Claude API key', 'What Anthropic keeps', ANTHROPIC_KEEPS, 'Anthropic privacy policy'])
      shown(text);
  });

  it('Settings → Questions and the key sections (K37)', async () => {
    const { api } = fakeSettingsApi({ userName: 'Alex', firstRunComplete: true }, 'a1b2', {
      anthropic: null,
      openai: 'abcd',
    });
    render(<App api={api} meetings={fakeMeetingApi().api} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
    for (const text of ['Questions', 'Answers from', 'Model', 'OpenAI key', '••••abcd']) shown(text);
    shown('What OpenAI keeps');
    shown(OPENAI_KEEPS);
    // 018 (decision 107): the other provider's key shows once it is selected.
    fireEvent.click(screen.getByRole('radio', { name: 'Claude' }));
    await waitFor(() => shown('Claude key'));
    for (const text of ['No key saved.', 'Check and save', 'What Anthropic keeps', ANTHROPIC_KEEPS]) shown(text);
  });

  it('the Ask area (K38)', async () => {
    const { api } = fakeSettingsApi({ userName: 'Alex', firstRunComplete: true }, 'a1b2', {
      anthropic: null,
      openai: null,
    });
    render(
      <App
        api={api}
        meetings={fakeMeetingApi({ meeting: meeting(5), segments: [seg(1)] }).api}
        chat={fakeChatApi({ m1: [] }).api}
      />,
    );
    const box = await screen.findByRole('textbox', { name: 'Question' });
    expect(box.getAttribute('placeholder')).toBe('Ask about this meeting');
    expect(screen.getByRole('button', { name: 'Ask' })).toBeTruthy();
    shown('GPT-6 Luna');
    shown('Add a Claude or OpenAI key in Settings to ask questions.');
  });

  it('waiting for the answer, and no answer (K45, 003 FR-003a and FR-018a, design decision 80)', async () => {
    const { api } = fakeSettingsApi({ userName: 'Alex', firstRunComplete: true }, 'a1b2', {
      anthropic: null,
      openai: 'abcd',
    });
    const turn = (seq: number, over: Partial<ChatTurnView>): ChatTurnView => ({
      id: `m1:chat:${seq}`,
      meetingId: 'm1',
      seq,
      question: `Question ${seq}?`,
      askedAt: 1,
      transcriptUntilMs: 1,
      provider: 'openai',
      requestedModel: 'gpt-6-luna',
      answeredBy: null,
      answer: '',
      status: 'streaming',
      error: null,
      updatedAt: 1,
      schemaVersion: 1,
      ...over,
    });
    render(
      <App
        api={api}
        meetings={fakeMeetingApi({ meeting: meeting(5), segments: [seg(1)] }).api}
        chat={fakeChatApi({ m1: [turn(0, { status: 'failed', error: 'no-answer' }), turn(1, {})] }).api}
      />,
    );
    const strip = await screen.findByRole('region', { name: 'Questions and answers' });
    expect(within(strip).getByRole('alert').textContent).toBe('No answer came back. Ask again.Try again');
    const waiting = within(strip).getByRole('article', { name: 'Question 1?' });
    // The mark is its accessible name and nothing else: no sentence is shown while waiting.
    expect(within(waiting).getByRole('img', { name: 'Waiting for the answer' }).textContent).toBe('');
    expect(waiting.textContent).toBe('');
    expect(
      within(document.querySelector<HTMLElement>('.ask-area')!)
        .getAllByRole('status')
        .map((s) => s.textContent),
    ).toEqual(['Waiting for the answer']);
  });

  it('notes beside Start and in the Ask area (K41, 008)', async () => {
    const { api } = fakeSettingsApi({ userName: 'Alex', firstRunComplete: true }, 'a1b2', {
      anthropic: null,
      openai: 'abcd',
    });
    const notes = fakeNotesApi({ m1: { name: 'agenda.md', source: 'file' } });
    render(
      <App
        api={api}
        meetings={fakeMeetingApi({ meeting: meeting(5), segments: [seg(1)] }).api}
        chat={fakeChatApi({ m1: [] }).api}
        notes={notes.api}
      />,
    );
    const add = await screen.findByRole('button', { name: 'Add notes for the next meeting' });
    expect(add.textContent).toBe('Add notes');
    const chip = await screen.findByRole('button', { name: 'Notes: agenda.md' });
    expect(chip.textContent).toBe('agenda.md');
    expect(screen.getByRole('button', { name: 'Remove notes' }).textContent).toBe('×');
    fireEvent.click(chip);
    expect(
      within(screen.getByRole('menu'))
        .getAllByRole('menuitem')
        .map((m) => m.textContent),
    ).toEqual(['Choose file…', 'Paste text', 'Remove notes']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Paste text' }));
    const dialog = screen.getByRole('dialog', { name: 'Notes' });
    expect(within(dialog).getByRole('textbox', { name: 'Notes' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Save notes' }).textContent).toBe('Save notes');
    expect(within(dialog).getByRole('button', { name: 'Cancel' }).textContent).toBe('Cancel');
  });

  it('the notes errors (K41, 008) read exactly', () => {
    expect(notesErrorText('empty', 'file', 'a.md')).toBe('a.md is empty.');
    expect(notesErrorText('too-long', 'file', 'a.md')).toBe(
      'a.md has more than 100,000 characters. Shorten it and add it again.',
    );
    expect(notesErrorText('too-long', 'paste', '')).toBe(
      'These notes have more than 100,000 characters. Shorten them and save again.',
    );
    expect(notesErrorText('not-text', 'file', 'a.md')).toBe(
      "a.md isn't UTF-8 text. Save it as UTF-8 and add it again.",
    );
    expect(notesErrorText('wrong-type', 'file', 'a.pdf')).toBe('Only .txt and .md files can be added.');
    expect(notesErrorText('unreadable', 'file', 'a.md')).toBe("Couldn't read a.md. Try again.");
    expect(notesErrorText('save-failed', 'file', 'a.md')).toBe("Couldn't save the notes. Try again.");
  });
});

// 012 T047 (FR-025): the Transcripts screen shows the eighteen strings of K43 (spec "Proposed copy" P1–P18) and no
// other text of its own.
describe('Keep strings: Transcripts screen (K43, 012)', () => {
  const DAY = 86_400_000;
  const MIN = 60_000;
  const P13 =
    'Delete the transcript of 7 Oct 2026, 14:30 permanently? Its questions, answers and notes are deleted too. It cannot be recovered.';
  const P17 = "Couldn't delete this transcript. Try again.";
  const P18 = "Couldn't read the stored transcripts. Close the panel and open it again.";

  /** One meeting per row state: running, stopped with six names, interrupted, silent, and three durations. */
  function history(): FakeStoredMeeting[] {
    const names = ['Jane', 'Mike', 'Tom', 'Bob', 'Sarah', 'Mary'];
    const ended = (id: string, daysAgo: number, minutes: number) =>
      storedMeeting({
        id,
        startedAt: STORED_START - daysAgo * DAY,
        endedAt: STORED_START - daysAgo * DAY + minutes * MIN,
      });
    return [
      { meeting: storedMeeting({ id: 'live', startedAt: STORED_START + DAY, endedAt: null, endReason: null }) },
      summarised(storedMeeting({ id: 'tue' }), [
        storedSegment('tue', 0, spokenBy('Jane')),
        storedSegment('tue', 1, spokenBySelf()),
        storedSegment('tue', 2),
      ]),
      summarised(
        ended('six', 1, 75),
        names.map((n, i) => storedSegment('six', i, spokenBy(n))),
      ),
      {
        meeting: storedMeeting({ id: 'cut', startedAt: STORED_START - 2 * DAY, endedAt: null, endReason: null }),
        segments: [storedSegment('cut', 0, { startMs: 12 * MIN - 1_500 })],
      },
      summarised(ended('silent', 3, 0.5)),
      summarised(ended('hours', 4, 120), [storedSegment('hours', 0)]),
    ];
  }

  function open(stored: FakeStoredMeeting[] = history(), runningId: string | null = 'live') {
    const fake = fakeTranscriptsApi(stored);
    render(
      <TranscriptsScreen
        api={fake.api}
        runningId={runningId}
        onBack={vi.fn()}
        onGoToRunning={vi.fn()}
        onDeleted={vi.fn()}
        headingRef={createRef()}
        save={vi.fn()}
      />,
    );
    return fake;
  }

  const rowText = (id: string) => document.querySelector(`[data-meeting-id="${id}"]`)!.textContent;
  const rowsReady = () => waitFor(() => expect(rowText('cut')).toContain('12 min'));

  it('the list: title, Back, date lines, durations, names, markers and the row actions (P1–P9, P11, P12)', async () => {
    open();
    await rowsReady();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Transcripts'); // P1
    expect(screen.getByRole('button', { name: 'Back' }).textContent).toBe('←'); // P2
    expect(screen.getByRole('list', { name: 'Transcripts' })).toBeTruthy();
    // P3–P8, one row per state; P11 and P12 as the visible button text.
    expect(rowText('live')).toBe('8 Oct 2026 · 14:30In progress');
    expect(rowText('tue')).toBe('7 Oct 2026 · 14:30 · 45 minJane, AlexDownload transcriptDelete transcript');
    expect(rowText('six')).toBe(
      '6 Oct 2026 · 14:30 · 1 h 15 minJane, Mike, Tom, Bob +2 moreDownload transcriptDelete transcript',
    );
    expect(rowText('cut')).toBe('5 Oct 2026 · 14:30 · 12 minInterruptedDownload transcriptDelete transcript');
    expect(rowText('silent')).toBe('4 Oct 2026 · 14:30 · under 1 minNothing was transcribed.Delete transcript');
    expect(rowText('hours')).toBe('3 Oct 2026 · 14:30 · 2 hDownload transcriptDelete transcript');
    // P9 and the accessible names of P11 and P12.
    const tue = within(document.querySelector<HTMLElement>('[data-meeting-id="tue"]')!);
    expect(tue.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Open transcript of 7 Oct 2026, 14:30',
      'Download transcript of 7 Oct 2026, 14:30',
      'Delete transcript of 7 Oct 2026, 14:30',
    ]);
    // Nothing else is on the screen: no count, no intro line, no loading line (K43 "Never add").
    const section = document.querySelector('section.transcripts-screen')!;
    const rows = [...section.querySelectorAll('[data-meeting-id]')].map((r) => r.textContent).join('');
    expect(section.textContent).toBe(`←Transcripts${rows}`);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('one meeting: its title, the actions and the transcript, nothing else (P2, P7, P10–P12)', async () => {
    open();
    await rowsReady();
    fireEvent.click(screen.getByRole('button', { name: 'Open transcript of 5 Oct 2026, 14:30' }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('5 Oct 2026, 14:30')); // P10
    expect(document.querySelector('.past-actions')!.textContent).toBe(
      'InterruptedDownload transcriptDelete transcript',
    );
    const visible = [...document.querySelector('section.transcripts-screen')!.children].filter(
      (el) => !(el as HTMLElement).hidden,
    );
    expect(visible.map((el) => el.textContent).join('')).toBe(
      '←5 Oct 2026, 14:30InterruptedDownload transcriptDelete transcript11:58 Others (speaker not identified) Line 0.',
    );
  });

  // 012 T060 (decision 76): the title is the meeting's own; the screen adds no word of its own around it.
  it('a meeting with a title: the title line, the amended P9 and P10, and nothing else (P3a)', async () => {
    open(
      [
        summarised(storedMeeting({ id: 'named', source: titled('Weekly sync') }), [
          storedSegment('named', 0, spokenBy('Jane')),
        ]),
        summarised(storedMeeting({ id: 'code', startedAt: STORED_START - DAY }), [storedSegment('code', 0)]),
      ],
      null,
    );
    await waitFor(() => expect(rowText('named')).toContain('Jane'));
    expect(rowText('named')).toBe('Weekly sync7 Oct 2026 · 14:30 · 45 minJaneDownload transcriptDelete transcript');
    // No placeholder, no code and no site name where a meeting has no title.
    expect(rowText('code')).toBe('6 Oct 2026 · 14:30 · 45 minDownload transcriptDelete transcript');
    const named = within(document.querySelector<HTMLElement>('[data-meeting-id="named"]')!);
    expect(named.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Open transcript of Weekly sync, 7 Oct 2026, 14:30',
      'Download transcript of 7 Oct 2026, 14:30',
      'Delete transcript of 7 Oct 2026, 14:30',
    ]);
    fireEvent.click(named.getAllByRole('button')[0]!);
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Weekly sync7 Oct 2026, 14:30'),
    );
    const visible = [...document.querySelector('section.transcripts-screen')!.children].filter(
      (el) => !(el as HTMLElement).hidden,
    );
    expect(visible.map((el) => el.textContent).join('')).toBe(
      '←Weekly sync7 Oct 2026, 14:30Download transcriptDelete transcript00:00 Jane (confirmed) Line 0.',
    );
  });

  it('a meeting with no line reads the same sentence when opened (P8)', async () => {
    open();
    await rowsReady();
    fireEvent.click(screen.getByRole('button', { name: 'Open transcript of 4 Oct 2026, 14:30' }));
    await waitFor(() => expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('4 Oct 2026, 14:30'));
    expect(document.querySelector('.past-transcript')!.textContent).toBe('Delete transcriptNothing was transcribed.');
  });

  it('the delete confirmation, its failure and the announcement (P13–P15, P17)', async () => {
    const fake = open();
    await rowsReady();
    fireEvent.click(screen.getByRole('button', { name: 'Delete transcript of 7 Oct 2026, 14:30' }));
    const confirm = screen.getByRole('group', { name: 'Confirm delete' });
    expect(confirm.textContent).toBe(`${P13}Delete permanently Cancel`);
    fake.failNextRemove();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Delete permanently' }));
    expect((await screen.findByRole('alert')).textContent).toBe(P17);
    expect(screen.getByRole('group', { name: 'Confirm delete' }).textContent).toBe(
      `${P13}${P17}Delete permanently Cancel`,
    );
    expect(screen.getByRole('status').textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Transcript deleted.')); // P15
    expect(screen.getByRole('status').classList.contains('sr-only')).toBe(true);
    // No visible "Deleted" (K43 "Never add"): the announcement is the only place the word appears.
    const visibleText = [...document.querySelectorAll('section.transcripts-screen *:not(.sr-only)')]
      .filter((el) => el.children.length === 0)
      .map((el) => el.textContent)
      .join(' ');
    expect(visibleText).not.toMatch(/deleted/i);
  });

  it('the empty state and the read failure (P16, P18)', async () => {
    open([], null);
    expect((await screen.findByText('No transcripts stored.')).tagName).toBe('P');
    expect(document.querySelector('section.transcripts-screen')!.textContent).toBe(
      '←TranscriptsNo transcripts stored.',
    );
    cleanup();
    const fake = fakeTranscriptsApi(history());
    fake.failNextList();
    render(
      <TranscriptsScreen
        api={fake.api}
        runningId={null}
        onBack={vi.fn()}
        onGoToRunning={vi.fn()}
        onDeleted={vi.fn()}
        headingRef={createRef()}
      />,
    );
    expect((await screen.findByRole('alert')).textContent).toBe(P18);
    expect(document.querySelector('section.transcripts-screen')!.textContent).toBe(`←Transcripts${P18}`);
  });

  it('the header control is named Transcripts, and the clean main view shows only K27 (P1, decision 64)', async () => {
    const meetings = fakeMeetingApi({ meeting: meeting(5), segments: [seg(1)] });
    const ready = fakeSettingsApi({ userName: 'Alex', firstRunComplete: true, consentReminder: false }, 'a1b2').api;
    render(<App api={ready} meetings={meetings.api} transcripts={fakeTranscriptsApi().api} />);
    const control = await screen.findByRole('button', { name: 'Transcripts' });
    expect(control.getAttribute('title')).toBe('Transcripts');
    const transcript = () => screen.getByRole('region', { name: 'Transcript' });
    await waitFor(() => expect(transcript().textContent).toContain('line 1'));
    const before = document.querySelector('.main-view')!.textContent;
    fireEvent.click(screen.getByRole('button', { name: 'Delete transcript' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    await screen.findByText('No transcripts stored.');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(transcript().textContent).toBe('No transcript yet.')); // K27
    // The main view reads as before the meeting, minus its line and its three actions (014 added Close); no new
    // sentence is on it.
    const lineAndActions =
      '00:01 Others (speaker not identified) line 1Download transcriptClose transcriptDelete transcript';
    expect(before).toContain(lineAndActions);
    expect(document.querySelector('.main-view')!.textContent).toBe(
      before.replace(lineAndActions, 'No transcript yet.'),
    );
  });

  it('the screen\u2019s source holds no user-facing string outside K43', () => {
    const K43 = [
      'Transcripts',
      'Back',
      '←',
      ' · ',
      ', ',
      ' +',
      ' more',
      'In progress',
      'Interrupted',
      'Nothing was transcribed.',
      'Open transcript of ',
      'Download transcript of ',
      'Delete transcript of ',
      'Delete the transcript of ',
      ' permanently? Its questions, answers and notes are deleted too. It cannot be recovered.',
      // K44 C4 (013): the same question for a meeting with kept captions.
      " permanently? Its questions, answers, notes and Meet's captions are deleted too. It cannot be recovered.",
      'Transcript deleted.',
      'No transcripts stored.',
      "Couldn't read the stored transcripts. Close the panel and open it again.",
    ];
    // Not copy: module paths, class names, property names and other identifiers, selectors, key names and spacing.
    const technical = (text: string) =>
      /^(\.{1,2}\/|react$)/.test(text) ||
      /^[a-z0-9]+(-[a-z0-9]+)*( [a-z0-9]+(-[a-z0-9]+)*)*$/.test(text) ||
      /[[\]="]/.test(text) ||
      /^[a-z][A-Za-z0-9]*$/.test(text) ||
      text.trim() === '' ||
      ['Escape', '-marker', '-names'].includes(text);
    const sources = ['TranscriptsScreen.tsx', 'MeetingRow.tsx', 'PastTranscript.tsx'].map((f) =>
      join(ROOT, 'src/entrypoints/sidepanel/components', f),
    );
    const byFile = collectProjectStrings(ROOT);
    const found = sources.flatMap((f) => {
      const strings = byFile.get(f);
      expect(strings, f).toBeDefined();
      return strings!.filter((text) => !technical(text));
    });
    expect([...new Set(found)].filter((text) => !K43.includes(text))).toEqual([]);
    // The strings these files reuse from K6 and K40 are still produced by their own components.
    expect(found).not.toContain('Delete transcript');
    expect(found).not.toContain('Download transcript');
  });
});

// 013 T052 (FR-022, FR-023; copy-review K44, spec "Proposed copy" C1–C5): the two texts that name Meet's captions
// appear exactly where the captions are kept, the texts beside them are unchanged, and the feature adds no other string.
// T061 (decision 79, superseding decision 71): C2 is withdrawn; the reminder is K1, whatever the tab.
describe('Keep strings: captions download (K44, 013)', () => {
  const K1 =
    'Tell everyone in the meeting that it is being transcribed before you start. Their voices are sent to ElevenLabs and the transcript is kept on this computer. You can turn this reminder off in Settings.';
  const K6 = 'Delete this transcript permanently? It cannot be recovered.';
  const C3 =
    "Delete this transcript permanently? Meet's captions of this meeting are deleted too. It cannot be recovered.";
  const P13 =
    'Delete the transcript of 7 Oct 2026, 14:30 permanently? Its questions, answers and notes are deleted too. It cannot be recovered.';
  const C4 =
    "Delete the transcript of 7 Oct 2026, 14:30 permanently? Its questions, answers, notes and Meet's captions are deleted too. It cannot be recovered.";
  const ready = (consentReminder: boolean) =>
    fakeSettingsApi({ userName: 'Alex', firstRunComplete: true, consentReminder }, 'a1b2').api;
  const question = () => screen.getByRole('group', { name: 'Confirm delete' }).querySelector('p')?.textContent;
  const line = [storedSegment('m1', 0, { text: 'First line.' })];

  it('K1 on the reminder, at once, with nothing about captions; buttons and name unchanged', async () => {
    render(<App api={ready(true)} meetings={fakeMeetingApi().api} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Consent reminder' });
    expect(dialog.querySelector('p')?.textContent).toBe(K1);
    expect(dialog.textContent).toBe(`${K1}I've told them — start Cancel`);
    expect(dialog.textContent).not.toMatch(/caption/i);
  });

  it('C3 on the main view for a meeting with kept captions, K6 without', async () => {
    for (const [stored, text] of [
      [meetingWithCaptions(), C3],
      [storedMeeting(), K6],
    ] as const) {
      render(<App api={ready(false)} meetings={fakeMeetingApi({ meeting: stored, segments: line }).api} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Delete transcript' }));
      expect(question()).toBe(text);
      expect(screen.getByRole('group', { name: 'Confirm delete' }).textContent).toBe(
        `${text}Delete permanently Cancel`,
      );
      cleanup();
    }
  });

  it('C4 on the Transcripts screen for a meeting with kept captions, P13 without, in a row and beside the transcript', async () => {
    for (const [stored, text] of [
      [meetingWithCaptions(), C4],
      [storedMeeting(), P13],
    ] as const) {
      const fake = fakeTranscriptsApi([summarised(stored, line)]);
      render(
        <TranscriptsScreen
          api={fake.api}
          runningId={null}
          onBack={vi.fn()}
          onGoToRunning={vi.fn()}
          onDeleted={vi.fn()}
          headingRef={createRef()}
        />,
      );
      fireEvent.click(await screen.findByRole('button', { name: 'Delete transcript of 7 Oct 2026, 14:30' }));
      expect(question()).toBe(text);
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      fireEvent.click(screen.getByRole('button', { name: 'Open transcript of 7 Oct 2026, 14:30' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Delete transcript' }));
      expect(question()).toBe(text);
      cleanup();
    }
  });

  it('C5: Download transcript reads the same in all three places for a meeting with kept captions, and nothing is said beside it', async () => {
    const stored = meetingWithCaptions();
    render(<App api={ready(false)} meetings={fakeMeetingApi({ meeting: stored, segments: line }).api} />);
    expect((await screen.findByRole('button', { name: 'Download transcript' })).textContent).toBe(
      'Download transcript',
    );
    // 014 put Close between the two on the main view (K46).
    expect(document.querySelector('.transcript-footer')!.textContent).toBe(
      'Download transcriptClose transcriptDelete transcript',
    );
    cleanup();

    const fake = fakeTranscriptsApi([summarised(stored, line)]);
    render(
      <TranscriptsScreen
        api={fake.api}
        runningId={null}
        onBack={vi.fn()}
        onGoToRunning={vi.fn()}
        onDeleted={vi.fn()}
        headingRef={createRef()}
      />,
    );
    const inRow = await screen.findByRole('button', { name: 'Download transcript of 7 Oct 2026, 14:30' });
    expect(inRow.textContent).toBe('Download transcript');
    expect(document.querySelector('.meeting-actions')!.textContent).toBe('Download transcriptDelete transcript');
    // The row is the row of any meeting: no badge, dot, count or word about captions (K44 "Never add").
    expect(document.querySelector('section.transcripts-screen')!.textContent).not.toMatch(/caption|zip/i);
    fireEvent.click(screen.getByRole('button', { name: 'Open transcript of 7 Oct 2026, 14:30' }));
    await waitFor(() => expect(document.querySelector('.past-actions')).not.toBeNull());
    // 016 (decision 97): the single-meeting view of a meeting with both records also has K47's `Download originals`.
    expect(document.querySelector('.past-actions')!.textContent).toBe(
      'Download transcriptDownload originalsDelete transcript',
    );
    expect(document.querySelector('section.transcripts-screen')!.textContent).not.toMatch(/caption|zip/i);
  });

  it('C1: the three names a download can carry', () => {
    const start = new Date(2026, 9, 7, 14, 30).getTime();
    expect(downloadZipName(start)).toBe('Meeting — 07-10-2026 at 14h30.zip');
    expect(transcriptDownloadName(start)).toBe('Meeting — 07-10-2026 at 14h30 — Transcript.txt');
    expect(captionsFileName(start)).toBe('Meeting — 07-10-2026 at 14h30 — Meet captions.txt');
  });

  it('the sources 013 writes copy in hold no user-facing string outside K44 and the strings they already had', () => {
    const allowed: Record<string, string[]> = {
      'src/entrypoints/sidepanel/components/ConsentDialog.tsx': [
        // K1, whole: no sentence about captions divides it (decision 79).
        K1,
        "I've told them — start",
        'Cancel',
        'Consent reminder',
        'Escape',
        // 023's consent step (contracts/coach-ui.md C1 to C3, decision 132); T028 records them in the copy review with K51.
        'Ask everyone in the meeting before you start: the call is transcribed and read by AI. Their voices are sent to ElevenLabs. During the call the transcript and your notes are sent to ',
        '. The transcript is kept on this computer.',
        'I asked, and they agreed',
        'Start',
      ],
      'src/entrypoints/sidepanel/components/DeleteTranscript.tsx': [
        'Delete this transcript permanently? It cannot be recovered.',
        "Delete this transcript permanently? Meet's captions of this meeting are deleted too. It cannot be recovered.",
        'Delete transcript',
        'Delete permanently',
        'Cancel',
        'Confirm delete',
        "Couldn't delete this transcript. Try again.",
        'Escape',
      ],
      'src/entrypoints/sidepanel/components/DownloadTranscript.tsx': ['Download transcript'],
      // ' — Coach.txt' is 023's file name (T012, FR-044); T028 records it in the copy review with K51.
      'src/core/export/download-names.ts': [
        'Meeting — ',
        ' at ',
        ' — Transcript.txt',
        ' — Meet captions.txt',
        '.zip',
        ' — Coach.txt',
      ],
      'src/core/export/meeting-download.ts': [],
      'src/core/export/meeting-files.ts': [],
      'src/core/export/captions-file.ts': [],
      'src/entrypoints/sidepanel/save-file.ts': [],
    };
    // Not copy: module paths, class names, identifiers, attribute values, media types, format pieces and spacing.
    const technical = (text: string) =>
      /^(\.{1,2}\/|react$)/.test(text) ||
      /^[a-z0-9]+(-[a-z0-9]+)*( [a-z0-9]+(-[a-z0-9]+)*)*$/.test(text) ||
      /^[a-z][A-Za-z0-9]*$/.test(text) ||
      /^[a-z]+\/[a-z]+(;charset=utf-8)?$/.test(text) ||
      /^[\s[\]:.,\-0'h]*$/.test(text) ||
      /^caption:$/.test(text) ||
      text === '\n\n';
    const byFile = collectProjectStrings(ROOT);
    for (const [file, strings] of Object.entries(allowed)) {
      const found = byFile.get(join(ROOT, file));
      expect(found, file).toBeDefined();
      const copy = [...new Set(found!.filter((text) => !technical(text)))];
      expect(
        copy.filter((text) => !strings.includes(text)),
        file,
      ).toEqual([]);
    }
  });

  it('no string of the panel is one of the things K44 says never to add', () => {
    const never = [
      /captions? (are|were|is|being) kept\b/i,
      /captions of the meeting are kept/i,
      /\bcaptions kept\b/i,
      /\bkeep(ing)? (meet'?s? )?captions\b/i,
      /\bno captions\b/i,
      /\bdownloaded\b/i,
      /\bdownload (meet )?captions\b/i,
      /\bzip (file|archive|holds|contains)\b/i,
      /\bas a zip\b/i,
      /\bcaptions (file|turned off for|gap)\b/i,
    ];
    // The panel's own sources: every string a user of this feature can be shown is written there. (Two other places
    // use these words and show them to nobody new: the zip writer's errors for archives that cannot occur, which a
    // press swallows, and 002's status reason for captions that stopped arriving.)
    const panel = join(ROOT, 'src/entrypoints/sidepanel');
    const hits: string[] = [];
    let scanned = 0;
    for (const [file, strings] of collectProjectStrings(ROOT)) {
      if (!file.startsWith(panel)) continue;
      scanned += 1;
      for (const text of strings) for (const pattern of never) if (pattern.test(text)) hits.push(`${file}: ${text}`);
    }
    expect(scanned).toBeGreaterThan(30);
    expect(hits).toEqual([]);
  });
});

// 016 T019 (FR-016, FR-022; copy-review K47, spec "Proposed copy" M1, M2): `Download originals` on the single-meeting
// view of a meeting with both records, and nowhere else; `Download transcript` keeps its label; nothing says the file
// is merged.
describe('Keep strings: merged download (K47, 016)', () => {
  const ready = () => fakeSettingsApi({ userName: 'Alex', firstRunComplete: true }, 'a1b2').api;
  const line = [storedSegment('m1', 0, { text: 'First line.' })];
  const screenFor = (meetings: ReturnType<typeof summarised>[]) =>
    render(
      <TranscriptsScreen
        api={fakeTranscriptsApi(meetings).api}
        runningId={null}
        onBack={vi.fn()}
        onGoToRunning={vi.fn()}
        onDeleted={vi.fn()}
        headingRef={createRef()}
      />,
    );

  it('M1 beside the transcript of a meeting with lines and kept captions, between Download and Delete', async () => {
    screenFor([summarised(meetingWithCaptions(), line)]);
    fireEvent.click(await screen.findByRole('button', { name: 'Open transcript of 7 Oct 2026, 14:30' }));
    const originals = await screen.findByRole('button', { name: 'Download originals' });
    expect(originals.textContent).toBe('Download originals');
    expect(document.querySelector('.past-actions')!.textContent).toBe(
      'Download transcriptDownload originalsDelete transcript',
    );
  });

  it('M1 nowhere else: not in a row, not on the main view, not for a meeting with one record', async () => {
    screenFor([summarised(meetingWithCaptions(), line)]);
    await screen.findByRole('button', { name: 'Download transcript of 7 Oct 2026, 14:30' });
    expect(document.querySelector('.meeting-actions')!.textContent).toBe('Download transcriptDelete transcript');
    cleanup();
    for (const [stored, segments] of [
      [storedMeeting(), line],
      [meetingWithCaptions(), []],
    ] as const) {
      screenFor([summarised(stored, [...segments])]);
      fireEvent.click(await screen.findByRole('button', { name: 'Open transcript of 7 Oct 2026, 14:30' }));
      await waitFor(() => expect(document.querySelector('.past-actions')).not.toBeNull());
      expect(screen.queryByRole('button', { name: 'Download originals' })).toBeNull();
      cleanup();
    }
    render(<App api={ready()} meetings={fakeMeetingApi({ meeting: meetingWithCaptions(), segments: line }).api} />);
    await screen.findByRole('button', { name: 'Download transcript' });
    expect(document.querySelector('.transcript-footer')!.textContent).toBe(
      'Download transcriptClose transcriptDelete transcript',
    );
  });

  it('the sources 016 writes copy in hold M1 and nothing else', () => {
    const allowed: Record<string, string[]> = {
      'src/entrypoints/sidepanel/components/DownloadOriginals.tsx': ['Download originals'],
      'src/entrypoints/sidepanel/components/DownloadButton.tsx': [],
      'src/entrypoints/sidepanel/components/DownloadTranscript.tsx': ['Download transcript'],
      'src/core/export/merged-transcript.ts': [],
      'src/core/export/matching-blocks.ts': [],
    };
    // Not copy: module paths, identifiers, class names, media types, separators and the comparison patterns the merge
    // uses internally (short replies, word lists), none of which is shown.
    const technical = (text: string) =>
      /^(\.{1,2}\/|react$)/.test(text) ||
      /^[a-z0-9]+(-[a-z0-9]+)*( [a-z0-9]+(-[a-z0-9]+)*)*$/.test(text) ||
      /^[a-z][A-Za-z0-9]*$/.test(text) ||
      /^[\s[\]:.,\-0'h]*$/.test(text) ||
      text === 'NFKD' ||
      text === '\n\n';
    const byFile = collectProjectStrings(ROOT);
    for (const [file, strings] of Object.entries(allowed)) {
      const found = byFile.get(join(ROOT, file));
      expect(found, file).toBeDefined();
      const copy = [...new Set(found!.filter((text) => !technical(text)))];
      expect(
        copy.filter((text) => !strings.includes(text)),
        file,
      ).toEqual([]);
    }
  });
});

// 020 T013 (FR-017; copy-review K50, A15; contracts/edit-text-ui.md): the text editor's strings, the label editor's
// `Edit text` and the `edited` mark.
describe('Keep strings: edit a line’s text (K50, 020)', () => {
  const corrected = { ...seg(1), textOverride: 'the Q3 budget' } satisfies TranscriptSegment;
  const view = () =>
    render(
      <Transcript
        segments={[corrected, seg(2)]}
        partials={[]}
        meeting={{ speakerRenames: {} }}
        onRenameSpeaker={vi.fn()}
        onOverrideLine={vi.fn()}
        onOverrideText={vi.fn(() => Promise.reject(new Error('refused')))}
      />,
    );
  const lines = () => within(screen.getByRole('region', { name: 'Transcript' })).getAllByRole('listitem');

  it('the edited mark, Edit text, and the editor with its buttons', () => {
    view();
    expect(lines()[0]!.querySelector('.line-edited')!.textContent).toBe('edited');
    fireEvent.click(within(lines()[1]!).getByRole('button'));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Edit text' }));
    let editor = screen.getByRole('group', { name: 'Edit line text' });
    expect(within(editor).getByRole('textbox', { name: 'Line text' })).toBeTruthy();
    expect(
      within(editor)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Save', 'Cancel']);
    fireEvent.click(within(editor).getByRole('button', { name: 'Cancel' }));
    fireEvent.doubleClick(lines()[0]!.querySelector('[data-text]')!);
    editor = screen.getByRole('group', { name: 'Edit line text' });
    expect(
      within(editor)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Save', 'Restore original', 'Cancel']);
  });

  it('the three errors', async () => {
    view();
    fireEvent.doubleClick(lines()[1]!.querySelector('[data-text]')!);
    const editor = screen.getByRole('group', { name: 'Edit line text' });
    const field = within(editor).getByRole('textbox', { name: 'Line text' });
    const save = within(editor).getByRole('button', { name: 'Save' });
    const alert = () => within(editor).getByRole('alert').textContent;
    fireEvent.change(field, { target: { value: ' ' } });
    fireEvent.click(save);
    expect(alert()).toBe("Enter the line's text.");
    fireEvent.change(field, { target: { value: 'x'.repeat(2_001) } });
    fireEvent.click(save);
    expect(alert()).toBe('Keep the line under 2,000 characters.');
    fireEvent.change(field, { target: { value: 'fixed' } });
    fireEvent.click(save);
    await waitFor(() => expect(alert()).toBe("Couldn't save this line. Try again."));
  });

  it('the text editor holds K50 and nothing else', () => {
    const allowed = [
      'Edit line text',
      'Line text',
      'Save',
      'Restore original',
      'Cancel',
      "Enter the line's text.",
      'Keep the line under 2,000 characters.',
      "Couldn't save this line. Try again.",
    ];
    // Not copy: module paths, identifiers, class names, roles, id suffixes, separators and the keys the field reacts to.
    const technical = (text: string) =>
      /^(\.{1,2}\/|react$)/.test(text) ||
      /^[a-z]+(-[a-z]+)*$/.test(text) ||
      /^(-[a-z]+|\s*)$/.test(text) ||
      (/^[A-Z][a-z]+$/.test(text) && !allowed.includes(text));
    const found = collectProjectStrings(ROOT).get(join(ROOT, 'src/entrypoints/sidepanel/components/TextEditor.tsx'));
    expect(found).toBeDefined();
    const copy = [...new Set(found!.filter((text) => !technical(text)))];
    expect(copy.filter((text) => !allowed.includes(text))).toEqual([]);
  });
});

// 023 T028 (FR-053, K51): Coach's strings as the panel shows them, word for word as in contracts/coach-ui.md, in the state
// that shows each. The strings F1 to F6 of the copy review were reworded on the owner's ruling (T028), so the
// contract, the source and this file say the new words together.
describe('Keep strings: Coach (023, K51)', () => {
  const textOf = (node: HTMLElement) => node.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const noop = () => undefined;

  function strip(view: CoachView) {
    return render(
      <CoachStrip
        view={view}
        onSet={noop}
        onJump={noop}
        onDismissSlip={noop}
        onRuling={noop}
        onDoubt={noop}
        onRetry={noop}
      />,
    );
  }
  const stripText = () => textOf(screen.getByRole('region', { name: 'Coach' }));

  const withItems = (states: ('open' | 'done' | 'overdue' | 'still-to-do' | 'not-done' | 'not-checked')[]) =>
    coachViewFixture({
      groups: [
        {
          name: 'Opening',
          items: states.map((state, i) => ({
            id: `p${i}`,
            label: `Point ${i}`,
            state,
            next: i === 0,
            atMs: state === 'done' ? 72_000 : null,
            lineId: state === 'done' ? 'line-1' : null,
            overdueMinute: null,
          })),
        },
      ],
    });

  it('Settings: S1, S2, S4, S5, S8 to S10 with nothing stored, S6 and S7 with a checklist', async () => {
    const coach = fakeCoachApi();
    const view = render(
      <CoachSettings
        api={coach.api}
        enabled
        onEnabled={noop}
        provider="anthropic"
        keyHint={null}
        headingId="coach-heading"
      />,
    );
    await screen.findByRole('button', { name: 'Import checklist' });
    expect(screen.getByRole('heading', { name: 'Coach' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Follow a checklist during the call' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Checklist' })).toBeTruthy();
    shown('Add a checklist to use Coach.');
    shown('Add an Anthropic key to use Coach.');
    view.unmount();

    for (const [items, text] of [
      [1, 'Discovery call · 1 point · imported Nov 27, 2026'],
      [12, 'Discovery call · 12 points · imported Nov 27, 2026'],
    ] as const) {
      const stored = fakeCoachApi({
        checklist: { name: 'Discovery call', items, importedAt: Date.UTC(2026, 10, 27, 12) },
      });
      const r = render(
        <CoachSettings api={stored.api} enabled onEnabled={noop} provider="openai" keyHint="abcd" headingId="h" />,
      );
      expect(await screen.findByText(text)).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Replace' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Remove' })).toBeTruthy();
      r.unmount();
    }
  });

  it('Settings: S8 above the problems of a refused file', async () => {
    const coach = fakeCoachApi();
    render(<CoachSettings api={coach.api} enabled onEnabled={noop} provider="openai" keyHint="abcd" headingId="h" />);
    await screen.findByRole('button', { name: 'Import checklist' });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(['x'], 'list.csv', { type: 'text/csv' });
    Object.defineProperty(file, 'text', { value: () => Promise.resolve('x') });
    fireEvent.change(input, { target: { files: [file] } });
    const alert = await screen.findByRole('alert');
    // The panel's own worker cannot start here, so the file is refused with the text reused for an unreadable file.
    expect(textOf(alert)).toBe("This file can't be used as a checklist:The file could not be checked.");
  });

  it('S11 closes each provider’s retention text', () => {
    for (const [provider, name] of [
      ['openai', 'OpenAI'],
      ['anthropic', 'Anthropic'],
    ] as const) {
      const r = render(<ChatRetention provider={provider} />);
      shown(
        `While Coach is on for a meeting, the transcript and that meeting's notes are also sent to ${name} during the call.`,
      );
      r.unmount();
    }
  });

  it('M1 and M2', () => {
    render(<CoachSwitch ticked={false} disabled={false} onTick={noop} />);
    expect(screen.getByRole('checkbox', { name: 'Coach this call' })).toBeTruthy();
    expect(startErrorMessage('coach-not-meet')).toBe('Coach works on Google Meet calls only.');
  });

  it('C1 to C3: the consent step names the provider, holds the user’s own statement and a disabled Start', () => {
    render(<ConsentDialog onAcknowledge={noop} onCancel={noop} coach={{ provider: 'OpenAI' }} />);
    const dialog = screen.getByRole('alertdialog');
    expect(textOf(within(dialog).getByText(/^Ask everyone/))).toBe(
      'Ask everyone in the meeting before you start: the call is transcribed and read by AI. Their voices are sent to ElevenLabs. During the call the transcript and your notes are sent to OpenAI. The transcript is kept on this computer.',
    );
    expect(within(dialog).getByRole('checkbox', { name: 'I asked, and they agreed' })).toBeTruthy();
    expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Start' }).disabled).toBe(true);
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });

  it('the status line: the Coach dot says each state in the contract’s words', () => {
    const dotText = (view: CoachView) => {
      const r = render(
        <StatusLine status={initialStatus()} running onFixMic={noop} coach={view} onRetryCoach={noop} />,
      );
      const text = textOf(r.container);
      r.unmount();
      return text;
    };
    expect(dotText(coachViewFixture({ status: 'on' }))).toContain('on, sending to OpenAI');
    expect(dotText(coachViewFixture({ status: 'on', provider: 'anthropic' }))).toContain('on, sending to Anthropic');
    expect(dotText(coachViewFixture({ status: 'at-limit' }))).toContain('waiting for the end of the call');
    expect(dotText(coachViewFixture({ status: 'hold' }))).toContain('waiting for you');
    expect(dotText(coachViewFixture({ status: 'declined' }))).toContain('off');
    expect(dotText(coachViewFixture({ status: 'paused', paused: { reason: 'unreachable', retry: false } }))).toContain(
      'paused',
    );
  });

  it('the strip, row 1: T1, T2', () => {
    strip(coachViewFixture({ answered: 12 }));
    expect(screen.getByRole('checkbox', { name: 'Coach' })).toBeTruthy();
    expect(stripText()).toContain('12 of 360 checks');
    expect(screen.getByRole('button', { name: 'Coach is about half a minute behind the call.' })).toBeTruthy();
  });

  it('the strip: the points’ states, T5', () => {
    strip(withItems(['open', 'done', 'overdue', 'still-to-do', 'not-done', 'not-checked']));
    const text = stripText();
    for (const word of [
      'not done yet',
      'done at',
      '01:12',
      'overdue',
      'still to do',
      'not done',
      'not checked',
      'next',
    ])
      expect(text).toContain(word);
    cleanup();
    strip(
      coachViewFixture({
        groups: [
          {
            name: null,
            items: [
              {
                id: 'a',
                label: 'Transcript notice',
                state: 'done',
                next: false,
                atMs: null,
                lineId: null,
                overdueMinute: null,
              },
            ],
          },
        ],
      }),
    );
    expect(stripText()).toContain('done before Start');
  });

  it('the strip: T6 to T8, the slip warning and its count', () => {
    const slip = { entry: 'refund', label: 'Refund window', correct: '30 days', lineId: 'line-1', atMs: 362_000 };
    strip(coachViewFixture({ slip, slipCount: 1 }));
    expect(textOf(screen.getByRole('alert'))).toBe("Don't say: Refund window. Correct: 30 days. 06:02 Dismiss");
    expect(stripText()).toContain('1 slip');
    cleanup();
    strip(coachViewFixture({ slip: { ...slip, correct: null }, slipCount: 2 }));
    expect(textOf(screen.getByRole('alert'))).toBe("Don't say: Refund window. 06:02 Dismiss");
    expect(stripText()).toContain('2 slips');
  });

  it('the strip: T9 to T11, doubts and the suggestion', () => {
    strip(
      coachViewFixture({
        doubtsListed: true,
        doubts: [{ key: 'd1', text: 'Worried about the price', lineId: 'line-1', atMs: 451_000, dealtWith: false }],
        suggestion: { text: 'Ask about the date', lineId: null, atMs: null, fromNotes: false },
      }),
    );
    expect(screen.getByRole('button', { name: 'Doubts: 1' })).toBeTruthy();
    expect(stripText()).toContain('Worried about the price 07:31 Dealt with');
    expect(stripText()).toContain('Try: Ask about the date');
    cleanup();
    strip(coachViewFixture({ suggestion: { text: 'the price', lineId: null, atMs: null, fromNotes: true } }));
    expect(stripText()).toContain('From your notes: the price');
  });

  it('the strip: T12 to T14', () => {
    strip(coachViewFixture({ status: 'hold' }));
    expect(stripText()).toContain('They may have said no to the transcript. Did they agree?');
    expect(screen.getByRole('button', { name: 'They agreed' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'They declined' })).toBeTruthy();
    cleanup();
    strip(coachViewFixture({ status: 'declined' }));
    expect(stripText()).toContain('They declined. Coach is off for this call. Press Stop to turn the transcript off.');
    cleanup();
    strip(coachViewFixture({ namesWorking: false }));
    expect(stripText()).toContain("Coach can't tell who is speaking until speaker names work.");
  });

  it('the strip: P1 to P6b, each pause line with its button where the contract gives one', () => {
    const pause = (paused: NonNullable<CoachView['paused']>, provider = 'openai') => {
      strip(coachViewFixture({ status: 'paused', provider, paused }));
      const text = stripText();
      const button = screen.queryByRole('button', { name: 'Try again' }) !== null;
      cleanup();
      return { text, button };
    };
    const cases: [NonNullable<CoachView['paused']>, string, boolean][] = [
      [{ reason: 'unreachable', retry: false }, "Coach paused: couldn't reach OpenAI. Trying again.", false],
      [{ reason: 'unreachable', retry: true }, "Coach paused: couldn't reach OpenAI.", true],
      [{ reason: 'rate-limited', retry: false }, 'Coach paused: OpenAI is limiting requests. Trying again.', false],
      [{ reason: 'key', retry: true }, 'Coach paused: OpenAI refused the key. Check it in Settings.', true],
      [{ reason: 'billing', retry: true }, 'Coach paused: check billing for your OpenAI account.', true],
      [{ reason: 'model', retry: true }, "Coach paused: OpenAI can't use this model right now.", true],
      [{ reason: 'unreadable', retry: false }, "Coach paused: the last answers couldn't be read. Trying again.", false],
      [{ reason: 'unreadable', retry: true }, "Coach paused: the answers couldn't be read.", true],
    ];
    for (const [paused, text, button] of cases) {
      const found = pause(paused);
      expect(found.text, text).toContain(text);
      expect(found.button, text).toBe(button);
    }
    expect(pause({ reason: 'unreachable', retry: false }, 'anthropic').text).toContain("couldn't reach Anthropic.");
  });

  it('the strip: P7 to P9 and A5', () => {
    strip(coachViewFixture({ status: 'at-limit', waitingFromMs: 3_550_000 }));
    expect(stripText()).toContain('Lines after 59:10 are checked when you press Stop.');
    cleanup();
    strip(
      coachViewFixture({
        patternsOff: [{ id: 'refund', label: 'Refund window', sinceMs: 750_000 }],
        consentOff: true,
      }),
    );
    expect(stripText()).toContain('No longer checking: Refund window.');
    expect(stripText()).toContain('No longer listening for the transcript question.');
    cleanup();
    strip(coachViewFixture({ status: 'closing' }));
    expect(stripText()).toContain('Checking the last lines.');
  });

  it('after Stop: A1 to A3', () => {
    const final = { items: [], slips: [], doubts: [], signals: { hostShare: 68, questionsBunched: true } };
    strip(
      coachViewFixture({
        status: 'ended',
        final: final as unknown as CoachView['final'],
        unchecked: { fromMs: 3_550_000, why: 'held' },
      }),
    );
    expect(stripText()).toContain('On the lines with a known speaker, you spoke about 68% of the words.');
    expect(stripText()).toContain('Most of your questions came in the first third of the call.');
    expect(stripText()).toContain('Nothing after 59:10 was checked: Coach was waiting for your answer.');
    cleanup();
    const reasons = {
      off: 'Coach was off',
      'no-key': 'there was no OpenAI key',
      held: 'Coach was waiting for your answer',
      declined: 'they declined',
      failed: 'OpenAI did not answer in time',
      interrupted: 'the last check was interrupted',
    } as const;
    for (const [why, text] of Object.entries(reasons)) {
      strip(coachViewFixture({ status: 'ended', unchecked: { fromMs: 3_550_000, why: why as keyof typeof reasons } }));
      expect(stripText(), why).toContain(`Nothing after 59:10 was checked: ${text}.`);
      cleanup();
    }
  });

  it('A4: the download button', () => {
    render(<DownloadCoachRecord meeting={{ startedAt: STORED_START }} available load={() => Promise.resolve(null)} />);
    expect(screen.getByRole('button', { name: 'Download coach record' })).toBeTruthy();
  });

  it('the record file’s fixed lines', () => {
    const file = coachRecordFile({ startedAt: STORED_START }, storedCoachRecord('m1'));
    const lines = file.split('\n');
    expect(lines[0]).toBe('Coach record');
    expect(lines[2]).toBe('Checklist: Invented club call');
    expect(lines[3]).toMatch(
      /^The host confirmed before Start, at \d\d:\d\d, that they asked and the other party agreed\.$/,
    );
    expect(lines[4]).toBe('Checked by OpenAI (gpt-6.1-sol), 0 requests, to the end of the call.');
  });

  it('the validator’s texts, as a file author reads them', () => {
    const bad = parseChecklist({ version: 3, name: '', items: [] });
    expect(bad.ok).toBe(false);
    expect(bad.ok ? [] : bad.errors).toEqual([
      'version must be 1 or 2.',
      'name must be 1 to 80 characters.',
      'items must hold at least one item.',
    ]);
    expect(parseChecklist('x')).toEqual({ ok: false, errors: ['The checklist must be a JSON object.'] });
    const refused = importLimits('list.txt', '{}');
    expect(refused.ok ? [] : refused.errors).toEqual(['list.txt: a checklist is a .json file.']);
    const many = importLimits(
      'list.json',
      JSON.stringify({ version: 1, name: 'x', items: Array.from({ length: MAX_ITEMS + 1 }, () => ({})) }),
    );
    expect(many.ok ? [] : many.errors).toContain(`items: use at most ${MAX_ITEMS} points.`);
  });

  it('the sources of K51 hold no user-facing string outside it', () => {
    const allowed: Record<string, string[]> = {
      'src/entrypoints/sidepanel/components/CoachSwitch.tsx': ['Coach this call'],
      'src/entrypoints/sidepanel/components/DownloadCoachRecord.tsx': ['Download coach record'],
      'src/entrypoints/sidepanel/components/CoachSettings.tsx': [
        'The file could not be checked.',
        'Coach',
        'Follow a checklist during the call',
        'Checklist',
        '1 point',
        ' points',
        ' · ',
        ' · imported ',
        'Replace',
        'Remove',
        'Import checklist',
        "This file can't be used as a checklist:",
      ],
      'src/entrypoints/sidepanel/coach-lines.ts': [
        'Add a checklist to use Coach.',
        'Add an ',
        ' key to use Coach.',
        'OpenAI',
        'Anthropic',
        "Coach paused: couldn't reach ",
        '. Trying again.',
        '.',
        'Coach paused: ',
        ' is limiting requests. Trying again.',
        ' refused the key. Check it in Settings.',
        'Coach paused: check billing for your ',
        ' account.',
        " can't use this model right now.",
        "Coach paused: the answers couldn't be read.",
        "Coach paused: the last answers couldn't be read. Trying again.",
      ],
      'src/entrypoints/sidepanel/components/CoachStrip.tsx': [
        'Coach is about half a minute behind the call.',
        'overdue',
        'still to do',
        'not done',
        'not checked',
        'done at',
        'done before Start',
        'not done yet',
        'next',
        'Coach was off',
        'there was no ',
        ' key',
        'Coach was waiting for your answer',
        'they declined',
        ' did not answer in time',
        'the last check was interrupted',
        'Nothing after ',
        ' was checked: ',
        'Coach',
        'of',
        'checks',
        'Checking the last lines.',
        "Don't say: ",
        '. Correct: ',
        'Dismiss',
        '1 slip',
        ' slips',
        'They may have said no to the transcript. Did they agree?',
        'They agreed',
        'They declined',
        'They declined. Coach is off for this call. Press Stop to turn the transcript off.',
        "Coach can't tell who is speaking until speaker names work.",
        'Try again',
        'Lines after',
        'are checked when you press Stop.',
        'No longer checking:',
        'No longer listening for the transcript question.',
        'On the lines with a known speaker, you spoke about',
        '% of the words.',
        'Most of your questions came in the first third of the call.',
        'Doubts:',
        'Dealt with',
        'From your notes: ',
        'Try: ',
      ],
    };
    // Not copy: module paths, identifiers, class names, selectors, media types, attribute values, state names, mark glyphs and spacing.
    const technical = (text: string) =>
      /^(\.{1,2}\/|react$)/.test(text) ||
      /^[a-z][A-Za-z0-9]*(-[a-z0-9]+)*$/.test(text) ||
      /^\s*(sr-only )?coach-|^notice( notice-error)?$/.test(text) ||
      /^\.[a-z]/.test(text) ||
      /^[a-z]+\/[a-z]|^en-US$/.test(text) ||
      /^[○✓!…✗–?#.\s]*$/.test(text);
    const byFile = collectProjectStrings(ROOT);
    const stray: string[] = [];
    for (const [file, strings] of Object.entries(allowed)) {
      const found = byFile.get(join(ROOT, file));
      expect(found, file).toBeDefined();
      for (const text of new Set(found!.filter((t) => !technical(t))))
        if (!strings.includes(text)) stray.push(`${file}: ${JSON.stringify(text)}`);
      for (const text of strings) expect(found, `${file}: ${text}`).toContain(text);
    }
    expect(stray).toEqual([]);
  });
});

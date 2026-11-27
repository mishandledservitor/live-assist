// 023 T024 (FR-015, FR-019, FR-028 to FR-032; contracts/coach-ui.md T1 to T5): the strip's first row and its points.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CoachView, ItemState, ViewItem } from '@/core/coach/view';
import { CoachStrip, type CoachStripProps } from '@/entrypoints/sidepanel/components/CoachStrip';
import { coachViewFixture } from './fake-coach-api';

afterEach(cleanup);

const item = (id: string, over: Partial<ViewItem> = {}): ViewItem => ({
  id,
  label: `Point ${id}`,
  state: 'open',
  next: false,
  atMs: null,
  lineId: null,
  overdueMinute: null,
  ...over,
});

function strip(view: CoachView, over: Partial<CoachStripProps> = {}) {
  const calls = {
    onSet: vi.fn(),
    onJump: vi.fn(),
    onDismissSlip: vi.fn(),
    onRuling: vi.fn(),
    onDoubt: vi.fn(),
    onRetry: vi.fn(),
  };
  render(<CoachStrip view={view} {...calls} {...over} />);
  return calls;
}
const region = () => screen.getByRole('region', { name: 'Coach' });
const rows = () => [...region().querySelectorAll('li.coach-item')];
const rowFor = (label: string) => rows().find((r) => r.textContent?.includes(label))!;

describe('CoachStrip: the first row (T1 to T3)', () => {
  it('is a region labelled Coach that does not announce changes', () => {
    strip(coachViewFixture());
    expect(region().getAttribute('aria-live')).toBe('off');
  });

  it('has the Coach tick box ticked while Coach is on, the count and the help text', () => {
    strip(coachViewFixture({ answered: 12, limit: 360 }));
    expect(within(region()).getByRole<HTMLInputElement>('checkbox', { name: 'Coach' }).checked).toBe(true);
    expect(within(region()).getByText('12 of 360 checks')).toBeTruthy();
    const help = within(region()).getByRole('button', { name: 'Coach is about half a minute behind the call.' });
    expect(help.getAttribute('title')).toBe('Coach is about half a minute behind the call.');
  });

  it('counts against the limit the view gives', () => {
    strip(coachViewFixture({ answered: 360, limit: 360, status: 'at-limit' }));
    expect(within(region()).getByText('360 of 360 checks')).toBeTruthy();
  });

  it('unticking turns Coach off for the meeting; ticking again turns it on', () => {
    const on = strip(coachViewFixture());
    fireEvent.click(within(region()).getByRole('checkbox', { name: 'Coach' }));
    expect(on.onSet).toHaveBeenCalledExactlyOnceWith(false);
    cleanup();
    const off = strip(coachViewFixture({ status: 'off' }));
    const box = within(region()).getByRole<HTMLInputElement>('checkbox', { name: 'Coach' });
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect(off.onSet).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('after a decline the tick box is unticked and cannot be used', () => {
    const { onSet } = strip(coachViewFixture({ status: 'declined' }));
    const box = within(region()).getByRole<HTMLInputElement>('checkbox', { name: 'Coach' });
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(true);
    fireEvent.click(box);
    expect(onSet).not.toHaveBeenCalled();
  });
});

describe('CoachStrip: the points (T4, T5, FR-029, FR-030)', () => {
  const view = coachViewFixture({
    groups: [
      {
        name: null,
        items: [item('consent', { label: 'Transcript notice', state: 'done', atMs: 12_000, lineId: 'm1:mixed:1' })],
      },
      {
        name: 'Opening',
        items: [
          item('greet', { label: 'Greeting', state: 'done', atMs: 31_000, lineId: 'm1:mixed:4' }),
          item('goal', { label: 'Their goal', next: true }),
        ],
      },
      { name: 'Price', items: [item('price', { label: 'Price said', state: 'overdue', overdueMinute: 10 })] },
    ],
  });

  it('shows groups in the order given, the ungrouped points without a heading, and the labels as the file wrote them', () => {
    strip(view);
    expect(
      within(region())
        .getAllByRole('heading')
        .map((h) => h.textContent),
    ).toEqual(['Opening', 'Price']);
    expect(rows().map((r) => r.querySelector('.coach-label')?.textContent)).toEqual([
      'Transcript notice',
      'Greeting',
      'Their goal',
      'Price said',
    ]);
    const groups = [...region().querySelectorAll('.coach-group')];
    expect(groups).toHaveLength(3);
    expect(groups[0]!.querySelector('h3, h4')).toBeNull();
  });

  it('a done point shows its time as a link named "done at {mm:ss}" that scrolls to the line', () => {
    const { onJump } = strip(view);
    const link = within(rowFor('Greeting') as HTMLElement).getByRole('link', { name: 'done at 00:31' });
    expect(link.textContent).toContain('00:31');
    fireEvent.click(link);
    expect(onJump).toHaveBeenCalledExactlyOnceWith('m1:mixed:4');
  });

  it('the transcript-notice point is shown like every other: done at the time it was said, with a link, never as confirmed before Start', () => {
    const { onJump } = strip(view);
    const row = rowFor('Transcript notice') as HTMLElement;
    expect(row.textContent).toContain('00:12');
    expect(row.textContent).not.toMatch(/before Start|confirmed/i);
    fireEvent.click(within(row).getByRole('link', { name: 'done at 00:12' }));
    expect(onJump).toHaveBeenCalledExactlyOnceWith('m1:mixed:1');
  });

  it('an open point is "not done yet" to assistive technology; the next one is also marked next', () => {
    strip(view);
    const row = rowFor('Their goal') as HTMLElement;
    expect(row.querySelector('.sr-only')?.textContent).toContain('not done yet');
    expect(row.textContent).toContain('next');
    expect(rows().filter((r) => r.querySelector('.coach-next') !== null)).toHaveLength(1);
  });

  const words: [ItemState, string][] = [
    ['overdue', 'overdue'],
    ['still-to-do', 'still to do'],
    ['not-done', 'not done'],
    ['not-checked', 'not checked'],
  ];
  it.each(words)('a %s point says "%s" in words, visibly', (state, text) => {
    strip(coachViewFixture({ groups: [{ name: null, items: [item('a', { label: 'Alpha', state })] }] }));
    const row = rowFor('Alpha') as HTMLElement;
    const shown = [...row.querySelectorAll('.coach-state')].find((e) => !e.classList.contains('sr-only'));
    expect(shown?.textContent).toBe(text);
  });

  it('an overdue point differs from an open one in place, and neither is an alert', () => {
    strip(view);
    expect(rowFor('Price said').className).toContain('coach-overdue');
    expect(rowFor('Their goal').className).not.toContain('coach-overdue');
    expect(within(region()).queryByRole('alert')).toBeNull();
  });

  it('the marks are hidden from assistive technology: the words say the state', () => {
    strip(view);
    for (const mark of region().querySelectorAll('.coach-mark')) expect(mark.getAttribute('aria-hidden')).toBe('true');
  });

  it('keeps native controls only: a tick box, a help button and links', () => {
    strip(view);
    const roles = new Set([...region().querySelectorAll('*')].map((e) => e.getAttribute('tabindex')));
    expect(roles.has('0')).toBe(false);
    expect(roles.has('-1')).toBe(false);
  });
});

// 023 T025 (FR-014, FR-026, FR-033 to FR-036, FR-038, FR-059; contracts/coach-ui.md T6 to T14, P1 to P9): the slip warning,
// the doubts, the suggestion, the ruling question and each line that says Coach is held back.
describe('CoachStrip: the slip warning (T6 to T8)', () => {
  const slip = (over: Partial<NonNullable<CoachView['slip']>> = {}) => ({
    entry: 'refund',
    label: 'refund within 30 days',
    correct: '14 days',
    lineId: 'm1:mixed:7',
    atMs: 95_000,
    ...over,
  });

  it("says what not to say and the correct figure, with the line's time as a link, as the strip's one alert", () => {
    const { onJump } = strip(coachViewFixture({ slip: slip(), slipCount: 1 }));
    const alert = within(region()).getByRole('alert');
    expect(alert.textContent).toContain("Don't say: refund within 30 days. Correct: 14 days.");
    fireEvent.click(within(alert).getByRole('link', { name: '01:35' }));
    expect(onJump).toHaveBeenCalledExactlyOnceWith('m1:mixed:7');
    expect(within(region()).getAllByRole('alert')).toHaveLength(1);
  });

  it('without a correct figure it says only what not to say', () => {
    strip(coachViewFixture({ slip: slip({ correct: null }), slipCount: 1 }));
    const alert = within(region()).getByRole('alert');
    expect(alert.textContent).toContain("Don't say: refund within 30 days.");
    expect(alert.textContent).not.toContain('Correct');
  });

  it('Dismiss clears it through the command', () => {
    const { onDismissSlip } = strip(coachViewFixture({ slip: slip(), slipCount: 1 }));
    fireEvent.click(within(within(region()).getByRole('alert')).getByRole('button', { name: 'Dismiss' }));
    expect(onDismissSlip).toHaveBeenCalledTimes(1);
  });

  it('has no alert without a slip', () => {
    strip(coachViewFixture());
    expect(within(region()).queryByRole('alert')).toBeNull();
    expect(within(region()).queryByRole('button', { name: 'Dismiss' })).toBeNull();
  });

  it('counts slips from the second on, even after the latest was dismissed', () => {
    strip(coachViewFixture({ slip: null, slipCount: 3 }));
    expect(within(region()).getByText('3 slips')).toBeTruthy();
    expect(within(region()).queryByRole('alert')).toBeNull();
  });

  it('shows 1 slip beside the warning for a single slip', () => {
    strip(coachViewFixture({ slip: slip(), slipCount: 1 }));
    expect(within(region()).getByText('1 slip')).toBeTruthy();
    expect(within(region()).getByRole('alert')).toBeTruthy();
  });

  it('keeps showing 1 slip after the only slip was dismissed, with no warning', () => {
    strip(coachViewFixture({ slip: null, slipCount: 1 }));
    expect(within(region()).getByText('1 slip')).toBeTruthy();
    expect(within(region()).queryByRole('alert')).toBeNull();
  });

  it('shows 2 slips for two', () => {
    strip(coachViewFixture({ slip: slip(), slipCount: 2 }));
    expect(within(region()).getByText('2 slips')).toBeTruthy();
  });

  it('shows no count at zero', () => {
    strip(coachViewFixture({ slip: null, slipCount: 0 }));
    expect(region().textContent).not.toMatch(/\d+ slips?/);
  });
});

describe('CoachStrip: doubts (T9, T10)', () => {
  const doubt = (key: string, text: string, atMs: number, dealtWith = false) => ({
    key,
    text,
    lineId: `m1:mixed:${key}`,
    atMs,
    dealtWith,
  });
  const doubts = [
    doubt('3', 'They may not afford the monthly price.', 65_000),
    doubt('5', 'Unsure about the date.', 125_000, true),
  ];

  it('shows the number of open doubts on a button, with the list closed while the call runs', () => {
    strip(coachViewFixture({ doubts }));
    const button = within(region()).getByRole('button', { name: 'Doubts: 1' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(within(region()).queryByText(/afford/)).toBeNull();
  });

  it('pressing it opens and closes the list: each open doubt with its words, its time as a link and Dealt with', () => {
    const { onJump, onDoubt } = strip(coachViewFixture({ doubts }));
    const button = within(region()).getByRole('button', { name: 'Doubts: 1' });
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const row = within(region())
      .getByText(/afford/)
      .closest('li')!;
    expect(row.textContent).toContain('They may not afford the monthly price. 01:05');
    fireEvent.click(within(row).getByRole('link', { name: '01:05' }));
    expect(onJump).toHaveBeenCalledExactlyOnceWith('m1:mixed:3');
    fireEvent.click(within(row).getByRole('button', { name: 'Dealt with' }));
    expect(onDoubt).toHaveBeenCalledExactlyOnceWith('3', true);
    expect(within(region()).queryByText(/Unsure about the date/)).toBeNull();
    fireEvent.click(button);
    expect(within(region()).queryByText(/afford/)).toBeNull();
  });

  it('lists the open doubts without asking when the view says so (from the closing minute)', () => {
    strip(coachViewFixture({ doubts, doubtsListed: true }));
    expect(within(region()).getByText(/afford/)).toBeTruthy();
    expect(within(region()).getByRole('button', { name: 'Doubts: 1' }).getAttribute('aria-expanded')).toBe('true');
  });

  it('a list shown without asking can be closed with the button, and opened again', () => {
    strip(coachViewFixture({ doubts, doubtsListed: true }));
    const button = within(region()).getByRole('button', { name: 'Doubts: 1' });
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(within(region()).queryByText(/afford/)).toBeNull();
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(within(region()).getByText(/afford/)).toBeTruthy();
  });

  it('reads Doubts: 0 once every doubt is dealt with, and with none', () => {
    strip(coachViewFixture({ doubts: [doubt('5', 'Unsure.', 1000, true)] }));
    expect(within(region()).getByRole('button', { name: 'Doubts: 0' })).toBeTruthy();
    cleanup();
    strip(coachViewFixture());
    expect(within(region()).getByRole('button', { name: 'Doubts: 0' })).toBeTruthy();
  });
});

describe('CoachStrip: the suggestion (T11)', () => {
  it("with a line: Try, the words and the line's time as a link", () => {
    const { onJump } = strip(
      coachViewFixture({
        suggestion: { text: 'Ask about the date.', lineId: 'm1:mixed:9', atMs: 185_000, fromNotes: false },
      }),
    );
    const line = within(region()).getByText(/^Try:/);
    expect(line.textContent).toBe('Try: Ask about the date. 03:05');
    fireEvent.click(within(line).getByRole('link', { name: '03:05' }));
    expect(onJump).toHaveBeenCalledExactlyOnceWith('m1:mixed:9');
  });

  it('from the notes: From your notes, the words and no time', () => {
    strip(coachViewFixture({ suggestion: { text: 'Mention the pilot.', lineId: null, atMs: null, fromNotes: true } }));
    const line = within(region()).getByText(/^From your notes:/);
    expect(line.textContent).toBe('From your notes: Mention the pilot.');
    expect(within(line).queryByRole('link')).toBeNull();
  });

  it('shows at most one, and nothing without one', () => {
    strip(coachViewFixture());
    expect(region().textContent).not.toMatch(/Try:|From your notes:/);
  });
});

describe('CoachStrip: consent (T12, T13)', () => {
  it('a hold asks whether they agreed, with the two answers, and nothing else of the kind', () => {
    const { onRuling } = strip(coachViewFixture({ status: 'hold' }));
    expect(region().textContent).toContain('They may have said no to the transcript. Did they agree?');
    fireEvent.click(within(region()).getByRole('button', { name: 'They agreed' }));
    fireEvent.click(within(region()).getByRole('button', { name: 'They declined' }));
    expect(onRuling.mock.calls).toEqual([['agreed'], ['declined']]);
    expect(within(region()).queryByRole('alert')).toBeNull();
  });

  it('without a hold the question is not asked, whatever else is on the strip', () => {
    for (const status of ['on', 'off', 'paused', 'at-limit', 'waiting-for-you'] as const) {
      cleanup();
      strip(coachViewFixture({ status }));
      expect(region().textContent).not.toContain('They may have said no');
      expect(within(region()).queryByRole('button', { name: 'They agreed' })).toBeNull();
    }
  });

  it('after a decline the strip says Coach is off for the call and to press Stop', () => {
    strip(coachViewFixture({ status: 'declined' }));
    expect(region().textContent).toContain(
      'They declined. Coach is off for this call. Press Stop to turn the transcript off.',
    );
    expect(within(region()).queryByRole('button', { name: 'They agreed' })).toBeNull();
  });
});

describe('CoachStrip: the lines that say Coach is held back (T14, P1 to P9)', () => {
  it('T14: speaker names are not working', () => {
    strip(coachViewFixture({ namesWorking: false }));
    expect(region().textContent).toContain("Coach can't tell who is speaking until speaker names work.");
    cleanup();
    strip(coachViewFixture({ namesWorking: true }));
    expect(region().textContent).not.toContain("can't tell who is speaking");
  });

  const paused = (
    provider: string,
    reason: NonNullable<CoachView['paused']>['reason'],
    retry: boolean,
    status: CoachView['status'],
  ) => coachViewFixture({ provider, status, paused: { reason, retry } });

  const cases: [string, CoachView, string, boolean][] = [
    [
      'P1',
      paused('openai', 'unreachable', false, 'paused'),
      "Coach paused: couldn't reach OpenAI. Trying again.",
      false,
    ],
    ['P1b', paused('openai', 'unreachable', true, 'waiting-for-you'), "Coach paused: couldn't reach OpenAI.", true],
    [
      'P2',
      paused('anthropic', 'rate-limited', false, 'paused'),
      'Coach paused: Anthropic is limiting requests. Trying again.',
      false,
    ],
    [
      'P3',
      paused('openai', 'key', true, 'waiting-for-you'),
      'Coach paused: OpenAI refused the key. Check it in Settings.',
      true,
    ],
    [
      'P4',
      paused('anthropic', 'billing', true, 'waiting-for-you'),
      'Coach paused: check billing for your Anthropic account.',
      true,
    ],
    [
      'P5',
      paused('openai', 'model', true, 'waiting-for-you'),
      "Coach paused: OpenAI can't use this model right now.",
      true,
    ],
    [
      'P6',
      paused('openai', 'unreadable', false, 'paused'),
      "Coach paused: the last answers couldn't be read. Trying again.",
      false,
    ],
    [
      'P6b',
      paused('openai', 'unreadable', true, 'waiting-for-you'),
      "Coach paused: the answers couldn't be read.",
      true,
    ],
  ];
  it.each(cases)('%s: its line, and Try again only where the contract gives it', (_id, view, text, tryAgain) => {
    const { onRetry } = strip(view);
    expect(region().textContent).toContain(text);
    const button = within(region()).queryByRole('button', { name: 'Try again' });
    expect(button !== null).toBe(tryAgain);
    if (button) {
      fireEvent.click(button);
      expect(onRetry).toHaveBeenCalledTimes(1);
    }
    expect(within(region()).queryByRole('alert')).toBeNull();
  });

  it('P7: at the limit, quietly, from what time lines wait for the end of the call', () => {
    strip(coachViewFixture({ status: 'at-limit', waitingFromMs: 5_400_000, answered: 360 }));
    expect(region().textContent).toContain('Lines after 1:30:00 are checked when you press Stop.');
    expect(within(region()).queryByRole('alert')).toBeNull();
  });

  it('P8: one line for each entry no longer checked', () => {
    strip(
      coachViewFixture({
        patternsOff: [
          { id: 'a', label: 'refund within 30 days', sinceMs: 1000 },
          { id: 'b', label: 'free for life', sinceMs: 2000 },
        ],
      }),
    );
    expect(region().textContent).toContain('No longer checking: refund within 30 days.');
    expect(region().textContent).toContain('No longer checking: free for life.');
  });

  it('P9: the transcript question is no longer listened for, and Coach goes on', () => {
    strip(coachViewFixture({ consentOff: true }));
    expect(region().textContent).toContain('No longer listening for the transcript question.');
    expect(within(region()).getByRole<HTMLInputElement>('checkbox', { name: 'Coach' }).checked).toBe(true);
  });

  it('a quiet strip says none of it', () => {
    strip(coachViewFixture());
    expect(region().textContent).not.toMatch(/paused|No longer|Lines after|They declined|They may have/);
  });
});

describe('CoachStrip: the order of the rows and the focus', () => {
  it('row 1, the slip, the hold or pause or names lines, the groups, the doubts, the suggestion', () => {
    strip(
      coachViewFixture({
        status: 'hold',
        namesWorking: false,
        slip: { entry: 'e', label: 'Slip label', correct: null, lineId: 'x', atMs: 1000 },
        slipCount: 1,
        doubts: [{ key: 'k', text: 'A doubt', lineId: 'x', atMs: 1000, dealtWith: false }],
        suggestion: { text: 'A suggestion', lineId: null, atMs: null, fromNotes: true },
      }),
    );
    const at = (text: string) => region().textContent.indexOf(text);
    const order = [
      'of 360',
      "Don't say: Slip label",
      'They may have said no',
      "can't tell who is speaking",
      'Transcript notice',
      'Doubts: 1',
      'From your notes',
    ].map(at);
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('an update moves no focus: a focused control stays focused as lines appear and go', () => {
    const base = coachViewFixture();
    const { rerender } = render(
      <CoachStrip
        view={base}
        onSet={vi.fn()}
        onJump={vi.fn()}
        onDismissSlip={vi.fn()}
        onRuling={vi.fn()}
        onDoubt={vi.fn()}
        onRetry={vi.fn()}
      />,
    );
    const box = within(region()).getByRole('checkbox', { name: 'Coach' });
    box.focus();
    const next = coachViewFixture({
      answered: 3,
      slip: { entry: 'e', label: 'Slip label', correct: null, lineId: 'x', atMs: 1000 },
      slipCount: 1,
      namesWorking: false,
      patternsOff: [{ id: 'a', label: 'Old', sinceMs: 1 }],
      suggestion: { text: 'A suggestion', lineId: null, atMs: null, fromNotes: true },
    });
    rerender(
      <CoachStrip
        view={next}
        onSet={vi.fn()}
        onJump={vi.fn()}
        onDismissSlip={vi.fn()}
        onRuling={vi.fn()}
        onDoubt={vi.fn()}
        onRetry={vi.fn()}
      />,
    );
    expect(document.activeElement).toBe(within(region()).getByRole('checkbox', { name: 'Coach' }));
    expect(document.activeElement).toBe(box);
  });

  it('a focused button inside a line that stays keeps focus when the lines around it change', () => {
    const paused = coachViewFixture({
      status: 'waiting-for-you',
      provider: 'openai',
      paused: { reason: 'billing', retry: true },
    });
    const props = {
      onSet: vi.fn(),
      onJump: vi.fn(),
      onDismissSlip: vi.fn(),
      onRuling: vi.fn(),
      onDoubt: vi.fn(),
      onRetry: vi.fn(),
    };
    const { rerender } = render(<CoachStrip view={paused} {...props} />);
    const button = within(region()).getByRole('button', { name: 'Try again' });
    button.focus();
    rerender(<CoachStrip view={{ ...paused, namesWorking: false, consentOff: true }} {...props} />);
    expect(document.activeElement).toBe(within(region()).getByRole('button', { name: 'Try again' }));
  });
});

// 023 T027 (FR-040, FR-041, FR-042, FR-043; contracts/coach-ui.md A1 to A5): the strip after Stop.
describe('CoachStrip: after Stop (A1 to A5)', () => {
  const finalOf = (over: Partial<NonNullable<CoachView['final']>> = {}): NonNullable<CoachView['final']> => ({
    at: 600_000,
    lastCheck: true,
    items: [],
    slips: [],
    doubts: [],
    signals: { hostShare: null, questionsBunched: false },
    ...over,
  });
  const ended = (over: Partial<CoachView> = {}) => coachViewFixture({ status: 'ended', final: finalOf(), ...over });

  it('A5: while the last check runs it says so, and the first row has no tick box and no count', () => {
    strip(coachViewFixture({ status: 'closing' }));
    expect(region().textContent).toContain('Checking the last lines.');
    expect(within(region()).queryByRole('checkbox')).toBeNull();
    expect(region().textContent).not.toMatch(/\d+ of \d+/);
  });

  it('after the check there is no tick box, no count and no A5 line', () => {
    strip(ended());
    expect(within(region()).queryByRole('checkbox')).toBeNull();
    expect(region().textContent).not.toMatch(/\d+ of \d+/);
    expect(region().textContent).not.toContain('Checking the last lines.');
  });

  it('the points read done with their time, not done, or not checked; an overdue one keeps the word', () => {
    strip(
      ended({
        groups: [
          {
            name: null,
            items: [
              item('a', { label: 'Alpha', state: 'done', atMs: 90_000, lineId: 'm1:mixed:2', overdueMinute: 2 }),
              item('b', { label: 'Beta', state: 'not-done', overdueMinute: 10 }),
              item('c', { label: 'Gamma', state: 'not-checked' }),
              item('d', { label: 'Delta', state: 'done', atMs: 12_000, lineId: 'm1:mixed:1' }),
            ],
          },
        ],
      }),
    );
    expect(within(rowFor('Alpha') as HTMLElement).getByRole('link', { name: 'done at 01:30' })).toBeTruthy();
    expect(rowFor('Alpha').textContent).toContain('overdue');
    expect(rowFor('Beta').textContent).toContain('not done');
    expect(rowFor('Beta').textContent).toContain('overdue');
    expect(rowFor('Gamma').textContent).toContain('not checked');
    expect(rowFor('Gamma').textContent).not.toContain('overdue');
    expect(rowFor('Delta').textContent).not.toContain('overdue');
    expect(region().textContent).not.toContain('next');
  });

  it('A1: the share of words, as a whole percent, only when the record has one', () => {
    strip(ended({ final: finalOf({ signals: { hostShare: 67, questionsBunched: false } }) }));
    expect(region().textContent).toContain('On the lines with a known speaker, you spoke about 67% of the words.');
    cleanup();
    strip(ended());
    expect(region().textContent).not.toContain('you spoke about');
  });

  it('A2: the questions line, only when the record has it', () => {
    strip(ended({ final: finalOf({ signals: { hostShare: null, questionsBunched: true } }) }));
    expect(region().textContent).toContain('Most of your questions came in the first third of the call.');
    cleanup();
    strip(ended());
    expect(region().textContent).not.toContain('first third');
  });

  it('shows neither observation while the meeting runs', () => {
    strip(coachViewFixture({ final: finalOf({ signals: { hostShare: 80, questionsBunched: true } }) }));
    expect(region().textContent).not.toContain('you spoke about');
    expect(region().textContent).not.toContain('first third');
  });

  const why: [NonNullable<CoachView['unchecked']>['why'], string][] = [
    ['off', 'Nothing after 12:05 was checked: Coach was off.'],
    ['no-key', 'Nothing after 12:05 was checked: there was no OpenAI key.'],
    ['held', 'Nothing after 12:05 was checked: Coach was waiting for your answer.'],
    ['declined', 'Nothing after 12:05 was checked: they declined.'],
    ['failed', 'Nothing after 12:05 was checked: OpenAI did not answer in time.'],
    ['interrupted', 'Nothing after 12:05 was checked: the last check was interrupted.'],
  ];
  it.each(why)('A3 (%s): from what time nothing was checked and why', (reason, line) => {
    strip(ended({ unchecked: { fromMs: 725_000, why: reason } }));
    expect(region().textContent).toContain(line);
  });

  it('A3 names Anthropic for a Claude meeting', () => {
    strip(ended({ provider: 'anthropic', unchecked: { fromMs: 725_000, why: 'failed' } }));
    expect(region().textContent).toContain('Nothing after 12:05 was checked: Anthropic did not answer in time.');
  });

  it('no A3 line when the call was checked to its end', () => {
    strip(ended());
    expect(region().textContent).not.toContain('was checked');
  });

  it('Dealt with and Dismiss still work, the open doubts are listed, and nothing else offers a change', () => {
    const { onDoubt, onDismissSlip } = strip(
      ended({
        slip: { entry: 'e', label: 'Slip label', correct: null, lineId: 'm1:mixed:1', atMs: 1000 },
        slipCount: 1,
        doubts: [{ key: 'k1', text: 'A doubt', lineId: 'm1:mixed:1', atMs: 2000, dealtWith: false }],
        doubtsListed: true,
      }),
    );
    fireEvent.click(within(region()).getByRole('button', { name: 'Dealt with' }));
    fireEvent.click(within(region()).getByRole('button', { name: 'Dismiss' }));
    expect(onDoubt).toHaveBeenCalledExactlyOnceWith('k1', true);
    expect(onDismissSlip).toHaveBeenCalledTimes(1);
    expect(within(region()).queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(within(region()).queryByRole('button', { name: 'They agreed' })).toBeNull();
    expect(region().textContent).not.toContain("can't tell who is speaking");
  });

  it('A4: the download goes in the strip where the footer is given', () => {
    strip(ended(), { footer: <button type="button">Download coach record</button> });
    expect(within(region()).getByRole('button', { name: 'Download coach record' })).toBeTruthy();
  });
});

describe('CoachStrip: focus after a button that goes away is pressed', () => {
  const slip = { entry: 'e', label: 'Refund window', correct: null, lineId: 'm1:mixed:3', atMs: 30_000 };
  const doubt = (key: string, text: string) => ({
    key,
    text,
    lineId: `m1:mixed:${key}`,
    atMs: 65_000,
    dealtWith: false,
  });

  /** Renders the strip, presses the named button with the focus on it, then gives the strip the view that follows. */
  function pressThenUpdate(before: CoachView, press: string, after: CoachView, which = 0) {
    const calls = {
      onSet: vi.fn(),
      onJump: vi.fn(),
      onDismissSlip: vi.fn(),
      onRuling: vi.fn(),
      onDoubt: vi.fn(),
      onRetry: vi.fn(),
    };
    const { rerender } = render(<CoachStrip view={before} {...calls} />);
    const button = within(region()).getAllByRole('button', { name: press })[which]!;
    button.focus();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    rerender(<CoachStrip view={after} {...calls} />);
    return calls;
  }

  it('Dismiss: the focus goes to the Coach tick box, not to the page', () => {
    pressThenUpdate(coachViewFixture({ slip, slipCount: 1 }), 'Dismiss', coachViewFixture({ slipCount: 1 }));
    expect(document.activeElement).toBe(within(region()).getByRole('checkbox', { name: 'Coach' }));
  });

  it('They agreed and They declined: the focus goes to the first control that is left', () => {
    pressThenUpdate(coachViewFixture({ status: 'hold' }), 'They agreed', coachViewFixture());
    expect(document.activeElement).toBe(within(region()).getByRole('checkbox', { name: 'Coach' }));
    cleanup();
    pressThenUpdate(coachViewFixture({ status: 'hold' }), 'They declined', coachViewFixture({ status: 'declined' }));
    // The tick box is disabled once they declined: the help mark is what is left in the first row.
    expect(document.activeElement).toBe(
      within(region()).getByRole('button', { name: 'Coach is about half a minute behind the call.' }),
    );
  });

  it('Dealt with: the next Dealt with when there is one, else the Doubts button', () => {
    const both = [doubt('3', 'First doubt.'), doubt('5', 'Second doubt.')];
    pressThenUpdate(
      coachViewFixture({ doubts: both, doubtsListed: true }),
      'Dealt with',
      coachViewFixture({ doubts: [{ ...both[0]!, dealtWith: true }, both[1]!], doubtsListed: true }),
    );
    expect(document.activeElement).toBe(within(region()).getByRole('button', { name: 'Dealt with' }));
    cleanup();
    // The last in the list: the one before it.
    pressThenUpdate(
      coachViewFixture({ doubts: both, doubtsListed: true }),
      'Dealt with',
      coachViewFixture({ doubts: [both[0]!, { ...both[1]!, dealtWith: true }], doubtsListed: true }),
      1,
    );
    expect(document.activeElement).toBe(within(region()).getByRole('button', { name: 'Dealt with' }));
    cleanup();
    pressThenUpdate(
      coachViewFixture({ doubts: [both[0]!], doubtsListed: true }),
      'Dealt with',
      coachViewFixture({ doubts: [{ ...both[0]!, dealtWith: true }], doubtsListed: true }),
    );
    expect(document.activeElement).toBe(within(region()).getByRole('button', { name: 'Doubts: 0' }));
  });
});

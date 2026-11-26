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
  const onSet = vi.fn();
  const onJump = vi.fn();
  render(<CoachStrip view={view} onSet={onSet} onJump={onJump} {...over} />);
  return { onSet, onJump };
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
    expect(within(region()).getByText('12 of 360')).toBeTruthy();
    const help = within(region()).getByRole('button', { name: 'About half a minute behind the call.' });
    expect(help.getAttribute('title')).toBe('About half a minute behind the call.');
  });

  it('counts against the limit the view gives', () => {
    strip(coachViewFixture({ answered: 360, limit: 360, status: 'at-limit' }));
    expect(within(region()).getByText('360 of 360')).toBeTruthy();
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
      { name: null, items: [item('consent', { label: 'Confirmed before Start', state: 'done' })] },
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
      'Confirmed before Start',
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

  it('a point ticked by the confirmation says done before Start and has no link', () => {
    strip(view);
    const row = rowFor('Confirmed before Start') as HTMLElement;
    expect(row.textContent).toContain('done before Start');
    expect(within(row).queryByRole('link')).toBeNull();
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

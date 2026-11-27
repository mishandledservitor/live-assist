// The coach strip (023 contracts/coach-ui.md "The strip", FR-028 to FR-032): between the status line and the transcript,
// for a meeting with a coach record. Row 1: the Coach tick box, the count against the limit and the help text; then every
// point under its group, each state given as a mark and in words. A native control everywhere, no key taken over, no focus
// moved by an update, nothing announced (`aria-live="off"`). The one exception is the user's own press of a button that then
// goes away (Dismiss, They agreed, They declined, Dealt with): the focus would fall to the page, so it moves, as the button
// is pressed, to a control that stays.
import { useRef, useState, type ReactNode } from 'react';
import { formatOffset } from '../../../core/transcript/model';
import type { CoachView, ViewItem } from '../../../core/coach/view';
import { pauseLine, providerName } from '../coach-lines';
import './coach.css';

export interface CoachStripProps {
  view: CoachView;
  /** The tick box: Coach on or off for this meeting. */
  onSet: (on: boolean) => void;
  /** A time link: scrolls the transcript to the line. */
  onJump: (lineId: string) => void;
  /** T7: clears the slip warning. */
  onDismissSlip: () => void;
  /** T12: the user's ruling on whether they agreed to the transcript. */
  onRuling: (answer: 'agreed' | 'declined') => void;
  /** T10: marks a doubt dealt with. */
  onDoubt: (key: string, dealtWith: boolean) => void;
  /** `Try again` on a pause line. */
  onRetry: () => void;
  /** A4: the download of the coach record, offered after Stop. */
  footer?: ReactNode;
}

/** T3. */
const HELP = 'Coach is about half a minute behind the call.';

const MARKS: Record<ViewItem['state'], string> = {
  open: '○',
  done: '✓',
  overdue: '!',
  'still-to-do': '…',
  'not-done': '✗',
  'not-checked': '–',
};

/** The words shown beside the mark (T5); an open point is only spoken as `not done yet`. */
const SHOWN: Partial<Record<ViewItem['state'], string>> = {
  overdue: 'overdue',
  'still-to-do': 'still to do',
  'not-done': 'not done',
  'not-checked': 'not checked',
};

function State({ item, onJump }: { item: ViewItem; onJump: (lineId: string) => void }) {
  if (item.state === 'done') {
    if (item.lineId !== null && item.atMs !== null) {
      const lineId = item.lineId;
      return (
        <a
          className="coach-time"
          href={`#${lineId}`}
          onClick={(e) => {
            e.preventDefault();
            onJump(lineId);
          }}
        >
          <span className="sr-only coach-state">done at</span> {formatOffset(item.atMs)}
        </a>
      );
    }
    return <span className="coach-state">done before Start</span>;
  }
  if (item.state === 'open') return <span className="sr-only coach-state">not done yet</span>;
  return <span className="coach-state">{SHOWN[item.state]}</span>;
}

function Item({ item, finished, onJump }: { item: ViewItem; finished: boolean; onJump: (lineId: string) => void }) {
  return (
    <li className={`coach-item coach-${item.state}${item.next ? ' coach-is-next' : ''}`}>
      <span className="coach-mark" aria-hidden="true">
        {MARKS[item.state]}
      </span>
      <span className="coach-label">{item.label}</span> <State item={item} onJump={onJump} />
      {finished && item.overdueMinute !== null && item.state !== 'overdue' && (
        <>
          {' '}
          <span className="coach-state coach-was-overdue">overdue</span>
        </>
      )}
      {item.next && (
        <>
          {' '}
          <span className="coach-next">next</span>
        </>
      )}
    </li>
  );
}

/** A time that scrolls the transcript to its line. */
function TimeLink({ ms, lineId, onJump }: { ms: number; lineId: string; onJump: (lineId: string) => void }) {
  return (
    <a
      className="coach-time"
      href={`#${lineId}`}
      onClick={(e) => {
        e.preventDefault();
        onJump(lineId);
      }}
    >
      {formatOffset(ms)}
    </a>
  );
}

/** A3: why the call was not checked to its end. */
function uncheckedLine(view: CoachView): string | null {
  const { unchecked } = view;
  if (unchecked === null) return null;
  const provider = providerName(view.provider);
  const why = {
    off: 'Coach was off',
    'no-key': `there was no ${provider} key`,
    held: 'Coach was waiting for your answer',
    declined: 'they declined',
    failed: `${provider} did not answer in time`,
    interrupted: 'the last check was interrupted',
  }[unchecked.why];
  return `Nothing after ${formatOffset(unchecked.fromMs)} was checked: ${why}.`;
}

export function CoachStrip({
  view,
  onSet,
  onJump,
  onDismissSlip,
  onRuling,
  onDoubt,
  onRetry,
  footer,
}: CoachStripProps) {
  // The user's choice for the doubts list; until there is one the view says (it lists them itself from the closing minute).
  const section = useRef<HTMLElement>(null);
  /** Moves the focus to a control that stays, at the user's own press of one that is about to go. */
  const focusIn = (selector: string) => section.current?.querySelector<HTMLElement>(selector)?.focus();
  const [doubtsChoice, setDoubtsChoice] = useState<boolean | null>(null);
  const declined = view.status === 'declined';
  // After Stop (FR-040, FR-041): the points are final and only doubts and the slip warning can still be changed.
  const finished = view.status === 'closing' || view.status === 'ended';
  const on = view.status !== 'off' && !declined;
  const pause = pauseLine(view);
  const openDoubts = view.doubts.filter((d) => !d.dealtWith);
  const doubtsShown = doubtsChoice ?? view.doubtsListed;
  const { slip, suggestion } = view;
  return (
    <section ref={section} aria-label="Coach" aria-live="off" className="coach-strip">
      <div className="coach-row">
        {!finished && (
          <>
            <label className="coach-switch">
              <input type="checkbox" checked={on} disabled={declined} onChange={() => !declined && onSet(!on)} /> Coach
            </label>
            <span className="coach-count">
              {view.answered} of {view.limit} checks
            </span>
          </>
        )}
        <button type="button" className="coach-help" aria-label={HELP} title={HELP}>
          ?
        </button>
      </div>
      {view.status === 'closing' && <p className="coach-note">Checking the last lines.</p>}
      {slip && (
        <div role="alert" className="coach-slip">
          <span>
            {slip.correct === null
              ? `Don't say: ${slip.label}.`
              : `Don't say: ${slip.label}. Correct: ${slip.correct}.`}
          </span>{' '}
          <TimeLink ms={slip.atMs} lineId={slip.lineId} onJump={onJump} />{' '}
          <button
            type="button"
            onClick={() => {
              focusIn('.coach-row input:not(:disabled), .coach-row .coach-help');
              onDismissSlip();
            }}
          >
            Dismiss
          </button>
        </div>
      )}
      {view.slipCount >= 1 && (
        <p className="coach-note">{view.slipCount === 1 ? '1 slip' : `${view.slipCount} slips`}</p>
      )}
      {view.status === 'hold' && (
        <p className="coach-note">
          They may have said no to the transcript. Did they agree?{' '}
          <button
            type="button"
            onClick={() => {
              focusIn('.coach-row input:not(:disabled), .coach-row .coach-help');
              onRuling('agreed');
            }}
          >
            They agreed
          </button>{' '}
          <button
            type="button"
            onClick={() => {
              // The tick box is disabled once they declined: the help mark is the control that stays.
              focusIn('.coach-row .coach-help');
              onRuling('declined');
            }}
          >
            They declined
          </button>
        </p>
      )}
      {declined && (
        <p className="coach-note">They declined. Coach is off for this call. Press Stop to turn the transcript off.</p>
      )}
      {!finished && !view.namesWorking && (
        <p className="coach-note">Coach can&apos;t tell who is speaking until speaker names work.</p>
      )}
      {pause && (
        <p className="coach-note">
          {pause.text}
          {pause.tryAgain && (
            <>
              {' '}
              <button type="button" onClick={onRetry}>
                Try again
              </button>
            </>
          )}
        </p>
      )}
      {view.status === 'at-limit' && view.waitingFromMs !== null && (
        <p className="coach-note">Lines after {formatOffset(view.waitingFromMs)} are checked when you press Stop.</p>
      )}
      {view.patternsOff.map((p) => (
        <p className="coach-note" key={p.id}>
          No longer checking: {p.label}.
        </p>
      ))}
      {view.consentOff && <p className="coach-note">No longer listening for the transcript question.</p>}
      {view.groups.map((group) => (
        <div className="coach-group" key={group.name ?? ''}>
          {group.name !== null && <h4 className="coach-group-name">{group.name}</h4>}
          <ul className="coach-items">
            {group.items.map((item) => (
              <Item key={item.id} item={item} finished={finished} onJump={onJump} />
            ))}
          </ul>
        </div>
      ))}
      {uncheckedLine(view) !== null && <p className="coach-note">{uncheckedLine(view)}</p>}
      {view.status === 'ended' && view.final !== null && view.final.signals.hostShare !== null && (
        <p className="coach-note">
          On the lines with a known speaker, you spoke about {view.final.signals.hostShare}% of the words.
        </p>
      )}
      {view.status === 'ended' && view.final?.signals.questionsBunched === true && (
        <p className="coach-note">Most of your questions came in the first third of the call.</p>
      )}
      <div className="coach-doubts">
        <button
          type="button"
          className="coach-doubts-button"
          aria-expanded={doubtsShown}
          onClick={() => setDoubtsChoice(!doubtsShown)}
        >
          Doubts: {openDoubts.length}
        </button>
        {doubtsShown && openDoubts.length > 0 && (
          <ul className="coach-doubt-list">
            {openDoubts.map((d) => (
              <li key={d.key}>
                {d.text} <TimeLink ms={d.atMs} lineId={d.lineId} onJump={onJump} />{' '}
                <button
                  type="button"
                  onClick={(event) => {
                    // The next doubt's button, else the one before it, else the Doubts button that opens the list.
                    const row = event.currentTarget.closest('li');
                    const near = row?.nextElementSibling ?? row?.previousElementSibling;
                    const target = near?.querySelector<HTMLElement>('button') ?? null;
                    if (target) target.focus();
                    else focusIn('.coach-doubts-button');
                    onDoubt(d.key, true);
                  }}
                >
                  Dealt with
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {suggestion && (
        <p className="coach-suggestion">
          {suggestion.fromNotes ? 'From your notes: ' : 'Try: '}
          {suggestion.text}
          {suggestion.lineId !== null && suggestion.atMs !== null && (
            <>
              {' '}
              <TimeLink ms={suggestion.atMs} lineId={suggestion.lineId} onJump={onJump} />
            </>
          )}
        </p>
      )}
      {footer}
    </section>
  );
}

// The coach strip (023 contracts/coach-ui.md "The strip", FR-028 to FR-032): between the status line and the transcript,
// for a meeting with a coach record. Row 1: the Coach tick box, the count against the limit and the help text; then every
// point under its group, each state given as a mark and in words. A native control everywhere, no key taken over, no focus
// moved by an update, nothing announced (`aria-live="off"`).
import { formatOffset } from '../../../core/transcript/model';
import type { CoachView, ViewItem } from '../../../core/coach/view';
import './coach.css';

export interface CoachStripProps {
  view: CoachView;
  /** The tick box: Coach on or off for this meeting. */
  onSet: (on: boolean) => void;
  /** A time link: scrolls the transcript to the line. */
  onJump: (lineId: string) => void;
}

/** T3. */
const HELP = 'About half a minute behind the call.';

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

function Item({ item, onJump }: { item: ViewItem; onJump: (lineId: string) => void }) {
  return (
    <li className={`coach-item coach-${item.state}${item.next ? ' coach-is-next' : ''}`}>
      <span className="coach-mark" aria-hidden="true">
        {MARKS[item.state]}
      </span>
      <span className="coach-label">{item.label}</span> <State item={item} onJump={onJump} />
      {item.next && (
        <>
          {' '}
          <span className="coach-next">next</span>
        </>
      )}
    </li>
  );
}

export function CoachStrip({ view, onSet, onJump }: CoachStripProps) {
  const declined = view.status === 'declined';
  const on = view.status !== 'off' && !declined;
  return (
    <section aria-label="Coach" aria-live="off" className="coach-strip">
      <div className="coach-row">
        <label className="coach-switch">
          <input type="checkbox" checked={on} disabled={declined} onChange={() => !declined && onSet(!on)} /> Coach
        </label>
        <span className="coach-count">
          {view.answered} of {view.limit}
        </span>
        <button type="button" className="coach-help" aria-label={HELP} title={HELP}>
          ?
        </button>
      </div>
      {view.groups.map((group) => (
        <div className="coach-group" key={group.name ?? ''}>
          {group.name !== null && <h4 className="coach-group-name">{group.name}</h4>}
          <ul className="coach-items">
            {group.items.map((item) => (
              <Item key={item.id} item={item} onJump={onJump} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

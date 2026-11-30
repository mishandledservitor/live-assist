// `Coach this call` (023 FR-008, contracts/coach-ui.md M1): the tick box before Start, beside the notes control. It is
// held by StartControls, which resets it after every meeting; nothing here remembers it.
import './coach.css';

export function CoachSwitch({
  ticked,
  disabled,
  onTick,
}: {
  ticked: boolean;
  disabled: boolean;
  onTick: (ticked: boolean) => void;
}) {
  return (
    <label className="coach-switch">
      <input type="checkbox" checked={ticked} disabled={disabled} onChange={(e) => onTick(e.target.checked)} /> Coach
      this call
    </label>
  );
}

// Settings → Coach (023 FR-001 to FR-007; contracts/coach-ui.md S1 to S10, S12). One tick box, off by default; with it
// on, the checklist control and the line saying what is missing. Coach has no provider choice, no model choice and no key
// field of its own: it uses the chat provider (decision 130), whose choice, key and retention text are the existing ones
// under Questions, shown once whenever Ask or Coach is on (decision 131). A file is checked in the panel's worker
// (T033) before anything is sent to the service worker; a refused file lists every problem and stores nothing.
import { useEffect, useRef, useState } from 'react';
import type { ChatProviderId } from '../../../core/chat/models';
import type { CoachChecklistInfo } from '../../../core/messaging/protocol';
import type { CoachApi } from '../coach-api';
import { checkChecklistFile } from '../checklist-check';
import { coachNeedsLine } from '../coach-lines';

export interface CoachSettingsProps {
  api: CoachApi;
  enabled: boolean;
  onEnabled: (enabled: boolean) => void;
  /** The chat provider setting, and the last four characters of its key (null: no key saved). */
  provider: ChatProviderId;
  keyHint: string | null;
  /** The stored checklist changed (imported, replaced or removed). */
  onChecklist?: ((info: CoachChecklistInfo) => void) | undefined;
  headingId: string;
}

/** `imported {date}` of S6: the day, in the language of the rest of the panel. */
const importedOn = (at: number) =>
  new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

const UNREADABLE = 'The file could not be checked.';

export function CoachSettings({
  api,
  enabled,
  onEnabled,
  provider,
  keyHint,
  onChecklist,
  headingId,
}: CoachSettingsProps) {
  // undefined while the stored checklist is being read: nothing about it is said until then.
  const [info, setInfo] = useState<CoachChecklistInfo | undefined>(undefined);
  const [errors, setErrors] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const chooser = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let current = true;
    void api.checklistInfo().then(
      (stored) => {
        if (current) setInfo(stored);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [api]);

  const changed = (next: CoachChecklistInfo) => {
    setInfo(next);
    onChecklist?.(next);
  };

  async function pick(file: File) {
    setBusy(true);
    setErrors(null);
    try {
      const text = await file.text();
      const checked = await checkChecklistFile(file.name, text);
      if (!checked.ok) return setErrors(checked.errors);
      const reply = await api.importChecklist(file.name, text);
      if (!reply.ok) return setErrors(reply.errors);
      changed({ name: reply.name, items: reply.items, importedAt: reply.importedAt });
    } catch {
      setErrors([UNREADABLE]);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      if (await api.removeChecklist()) {
        setErrors(null);
        changed(null);
      }
    } finally {
      setBusy(false);
    }
  }

  const choose = () => chooser.current?.click();

  return (
    <>
      <h3 id={headingId}>Coach</h3>
      <label className="setting-row">
        <input type="checkbox" checked={enabled} onChange={(e) => onEnabled(e.target.checked)} /> Follow a checklist
        during the call
      </label>
      {enabled && (
        <>
          <h4>Checklist</h4>
          <input
            ref={chooser}
            type="file"
            accept=".json,application/json"
            hidden
            tabIndex={-1}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void pick(file);
            }}
          />
          {info ? (
            <p className="field-row">
              {`${info.name} · ${info.items === 1 ? '1 point' : `${info.items} points`} · imported ${importedOn(info.importedAt)}`}{' '}
              <button type="button" className="secondary" onClick={choose} disabled={busy}>
                Replace
              </button>{' '}
              <button type="button" className="secondary" onClick={() => void remove()} disabled={busy}>
                Remove
              </button>
            </p>
          ) : (
            info === null && (
              <p className="field-row">
                <button type="button" onClick={choose} disabled={busy}>
                  Import checklist
                </button>
              </p>
            )
          )}
          {errors && (
            <div role="alert" className="notice notice-error">
              <p>This file can&apos;t be used as a checklist:</p>
              <ul>
                {errors.map((error, i) => (
                  <li key={i}>{error}</li>
                ))}
              </ul>
            </div>
          )}
          {info === null && <p>{coachNeedsLine('checklist', provider)}</p>}
          {keyHint === null && <p>{coachNeedsLine('key', provider)}</p>}
        </>
      )}
    </>
  );
}

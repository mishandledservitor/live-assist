// What each owner of a coach record may write (023 FR-060, data-model.md "Who owns what", research R15). A change names the
// fields of its owner and nothing else: the types refuse a command that writes the run or consent and a beat that writes
// the switch or the phase, and `apply` refuses it again at run time for anything that got past the types. Pure.
import type { CoachRecord } from './record';

export const BEAT_FIELDS = [
  'ticks',
  'patternSlips',
  'suggestion',
  'overdue',
  'counts',
  'usage',
  'run',
  'consent',
  'checkedUntilMs',
  'patternsOff',
  'consentOff',
  'turns',
  'inFlight',
  // Where the latest request went (decision 130): the chat provider and Coach's model for it, read at every send.
  'provider',
  'model',
] as const;
/**
 * A command's fields. `inFlight` is there only to be cleared: switching Coach off clears the request in flight in the same
 * update, so that switching it on again cannot let that request's late answer be applied (research R15).
 */
export const COMMAND_FIELDS = [
  'switch',
  'switchedOffAtMs',
  'hostRuling',
  'retryAskedAt',
  'dismissedSlip',
  'inFlight',
] as const;
export const STOP_FIELDS = ['phase', 'closingAt', 'unchecked', 'final', 'turns', 'inFlight'] as const;

type BeatField = (typeof BEAT_FIELDS)[number];
type CommandField = (typeof COMMAND_FIELDS)[number];
type StopField = (typeof STOP_FIELDS)[number];

export type BeatPatch = Partial<Pick<CoachRecord, BeatField>>;
/** A command's one write into the ticks: a doubt's `dealtWith`, which the user alone sets. */
export type CommandPatch = Partial<Omit<Pick<CoachRecord, CommandField>, 'inFlight'>> & {
  /** Only ever cleared by a command. */
  inFlight?: null;
  doubt?: { key: string; dealtWith: boolean };
};
export type StopPatch = Partial<Pick<CoachRecord, StopField>>;

/** What a patch `P` may be: its own fields, and any key outside them typed `never`, so a literal that names one does not compile. */
type Only<P, Allowed extends PropertyKey> = Record<Exclude<keyof P, Allowed>, never>;

/** One change to a coach record, made by its owner. `apply` returns the record as it should now be, or null for no change. */
export interface CoachChange {
  readonly owner: 'beat' | 'command' | 'stop';
  apply(record: CoachRecord): CoachRecord | null;
}

const same = (a: unknown, b: unknown): boolean => Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b);

function merge(
  owner: CoachChange['owner'],
  allowed: readonly string[],
  record: CoachRecord,
  patch: Record<string, unknown> | null,
): CoachRecord | null {
  if (patch === null) return null;
  let next: Record<string, unknown> = { ...record };
  let changed = false;
  for (const [field, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (!allowed.includes(field)) throw new Error(`A ${owner}'s change may not write "${field}".`);
    if (owner === 'command' && field === 'inFlight' && value !== null)
      throw new Error(`A command's change may only clear "inFlight".`);
    if (same(record[field as keyof CoachRecord], value)) continue;
    next = { ...next, [field]: value };
    changed = true;
  }
  return changed ? (next as unknown as CoachRecord) : null;
}

export function beatChange<P extends BeatPatch & Only<P, BeatField>>(
  make: (record: CoachRecord) => P | null,
): CoachChange {
  return { owner: 'beat', apply: (record) => merge('beat', BEAT_FIELDS, record, make(record)) };
}

export function stopChange<P extends StopPatch & Only<P, StopField>>(
  make: (record: CoachRecord) => P | null,
): CoachChange {
  return { owner: 'stop', apply: (record) => merge('stop', STOP_FIELDS, record, make(record)) };
}

export function commandChange<P extends CommandPatch & Only<P, CommandField | 'doubt'>>(
  make: (record: CoachRecord) => P | null,
): CoachChange {
  return {
    owner: 'command',
    apply(record) {
      const patch = make(record);
      if (patch === null) return null;
      const { doubt, ...fields } = patch as CommandPatch;
      const moved = merge('command', COMMAND_FIELDS, record, fields);
      const base = moved ?? record;
      const index = doubt ? base.ticks.doubts.findIndex((d) => d.key === doubt.key) : -1;
      if (!doubt || index < 0 || base.ticks.doubts[index]?.dealtWith === doubt.dealtWith) return moved;
      const doubts = base.ticks.doubts.map((d, i) => (i === index ? { ...d, dealtWith: doubt.dealtWith } : d));
      return { ...base, ticks: { ...base.ticks, doubts } };
    },
  };
}

/** The beat's fields of a whole record, as a patch: what `prepareBeat` and `completeBeat` change, without the rest. */
export function beatPatchOf(record: CoachRecord): BeatPatch {
  return Object.fromEntries(BEAT_FIELDS.map((f) => [f, record[f]]));
}

/** Stop's fields of a whole record, as a patch: what `closeRecord` changes. */
export function stopPatchOf(record: CoachRecord): StopPatch {
  return Object.fromEntries(STOP_FIELDS.map((f) => [f, record[f]]));
}

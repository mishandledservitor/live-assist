// The coach's checklist file (022 contracts/checklist-format.md, FR-001, FR-002). Pure: a file is returned whole or
// refused with every problem found. Nothing about any one company lives here; a company brings its own file.
import { matchTexts } from './numbers';

/** Who has to say an item: the user running the call, or the person they are talking to. */
export type Party = 'host' | 'other';

export interface ChecklistItem {
  id: string;
  /** Shown in the panel, in call order. */
  label: string;
  who: Party;
  /** One sentence: what counts as done. Given to the model. */
  description: string;
  group: string | null;
  /** Still open two minutes into the conversation: a warning, not an ordinary open item (FR-006). */
  mustHit: boolean;
  /**
   * Version 2, must-hit items only: the minute at which the item is overdue if still open, or `'end'` for an item that
   * belongs at the close of the call (023 FR-022). Null: the 022 rule, overdue two minutes into the conversation.
   */
  dueBy: number | 'end' | null;
}

export type NeverSayEntry = { id: string; label: string; correct: string | null } & (
  { kind: 'pattern'; pattern: string } | { kind: 'described'; description: string }
);

export interface ConsentEntry {
  /** The item the local consent check ticks; no model answer ever does (FR-005). */
  item: string;
  /** Patterns that must all match the host's line for it to be the consent sentence. */
  host: string[];
}

export interface Checklist {
  version: 1 | 2;
  name: string;
  items: ChecklistItem[];
  consent: ConsentEntry | null;
  neverSay: NeverSayEntry[];
  /** Sentences the script tells the host to say; no never-say pattern may match one. */
  approvedLines: string[];
  /** Version 2: the minute from which the call is treated as closing (023 FR-022). Null when the file gives none. */
  closingMinute: number | null;
}

export type ParsedChecklist = { ok: true; checklist: Checklist } | { ok: false; errors: string[] };

const ID = /^[A-Za-z0-9-]{1,40}$/;
const isMinute = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 240;

/** Every pattern in a checklist is matched without regard to case. Throws on a source that does not compile. */
export function compilePattern(source: string): RegExp {
  return new RegExp(source, 'iu');
}

/** Whether a pattern matches a line, as spoken or with its number words turned into digits (research R6). */
export function patternMatches(pattern: RegExp, text: string): boolean {
  return matchTexts(text).some((t) => pattern.test(t));
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max;

function compiles(source: unknown): source is string {
  if (typeof source !== 'string' || source.length === 0) return false;
  try {
    compilePattern(source);
    return true;
  } catch {
    return false;
  }
}

interface Shape {
  errors: string[];
  neverSay: NeverSayEntry[];
  approvedLines: string[];
  checklist: Checklist | null;
}

/** Every rule of the format except the approved-lines rule. Compiles each pattern; runs none (023 research R11). */
function readShape(value: unknown): Shape {
  if (!isRecord(value))
    return { errors: ['The checklist must be a JSON object.'], neverSay: [], approvedLines: [], checklist: null };
  return readRecord(value);
}

/** The checklist's shape: every rule except the approved-lines rule, which runs patterns (`approvedLineClashes`). */
export function parseChecklistShape(value: unknown): ParsedChecklist {
  const { errors, checklist } = readShape(value);
  return checklist && errors.length === 0 ? { ok: true, checklist } : { ok: false, errors };
}

/**
 * Research R7: a pattern that fires on a sentence the script tells the host to say would teach hosts to ignore it.
 * This runs the patterns, so it belongs in a worker that can be stopped (023 FR-058).
 */
export function approvedLineClashes(checklist: Pick<Checklist, 'neverSay' | 'approvedLines'>): string[] {
  const errors: string[] = [];
  for (const entry of checklist.neverSay) {
    if (entry.kind !== 'pattern') continue;
    const pattern = compilePattern(entry.pattern);
    for (const line of checklist.approvedLines)
      if (patternMatches(pattern, line))
        errors.push(`neverSay (${entry.id}): the pattern matches the approved line "${line}".`);
  }
  return errors;
}

/**
 * A parsed checklist written back in the file's own form, so a stored copy can be read again with `parseChecklistShape`
 * (the stored value is checked when it is read, 023 FR-006). Runs no pattern.
 */
export function checklistToFile(checklist: Checklist): Record<string, unknown> {
  return {
    version: checklist.version,
    name: checklist.name,
    ...(checklist.closingMinute !== null ? { closingMinute: checklist.closingMinute } : {}),
    items: checklist.items.map((item) => ({
      id: item.id,
      label: item.label,
      who: item.who,
      description: item.description,
      ...(item.group !== null ? { group: item.group } : {}),
      ...(item.mustHit ? { mustHit: true } : {}),
      ...(item.dueBy !== null ? { dueBy: item.dueBy } : {}),
    })),
    ...(checklist.consent ? { consent: { item: checklist.consent.item, host: [...checklist.consent.host] } } : {}),
    neverSay: checklist.neverSay.map((entry) => ({
      id: entry.id,
      label: entry.label,
      ...(entry.correct !== null ? { correct: entry.correct } : {}),
      ...(entry.kind === 'pattern' ? { pattern: entry.pattern } : { description: entry.description }),
    })),
    approvedLines: [...checklist.approvedLines],
  };
}

/**
 * The pattern sources a pattern worker is given: the never-say patterns and the consent patterns, nothing else of the
 * checklist (023 contracts/coach-messages.md). Runs no pattern.
 */
export function patternSources(checklist: Pick<Checklist, 'neverSay' | 'consent'>): {
  neverSay: { id: string; pattern: string }[];
  consent: string[];
} {
  return {
    neverSay: checklist.neverSay.flatMap((e) => (e.kind === 'pattern' ? [{ id: e.id, pattern: e.pattern }] : [])),
    consent: checklist.consent?.host ?? [],
  };
}

/** The shape and the approved-lines rule together: the whole of 022's validator. Runs patterns. */
export function parseChecklist(value: unknown): ParsedChecklist {
  const shape = readShape(value);
  if (!isRecord(value)) return { ok: false, errors: shape.errors };
  const errors = [...shape.errors, ...approvedLineClashes(shape)];
  if (errors.length > 0 || !shape.checklist) return { ok: false, errors };
  return { ok: true, checklist: shape.checklist };
}

function readRecord(value: Record<string, unknown>): Shape {
  const errors: string[] = [];
  const knownVersion = value.version === 1 || value.version === 2;
  if (!knownVersion) errors.push('version must be 1 or 2.');
  let closingMinute: number | null = null;
  if (value.closingMinute !== undefined) {
    if (value.version === 1) errors.push('closingMinute needs version 2.');
    else if (!isMinute(value.closingMinute))
      errors.push('closingMinute must be a whole number of minutes from 1 to 240.');
    else closingMinute = value.closingMinute;
  }
  if (!isText(value.name, 80)) errors.push('name must be 1 to 80 characters.');

  const items: ChecklistItem[] = [];
  const rawItems = Array.isArray(value.items) ? value.items : [];
  if (rawItems.length === 0) errors.push('items must hold at least one item.');
  const itemIds = new Set<string>();
  rawItems.forEach((raw: unknown, i) => {
    const at = `items[${i}]`;
    if (!isRecord(raw)) return void errors.push(`${at} must be an object.`);
    const name = typeof raw.id === 'string' ? `${at} (${raw.id})` : at;
    const before = errors.length;
    if (typeof raw.id !== 'string' || !ID.test(raw.id))
      errors.push(`${name}: id must be 1 to 40 letters, digits or "-".`);
    else if (itemIds.has(raw.id)) errors.push(`${name}: the id ${raw.id} is used twice.`);
    if (!isText(raw.label, 40)) errors.push(`${name}: label must be 1 to 40 characters.`);
    if (raw.who !== 'host' && raw.who !== 'other') errors.push(`${name}: who must be "host" or "other".`);
    if (!isText(raw.description, 300)) errors.push(`${name}: description must be 1 to 300 characters.`);
    if (raw.group !== undefined && !isText(raw.group, 40)) errors.push(`${name}: group must be 1 to 40 characters.`);
    if (raw.mustHit !== undefined && typeof raw.mustHit !== 'boolean')
      errors.push(`${name}: mustHit must be true or false.`);
    let dueBy: number | 'end' | null = null;
    if (raw.dueBy !== undefined) {
      if (value.version === 1) errors.push(`${name}: dueBy needs version 2.`);
      else if (raw.mustHit !== true) errors.push(`${name}: dueBy needs mustHit to be true.`);
      else if (raw.dueBy !== 'end' && !isMinute(raw.dueBy))
        errors.push(`${name}: dueBy must be a whole number of minutes from 1 to 240, or "end".`);
      else dueBy = raw.dueBy;
    }
    if (typeof raw.id === 'string') itemIds.add(raw.id);
    if (errors.length > before) return;
    items.push({
      id: raw.id as string,
      label: raw.label as string,
      who: raw.who as Party,
      description: raw.description as string,
      group: (raw.group as string | undefined) ?? null,
      mustHit: raw.mustHit === true,
      dueBy,
    });
  });

  let consent: ConsentEntry | null = null;
  if (value.consent !== undefined) {
    const raw = value.consent;
    if (!isRecord(raw)) errors.push('consent must be an object.');
    else {
      const before = errors.length;
      const item = rawItems.find((r): r is Record<string, unknown> => isRecord(r) && r.id === raw.item);
      if (typeof raw.item !== 'string' || !item) errors.push(`consent: no item with the id ${String(raw.item)}.`);
      else if (item.who !== 'host') errors.push(`consent: the item ${raw.item} must be one the host says.`);
      const host = Array.isArray(raw.host) ? (raw.host as unknown[]) : [];
      if (host.length === 0) errors.push('consent: host must hold at least one pattern.');
      host.forEach((source, i) => {
        if (!compiles(source)) errors.push(`consent: host[${i}] is not a pattern that compiles.`);
      });
      if (errors.length === before) consent = { item: raw.item as string, host: host as string[] };
    }
  }

  const neverSay: NeverSayEntry[] = [];
  const rawNever: unknown[] =
    value.neverSay === undefined ? [] : Array.isArray(value.neverSay) ? value.neverSay : [null];
  const neverIds = new Set<string>();
  rawNever.forEach((raw, i) => {
    const at = `neverSay[${i}]`;
    if (!isRecord(raw)) return void errors.push(`${at} must be an object.`);
    const name = typeof raw.id === 'string' ? `${at} (${raw.id})` : at;
    const before = errors.length;
    if (typeof raw.id !== 'string' || !ID.test(raw.id))
      errors.push(`${name}: id must be 1 to 40 letters, digits or "-".`);
    else if (neverIds.has(raw.id)) errors.push(`${name}: the id ${raw.id} is used twice.`);
    if (!isText(raw.label, 40)) errors.push(`${name}: label must be 1 to 40 characters.`);
    if (raw.correct !== undefined && !isText(raw.correct, 80))
      errors.push(`${name}: correct must be 1 to 80 characters.`);
    const hasPattern = raw.pattern !== undefined;
    const hasDescription = raw.description !== undefined;
    if (hasPattern === hasDescription) errors.push(`${name}: give a pattern or a description, one of the two.`);
    else if (hasPattern && !compiles(raw.pattern)) errors.push(`${name}: pattern does not compile.`);
    else if (hasDescription && !isText(raw.description, 300))
      errors.push(`${name}: description must be 1 to 300 characters.`);
    if (typeof raw.id === 'string') neverIds.add(raw.id);
    if (errors.length > before) return;
    const base = {
      id: raw.id as string,
      label: raw.label as string,
      correct: (raw.correct as string | undefined) ?? null,
    };
    neverSay.push(
      hasPattern
        ? { ...base, kind: 'pattern', pattern: raw.pattern as string }
        : { ...base, kind: 'described', description: raw.description as string },
    );
  });

  const approvedLines: string[] = [];
  const rawApproved: unknown[] =
    value.approvedLines === undefined ? [] : Array.isArray(value.approvedLines) ? value.approvedLines : [null];
  rawApproved.forEach((line, i) => {
    if (isText(line, 2000)) approvedLines.push(line);
    else errors.push(`approvedLines[${i}] must be 1 to 2,000 characters.`);
  });

  if (errors.length > 0) return { errors, neverSay, approvedLines, checklist: null };
  return {
    errors,
    neverSay,
    approvedLines,
    checklist: {
      version: value.version as 1 | 2,
      name: value.name as string,
      items,
      consent,
      neverSay,
      approvedLines,
      closingMinute,
    },
  };
}

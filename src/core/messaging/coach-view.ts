// The coach view as it is read off the wire (023 contracts/coach-messages.md): every field checked, nothing unknown
// carried. Only the shape is checked here; protocol.ts first refuses a key-shaped field, with the one exception of a
// doubt's `key` (a line id and words, never a credential). Pure.
import type { CoachView, ItemState, PauseReason, ViewItem, ViewStatus } from '../coach/view';
import type { FinalState, UncheckedWhy } from '../coach/record';

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const strOrNull = (v: unknown): v is string | null => v === null || isStr(v);
const numOrNull = (v: unknown): v is number | null => v === null || isNum(v);
const oneOf =
  <T extends string>(...values: readonly T[]) =>
  (v: unknown): v is T =>
    values.includes(v as T);

const isStatus = oneOf<ViewStatus>(
  'ended',
  'closing',
  'declined',
  'off',
  'hold',
  'waiting-for-you',
  'paused',
  'at-limit',
  'on',
);
const isItemState = oneOf<ItemState>('open', 'done', 'overdue', 'still-to-do', 'not-done', 'not-checked');
const isPauseReason = oneOf<PauseReason>('unreachable', 'rate-limited', 'key', 'billing', 'model', 'unreadable');
const isUncheckedWhy = oneOf<UncheckedWhy>('off', 'no-key', 'held', 'declined', 'failed', 'interrupted');

function list<T>(v: unknown, read: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(v)) return null;
  const out: T[] = [];
  for (const item of v) {
    const r = read(item);
    if (r === null) return null;
    out.push(r);
  }
  return out;
}

function readItem(v: unknown): ViewItem | null {
  if (!isRec(v)) return null;
  const { id, label, state, next, atMs, lineId, overdueMinute } = v;
  if (!isStr(id) || !isStr(label) || !isItemState(state) || !isBool(next)) return null;
  if (!numOrNull(atMs) || !strOrNull(lineId) || !numOrNull(overdueMinute)) return null;
  return { id, label, state, next, atMs, lineId, overdueMinute };
}

function readFinal(v: unknown): FinalState | null {
  if (!isRec(v) || !isNum(v.at) || !isBool(v.lastCheck) || !isRec(v.signals)) return null;
  const { hostShare, questionsBunched } = v.signals;
  if (!numOrNull(hostShare) || !isBool(questionsBunched)) return null;
  const items = list(v.items, (i) => {
    if (!isRec(i) || !isStr(i.id) || !oneOf('done', 'not-done', 'not-checked')(i.state)) return null;
    if (!strOrNull(i.lineId) || !numOrNull(i.atMs) || !numOrNull(i.overdueMinute)) return null;
    return { id: i.id, state: i.state, lineId: i.lineId, atMs: i.atMs, overdueMinute: i.overdueMinute };
  });
  const slips = list(v.slips, (s) =>
    isRec(s) && isStr(s.entry) && isStr(s.lineId) && isNum(s.atMs) && oneOf('pattern', 'model')(s.by)
      ? { entry: s.entry, lineId: s.lineId, atMs: s.atMs, by: s.by }
      : null,
  );
  const doubts = list(v.doubts, (d) =>
    isRec(d) && isStr(d.key) && isStr(d.text) && isStr(d.lineId) && isNum(d.atMs)
      ? { key: d.key, text: d.text, lineId: d.lineId, atMs: d.atMs }
      : null,
  );
  if (!items || !slips || !doubts) return null;
  return { at: v.at, lastCheck: v.lastCheck, items, slips, doubts, signals: { hostShare, questionsBunched } };
}

/** The view in its exact shape, or null. Unknown fields are dropped. */
export function readCoachView(raw: unknown): CoachView | null {
  if (!isRec(raw)) return null;
  const v = raw;
  if (!isStr(v.meetingId) || !isStatus(v.status) || !isStr(v.provider)) return null;
  if (!isNum(v.answered) || !isNum(v.limit) || !numOrNull(v.waitingFromMs)) return null;
  if (!isBool(v.consentOff) || !isNum(v.slipCount) || !isBool(v.doubtsListed) || !isBool(v.namesWorking)) return null;

  let unchecked: CoachView['unchecked'] = null;
  if (v.unchecked !== null) {
    if (!isRec(v.unchecked) || !isNum(v.unchecked.fromMs) || !isUncheckedWhy(v.unchecked.why)) return null;
    unchecked = { fromMs: v.unchecked.fromMs, why: v.unchecked.why };
  }
  const patternsOff = list(v.patternsOff, (p) =>
    isRec(p) && isStr(p.id) && isStr(p.label) && isNum(p.sinceMs)
      ? { id: p.id, label: p.label, sinceMs: p.sinceMs }
      : null,
  );
  const groups = list(v.groups, (g) => {
    if (!isRec(g) || !strOrNull(g.name)) return null;
    const items = list(g.items, readItem);
    return items ? { name: g.name, items } : null;
  });
  let slip: CoachView['slip'] = null;
  if (v.slip !== null) {
    const s = v.slip;
    if (!isRec(s) || !isStr(s.entry) || !isStr(s.label) || !strOrNull(s.correct) || !isStr(s.lineId) || !isNum(s.atMs))
      return null;
    slip = { entry: s.entry, label: s.label, correct: s.correct, lineId: s.lineId, atMs: s.atMs };
  }
  const doubts = list(v.doubts, (d) =>
    isRec(d) && isStr(d.key) && isStr(d.text) && isStr(d.lineId) && isNum(d.atMs) && isBool(d.dealtWith)
      ? { key: d.key, text: d.text, lineId: d.lineId, atMs: d.atMs, dealtWith: d.dealtWith }
      : null,
  );
  let suggestion: CoachView['suggestion'] = null;
  if (v.suggestion !== null) {
    const s = v.suggestion;
    if (!isRec(s) || !isStr(s.text) || !strOrNull(s.lineId) || !numOrNull(s.atMs) || !isBool(s.fromNotes)) return null;
    suggestion = { text: s.text, lineId: s.lineId, atMs: s.atMs, fromNotes: s.fromNotes };
  }
  let paused: CoachView['paused'] = null;
  if (v.paused !== null) {
    if (!isRec(v.paused) || !isPauseReason(v.paused.reason) || !isBool(v.paused.retry)) return null;
    paused = { reason: v.paused.reason, retry: v.paused.retry };
  }
  const final = v.final === null ? null : readFinal(v.final);
  if (v.final !== null && final === null) return null;
  if (!patternsOff || !groups || !doubts) return null;

  return {
    meetingId: v.meetingId,
    status: v.status,
    provider: v.provider,
    answered: v.answered,
    limit: v.limit,
    waitingFromMs: v.waitingFromMs,
    unchecked,
    patternsOff,
    consentOff: v.consentOff,
    groups,
    slip,
    slipCount: v.slipCount,
    doubts,
    doubtsListed: v.doubtsListed,
    suggestion,
    paused,
    namesWorking: v.namesWorking,
    final,
  };
}

/**
 * A copy of a view with every doubt's `key` taken out, for the key-shaped-field check only: the one field a view holds
 * that is named like a credential and is not one (data-model.md: the line id and the doubt's words).
 */
export function withoutDoubtKeys(raw: unknown): unknown {
  if (!isRec(raw)) return raw;
  const strip = (doubts: unknown): unknown =>
    Array.isArray(doubts)
      ? (doubts as unknown[]).map((d): unknown => {
          if (!isRec(d)) return d;
          const { key: _key, ...rest } = d;
          return rest;
        })
      : doubts;
  const out: Rec = { ...raw };
  if ('doubts' in out) out.doubts = strip(out.doubts);
  if (isRec(out.final) && 'doubts' in out.final) out.final = { ...out.final, doubts: strip(out.final.doubts) };
  return out;
}

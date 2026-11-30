// 023 T020 (contracts/coach-messages.md, "Side panel → service worker"): the panel's nine coach commands, each checked
// on the way out and on the way in; a command for a running meeting goes over the live port so every open panel sees its
// reply, and anything else goes to the service worker.
import { describe, expect, it, vi } from 'vitest';
import type { Command } from '@/core/messaging/protocol';
import { createCoachApi } from '@/entrypoints/sidepanel/coach-api';
import { coachViewFixture } from './fake-coach-api';

function setup(reply: unknown = null, { port = true }: { port?: boolean } = {}) {
  const sent: Command[] = [];
  const posted: Command[] = [];
  const sendCommand = vi.fn((c: Command) => {
    sent.push(c);
    return Promise.resolve(reply);
  });
  const postLive = vi.fn((c: Command) => {
    if (!port) return false;
    posted.push(c);
    return true;
  });
  return { api: createCoachApi({ sendCommand, postLive }), sent, posted, sendCommand, postLive };
}

describe('createCoachApi: the commands', () => {
  it('sends import, remove and info to the service worker and reads their replies', async () => {
    const importReply = { ok: true, name: 'sales.json', items: 7, importedAt: 5 };
    const a = setup(importReply);
    expect(await a.api.importChecklist('sales.json', '{}')).toEqual(importReply);
    expect(a.sent).toEqual([{ type: 'coach/import-checklist', fileName: 'sales.json', text: '{}' }]);

    const b = setup({ ok: true });
    expect(await b.api.removeChecklist()).toBe(true);
    expect(b.sent).toEqual([{ type: 'coach/remove-checklist' }]);

    const c = setup({ name: 'sales.json', items: 7, importedAt: 5 });
    expect(await c.api.checklistInfo()).toEqual({ name: 'sales.json', items: 7, importedAt: 5 });
    expect(c.sent).toEqual([{ type: 'coach/checklist-info' }]);
    expect(a.posted).toEqual([]);
  });

  it('reads a malformed import reply as a refusal and a malformed info reply as none', async () => {
    expect((await setup({ nonsense: true }).api.importChecklist('a.json', '{}')).ok).toBe(false);
    expect(await setup({ nonsense: true }).api.checklistInfo()).toBeNull();
    expect(await setup('x').api.removeChecklist()).toBe(false);
  });

  it('a transport failure is a refused import, no info and a failed removal, never a throw', async () => {
    const down = { sendCommand: () => Promise.reject(new Error('gone')), postLive: () => false };
    const api = createCoachApi(down);
    expect((await api.importChecklist('a.json', '{}')).ok).toBe(false);
    expect(await api.checklistInfo()).toBeNull();
    expect(await api.removeChecklist()).toBe(false);
    expect(await api.view('m1')).toBeNull();
    expect(await api.set('m1', false)).toBeNull();
  });

  it('reads a stored meeting through coach/view, and only a view in its exact shape', async () => {
    const view = coachViewFixture({ status: 'ended' });
    const a = setup(view);
    expect(await a.api.view('m1')).toEqual(view);
    expect(a.sent).toEqual([{ type: 'coach/view', meetingId: 'm1' }]);
    expect(await setup({ meetingId: 'm1', status: 'bogus' }).api.view('m1')).toBeNull();
    expect(await setup(null).api.view('m1')).toBeNull();
  });

  it('a view whose field is named like a key is refused, except a doubt key', async () => {
    const withDoubt = coachViewFixture({
      doubts: [
        {
          key: 'm1:mixed:4 the price',
          text: 'They may not afford it',
          lineId: 'm1:mixed:4',
          atMs: 1000,
          dealtWith: false,
        },
      ],
    });
    expect((await setup(withDoubt).api.view('m1'))?.doubts[0]?.key).toBe('m1:mixed:4 the price');
    const leaky = { ...coachViewFixture(), apiKey: 'sk-live-123' };
    expect(await setup(leaky).api.view('m1')).toBeNull();
  });

  it('sends the five commands for a stored meeting to the service worker and returns the view it answers with', async () => {
    const view = coachViewFixture({ status: 'ended' });
    const a = setup(view);
    expect(await a.api.set('m1', true)).toEqual(view);
    expect(await a.api.ruling('m1', 'agreed')).toEqual(view);
    expect(await a.api.doubt('m1', 'k1', true)).toEqual(view);
    expect(await a.api.dismissSlip('m1')).toEqual(view);
    expect(await a.api.retry('m1')).toEqual(view);
    expect(a.sent).toEqual([
      { type: 'coach/set', meetingId: 'm1', on: true },
      { type: 'coach/ruling', meetingId: 'm1', answer: 'agreed' },
      { type: 'coach/doubt', meetingId: 'm1', key: 'k1', dealtWith: true },
      { type: 'coach/dismiss-slip', meetingId: 'm1' },
      { type: 'coach/retry', meetingId: 'm1' },
    ]);
    expect(a.posted).toEqual([]);
  });
});

describe('createCoachApi: a running meeting', () => {
  it('posts the five commands on the live port so the offscreen host relays the reply to every open panel', async () => {
    const a = setup(coachViewFixture());
    const options = { live: true };
    expect(await a.api.set('m1', false, options)).toBeNull();
    expect(await a.api.ruling('m1', 'declined', options)).toBeNull();
    expect(await a.api.doubt('m1', 'k1', false, options)).toBeNull();
    expect(await a.api.dismissSlip('m1', options)).toBeNull();
    expect(await a.api.retry('m1', options)).toBeNull();
    expect(a.posted.map((c) => c.type)).toEqual([
      'coach/set',
      'coach/ruling',
      'coach/doubt',
      'coach/dismiss-slip',
      'coach/retry',
    ]);
    expect(a.sendCommand).not.toHaveBeenCalled();
  });

  it('falls back to the service worker when no live port is open', async () => {
    const view = coachViewFixture();
    const a = setup(view, { port: false });
    expect(await a.api.set('m1', false, { live: true })).toEqual(view);
    expect(a.sent).toEqual([{ type: 'coach/set', meetingId: 'm1', on: false }]);
  });

  it('coach/view is never posted on the live port', async () => {
    const a = setup(null);
    await a.api.view('m1');
    expect(a.postLive).not.toHaveBeenCalled();
  });
});

describe('createCoachApi: checked on the way out', () => {
  it('rejects a command with no meeting id or an empty doubt key and sends nothing', async () => {
    const a = setup(null);
    await expect(a.api.set('', true)).rejects.toThrow();
    await expect(a.api.doubt('m1', '', true)).rejects.toThrow();
    await expect(a.api.view('')).rejects.toThrow();
    await expect(a.api.importChecklist('', '{}')).rejects.toThrow();
    expect(a.sendCommand).not.toHaveBeenCalled();
    expect(a.postLive).not.toHaveBeenCalled();
  });

  it('a doubt key that is a line id and words is carried as it is, and no other command can hold one', async () => {
    const key = 'm1:mixed:4 the monthly price';
    const a = setup(null);
    await a.api.doubt('m1', key, true);
    expect(a.sent).toEqual([{ type: 'coach/doubt', meetingId: 'm1', key, dealtWith: true }]);
  });
});

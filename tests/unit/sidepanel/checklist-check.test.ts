// 023 T033 (FR-005, FR-058, SC-011, research R11): a checklist file is checked in a worker the panel can stop, never on the
// panel's own thread. A refused file sends nothing to the service worker.
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { describe, expect, it, vi } from 'vitest';
import { createCheckWorker, type CheckEvent, type CheckRequest } from '@/core/coach/import';
import type { Command } from '@/core/messaging/protocol';
import { checkChecklistFile, importChecklistFile, type CheckWorker } from '@/entrypoints/sidepanel/checklist-check';
import { RAW_CHECKLIST, RAW_CHECKLIST_V2 } from '../core/coach/support';

const NODE_WORKER = fileURLToPath(new URL('../../support/coach-check-node-worker.ts', import.meta.url));

const file = (raw: unknown) => JSON.stringify(raw);
const SLOW = {
  ...structuredClone(RAW_CHECKLIST),
  // No approved line: the file itself must not be what hangs the test.
  approvedLines: [],
  neverSay: [{ id: 'backtracks', label: 'Backtracks', pattern: '(\\w+\\s?)+$' }],
};

/** A worker that runs the real check in this thread (for files whose patterns are quick). */
function inThread(log: { terminated: number }): () => CheckWorker {
  return () => {
    const worker: CheckWorker = {
      onmessage: null,
      onerror: null,
      postMessage: (request: CheckRequest) => {
        const handle = createCheckWorker((data: CheckEvent) => worker.onmessage?.({ data }));
        handle(request);
      },
      terminate: () => void (log.terminated += 1),
    };
    return worker;
  };
}

/** A worker on a real thread, so a pattern that never finishes really does hold it. */
function onThread(log: { terminated: number; firstStarted?: number }): () => CheckWorker {
  return () => {
    const thread = new Worker(NODE_WORKER, { execArgv: ['--import', 'tsx'] });
    const worker: CheckWorker = {
      onmessage: null,
      onerror: null,
      postMessage: (request: CheckRequest) => thread.postMessage(request),
      terminate: () => {
        log.terminated += 1;
        void thread.terminate();
      },
    };
    thread.on('message', (data: CheckEvent) => {
      if (data.type === 'started') log.firstStarted ??= performance.now();
      worker.onmessage?.({ data });
    });
    thread.on('error', (e: Error) => worker.onerror?.({ message: e.message }));
    return worker;
  };
}

const realTimers = {
  setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
  clearTimeout: (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

describe('checkChecklistFile', () => {
  it('passes a good file and returns its checklist', async () => {
    const log = { terminated: 0 };
    const result = await checkChecklistFile('kite.json', file(RAW_CHECKLIST), {
      spawn: inThread(log),
      timers: realTimers,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.checklist.name).toBe('Kite club sales call');
    expect(log.terminated).toBe(1);
  });

  it('passes a version-2 file with due points', async () => {
    const result = await checkChecklistFile('kite-2.json', file(RAW_CHECKLIST_V2), {
      spawn: inThread({ terminated: 0 }),
      timers: realTimers,
    });
    expect(result.ok).toBe(true);
  });

  it('refuses a file that breaks the format, listing every problem, and stops the worker', async () => {
    const log = { terminated: 0 };
    const bad = { ...structuredClone(RAW_CHECKLIST), name: '', items: [] };
    const result = await checkChecklistFile('bad.json', file(bad), { spawn: inThread(log), timers: realTimers });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.length).toBeGreaterThanOrEqual(2);
    expect(log.terminated).toBe(1);
  });

  it('refuses a file that is too large or not .json without running any pattern', async () => {
    const log = { terminated: 0 };
    const big = await checkChecklistFile('big.json', 'x'.repeat(100_001), { spawn: inThread(log), timers: realTimers });
    expect(big.ok).toBe(false);
    const wrong = await checkChecklistFile('kite.txt', file(RAW_CHECKLIST), {
      spawn: inThread(log),
      timers: realTimers,
    });
    expect(wrong.ok).toBe(false);
  });

  it('refuses the file with (\\w+\\s?)+$ naming its entry within one second, on a real thread, with the panel’s thread free', async () => {
    const log: { terminated: number; firstStarted?: number } = { terminated: 0 };
    let last = performance.now();
    let worstGap = 0;
    const ticker = setInterval(() => {
      const now = performance.now();
      worstGap = Math.max(worstGap, now - last);
      last = now;
    }, 10);
    try {
      const result = await checkChecklistFile('slow.json', file(SLOW), { spawn: onThread(log), timers: realTimers });
      expect(result.ok).toBe(false);
      if (!result.ok)
        expect(result.errors).toContain('backtracks: the pattern is too slow on a long line. Make it simpler.');
    } finally {
      clearInterval(ticker);
    }
    // From the pattern starting to the file refused: the time to start a worker thread under tsx is the test's, not the check's.
    expect(performance.now() - log.firstStarted!).toBeLessThan(1000);
    expect(worstGap).toBeLessThan(250);
    expect(log.terminated).toBe(1);
  }, 20_000);

  it('stops a worker that goes quiet after announcing an entry, and names that entry', async () => {
    const log = { terminated: 0 };
    let fire = null as (() => void) | null;
    const timers = {
      setTimeout: (fn: () => void) => ((fire = fn), 1),
      clearTimeout: () => undefined,
    };
    const spawn = (): CheckWorker => {
      const worker: CheckWorker = {
        onmessage: null,
        onerror: null,
        postMessage: () => worker.onmessage?.({ data: { type: 'started', entry: 'never-ends' } }),
        terminate: () => void (log.terminated += 1),
      };
      return worker;
    };
    const pending = checkChecklistFile('quiet.json', file(RAW_CHECKLIST), { spawn, timers });
    await Promise.resolve();
    fire?.();
    const result = await pending;
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.errors).toContain('never-ends: the pattern is too slow on a long line. Make it simpler.');
    expect(log.terminated).toBe(1);
  });

  it('a worker that never says anything is stopped and the file refused with what to do next (F6)', async () => {
    const log = { terminated: 0 };
    let fire = null as (() => void) | null;
    const timers = {
      setTimeout: (fn: () => void) => ((fire = fn), 1),
      clearTimeout: () => undefined,
    };
    const spawn = (): CheckWorker => {
      const worker: CheckWorker = {
        onmessage: null,
        onerror: null,
        postMessage: () => undefined,
        terminate: () => void (log.terminated += 1),
      };
      return worker;
    };
    const pending = checkChecklistFile('mute.json', file(RAW_CHECKLIST), { spawn, timers });
    await Promise.resolve();
    fire?.();
    const result = await pending;
    expect(result).toEqual({
      ok: false,
      errors: ['The file took too long to check. Try again, or simplify its patterns.'],
    });
    expect(log.terminated).toBe(1);
  });

  it('stops a worker that never answers at all, and refuses the file', async () => {
    const log = { terminated: 0 };
    let fire = null as (() => void) | null;
    const timers = { setTimeout: (fn: () => void) => ((fire = fn), 1), clearTimeout: () => undefined };
    const spawn = (): CheckWorker => ({
      onmessage: null,
      onerror: null,
      postMessage: () => undefined,
      terminate: () => void (log.terminated += 1),
    });
    const pending = checkChecklistFile('mute.json', file(RAW_CHECKLIST), { spawn, timers });
    await Promise.resolve();
    fire?.();
    const result = await pending;
    expect(result.ok).toBe(false);
    expect(log.terminated).toBe(1);
  });

  it('refuses the file when the worker fails to start or throws', async () => {
    const spawnFails = await checkChecklistFile('x.json', file(RAW_CHECKLIST), {
      spawn: () => {
        throw new Error('no worker');
      },
      timers: realTimers,
    });
    expect(spawnFails.ok).toBe(false);
    const spawn = (): CheckWorker => {
      const worker: CheckWorker = {
        onmessage: null,
        onerror: null,
        postMessage: () => worker.onerror?.({ message: 'boom' }),
        terminate: () => undefined,
      };
      return worker;
    };
    const thrown = await checkChecklistFile('x.json', file(RAW_CHECKLIST), { spawn, timers: realTimers });
    expect(thrown.ok).toBe(false);
  });
});

describe('importChecklistFile', () => {
  const deps = (send: (c: Command) => Promise<unknown>) => ({
    check: () =>
      checkChecklistFile('k.json', file(RAW_CHECKLIST), { spawn: inThread({ terminated: 0 }), timers: realTimers }),
    send,
  });

  it('sends a file that passed as coach/import-checklist, with its name and text', async () => {
    const send = vi.fn((_c: Command) =>
      Promise.resolve({ ok: true, name: 'Kite club sales call', items: 3, importedAt: 9 }),
    );
    const text = file(RAW_CHECKLIST);
    const reply = await importChecklistFile('k.json', text, {
      check: () => checkChecklistFile('k.json', text, { spawn: inThread({ terminated: 0 }), timers: realTimers }),
      send,
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toEqual({ type: 'coach/import-checklist', fileName: 'k.json', text });
    expect(reply).toEqual({ ok: true, name: 'Kite club sales call', items: 3, importedAt: 9 });
  });

  it('sends nothing for a refused file, and gives the problems back', async () => {
    const send = vi.fn((_c: Command) => Promise.resolve({ ok: true, name: 'x', items: 1, importedAt: 1 }));
    const reply = await importChecklistFile('slow.json', file({ version: 9 }), {
      check: () =>
        checkChecklistFile('slow.json', file({ version: 9 }), {
          spawn: inThread({ terminated: 0 }),
          timers: realTimers,
        }),
      send,
    });
    expect(send).not.toHaveBeenCalled();
    expect(reply.ok).toBe(false);
    if (!reply.ok) expect(reply.errors.length).toBeGreaterThan(0);
    void deps;
  });

  it('reads the service worker’s reply in its exact shape, and a failed send as a refusal', async () => {
    const check = () =>
      checkChecklistFile('k.json', file(RAW_CHECKLIST), { spawn: inThread({ terminated: 0 }), timers: realTimers });
    const odd = await importChecklistFile('k.json', file(RAW_CHECKLIST), {
      check,
      send: () => Promise.resolve('what'),
    });
    expect(odd.ok).toBe(false);
    const failed = await importChecklistFile('k.json', file(RAW_CHECKLIST), {
      check,
      send: () => Promise.reject(new Error('port closed')),
    });
    expect(failed).toEqual({ ok: false, errors: ["The checklist couldn't be saved. Try again."] });
  });
});

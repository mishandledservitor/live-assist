// The offscreen document's job (research R5): it owns audio, sockets and DB writes for the one running meeting,
// so transcription survives the side panel closing (FR-018). The service worker drives it with offscreen/begin|end;
// side panels follow it over the `live` port (contracts/extension-messages.md).
import { coachLines } from '../../core/coach/lines';
import type { LineMatches } from '../../core/coach/match';
import { MEET_PORT_NAME } from '../../core/messaging/meet-bridge';
import {
  createReceiver,
  LIVE_PORT_NAME,
  parseCommand,
  parseCoachView,
  parseInternal,
  parseLabelCommand,
  type BeginResult,
  type Command,
  type EndResult,
  type InternalMessage,
  type LiveEvent,
} from '../../core/messaging/protocol';
import type { PlatformRegistry } from '../../core/platform/adapter';
import {
  MeetingRuntime,
  type LiveSnapshot,
  type MeetingRuntimeDeps,
  type MeetingStore,
  type MixedFrameSource,
} from '../../core/session/meeting-runtime';
import { initialStatus } from '../../core/status/status';
import type { EndReason } from '../../core/transcript/model';
import type { TranscriptionProvider } from '../../core/transcription/provider';
import { createCoachBeat, type CoachBeat } from './coach-beat';
import { createMatcher, type MatcherWorker } from './coach-matcher';

/** Crash recovery (T076): meetings still open when no runtime is live were cut off by a crash. */
export interface CrashRecovery {
  markOrphanedCrashed(liveMeetingId: string | null, now: number): Promise<unknown>;
}

export interface HostDeps {
  /** The meeting's source is passed so e2e builds can pick a scripted scenario; production ignores it. */
  provider: (source: { url: string; title: string }) => TranscriptionProvider | Promise<TranscriptionProvider>;
  store: MeetingStore & CrashRecovery;
  registry: PlatformRegistry;
  /** The meeting's mixed tab + mic source; it opens the forwarded (single-use) tab stream id. */
  sourceFor(tabStreamId: string): MixedFrameSource;
  now(): number;
  /** Tells the service worker the meeting ended without it asking (offscreen/ended), with Coach's final matches if it had any. */
  notifyEnded(reason: EndReason, coachMatches?: LineMatches): void;
  /** 023: what Coach needs here. Absent, a meeting that asks for Coach runs without it. */
  coach?: {
    /** Starts the pattern worker (a module worker of the extension's own origin). */
    spawnMatcher: () => MatcherWorker;
    /** To the service worker: a `coach/beat` or a panel's coach command; resolves its reply. */
    send: (message: unknown) => Promise<unknown>;
  };
  /** e2e builds: sees each frame pair entering the mixer, mic already gated (002 T054). */
  onMixerInput?: MeetingRuntimeDeps['onMixerInput'];
}

/** The slice of chrome.runtime.Port the host uses. */
export interface HostPort {
  readonly name: string;
  postMessage(message: unknown): void;
  onDisconnect: { addListener(l: () => void): void };
  /** Panels send label commands on the live port (002 contracts/live-port-and-labels.md). */
  onMessage?: { addListener(l: (message: unknown) => void): void };
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The coach commands that change a running meeting, which a panel may send on the live port to be relayed to every panel. */
const RELAYED_COACH_COMMANDS: readonly Command['type'][] = [
  'coach/set',
  'coach/ruling',
  'coach/doubt',
  'coach/dismiss-slip',
  'coach/retry',
];

function urlOrNull(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

export function createOffscreenHost(deps: HostDeps) {
  const messages = createReceiver(parseInternal);
  const labelCommands = createReceiver(parseLabelCommand);
  const panelCommands = createReceiver(parseCommand);
  const ports = new Set<HostPort>();
  const platformListeners = new Set<(port: HostPort) => void>();
  let runtime: MeetingRuntime | null = null;
  let running = false;
  /** Set when the service worker asked for the end, so only a self-inflicted end is reported back. */
  let endRequested = false;
  /** 023: the coach's clock for the running meeting, when it began with Coach. */
  let coachBeat: CoachBeat | null = null;

  const broadcast = (e: LiveEvent) => {
    for (const p of ports) p.postMessage(e);
  };

  async function begin(m: Extract<InternalMessage, { type: 'offscreen/begin' }>): Promise<BeginResult> {
    if (running) return { ok: false, message: 'A meeting is already being transcribed.' };
    running = true;
    endRequested = false;
    // No runtime is live in this document yet, so any meeting still open was cut off by a crash.
    await deps.store.markOrphanedCrashed(null, deps.now()).catch(() => undefined);

    const adapter = deps.registry.forUrl(urlOrNull(m.source.url) ?? new URL('about:blank'));
    const next = new MeetingRuntime({
      provider: await deps.provider(m.source),
      store: deps.store,
      adapter,
      now: () => deps.now(),
      ...(deps.onMixerInput ? { onMixerInput: deps.onMixerInput } : {}),
    });
    runtime = next;
    next.subscribe(broadcast);
    try {
      await next.begin({
        meetingId: m.meetingId,
        source: m.source,
        language: m.language,
        keyterms: m.keyterms,
        userName: m.userName,
        audio: deps.sourceFor(m.tabStreamId),
        speakerNameMappings: m.speakerNameMappings,
        cleanTranscript: m.cleanTranscript,
      });
      startCoach(m, next);
      void next.whenEnded().then(async (reason) => {
        if (runtime !== next) return;
        running = false;
        if (endRequested) return;
        // The matches over the finished meeting go with the notice, made before the pattern worker is stopped.
        const coachMatches = await coachBeat?.finish();
        if (coachMatches) deps.notifyEnded(reason, coachMatches);
        else deps.notifyEnded(reason);
      });
      return { ok: true };
    } catch (e) {
      running = false;
      return { ok: false, message: errorText(e) };
    }
  }

  /** The clock of a meeting that began with Coach: a pattern worker, a beat, nothing else (research R1, R11). */
  function startCoach(m: Extract<InternalMessage, { type: 'offscreen/begin' }>, from: MeetingRuntime): void {
    coachBeat?.stop();
    coachBeat = null;
    if (!m.coach || !deps.coach) return;
    const { spawnMatcher, send } = deps.coach;
    const { timing, patterns } = m.coach;
    const matcher = createMatcher({
      spawn: spawnMatcher,
      patterns,
      limitMs: timing.matchLimitMs,
      timers: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as number) },
    });
    coachBeat = createCoachBeat({
      meetingId: m.meetingId,
      send,
      broadcast,
      matcher,
      // The user's settled lines: ids and texts, for the pattern worker. The meeting clock is this document's own.
      lines: (final) => {
        const { meeting, segments } = from.snapshot();
        if (!meeting) return [];
        const nowMs = final ? Number.POSITIVE_INFINITY : Math.max(0, deps.now() - meeting.startedAt);
        return coachLines(meeting, segments, nowMs, timing.settleMs)
          .filter((line) => line.role === 'host')
          .map(({ id, text }) => ({ id, text }));
      },
      namesWorking: () => {
        const state = from.snapshot().status.speakerNames.state;
        return state !== 'unavailable' && state !== 'degraded';
      },
      timing,
    });
    coachBeat.start();
  }

  async function end(m: Extract<InternalMessage, { type: 'offscreen/end' }>): Promise<EndResult> {
    endRequested = true;
    await runtime?.end(m.reason);
    running = false;
    // After the runtime has ended and before the pattern worker is stopped (contracts/coach-messages.md).
    const coachMatches = await coachBeat?.finish();
    return coachMatches ? { ok: true, coachMatches } : { ok: true };
  }

  function snapshot(): LiveSnapshot {
    return runtime?.snapshot() ?? { meeting: null, segments: [], partials: [], status: initialStatus() };
  }

  /**
   * A panel's coach command on the live port: to the service worker, and its reply to every panel (FR-015, the two-panel
   * rule). The panel counted the post as sent and will not send it again, so the command goes to the worker even when this
   * document has no clock for the meeting (a meeting that began without Coach, a panel still showing an earlier one): the
   * record, not this document, says whether the command applies. Only with no worker to send to is there nothing to do.
   */
  function relayCoachCommand(command: Command): void {
    if (!deps.coach || !RELAYED_COACH_COMMANDS.includes(command.type)) return;
    const beat = coachBeat;
    void deps.coach
      .send(command)
      .then((reply) => {
        const view = parseCoachView(reply);
        if (!view) return;
        if (beat) beat.relay(view);
        else broadcast({ type: 'live/coach', meetingId: view.meetingId, view });
      })
      .catch(() => undefined);
  }

  return {
    /** chrome.runtime.onMessage handler: true when it will reply asynchronously. */
    onMessage(raw: unknown, sendResponse: (r: BeginResult | EndResult) => void): boolean {
      const m = messages.accept(raw);
      if (!m) return false;
      void (m.type === 'offscreen/begin' ? begin(m) : end(m)).then(sendResponse);
      return true;
    },

    /** Meet page ports (`platform:meet`, 002 contracts/meet-bridge.md) go to these listeners. */
    onPlatformPort(listener: (port: HostPort) => void): () => void {
      platformListeners.add(listener);
      return () => platformListeners.delete(listener);
    },

    /** chrome.runtime.onConnect handler for side panels and Meet pages. */
    onConnect(port: HostPort): void {
      if (port.name === MEET_PORT_NAME) {
        for (const l of platformListeners) l(port);
        return;
      }
      if (port.name !== LIVE_PORT_NAME) return;
      ports.add(port);
      port.onDisconnect.addListener(() => ports.delete(port));
      // The runtime ignores commands for another meeting; with none running there is nothing to edit live.
      port.onMessage?.addListener((raw) => {
        const c = labelCommands.accept(raw);
        if (c) {
          if (running) void runtime?.command(c);
          return;
        }
        // 023: a coach command from a panel is relayed (not a label command, so the receiver above counted it once).
        const command = panelCommands.accept(raw);
        if (command) relayCoachCommand(command);
      });
      port.postMessage({
        type: 'live/snapshot',
        ...snapshot(),
        ...(coachBeat ? { coach: coachBeat.latestView() } : {}),
      } satisfies LiveEvent);
    },
  };
}

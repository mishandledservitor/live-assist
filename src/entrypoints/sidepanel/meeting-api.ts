// What the side panel needs to run and show meetings, behind one interface so components are tested with fakes.
import type { StoredCaptionTurn } from '../../core/captions/model';
import {
  LIVE_PORT_NAME,
  parseLabelName,
  parseLineText,
  type Command,
  type LabelCommand,
  type StartError,
  type StartResult,
  type StopResult,
} from '../../core/messaging/protocol';
import { showsOnMain } from '../../core/history/main-view';
import { isRenamableKey, type LanguageMode, type RenamableKey } from '../../core/transcript/model';
import type { MainViewStore } from '../../storage/main-view-store';
import type { MeetingRepo } from '../../storage/meeting-repo';
import type { LiveApi } from './hooks/useLive';

/** 023: posts a coach command on the open live port (T020's CoachApi uses it for a running meeting). */
export interface LivePoster {
  /** False when no port is open. */
  postLive(command: Command): boolean;
}

export interface MeetingApi {
  /**
   * Starts transcribing the tab this panel belongs to. `coach` is that Coach was ticked, with the moment Start went ahead (023 FR-011, FR-012, decision 133):
   * absent for a meeting without Coach, which then sends nothing of Coach.
   */
  start(language: LanguageMode, coach?: { confirmedAt: number }): Promise<StartResult>;
  /**
   * 023 (research R16, T035): the address of the tab this panel belongs to, or null when it cannot be read (with only
   * `activeTab`, it is readable only after the toolbar icon was clicked on that tab).
   */
  activeTabUrl(): Promise<string | null>;
  /** 023: the active tab changed (another tab came forward or navigated); returns an unsubscriber. */
  onActiveTabChanged(listener: () => void): () => void;
  stop(): Promise<StopResult>;
  /** Real deletion of a stored meeting and its lines (FR-029, Principle I). */
  deleteMeeting(id: string): Promise<void>;
  /**
   * 013: the meeting's stored caption turns, read at the moment of a download; [] when it has none. Rejects when
   * storage cannot be read. The caller builds one file from them and keeps nothing.
   */
  captionTurns(meetingId: string): Promise<StoredCaptionTurn[]>;
  /**
   * 002 US4: renames every line of a speaker (FR-018); renaming back to `original` removes the rename. A caption
   * name's rename is also remembered for future meetings (FR-022). Rejects an invalid name without sending anything.
   */
  renameSpeaker(target: EditTarget, speaker: RenameTarget, name: string): Promise<void>;
  /** 002 US4: overrides one line's speaker (FR-019); null clears the override. */
  overrideLine(target: EditTarget, segmentId: string, name: string | null): Promise<void>;
  /**
   * 020: corrects one line's text (FR-004); null restores what was transcribed. Rejects invalid text without sending
   * anything, and rejects when the write cannot be made (FR-015). While the meeting runs, resolving means the command
   * was sent; the line changes when the meeting broadcasts it.
   */
  overrideText(target: EditTarget, segmentId: string, text: string | null): Promise<void>;
  /** 012: the meeting the main view showed was deleted; the main view shows no stored meeting until the next Start. */
  clearMainView(): Promise<void>;
  /** 012: the main view was cleared, here or in another window's panel; returns an unsubscriber. */
  onMainViewCleared(listener: () => void): () => void;
}

/** Which meeting is edited, and whether it is running (then edits go to the offscreen document, its only writer). */
export interface EditTarget {
  meetingId: string;
  live: boolean;
}

export interface RenameTarget {
  /** Never `others`: "Others" lines are overridden one at a time (decision 35). */
  key: RenamableKey;
  /** The label the speaker's lines carry without a rename. */
  original: string;
  /** Meet's caption name for a `caption:` key; remembered names are keyed by it. */
  captionName: string | null;
}

export interface LivePort {
  onMessage: { addListener(l: (m: unknown) => void): void };
  postMessage(message: unknown): void;
  onDisconnect: { addListener(l: () => void): void };
  disconnect(): void;
}

export interface MeetingApiDeps {
  activeTabId(): Promise<number | undefined>;
  /** 023: absent, or reading nothing, the address is unreadable. */
  activeTabUrl?(): Promise<string | undefined>;
  /** 023: absent, nothing is ever told. */
  onActiveTabChanged?(listener: () => void): () => void;
  sendCommand(command: Command): Promise<unknown>;
  repo(): Promise<
    Pick<
      MeetingRepo,
      | 'deleteMeeting'
      | 'latestMeeting'
      | 'listSegments'
      | 'listCaptionTurns'
      | 'setSpeakerRename'
      | 'setLabelOverride'
      | 'setTextOverride'
    >
  >;
  connect(name: string): LivePort;
  /** SettingsApi.rememberSpeakerName (002 FR-022). */
  rememberSpeakerName(captionName: string, displayName: string): Promise<void>;
  /** 012: the moment the main view was last cleared (FR-026). */
  mainView: Pick<MainViewStore, 'clearedAt' | 'clear' | 'onChange'>;
  now(): number;
}

function validName(name: string): string {
  const parsed = parseLabelName(name);
  if (parsed === null) throw new Error('A name is 1–60 characters on one line.');
  return parsed;
}

function validText(text: string): string {
  const parsed = parseLineText(text);
  if (parsed === null) throw new Error('A line is 1–2,000 characters.');
  return parsed;
}

const START_ERRORS: readonly StartError[] = [
  'settings-incomplete',
  'not-invoked',
  'tab-not-capturable',
  'already-running',
  'offscreen-failed',
  'coach-unavailable',
  'coach-not-meet',
];

function asStartResult(v: unknown): StartResult {
  const r = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  if (r.ok === true && typeof r.meetingId === 'string') return { ok: true, meetingId: r.meetingId };
  if (r.ok === false && START_ERRORS.includes(r.error as StartError)) {
    const out: StartResult = { ok: false, error: r.error as StartError };
    if (typeof r.runningTabTitle === 'string') out.runningTabTitle = r.runningTabTitle;
    return out;
  }
  return { ok: false, error: 'offscreen-failed' };
}

export function createMeetingApi(deps: MeetingApiDeps): MeetingApi & LiveApi & LivePoster {
  /** The open live port, if any: label edits for a running meeting go over it. */
  let livePort: LivePort | null = null;

  /** Sends a command to the running meeting; false when no port is open (the meeting is not running here). */
  const sendLive = (c: LabelCommand): boolean => {
    if (!livePort) return false;
    livePort.postMessage(c);
    return true;
  };

  return {
    postLive(command) {
      if (!livePort) return false;
      livePort.postMessage(command);
      return true;
    },
    async start(language, coach) {
      const tabId = await deps.activeTabId();
      if (tabId === undefined) return { ok: false, error: 'tab-not-capturable' };
      try {
        return asStartResult(
          await deps.sendCommand({
            type: 'meeting/start',
            tabId,
            language,
            ...(coach ? { coach: { confirmedAt: coach.confirmedAt } } : {}),
          }),
        );
      } catch {
        return { ok: false, error: 'offscreen-failed' };
      }
    },
    async activeTabUrl() {
      try {
        return (await deps.activeTabUrl?.()) ?? null;
      } catch {
        return null;
      }
    },
    onActiveTabChanged(listener) {
      return deps.onActiveTabChanged?.(listener) ?? (() => undefined);
    },
    async stop() {
      try {
        await deps.sendCommand({ type: 'meeting/stop' });
      } catch {
        // Nothing running to answer; the panel falls back to stored data either way.
      }
      return { ok: true };
    },
    async deleteMeeting(id) {
      await (await deps.repo()).deleteMeeting(id);
    },
    async captionTurns(meetingId) {
      return (await deps.repo()).listCaptionTurns(meetingId);
    },
    async renameSpeaker(target, speaker, raw) {
      // "Others" is never renamed everywhere (red-team 2026-10-08, decision 35): it holds the user's lines too.
      if (!isRenamableKey(speaker.key)) throw new Error('"Others" is corrected one line at a time.');
      const name = validName(raw);
      const command: LabelCommand = {
        type: 'labels/rename',
        meetingId: target.meetingId,
        speakerKey: speaker.key,
        name,
      };
      if (!(target.live && sendLive(command))) {
        const entry = name === speaker.original ? null : ({ name, origin: 'manual' } as const);
        await (await deps.repo()).setSpeakerRename(target.meetingId, speaker.key, entry);
      }
      // Only caption names are remembered: the user's own name lives in settings.
      if (speaker.key.startsWith('caption:') && speaker.captionName)
        await deps.rememberSpeakerName(speaker.captionName, name);
    },
    async overrideLine(target, segmentId, raw) {
      const name = raw === null ? null : validName(raw);
      const command: LabelCommand = { type: 'labels/override', meetingId: target.meetingId, segmentId, name };
      if (target.live && sendLive(command)) return;
      await (await deps.repo()).setLabelOverride(target.meetingId, segmentId, name);
    },
    async overrideText(target, segmentId, raw) {
      const text = raw === null ? null : validText(raw);
      const command: LabelCommand = { type: 'text/override', meetingId: target.meetingId, segmentId, text };
      if (target.live && sendLive(command)) return;
      await (await deps.repo()).setTextOverride(target.meetingId, segmentId, text);
    },
    connect(onEvent, onDisconnect) {
      const port = deps.connect(LIVE_PORT_NAME);
      livePort = port;
      port.onMessage.addListener(onEvent);
      port.onDisconnect.addListener(() => {
        if (livePort === port) livePort = null;
        onDisconnect();
      });
      return () => {
        if (livePort === port) livePort = null;
        port.disconnect();
      };
    },
    // 012 FR-020, FR-026: after the meeting shown on the main view was deleted, no stored meeting shows there until
    // one is started later. A marker that cannot be read counts as absent: an error never hides a transcript.
    async latestStored(options) {
      const repo = await deps.repo();
      const meeting = await repo.latestMeeting();
      if (!meeting) return null;
      const clearedAt = await deps.mainView.clearedAt().catch(() => null);
      if (!showsOnMain(meeting, clearedAt)) return null;
      // 014 FR-004 (design decision 91): the panel's first look with no meeting running opens the main view clean, the
      // way a close does. If that cannot be remembered the meeting shows: a storage failure never hides a transcript.
      // The moment is never before the meeting's start, so a clock set back cannot bring it straight back.
      if (options?.opening === true) {
        const cleared = await deps.mainView.clear(Math.max(deps.now(), meeting.startedAt)).then(
          () => true,
          () => false,
        );
        if (cleared) return null;
      }
      return { meeting, segments: await repo.listSegments(meeting.id) };
    },
    async clearMainView() {
      await deps.mainView.clear(deps.now());
    },
    onMainViewCleared(listener) {
      return deps.mainView.onChange(listener);
    },
  };
}

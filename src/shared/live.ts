/**
 * The live agent area: what Alran is doing right now, in a few rows above the composer, with a
 * rail that says "agent" at a glance. The model here is pure; the webview renders it, the tests
 * cover it.
 *
 * Mirrors the TUI's live agent area: one main row for the agent itself (state, what it is doing,
 * how long, how fast) and one row per running sub-agent, at most four rows in total — the rest
 * collapses into `+N more`. A running turn that produced no output for a while grows a stall
 * notice instead of keeping a silent spinner going.
 */

import { describeTool } from './model';
import type { OutputRateView } from './rate';
import type { DelegationMemberView, SessionStatus, TranscriptItem } from './types';

/** A turn with no output for this long is treated as stuck, not merely slow. */
export const LIVE_STALL_MS = 180_000;

/** The main row plus at most this many sub-agent rows; the rest collapse into `+N more`. */
export const LIVE_MAX_ROWS = 4;

export type LiveState = 'running' | 'stopping' | 'waiting';

export interface LiveMainRow {
  readonly kind: 'main';
  readonly state: LiveState;
  /** What the agent is doing, in a few words (`Running npm test`, `Thinking`, `Writing`). */
  readonly activity?: string;
  readonly elapsedMs: number;
  /** The model's writing speed, while it is writing. */
  readonly tokensPerSecond?: number;
  readonly rateEstimated?: boolean;
  /** Set when the turn produced no output for `LIVE_STALL_MS` or more. */
  readonly stalledForMs?: number;
}

export interface LiveSubRow {
  readonly kind: 'sub';
  readonly id: string;
  /** The sub-agent's title, or its name. */
  readonly label: string;
  /** Its state, as a word: `running`, `queued`, … */
  readonly state: string;
}

export interface LiveAreaModel {
  /** The agent itself; `undefined` when nothing is running in this session. */
  readonly main?: LiveMainRow;
  readonly subs: LiveSubRow[];
  /** Active sub-agents that did not fit into the visible rows. */
  readonly hiddenSubs: number;
}

export interface LiveAreaInput {
  readonly status: SessionStatus;
  /** The transcript of the session, newest last. */
  readonly items: readonly TranscriptItem[];
  /** The model's writing speed, while a turn runs. */
  readonly outputRate?: OutputRateView;
  /** Sub-agents of the session, from the session meta. */
  readonly delegation: readonly DelegationMemberView[];
  /** The wall clock, for elapsed and stall figures. */
  readonly now: number;
  /** When this client first saw the current turn; the fallback origin of the elapsed time. */
  readonly firstSeen: number;
}

/**
 * When the current turn started: from the question it answers, when the clocks agree; otherwise
 * from when the client first saw the turn. A question older than six hours does not explain a
 * turn that is starting now.
 */
export function turnSince(items: readonly TranscriptItem[], now: number, firstSeen: number): number {
  const lastQuestion = [...items].reverse().find((item) => item.kind === 'user' && !item.steered);
  const asked = lastQuestion?.timestamp;
  return asked !== undefined && asked > 0 && now - asked >= 0 && now - asked < 6 * 3_600_000 ? asked : firstSeen;
}

/**
 * What the agent is doing right now, in a few words. The running tool names itself (it is the
 * most specific thing true); otherwise the streaming state; otherwise a plain word.
 */
export function liveActivity(items: readonly TranscriptItem[]): string | undefined {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (!item) continue;
    if (item.kind === 'tool' && (item.status === 'in_progress' || item.status === 'pending')) {
      // The call's own title is the most specific thing true: `Run npm test`, `Read src/a.ts`.
      const title = describeTool(item);
      return title || 'Working';
    }
    if (item.kind === 'permission' || item.kind === 'question') {
      if (!item.resolution) return 'Waiting for you';
    } else if (item.kind === 'thought' && item.streaming) return 'Thinking';
    else if (item.kind === 'assistant' && item.streaming) return 'Writing';
    else if (item.kind === 'user') break;
  }
  return undefined;
}

/** When the transcript last showed the agent doing something; `undefined` for an empty transcript. */
export function lastOutputAt(items: readonly TranscriptItem[]): number | undefined {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (!item) continue;
    if (item.kind === 'user' || item.kind === 'notice' || item.kind === 'plan') continue;
    return item.timestamp;
  }
  return undefined;
}

/** The sub-agent statuses that count as "active"; shared so badges and the live area agree. */
export const ACTIVE_DELEGATION_STATUSES: ReadonlySet<string> = new Set(['running', 'queued', 'in_progress']);

/**
 * The rows of the live agent area. Nothing to show at all (no running turn, no active
 * sub-agent) yields an empty model; the webview then renders nothing.
 */
export function buildLiveArea(input: LiveAreaInput): LiveAreaModel {
  const { status, items, delegation, now, firstSeen } = input;
  const active = delegation.filter((member) => ACTIVE_DELEGATION_STATUSES.has(member.status));
  const running = status === 'running' || status === 'cancelling' || status === 'awaiting-input';

  let main: LiveMainRow | undefined;
  if (running) {
    const state: LiveState =
      status === 'cancelling' ? 'stopping' : status === 'awaiting-input' ? 'waiting' : 'running';
    const activity = liveActivity(items);
    // Waiting on the person is not a stall; a silent running turn can be.
    let stalledForMs: number | undefined;
    if (state === 'running') {
      const last = lastOutputAt(items);
      if (last !== undefined && now - last >= LIVE_STALL_MS) stalledForMs = now - last;
    }
    main = {
      kind: 'main',
      state,
      elapsedMs: now - turnSince(items, now, firstSeen),
      ...(activity ? { activity } : {}),
      ...(input.outputRate?.live
        ? { tokensPerSecond: input.outputRate.tokensPerSecond, rateEstimated: input.outputRate.estimated }
        : {}),
      ...(stalledForMs !== undefined ? { stalledForMs } : {}),
    };
  }

  const visible = Math.max(0, LIVE_MAX_ROWS - (main ? 1 : 0));
  const subs: LiveSubRow[] = active.slice(0, visible).map((member) => ({
    kind: 'sub',
    id: member.sessionId,
    label: member.title || member.agentName || 'Sub-agent',
    state: member.status === 'in_progress' ? 'running' : member.status,
  }));
  return { ...(main ? { main } : {}), subs, hiddenSubs: Math.max(0, active.length - subs.length) };
}

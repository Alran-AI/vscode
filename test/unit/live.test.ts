import { describe, expect, it } from 'vitest';

import {
  LIVE_MAX_ROWS,
  LIVE_STALL_MS,
  buildLiveArea,
  lastOutputAt,
  liveActivity,
  turnSince,
  type LiveAreaInput,
} from '../../src/shared/live';
import type { DelegationMemberView, NoticeItem, ToolItem, TranscriptItem, UserItem } from '../../src/shared/types';

function user(id: string, timestamp: number, extra: Partial<UserItem> = {}): UserItem {
  return { kind: 'user', id, content: [{ type: 'text', text: 'go' }], timestamp, ...extra };
}

function assistant(id: string, timestamp: number, streaming = false): TranscriptItem {
  return { kind: 'assistant', id, text: '…', streaming, timestamp };
}

function thought(id: string, timestamp: number, streaming = false): TranscriptItem {
  return { kind: 'thought', id, text: 'hm', streaming, timestamp };
}

function tool(id: string, toolKind: string, extra: Partial<ToolItem> = {}): ToolItem {
  return {
    kind: 'tool',
    id,
    name: toolKind,
    title: toolKind,
    toolKind,
    status: 'in_progress',
    blocks: [],
    locations: [],
    timestamp: 0,
    ...extra,
  };
}

function delegation(id: string, status: string, extra: Partial<DelegationMemberView> = {}): DelegationMemberView {
  return { sessionId: id, parentSessionId: 'root', title: `Sub ${id}`, status, ...extra };
}

function input(overrides: Partial<LiveAreaInput> = {}): LiveAreaInput {
  return {
    status: 'idle',
    items: [],
    delegation: [],
    now: 1_000_000,
    firstSeen: 900_000,
    ...overrides,
  };
}

describe('turnSince', () => {
  it('uses the question the turn answers when the clocks agree', () => {
    const items = [user('q', 950_000), assistant('a', 960_000)];
    expect(turnSince(items, 1_000_000, 900_000)).toBe(950_000);
  });

  it('falls back to first seen for a turn without a question or with a stale one', () => {
    const none = [assistant('a', 960_000)];
    expect(turnSince(none, 1_000_000, 900_000)).toBe(900_000);
    const stale = [user('q', 0), assistant('a', 960_000)];
    expect(turnSince(stale, 1_000_000, 900_000)).toBe(900_000);
  });

  it('ignores a steered message, which does not start a turn', () => {
    const items = [user('q', 950_000, { steered: true }), assistant('a', 960_000)];
    expect(turnSince(items, 1_000_000, 900_000)).toBe(900_000);
  });
});

describe('liveActivity', () => {
  it('names the running tool, the most specific thing true', () => {
    const items = [
      user('q', 0),
      assistant('a', 1),
      tool('t', 'execute', { name: 'bash', title: 'bash', input: { command: 'npm test' }, status: 'in_progress' }),
    ];
    expect(liveActivity(items)).toBe('Run npm test');
    expect(liveActivity([tool('t', 'read', { name: 'read', title: 'read', input: { path: 'src/a.ts' }, status: 'pending' })])).toBe(
      'Read src/a.ts',
    );
  });

  it('falls back to the streaming state, then to waiting', () => {
    expect(liveActivity([user('q', 0), thought('t', 1, true)])).toBe('Thinking');
    expect(liveActivity([user('q', 0), assistant('a', 1, true)])).toBe('Writing');
    expect(
      liveActivity([user('q', 0), assistant('a', 1), { kind: 'permission', id: 'p', title: 'Run x', locations: [], options: [], timestamp: 2 }]),
    ).toBe('Waiting for you');
    // A resolved question is history, not the activity.
    expect(
      liveActivity([
        user('q', 0),
        assistant('a', 1),
        { kind: 'permission', id: 'p', title: 'Run x', locations: [], options: [], resolution: 'Allowed', timestamp: 2 },
      ]),
    ).toBeUndefined();
  });

  it('stops looking at the message that started the turn', () => {
    expect(liveActivity([user('q', 0)])).toBeUndefined();
  });
});

describe('lastOutputAt', () => {
  it('is the newest item that shows the agent acting', () => {
    const items = [user('q', 10), assistant('a', 20), tool('t', 'read', { timestamp: 30 })];
    expect(lastOutputAt(items)).toBe(30);
  });

  it("skips the person's own items and plain notices", () => {
    const notice: NoticeItem = { kind: 'notice', id: 'n', level: 'info', text: 'x', timestamp: 40 };
    const items = [user('q', 10), notice];
    expect(lastOutputAt([user('q', 10)])).toBeUndefined();
    expect(lastOutputAt(items)).toBeUndefined();
  });
});

describe('buildLiveArea', () => {
  it('shows nothing while idle', () => {
    const model = buildLiveArea(input());
    expect(model.main).toBeUndefined();
    expect(model.subs).toEqual([]);
    expect(model.hiddenSubs).toBe(0);
  });

  it('shows the state, the activity and the elapsed time while running', () => {
    const model = buildLiveArea(
      input({
        status: 'running',
        items: [user('q', 900_000), tool('t', 'execute', { name: 'bash', title: 'bash', input: { command: 'npm test' }, timestamp: 950_000 })],
      }),
    );
    expect(model.main).toEqual({ kind: 'main', state: 'running', activity: 'Run npm test', elapsedMs: 100_000 });
  });

  it('says stopping and waiting in their own words', () => {
    expect(buildLiveArea(input({ status: 'cancelling', items: [user('q', 950_000)] })).main?.state).toBe('stopping');
    expect(buildLiveArea(input({ status: 'awaiting-input', items: [user('q', 950_000)] })).main?.state).toBe('waiting');
  });

  it('adds the writing speed while the model writes', () => {
    const model = buildLiveArea(
      input({
        status: 'running',
        items: [user('q', 950_000)],
        outputRate: { tokensPerSecond: 198.4, estimated: false, live: true },
      }),
    );
    expect(model.main?.tokensPerSecond).toBe(198.4);
    expect(model.main?.rateEstimated).toBe(false);
    // A speed from the last finished answer is not live and stays out of the live row.
    expect(
      buildLiveArea(input({ status: 'running', items: [user('q', 950_000)], outputRate: { tokensPerSecond: 90, estimated: true, live: false } }))
        .main?.tokensPerSecond,
    ).toBeUndefined();
  });

  it('flags a silent turn as stalled after the grace period', () => {
    const quiet = [user('q', 1_000_000 - LIVE_STALL_MS - 60_000), assistant('a', 1_000_000 - LIVE_STALL_MS - 60_000)];
    const model = buildLiveArea(input({ status: 'running', items: quiet }));
    expect(model.main?.stalledForMs).toBe(LIVE_STALL_MS + 60_000);
    // Inside the grace period the turn is slow, not stuck.
    const fresh = [user('q', 1_000_000 - LIVE_STALL_MS + 60_000)];
    expect(buildLiveArea(input({ status: 'running', items: fresh })).main?.stalledForMs).toBeUndefined();
    // Waiting for the person is never a stall.
    const waiting = buildLiveArea(
      input({ status: 'awaiting-input', items: [user('q', 1_000_000 - LIVE_STALL_MS - 999_999)] }),
    );
    expect(waiting.main?.stalledForMs).toBeUndefined();
  });

  it('lists active sub-agents under the main row', () => {
    const model = buildLiveArea(
      input({
        status: 'running',
        items: [user('q', 950_000)],
        delegation: [delegation('s1', 'running'), delegation('s2', 'queued'), delegation('s3', 'completed')],
      }),
    );
    expect(model.subs).toEqual([
      { kind: 'sub', id: 's1', label: 'Sub s1', state: 'running' },
      { kind: 'sub', id: 's2', label: 'Sub s2', state: 'queued' },
    ]);
    expect(model.hiddenSubs).toBe(0);
  });

  it('keeps at most four rows in total and hides the rest', () => {
    const many = Array.from({ length: LIVE_MAX_ROWS + 1 }, (_, index) => delegation(`s${String(index)}`, 'running'));
    const withMain = buildLiveArea(
      input({ status: 'running', items: [user('q', 950_000)], delegation: many }),
    );
    expect(withMain.subs).toHaveLength(LIVE_MAX_ROWS - 1);
    expect(withMain.hiddenSubs).toBe(2);
    const noMain = buildLiveArea(input({ delegation: many }));
    expect(noMain.subs).toHaveLength(LIVE_MAX_ROWS);
    expect(noMain.hiddenSubs).toBe(1);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AgentExit, AgentHandlers, AlranAgent } from '../../src/acp/agent';
import { outcomeOf, SessionManager, type ManagerListener } from '../../src/core/manager';
import type { ConnectionState, TranscriptItem } from '../../src/shared/types';

/** A stand-in `alran acp` process: starts and answers immediately. */
function createFakeAgent(): AlranAgent {
  return {
    running: true,
    version: '1.0.0',
    extensionMethods: new Set<string>(),
    extensionNotifications: new Set<string>(),
    supportsRuntimeQueue: false,
    start: vi.fn().mockResolvedValue({ agentInfo: { version: '1.0.0' } }),
    stop: vi.fn().mockResolvedValue(undefined),
    newSession: vi.fn().mockResolvedValue({ sessionId: 'session-1' }),
    loadSession: vi.fn().mockResolvedValue({}),
    closeSession: vi.fn().mockResolvedValue(undefined),
    activate: vi.fn().mockResolvedValue(undefined),
    listSessions: vi.fn().mockResolvedValue({ sessions: [], nextCursor: undefined }),
    getGoal: vi.fn().mockRejectedValue(new Error('not supported')),
    getDelegation: vi.fn().mockRejectedValue(new Error('not supported')),
    listQueued: vi.fn().mockRejectedValue(new Error('not supported')),
  } as unknown as AlranAgent;
}

function createManager() {
  const exitHandlers: Array<(info: AgentExit) => void> = [];
  const listener: ManagerListener = {
    connection: vi.fn(),
    tabs: vi.fn(),
    items: vi.fn(),
    meta: vi.fn(),
    snapshot: vi.fn(),
    changes: vi.fn(),
    attention: vi.fn(),
    turn: vi.fn(),
    log: vi.fn(),
  };
  const agents: AlranAgent[] = [];
  const host = {
    createAgent: vi.fn(async (handlers: AgentHandlers) => {
      exitHandlers.push(handlers.onExit);
      const agent = createFakeAgent();
      agents.push(agent);
      return agent;
    }),
    mcpServers: () => [],
    enterWhileRunning: (): 'steer' => 'steer',
  };
  const manager = new SessionManager(host, listener);

  const crash = (info: Partial<AgentExit> = {}) => {
    const last = exitHandlers[exitHandlers.length - 1];
    if (!last) throw new Error('No agent has been started yet.');
    last({ code: 1, signal: null, expected: false, lastStderr: 'crashed', ...info });
  };

  const flush = async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  };

  const advanceAndReconnect = async (ms: number) => {
    const before = host.createAgent.mock.calls.length;
    vi.advanceTimersByTime(ms);
    await flush();
    expect(host.createAgent).toHaveBeenCalledTimes(before + 1);
    expect(manager.connection.state).toBe('connected');
  };

  return { manager, host, listener, agents, crash, flush, advanceAndReconnect };
}

describe('SessionManager restarts and shutdown', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('connects once and reports the connection state', async () => {
    const { manager, host } = createManager();
    await manager.connect();
    expect(host.createAgent).toHaveBeenCalledTimes(1);
    expect(manager.connection.state).toBe('connected');
    expect(manager.agentVersion).toBe('1.0.0');
  });

  it('shares one connect attempt between concurrent callers', async () => {
    const { manager, host } = createManager();
    await Promise.all([manager.connect(), manager.connect(), manager.connect()]);
    expect(host.createAgent).toHaveBeenCalledTimes(1);
    expect(manager.connection.state).toBe('connected');
  });

  it('detaches open sessions on an unexpected exit and reattaches them when the agent restarts', async () => {
    const { manager, host, crash, advanceAndReconnect } = createManager();
    await manager.connect();
    await manager.openSession('s1', '/work');

    crash();
    expect(manager.connection.state).toBe('connecting');
    expect(manager.sessions.get('s1')?.meta.detachedBy).toBe('agent');

    await advanceAndReconnect(500);
    expect(host.createAgent).toHaveBeenCalledTimes(2);
    expect(manager.sessions.get('s1')?.meta.detachedBy).toBeUndefined();
    expect(manager.connection.state).toBe('connected');
  });

  it('does not reconnect when the agent was stopped on purpose', async () => {
    const { manager, host, crash } = createManager();
    await manager.connect();
    crash({ expected: true });
    expect(host.createAgent).toHaveBeenCalledTimes(1);
    expect(manager.connection.state).toBe('connected');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up after three automatic restarts and reports an error', async () => {
    const { manager, host, crash, advanceAndReconnect } = createManager();
    await manager.connect();
    crash();
    await advanceAndReconnect(500); // restart 1
    crash();
    await advanceAndReconnect(1000); // restart 2
    crash();
    await advanceAndReconnect(1500); // restart 3
    crash(); // fourth crash: the limit is reached, no further retry
    expect(manager.connection.state).toBe('error');
    const errorState = manager.connection as Extract<ConnectionState, { state: 'error' }>;
    expect(errorState.detail).toContain('stopped unexpectedly');
    expect(host.createAgent).toHaveBeenCalledTimes(4);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('restarts the restart counter after the agent ran stably', async () => {
    const { manager, host, crash, advanceAndReconnect } = createManager();
    await manager.connect();
    crash();
    await advanceAndReconnect(500); // crash 1, restarts = 1
    crash();
    await advanceAndReconnect(1000); // crash 2, restarts = 2
    vi.advanceTimersByTime(61_000); // a stable run without a new agent
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    crash(); // stable: counter resets, so the backoff is 500 ms again
    vi.advanceTimersByTime(400);
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    expect(host.createAgent).toHaveBeenCalledTimes(3); // retry has not fired yet
    vi.advanceTimersByTime(100);
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    expect(host.createAgent).toHaveBeenCalledTimes(4); // retry fires after 500 ms
    expect(manager.connection.state).toBe('connected');
  });

  it('does not reattach sessions twice when a manual restart races the auto-restart', async () => {
    const { manager, host, crash, flush, agents } = createManager();
    const agent1 = (await manager.connect()) as unknown as { loadSession: ReturnType<typeof vi.fn> };
    await manager.openSession('s1', '/work');
    expect(agent1.loadSession).toHaveBeenCalledTimes(1);

    crash(); // agent 1 died; an auto-restart is scheduled in 500 ms
    await manager.restart(); // agent 2 takes over and reattaches s1 once
    const agent2 = agents.at(-1) as unknown as { loadSession: ReturnType<typeof vi.fn> };
    expect(agent2).toBeDefined();
    expect(agent1.loadSession).toHaveBeenCalledTimes(1);
    expect(agent2.loadSession).toHaveBeenCalledTimes(1);
    expect(manager.connection.state).toBe('connected');

    vi.advanceTimersByTime(500);
    await flush();
    expect(host.createAgent).toHaveBeenCalledTimes(2); // the pending auto-restart did not start another agent
    expect(agent1.loadSession).toHaveBeenCalledTimes(1);
    expect(agent2.loadSession).toHaveBeenCalledTimes(1); // still exactly one reattach
  });

  it('does not start a new agent after the manager is disposed', async () => {
    const { manager, host, crash, flush } = createManager();
    await manager.connect();
    await manager.dispose();
    expect(() => manager.connect()).toThrow(/shut down/);
    crash();
    expect(host.createAgent).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears a pending auto-restart when the manager is disposed', async () => {
    const { manager, host, crash, flush } = createManager();
    await manager.connect();
    crash();
    expect(vi.getTimerCount()).toBe(1);
    await manager.dispose();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(10_000);
    await flush();
    expect(host.createAgent).toHaveBeenCalledTimes(1);
  });

  it('reports an error instead of staying on "connecting" when auto-restart cannot reconnect', async () => {
    const { manager, host, crash, flush } = createManager();
    await manager.connect();
    crash();
    expect(manager.connection.state).toBe('connecting');

    // The auto-restart's agent creation fails.
    (host.createAgent as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('boom'));

    vi.advanceTimersByTime(500);
    await flush();

    expect(host.createAgent).toHaveBeenCalledTimes(2); // first connect + failed auto-restart
    expect(manager.connection.state).toBe('error');
    const errorState = manager.connection as Extract<ConnectionState, { state: 'error' }>;
    expect(errorState.detail).toContain('could not be restarted');
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('SessionManager tab emission', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('emits the tab list when a session is opened', async () => {
    const { manager, listener } = createManager();
    await manager.newSession('/work');
    expect(listener.tabs).toHaveBeenCalled();
    const last = (listener.tabs as ReturnType<typeof vi.fn>).mock.calls.at(-1) as [
      Array<{ id: string }>,
      string | undefined,
    ];
    expect(last[0].map((tab) => tab.id)).toEqual(['session-1']);
    expect(last[1]).toBe('session-1');
  });

  it('does not re-emit the tab list when a session changes meta the tabs do not show', async () => {
    const { manager, listener } = createManager();
    await manager.newSession('/work');
    const tabsAfterOpen = (listener.tabs as ReturnType<typeof vi.fn>).mock.calls.length;
    const metaCalls = (listener.meta as ReturnType<typeof vi.fn>).mock.calls.length;

    // A goal update changes only the session meta, never the tab payload.
    manager.sessions.get('session-1')?.handleGoal({ objective: 'Ship it', status: 'active' });
    expect((listener.meta as ReturnType<typeof vi.fn>).mock.calls.length).toBe(metaCalls + 1);
    expect((listener.tabs as ReturnType<typeof vi.fn>).mock.calls.length).toBe(tabsAfterOpen);

    // A further meta-only update changes nothing either.
    manager.sessions.get('session-1')?.handleGoal({ objective: 'Ship it', status: 'complete' });
    expect((listener.meta as ReturnType<typeof vi.fn>).mock.calls.length).toBe(metaCalls + 2);
    expect((listener.tabs as ReturnType<typeof vi.fn>).mock.calls.length).toBe(tabsAfterOpen);
  });

  it('re-emits when the tab payload changes: status, membership or the active tab', async () => {
    const { manager, listener } = createManager();
    await manager.newSession('/work');

    // The status is part of the tab payload: detaching changes it.
    manager.sessions.get('session-1')?.markDetached('The TUI took over.');
    const lastCall = () =>
      (listener.tabs as ReturnType<typeof vi.fn>).mock.calls.at(-1) as [
        Array<{ status: string }>,
        string | undefined,
      ];
    expect(lastCall()?.[0]?.[0]?.status).toBe('detached');

    // Closing the last session leaves an empty list with no active tab.
    await manager.closeSession('session-1');
    expect(lastCall()?.[0]).toEqual([]);
    expect(lastCall()?.[1]).toBeUndefined();

    // Closing an already-closed session emits nothing more.
    const before = (listener.tabs as ReturnType<typeof vi.fn>).mock.calls.length;
    await manager.closeSession('session-1');
    expect((listener.tabs as ReturnType<typeof vi.fn>).mock.calls.length).toBe(before);
  });

  it('never emits the tab list twice in a row with the same payload', async () => {
    const { manager, listener } = createManager();
    await manager.connect();
    await manager.newSession('/work');
    const session = manager.sessions.get('session-1');
    session?.handleGoal({ objective: 'Ship it', status: 'active' });
    session?.markDetached('The TUI took over.');
    session?.handleGoal({ objective: 'Ship it', status: 'complete' });
    await manager.closeSession('session-1');

    const calls = (listener.tabs as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls.length).toBeGreaterThan(1);
    for (let i = 1; i < calls.length; i += 1) {
      expect(JSON.stringify(calls[i])).not.toBe(JSON.stringify(calls[i - 1]));
    }
  });
});

describe('how a session stands when nothing runs', () => {
  const item = (kind: string, extra: object = {}) => ({ id: kind, kind, ...extra }) as unknown as TranscriptItem;

  it('is empty, done or failed by the last thing in the conversation', () => {
    expect(outcomeOf([])).toEqual({});
    expect(outcomeOf([item('user'), item('assistant')])).toEqual({ outcome: 'done' });
    expect(outcomeOf([item('user'), item('notice', { level: 'error' })])).toEqual({ outcome: 'failed' });
    expect(outcomeOf([item('assistant'), item('notice', { level: 'info' })])).toEqual({ outcome: 'done' });
  });
});

describe('reopening the tabs of a window', () => {
  const saved = [
    { id: 'old-1', cwd: '/work' },
    { id: 'old-2', cwd: '/work' },
  ];
  const skipped = () => {
    throw new Error('no tab should be skipped');
  };

  it('shows the tab that was active', async () => {
    const { manager } = createManager();
    await manager.restoreSessions(saved, 'old-2', skipped);
    expect(manager.tabs.map((tab) => tab.id)).toEqual(['old-1', 'old-2']);
    expect(manager.activeId).toBe('old-2');
  });

  it('shows the first tab when the active one is unknown', async () => {
    const { manager } = createManager();
    await manager.restoreSessions(saved, undefined, skipped);
    expect(manager.activeId).toBe('old-1');
  });

  it('leaves a chat opened meanwhile in front', async () => {
    const { manager, agents } = createManager();
    await manager.connect();
    let release: (value: object) => void = () => {};
    vi.mocked(agents[0]!.loadSession).mockImplementationOnce(
      () => new Promise((resolve) => (release = resolve as typeof release)),
    );
    const restoring = manager.restoreSessions(saved, 'old-1', skipped);
    await vi.waitFor(() => expect(manager.tabs).toHaveLength(1));
    await manager.newSession('/work');
    release({});
    await restoring;
    expect(manager.activeId).toBe('session-1');
  });
});


describe('SessionManager stopping an individual sub-agent', () => {
  it('sends a stop request for the selected delegation session', async () => {
    const { manager, agents } = createManager();
    await manager.connect();

    await manager.stopAgentSession('delegation-session-7');

    expect(agents[0]?.closeSession).toHaveBeenCalledOnce();
    expect(agents[0]?.closeSession).toHaveBeenCalledWith('delegation-session-7');
    await manager.dispose();
  });

  it('surfaces a rejected remote stop instead of reporting success', async () => {
    const { manager, agents } = createManager();
    await manager.connect();
    const failure = new Error('ACP stop request rejected');
    const closeSession = vi.fn().mockRejectedValue(failure);
    (agents[0] as unknown as { closeSession: typeof closeSession }).closeSession = closeSession;

    await expect(manager.stopAgentSession('delegation-session-8')).rejects.toThrow('ACP stop request rejected');
    expect(closeSession).toHaveBeenCalledWith('delegation-session-8');
    await manager.dispose();
  });

  it('refuses to report success when the ACP agent is disconnected', async () => {
    const { manager } = createManager();

    await expect(manager.stopAgentSession('delegation-session-9')).rejects.toThrow(
      'Alran is not connected; cannot stop this sub-agent.',
    );
    await manager.dispose();
  });
});

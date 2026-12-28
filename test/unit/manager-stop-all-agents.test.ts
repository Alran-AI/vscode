import { describe, expect, it, vi } from 'vitest';

import type { AlranAgent } from '../../src/acp/agent';
import { SessionManager, type ManagerListener } from '../../src/core/manager';
import type { DelegationSnapshot } from '../../src/acp/agent';

interface Member {
  readonly sessionId: string;
  readonly agentName: string;
  readonly status: string;
  readonly task: string;
}

function delegationOf(root: string, ...members: Member[]): DelegationSnapshot {
  return {
    rootSessionId: root,
    members: members.map((member) => ({
      sessionId: member.sessionId,
      parentSessionId: root,
      agentName: member.agentName,
      status: member.status,
      task: member.task,
    })),
  };
}

/** A stand-in `alran acp` process shared by every session of one manager. */
function createFakeAgent(delegation: Map<string, DelegationSnapshot>) {
  const stopped = new Set<string>();
  const failed = new Set<string>();
  const agent = {
    running: true,
    extensionMethods: new Set(['alran/session/delegation/get']),
    extensionNotifications: new Set<string>(),
    supportsRuntimeQueue: false,
    start: vi.fn().mockResolvedValue({ agentInfo: { version: '1.0.0' } }),
    stop: vi.fn().mockResolvedValue(undefined),
    newSession: vi.fn().mockResolvedValue({ sessionId: 'agent-session' }),
    loadSession: vi.fn().mockResolvedValue({}),
    getDelegation: vi.fn(async (sessionId: string) => {
      const members = delegation.get(sessionId);
      if (!members) throw new Error('no delegation');
      return { snapshot: members };
    }),
    stopDelegation: vi.fn(async (sessionId: string) => {
      if (failed.has(sessionId)) throw new Error(`stop failed for ${sessionId}`);
      stopped.add(sessionId);
      return { receipt: { rootStopped: true, stoppedSessionIds: [], activeSessionIds: [], failedSessionIds: [] } };
    }),
    closeSession: vi.fn().mockResolvedValue(undefined),
    activate: vi.fn().mockResolvedValue(undefined),
    listSessions: vi.fn().mockResolvedValue({ sessions: [], nextCursor: undefined }),
    getGoal: vi.fn().mockRejectedValue(new Error('not supported')),
    listQueued: vi.fn().mockRejectedValue(new Error('not supported')),
  } as unknown as AlranAgent;
  return { agent, stopped, failed };
}

function createManager(delegation: Map<string, DelegationSnapshot>) {
  const { agent, stopped, failed } = createFakeAgent(delegation);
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
  const host = {
    createAgent: vi.fn(async () => agent),
    mcpServers: () => [],
    enterWhileRunning: (): 'steer' => 'steer',
  };
  const manager = new SessionManager(host, listener);
  return { manager, agent, stopped, failed, host, listener };
}

describe('SessionManager.stopAllAgentSessions', () => {
  it('stops the sub-agents of every open session, not only the active one', async () => {
    const delegation = new Map<string, DelegationSnapshot>();
    delegation.set('s1', delegationOf('s1', { sessionId: 'sub-1', agentName: 'Builder', status: 'running', task: 'build' }));
    delegation.set('s2', delegationOf('s2', { sessionId: 'sub-2', agentName: 'Tester', status: 'running', task: 'test' }));
    // s3 has no delegation at all.
    const { manager, agent } = createManager(delegation);
    await manager.connect();
    await manager.openSession('s1', '/workspace');
    await manager.openSession('s2', '/workspace');
    await manager.openSession('s3', '/workspace');

    await manager.stopAllAgentSessions();

    expect(agent.stopDelegation).toHaveBeenCalledTimes(2);
    expect(agent.stopDelegation).toHaveBeenCalledWith('s1');
    expect(agent.stopDelegation).toHaveBeenCalledWith('s2');
    expect(agent.stopDelegation).not.toHaveBeenCalledWith('s3');
  });

  it('keeps stopping the rest when one session fails', async () => {
    const delegation = new Map<string, DelegationSnapshot>();
    delegation.set('s1', delegationOf('s1', { sessionId: 'sub-1', agentName: 'Builder', status: 'running', task: 'build' }));
    delegation.set('s2', delegationOf('s2', { sessionId: 'sub-2', agentName: 'Tester', status: 'running', task: 'test' }));
    const { manager, agent, failed } = createManager(delegation);
    failed.add('s2');
    await manager.connect();
    await manager.openSession('s1', '/workspace');
    await manager.openSession('s2', '/workspace');

    await expect(manager.stopAllAgentSessions()).resolves.toBeUndefined();

    // Both sessions were attempted; the failure of one did not keep the other from stopping.
    expect(agent.stopDelegation).toHaveBeenCalledWith('s1');
    expect(agent.stopDelegation).toHaveBeenCalledWith('s2');
  });

  it('does nothing when no session has sub-agents', async () => {
    const { manager, agent } = createManager(new Map());
    await manager.connect();
    await manager.openSession('s1', '/workspace');

    await manager.stopAllAgentSessions();

    expect(agent.stopDelegation).not.toHaveBeenCalled();
  });

  it('throws when the agent is not connected instead of silently stopping nothing', async () => {
    const delegation = new Map<string, DelegationSnapshot>();
    delegation.set('s1', delegationOf('s1', { sessionId: 'sub-1', agentName: 'Builder', status: 'running', task: 'build' }));
    const { manager, agent } = createManager(delegation);
    await manager.connect();
    await manager.openSession('s1', '/workspace');
    // The person's Alran process went away while sessions stayed open.
    (agent as { running: boolean }).running = false;

    await expect(manager.stopAllAgentSessions()).rejects.toThrow(
      'Alran is not connected; cannot stop these sub-agents.',
    );

    // No session was touched: a disconnected agent has nothing to stop, and
    // the person gets the same feedback as stopping a single sub-agent.
    expect(agent.stopDelegation).not.toHaveBeenCalled();
  });
});

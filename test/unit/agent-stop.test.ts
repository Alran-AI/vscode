import { EventEmitter } from 'node:events';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { AlranAgent, type AgentHandlers } from '../../src/acp/agent';

const handlers: AgentHandlers = {
  onUpdate: () => undefined,
  onPermission: () => Promise.resolve({ outcome: { outcome: 'cancelled' } }),
  onElicitation: () => Promise.resolve({ action: 'cancel' }),
  onQueueUpdate: () => undefined,
  onGoalUpdate: () => undefined,
  onDelegationUpdate: () => undefined,
  onOutputRate: () => undefined,
  onCurrentSession: () => undefined,
  onLog: () => undefined,
  onExit: () => undefined,
};

interface FakeChild extends EventEmitter {
  exitCode: number | null;
  signalCode: NodeJS.Signals | null;
  kill: ReturnType<typeof vi.fn>;
}

function makeFakeChild(): FakeChild {
  const child = new EventEmitter() as unknown as FakeChild;
  child.exitCode = null;
  child.signalCode = null;
  child.kill = vi.fn(() => true);
  return child;
}

function makeAgent(): AlranAgent {
  return new AlranAgent(
    {
      cli: { command: process.execPath, prefixArgs: [], source: 'setting', displayPath: 'alran' },
      cwd: process.cwd(),
      env: { PATH: process.env.PATH ?? '' },
    },
    handlers,
  );
}

function attach(agent: AlranAgent, child: FakeChild): void {
  (agent as unknown as { child: unknown }).child = child;
  (agent as unknown as { connection: unknown }).connection = { close: vi.fn() };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('stopping the agent when close never arrives', () => {
  // Node emits `close` only once the stdio streams are done with; a descendant that inherited
  // the piped stdio keeps them open after the SIGKILL, so `close` may never fire. Without the
  // grace deadline stop() waits for it for ever and the caller (start()'s noAnswer path) hangs.
  it(
    'settles past the SIGKILL grace even when the close event never fires',
    async () => {
      vi.useFakeTimers();
      const agent = makeAgent();
      const child = makeFakeChild();
      attach(agent, child);

      let settled = false;
      const stopping = agent.stop().then(() => {
        settled = true;
      });

      // SIGTERM goes out immediately; while the pipes are held open nothing settles yet.
      expect(child.kill).toHaveBeenCalledWith('SIGTERM');
      await vi.advanceTimersByTimeAsync(1_000);
      expect(settled).toBe(false);

      // The 3-second escalation fires; the missing `close` alone still must not hold stop() up.
      await vi.advanceTimersByTimeAsync(2_000);
      expect(child.kill).toHaveBeenCalledWith('SIGKILL');
      expect(settled).toBe(false);

      // Past SIGKILL + grace, stop() settles even though `close` never fired.
      await vi.advanceTimersByTimeAsync(60_000);
      await stopping;
      expect(settled).toBe(true);
      // Both timers are cleared: no lingering handles.
      expect(vi.getTimerCount()).toBe(0);
    },
    10_000,
  );

  it('resolves as soon as close fires and leaves no timers pending', async () => {
    vi.useFakeTimers();
    const agent = makeAgent();
    const child = makeFakeChild();
    attach(agent, child);

    const stopping = agent.stop();
    expect(child.kill).toHaveBeenCalledWith('SIGTERM');

    child.emit('close', 0, null);
    await expect(stopping).resolves.toBeUndefined();

    // The fast path: the SIGKILL escalation and the grace deadline are both cleared.
    expect(child.kill).not.toHaveBeenCalledWith('SIGKILL');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not wait when the child was already killed by a signal', async () => {
    vi.useFakeTimers();
    const agent = makeAgent();
    const child = makeFakeChild();
    // A signal-killed process keeps `exitCode === null`; the earlier guard missed this case.
    child.signalCode = 'SIGKILL';
    attach(agent, child);

    await expect(agent.stop()).resolves.toBeUndefined();
    expect(child.kill).not.toHaveBeenCalled();
    expect(child.listenerCount('close')).toBe(0);
    expect((agent as unknown as { child: unknown }).child).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
});
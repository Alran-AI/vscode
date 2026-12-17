import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { AlranAgent, type AgentHandlers } from '../../src/acp/agent';

const script = path.resolve(__dirname, '..', 'fixtures', 'stubborn-cli.cjs');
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

function makeAgent(overrides: { readonly globalArgs?: readonly string[]; readonly initializeTimeoutMs?: number } = {}): AlranAgent {
  return new AlranAgent(
    {
      cli: { command: process.execPath, prefixArgs: [script], source: 'setting', displayPath: script },
      cwd: process.cwd(),
      env: { PATH: process.env.PATH ?? '' },
      globalArgs: overrides.globalArgs ?? ['silent'],
      initializeTimeoutMs: overrides.initializeTimeoutMs ?? 400,
    },
    handlers,
  );
}

describe('starting the agent', () => {
  it.skipIf(process.platform === 'win32')(
    'gives up on a process that starts and never answers `initialize`, and stops it',
    async () => {
      const agent = makeAgent();
      const started = Date.now();
      await expect(agent.start()).rejects.toThrow(/did not answer within/u);
      expect(Date.now() - started).toBeLessThan(10_000);
      // The silent process was stopped, not abandoned.
      expect(agent.running).toBe(false);
    },
  );
});

describe('stopping the agent', () => {
  it('is a no-op when there is no child process', async () => {
    const agent = makeAgent();
    await expect(agent.stop()).resolves.toBeUndefined();
  });

  it('stops without hanging when the child already exited', async () => {
    const agent = makeAgent();
    // this.child is still set but the process already exited: stop() must not wait for close.
    const child = { exitCode: 0, kill: vi.fn(), once: vi.fn() } as unknown;
    (agent as unknown as { child: unknown }).child = child;
    await expect(agent.stop()).resolves.toBeUndefined();
    expect((child as { kill: ReturnType<typeof vi.fn> }).kill).not.toHaveBeenCalled();
    expect((child as { once: ReturnType<typeof vi.fn> }).once).not.toHaveBeenCalled();
    expect((agent as unknown as { child: unknown }).child).toBeUndefined();
  });
});

import { describe, expect, it, vi } from 'vitest';

import type { AlranAgent } from '../../src/acp/agent';
import { SessionController, type AttentionEvent } from '../../src/core/session';

interface Notice {
  readonly level: string;
  readonly text: string;
}

/** A session whose prompt stays pending until the test settles it, recording every listener call. */
function createLifecycleSession() {
  const attention: AttentionEvent[] = [];
  const notices: Notice[] = [];
  const turns: Array<[string, boolean]> = [];
  let settlePrompt: (value: { stopReason: string }) => void = () => undefined;
  let failPrompt: (error: Error) => void = () => undefined;
  const prompt = vi.fn(
    () =>
      new Promise<{ stopReason: string }>((resolve, reject) => {
        settlePrompt = resolve;
        failPrompt = reject;
      }),
  );
  const agent = {
    extensionMethods: new Set<string>(),
    extensionNotifications: new Set<string>(),
    supportsRuntimeQueue: false,
    loadSession: vi.fn().mockResolvedValue({}),
    prompt,
  } as unknown as AlranAgent;
  const session = new SessionController('s1', '/work', {
    agent: () => agent,
    mcpServers: () => [],
    enterWhileRunning: () => 'steer',
    listener: {
      items: (_sessionId, items) => {
        for (const item of items) {
          if (item.kind === 'notice') notices.push({ level: item.level, text: item.text });
        }
      },
      meta: () => undefined,
      snapshot: () => undefined,
      changes: () => undefined,
      attention: (event) => {
        attention.push(event);
      },
      turn: (sessionId, running) => {
        turns.push([sessionId, running]);
      },
      authRequired: () => undefined,
      log: () => undefined,
    },
  });
  session.markReady();
  const input = (text: string) => ({ text, attachments: [] as const });
  return {
    session,
    prompt,
    attention,
    notices,
    turns,
    input,
    resolve: (stopReason = 'end_turn') => settlePrompt({ stopReason }),
    fail: (error: Error) => failPrompt(error),
  };
}

/** Lets every pending microtask and macrotask queue drain. */
async function flush(): Promise<void> {
  for (let i = 0; i < 12; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('session close and crash turn lifecycle', () => {
  it('reports nothing when a turn fails after the session was closed', async () => {
    const ctx = createLifecycleSession();
    void ctx.session.submit(ctx.input('hello'));
    await flush();
    expect(ctx.prompt).toHaveBeenCalledTimes(1);

    ctx.session.dispose();
    ctx.fail(new Error('The Alran agent is shutting down.'));
    await flush();

    // The turn watcher must still see the turn end, but no notice or toast may fire
    // for a session the user closed.
    expect(ctx.turns).toContainEqual(['s1', false]);
    expect(ctx.attention).toHaveLength(0);
    expect(ctx.notices).toHaveLength(0);
  });

  it('does not start a queued follow-up turn on a closed session', async () => {
    const ctx = createLifecycleSession();
    void ctx.session.submit(ctx.input('first'));
    await flush();
    // The local queue is used when the Runtime queue is unavailable.
    await ctx.session.enqueue(ctx.input('second'));
    expect(ctx.prompt).toHaveBeenCalledTimes(1);

    ctx.session.dispose();
    ctx.resolve('end_turn');
    await flush();

    // Without the closed guard, drainQueue would run the queued prompt again.
    expect(ctx.prompt).toHaveBeenCalledTimes(1);
    expect(ctx.attention).toHaveLength(0);
  });

  it('reports an agent crash once, not twice, when the prompt RPC rejects afterwards', async () => {
    const ctx = createLifecycleSession();
    void ctx.session.submit(ctx.input('hello'));
    await flush();
    expect(ctx.prompt).toHaveBeenCalledTimes(1);

    ctx.session.markDetached('The Alran agent stopped unexpectedly.');
    ctx.fail(new Error('The Alran agent is shutting down.'));
    await flush();

    // markDetached already pushed the crash notice; the RPC rejection is the same event.
    const errors = ctx.notices.filter((notice) => notice.level === 'error');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.text).toBe('The Alran agent stopped unexpectedly.');
    expect(ctx.attention).toHaveLength(0);
  });

  it('still reports a genuine turn failure on an open session', async () => {
    const ctx = createLifecycleSession();
    void ctx.session.submit(ctx.input('hello'));
    await flush();

    ctx.fail(new Error('provider exploded'));
    await flush();

    expect(ctx.notices.some((notice) => notice.level === 'error')).toBe(true);
    expect(ctx.attention.map((event) => event.kind)).toContain('turn-failed');
  });
});
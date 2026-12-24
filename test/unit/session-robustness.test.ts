import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AlranAgent } from '../../src/acp/agent';
import { SessionController } from '../../src/core/session';

function createHarness(options: { holdReplay?: boolean } = {}) {
  let settleLoad: (value: unknown) => void = () => undefined;
  const loadSession = vi.fn(
    () =>
      options.holdReplay === true
        ? new Promise((resolve) => {
            settleLoad = resolve;
          })
        : Promise.resolve({}),
  );
  let settlePrompt: (value: { stopReason: string }) => void = () => undefined;
  const prompt = vi.fn(
    () =>
      new Promise<{ stopReason: string }>((resolve) => {
        settlePrompt = resolve;
      }),
  );
  const agent = {
    extensionMethods: new Set<string>(),
    extensionNotifications: new Set<string>(),
    supportsRuntimeQueue: false,
    loadSession,
    prompt,
  } as unknown as AlranAgent;
  const session = new SessionController('s1', '/work', {
    agent: () => agent,
    mcpServers: () => [],
    enterWhileRunning: () => 'steer',
    listener: {
      items: () => undefined,
      meta: () => undefined,
      snapshot: () => undefined,
      changes: () => undefined,
      attention: () => undefined,
      turn: () => undefined,
      authRequired: () => undefined,
      log: () => undefined,
    },
  });
  session.markReady();
  return {
    session,
    loadSession,
    prompt,
    settleReplay: () => settleLoad({}),
    settlePrompt: (stopReason = 'end_turn') => settlePrompt({ stopReason }),
  };
}

/** Lets real timers drain (the capture wait loop polls every 25 ms). */
async function flush(ms = 60): Promise<void> {
  for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, ms));
}

const chunk = (text: string) =>
  ({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } }) as never;

describe('background resync with a pending interaction', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits out the attempt cap instead of rescheduling forever', async () => {
    vi.useFakeTimers();
    const ctx = createHarness();
    const controller = new AbortController();
    void ctx.session.requestPermission(
      {
        toolCall: { title: 'Edit file', kind: 'edit', locations: [] },
        options: [{ optionId: 'once', name: 'Allow once', kind: 'allow_once' }],
      } as never,
      controller.signal,
    );
    expect(ctx.session.pendingInteractionCount).toBe(1);
    (ctx.session as unknown as { startDetachedSync(): void }).startDetachedSync();

    // While the permission stays unanswered, resync must not reattach (that would deny
    // the pending permission) and must eventually give up instead of running forever.
    for (let i = 0; i < 250; i += 1) await vi.advanceTimersByTimeAsync(1_200);
    expect(ctx.loadSession).not.toHaveBeenCalled();
    expect(ctx.session.meta.status).not.toBe('background');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps waiting (and reattaching) while no interaction is pending', async () => {
    vi.useFakeTimers();
    const ctx = createHarness();
    (ctx.session as unknown as { startDetachedSync(): void }).startDetachedSync();

    await vi.advanceTimersByTimeAsync(1_200);
    // The first tick without a pending interaction reattaches normally.
    expect(ctx.loadSession).toHaveBeenCalled();
  });
});

describe('captureCommand during a replay', () => {
  it('waits for the replay instead of prompting mid-replay', async () => {
    const ctx = createHarness({ holdReplay: true });
    const attach = ctx.session.attach();
    const capture = ctx.session.captureCommand('/mcp');
    await flush(30);
    // The replay is still running, so the capture must not have started its prompt.
    expect(ctx.prompt).not.toHaveBeenCalled();

    ctx.settleReplay();
    await attach;
    await flush();
    expect(ctx.prompt).toHaveBeenCalledTimes(1);
    ctx.settlePrompt();
    await expect(capture).resolves.toBe('');
  });

  it('routes replay chunks to the transcript even when a capture is active', () => {
    const ctx = createHarness({ holdReplay: true });
    void ctx.session.attach();
    // Force the overlap the captureCommand wait is meant to prevent (a re-attach can
    // still start a replay while a capture runs); the chunks must rebuild the transcript.
    (ctx.session as unknown as { capture: { text: string } | undefined }).capture = { text: '' };
    ctx.session.handleUpdate(chunk('history text'));
    const capture = (ctx.session as unknown as { capture?: { text: string } }).capture;
    expect(capture?.text).toBe('');
  });
});
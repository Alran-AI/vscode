import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('vscode', () => ({}));

import { SlashRouter } from '../../src/host/slash';

afterEach(() => {
  vi.restoreAllMocks();
});

function createRouter() {
  const notices: Array<{ level: string; message: string }> = [];
  const active = {
    pushNotice: (level: string, message: string) => notices.push({ level, message }),
  };
  const rename = vi.fn(async (title: string) => {
    active.pushNotice('info', `Session renamed to “${title}”.`);
  });
  const showHistory = vi.fn(async (_limit?: number) => undefined);
  const actions = {
    active,
    guarded: async (operation: () => Promise<void>) => operation(),
    rename,
    showHistory,
  };
  const router = new SlashRouter(
    actions as never,
    {
      focusCapabilities: async () => undefined,
      focusAgents: async () => undefined,
      focusChanges: async () => undefined,
    },
    { open: async () => undefined } as never,
  );
  return { router, notices, rename, showHistory };
}

describe('native editor slash commands', () => {
  it('emits only one confirmation when /rename succeeds', async () => {
    const { router, notices, rename } = createRouter();

    await router.dispatch({ name: 'rename', args: '  Release candidate  ' } as never);

    expect(rename).toHaveBeenCalledOnce();
    expect(rename).toHaveBeenCalledWith('Release candidate');
    expect(notices).toEqual([
      { level: 'info', message: 'Session renamed to “Release candidate”.' },
    ]);
  });

  it('rejects /history 0 instead of treating it as an unlimited history request', async () => {
    const { router, notices, showHistory } = createRouter();

    await router.dispatch({ name: 'history', args: '0' } as never);

    expect(showHistory).not.toHaveBeenCalled();
    expect(notices).toEqual([
      { level: 'warning', message: 'Usage: /history [positive integer]' },
    ]);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('vscode', () => ({
  window: { showInputBox: vi.fn() },
}));

import * as vscode from 'vscode';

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

  it('prompts for a title when /rename is given none', async () => {
    const { router, notices, rename } = createRouter();
    vi.mocked(vscode.window.showInputBox).mockClear();
    vi.mocked(vscode.window.showInputBox).mockResolvedValueOnce('Release candidate');

    await router.dispatch({ name: 'rename', args: '' } as never);

    expect(vscode.window.showInputBox).toHaveBeenCalledOnce();
    expect(vscode.window.showInputBox).toHaveBeenCalledWith({
      title: 'Rename Session',
      prompt: 'New title for the active session',
      ignoreFocusOut: true,
    });
    expect(rename).toHaveBeenCalledOnce();
    expect(rename).toHaveBeenCalledWith('Release candidate');
    expect(notices).toEqual([
      { level: 'info', message: 'Session renamed to “Release candidate”.' },
    ]);
  });

  it('does nothing when the /rename prompt is cancelled', async () => {
    const { router, notices, rename } = createRouter();
    vi.mocked(vscode.window.showInputBox).mockClear();
    vi.mocked(vscode.window.showInputBox).mockResolvedValueOnce(undefined);

    await router.dispatch({ name: 'rename', args: '' } as never);

    expect(vscode.window.showInputBox).toHaveBeenCalledOnce();
    expect(rename).not.toHaveBeenCalled();
    expect(notices).toEqual([]);
  });

  it('rejects /history 0 instead of treating it as an unlimited history request', async () => {
    const { router, notices, showHistory } = createRouter();

    await router.dispatch({ name: 'history', args: '0' } as never);

    expect(showHistory).not.toHaveBeenCalled();
    expect(notices).toEqual([
      { level: 'warning', message: 'Usage: /history [positive integer]' },
    ]);
  });

  it('routes /ci status, doctor and disable to the actions headlessly', async () => {
    const calls: string[] = [];
    const notices: Array<{ level: string; message: string }> = [];
    const actions = {
      active: { pushNotice: (level: string, message: string) => notices.push({ level, message }) },
      guarded: async (operation: () => Promise<void>) => operation(),
      ciStatus: async () => calls.push('status'),
      ciDoctor: async () => calls.push('doctor'),
      ciDisable: async () => calls.push('disable'),
    } as never;
    const router = new SlashRouter(
      actions,
      {
        focusCapabilities: async () => undefined,
        focusAgents: async () => undefined,
        focusChanges: async () => undefined,
      },
      { open: async () => undefined } as never,
    );

    await router.dispatch({ name: 'ci', args: 'status' } as never);
    await router.dispatch({ name: 'ci', args: 'doctor' } as never);
    await router.dispatch({ name: 'ci', args: 'disable' } as never);

    expect(calls).toEqual(['status', 'doctor', 'disable']);
    expect(notices).toEqual([]);
  });

  it('warns for unknown /ci subcommands', async () => {
    const notices: Array<{ level: string; message: string }> = [];
    const actions = {
      active: { pushNotice: (level: string, message: string) => notices.push({ level, message }) },
      guarded: async (operation: () => Promise<void>) => operation(),
    } as never;
    const router = new SlashRouter(
      actions,
      {
        focusCapabilities: async () => undefined,
        focusAgents: async () => undefined,
        focusChanges: async () => undefined,
      },
      { open: async () => undefined } as never,
    );

    await router.dispatch({ name: 'ci', args: 'bogus' } as never);

    expect(notices).toEqual([
      { level: 'warning', message: 'Usage: /ci [status | doctor | disable] — `/ci init` runs only in the TUI' },
    ]);
  });

  it('keeps /ci init in the TUI', async () => {
    const notices: Array<{ level: string; message: string }> = [];
    const openTui = vi.fn(async (_command: string) => undefined);
    const actions = {
      openTui,
      active: { pushNotice: (level: string, message: string) => notices.push({ level, message }) },
      guarded: async (operation: () => Promise<void>) => operation(),
    } as never;
    const router = new SlashRouter(
      actions,
      {
        focusCapabilities: async () => undefined,
        focusAgents: async () => undefined,
        focusChanges: async () => undefined,
      },
      { open: async () => undefined } as never,
    );

    await router.dispatch({ name: 'ci', args: 'init' } as never);

    expect(openTui).toHaveBeenCalledWith('/ci init');
    expect(notices).toEqual([]);
  });

  it('routes /output-style natively and never opens the terminal', async () => {
    const openTui = vi.fn(async (_command: string) => undefined);
    const styles: string[] = [];
    const actions = {
      openTui,
      active: { pushNotice: (level: string, message: string) => undefined },
      guarded: async (operation: () => Promise<void>) => operation(),
      pickOutputStyle: async (text?: string) => styles.push(text ?? '(picker)'),
    } as never;
    const router = new SlashRouter(
      actions,
      {
        focusCapabilities: async () => undefined,
        focusAgents: async () => undefined,
        focusChanges: async () => undefined,
      },
      { open: async () => undefined } as never,
    );

    await router.dispatch({ name: 'output-style', args: 'concise' } as never);
    await router.dispatch({ name: 'output-style', args: 'default' } as never);
    await router.dispatch({ name: 'output-style', args: 'answer in short paragraphs' } as never);

    expect(styles).toEqual(['concise', 'default', 'answer in short paragraphs']);
    expect(openTui).not.toHaveBeenCalled();
  });

  it('routes /exec natively and warns without a command', async () => {
    const openTui = vi.fn(async (_command: string) => undefined);
    const execCalls: string[] = [];
    const notices: Array<{ level: string; message: string }> = [];
    const actions = {
      openTui,
      active: {
        pushNotice: (level: string, message: string) => notices.push({ level, message }),
      },
      guarded: async (operation: () => Promise<void>) => operation(),
      exec: async (command: string) => execCalls.push(command),
    } as never;
    const router = new SlashRouter(
      actions,
      {
        focusCapabilities: async () => undefined,
        focusAgents: async () => undefined,
        focusChanges: async () => undefined,
      },
      { open: async () => undefined } as never,
    );

    await router.dispatch({ name: 'exec', args: 'ls -la' } as never);
    await router.dispatch({ name: 'exec', args: '' } as never);

    expect(execCalls).toEqual(['ls -la']);
    expect(notices).toEqual([
      { level: 'warning', message: 'Usage: /exec <command>' },
    ]);
    expect(openTui).not.toHaveBeenCalled();
  });

  it('routes /ratelimit natively and never opens the terminal', async () => {
    const openTui = vi.fn(async (_command: string) => undefined);
    const modes: string[] = [];
    const actions = {
      openTui,
      active: { pushNotice: (level: string, message: string) => undefined },
      guarded: async (operation: () => Promise<void>) => operation(),
      pickRateLimit: async (mode?: string) => modes.push(mode ?? '(picker)'),
    } as never;
    const router = new SlashRouter(
      actions,
      {
        focusCapabilities: async () => undefined,
        focusAgents: async () => undefined,
        focusChanges: async () => undefined,
      },
      { open: async () => undefined } as never,
    );

    await router.dispatch({ name: 'ratelimit', args: 'none' } as never);
    await router.dispatch({ name: 'ratelimit', args: 'once' } as never);
    await router.dispatch({ name: 'ratelimit', args: 'bogus' } as never);

    expect(modes).toEqual(['none', 'once', 'bogus']);
    expect(openTui).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

// AlranActions talks to VS Code only through a handful of window APIs here; the mock keeps
// the terminal lifecycle testable in plain Node. Created terminals and close callbacks are
// captured so tests can simulate the integrated terminal closing with a given exit code.
type FakeTerminal = { show: ReturnType<typeof vi.fn>; exitStatus: { code: number } | undefined };

const harness = vi.hoisted(() => {
  const state = {
    closeCallbacks: [] as Array<(terminal: FakeTerminal) => void>,
    terminals: [] as FakeTerminal[],
    showInputBox: vi.fn(async (): Promise<string | undefined> => undefined),
    showErrorMessage: vi.fn(async () => undefined),
  };
  return {
    state,
    vscode: {
      window: {
        onDidCloseTerminal: (callback: (terminal: FakeTerminal) => void) => {
          state.closeCallbacks.push(callback);
          return { dispose: () => undefined };
        },
        showInputBox: state.showInputBox,
        showErrorMessage: state.showErrorMessage,
        createTerminal: () => {
          const terminal: FakeTerminal = { show: vi.fn(), exitStatus: undefined };
          state.terminals.push(terminal);
          return terminal;
        },
      },
    },
  };
});

vi.mock('vscode', () => harness.vscode);

import { AlranActions } from '../../src/host/actions';

function fakeSession() {
  const pushNotice = vi.fn((_level: string, _message: string) => undefined);
  return {
    id: 'session-1',
    meta: { cwd: '/tmp/workspace' },
    pushNotice,
  };
}

function fakeManager(session: ReturnType<typeof fakeSession>) {
  const sessions = new Map<string, unknown>();
  sessions.set(session.id, session);
  return {
    sessions,
    get active() {
      return session;
    },
  } as never;
}

function makeActions(session: ReturnType<typeof fakeSession> = fakeSession()): AlranActions {
  const manager = fakeManager(session);
  return new AlranActions(
    {
      manager,
      defaultCwd: () => '/tmp/workspace',
      terminalOptions: vi.fn(async () => ({})),
    } as never,
    {} as never,
    {} as never,
    { focusChat: async () => undefined, addAttachments: () => undefined, setDraft: () => undefined },
  );
}

function lastTerminal(): FakeTerminal {
  const terminals = harness.state.terminals;
  return terminals[terminals.length - 1]!;
}

function closeAll(terminal: FakeTerminal): void {
  for (const captured of harness.state.closeCallbacks) captured(terminal);
}

describe('AlranActions.exec', () => {
  beforeEach(() => {
    harness.state.closeCallbacks.length = 0;
    harness.state.terminals.length = 0;
    harness.state.showInputBox.mockClear();
    harness.state.showErrorMessage.mockClear();
  });

  it('runs `alran exec <command>` in a terminal and shows it', async () => {
    const actions = makeActions();
    await actions.exec('ls -la');

    expect(harness.state.terminals).toHaveLength(1);
    const terminal = lastTerminal();
    expect(terminal.show).toHaveBeenCalledTimes(1);
    expect(harness.state.showErrorMessage).not.toHaveBeenCalled();
  });

  it('rejects a whitespace-only command without opening a terminal', async () => {
    const actions = makeActions();
    await actions.exec('   ');

    expect(harness.state.terminals).toHaveLength(0);
    expect(harness.state.showInputBox).not.toHaveBeenCalled();
    expect(harness.state.showErrorMessage).not.toHaveBeenCalled();
  });

  it('prompts for a command when given an empty string directly', async () => {
    const actions = makeActions();
    vi.mocked(harness.state.showInputBox).mockResolvedValueOnce(undefined);

    await actions.exec('');

    expect(harness.state.showInputBox).toHaveBeenCalledOnce();
    expect(harness.state.terminals).toHaveLength(0);
  });

  it('prompts for a command when none is given (command palette)', async () => {
    const actions = makeActions();
    vi.mocked(harness.state.showInputBox).mockResolvedValueOnce('echo hi');

    await actions.exec();

    expect(harness.state.showInputBox).toHaveBeenCalledOnce();
    expect(harness.state.terminals).toHaveLength(1);
    expect(lastTerminal().show).toHaveBeenCalledTimes(1);
  });

  it('does nothing when the palette prompt is cancelled', async () => {
    const actions = makeActions();
    vi.mocked(harness.state.showInputBox).mockResolvedValueOnce(undefined);

    await actions.exec();

    expect(harness.state.terminals).toHaveLength(0);
    expect(harness.state.showErrorMessage).not.toHaveBeenCalled();
  });

  it('reports a non-zero exit code when the terminal closes', async () => {
    const actions = makeActions();
    await actions.exec('false');

    const terminal = lastTerminal();
    terminal.exitStatus = { code: 1 };
    closeAll(terminal);

    expect(harness.state.showErrorMessage).toHaveBeenCalledWith(
      expect.stringContaining('exited with code 1'),
    );
  });

  it('stays silent when the command exits zero', async () => {
    const actions = makeActions();
    await actions.exec('true');

    const terminal = lastTerminal();
    terminal.exitStatus = { code: 0 };
    closeAll(terminal);

    expect(harness.state.showErrorMessage).not.toHaveBeenCalled();
  });

  it('only reports the exit code of the terminal it launched', async () => {
    const actions = makeActions();
    await actions.exec('true');

    const mine = lastTerminal();
    const other: FakeTerminal = { show: vi.fn(), exitStatus: { code: 2 } };
    closeAll(other);

    expect(harness.state.showErrorMessage).not.toHaveBeenCalled();

    mine.exitStatus = { code: 3 };
    closeAll(mine);

    expect(harness.state.showErrorMessage).toHaveBeenCalledWith(
      expect.stringContaining('exited with code 3'),
    );
  });
});

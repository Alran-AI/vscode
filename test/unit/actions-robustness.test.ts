import { beforeEach, describe, expect, it, vi } from 'vitest';

// AlranActions talks to VS Code only through a handful of APIs here; the mock keeps the
// session-switching and terminal-reattach logic testable in plain Node, like the rest of
// the unit suite. The close callbacks and created terminals are captured so tests can
// simulate the integrated terminal lifecycle.
type FakeTerminal = { show: ReturnType<typeof vi.fn>; exitStatus: undefined };

const harness = vi.hoisted(() => {
  const state = {
    closeCallbacks: [] as Array<(terminal: FakeTerminal) => void>,
    terminals: [] as FakeTerminal[],
    showInformationMessage: vi.fn(async () => undefined),
  };
  return {
    state,
    vscode: {
      window: {
        onDidCloseTerminal: (callback: (terminal: FakeTerminal) => void) => {
          state.closeCallbacks.push(callback);
          return { dispose: () => undefined };
        },
        showInformationMessage: state.showInformationMessage,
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

type Mode = { id: string; name: string };

function fakeSession(modes: readonly Mode[] = []) {
  const meta = {
    modes: [...modes],
    currentModeId: modes[0]?.id,
    pendingModeId: undefined as string | undefined,
    title: undefined as string | undefined,
    cwd: '/tmp/workspace',
  };
  const setMode = vi.fn(async (modeId: string) => {
    meta.currentModeId = modeId;
  });
  return {
    id: 'session-1',
    busy: false,
    meta,
    model: { items: [], push: vi.fn(), allocateId: () => 'notice-1' },
    setMode,
    setTitle: vi.fn((title: string) => {
      meta.title = title.trim();
    }),
    pushNotice: vi.fn(),
  };
}

function fakeManager(session?: ReturnType<typeof fakeSession>) {
  const sessions = new Map<string, unknown>();
  if (session) sessions.set(session.id, session);
  return {
    sessions,
    get active(): ReturnType<typeof fakeSession> | undefined {
      return session;
    },
    setActive: vi.fn(),
    detachForTui: vi.fn(async () => undefined),
    reattachSession: vi.fn(async () => undefined),
  };
}

const hooks = {
  focusChat: async () => undefined,
  addAttachments: () => undefined,
  setDraft: () => undefined,
};

function makeActions(manager: ReturnType<typeof fakeManager>, extra: Record<string, unknown> = {}): AlranActions {
  return new AlranActions({ manager, ...extra } as never, {} as never, {} as never, hooks);
}

describe('AlranActions robustness', () => {
  beforeEach(() => {
    harness.state.closeCallbacks.length = 0;
    harness.state.terminals.length = 0;
    harness.state.showInformationMessage.mockClear();
  });

  describe('cycleMode', () => {
    it('cycles through every mode, not just the first two', async () => {
      const session = fakeSession([
        { id: 'A', name: 'A' },
        { id: 'B', name: 'B' },
        { id: 'C', name: 'C' },
      ]);
      const actions = makeActions(fakeManager(session));
      await actions.cycleMode();
      expect(session.setMode).toHaveBeenLastCalledWith('B');
      await actions.cycleMode();
      expect(session.setMode).toHaveBeenLastCalledWith('C');
      await actions.cycleMode();
      expect(session.setMode).toHaveBeenLastCalledWith('A');
    });

    it('continues from the pending mode when one is queued', async () => {
      const session = fakeSession([
        { id: 'A', name: 'A' },
        { id: 'B', name: 'B' },
        { id: 'C', name: 'C' },
      ]);
      session.meta.pendingModeId = 'B';
      const actions = makeActions(fakeManager(session));
      await actions.cycleMode();
      expect(session.setMode).toHaveBeenLastCalledWith('C');
    });

    it('does nothing with fewer than two modes', async () => {
      const session = fakeSession([{ id: 'A', name: 'A' }]);
      const actions = makeActions(fakeManager(session));
      await actions.cycleMode();
      expect(session.setMode).not.toHaveBeenCalled();
    });
  });

  describe('useWerk', () => {
    it('notifies and stops when the session it was handed no longer exists', async () => {
      const manager = fakeManager();
      const actions = makeActions(manager);
      await actions.useWerk('gone-session');
      expect(manager.setActive).not.toHaveBeenCalled();
      expect(harness.state.showInformationMessage).toHaveBeenCalledWith('This Session is no longer open.');
    });
  });

  describe('openTui reattach map', () => {
    it('reattaches once when the TUI is opened twice for one session', async () => {
      const session = fakeSession();
      const manager = fakeManager(session);
      const actions = makeActions(manager, { terminalOptions: vi.fn(async () => ({})) });
      await actions.openTui();
      await actions.openTui();
      expect(harness.state.terminals).toHaveLength(2);
      const [first, second] = harness.state.terminals as [FakeTerminal, FakeTerminal];
      const close = harness.state.closeCallbacks.at(-1);
      expect(close).toBeTypeOf('function');
      // Closing the first terminal must not steal the session while the second is still open.
      close?.(first);
      expect(manager.reattachSession).not.toHaveBeenCalled();
      // Closing the remaining terminal reattaches exactly once.
      close?.(second);
      expect(manager.reattachSession).toHaveBeenCalledTimes(1);
      expect(manager.reattachSession).toHaveBeenCalledWith('session-1');
    });
  });

  describe('rename', () => {
    it('renames the session and posts an info notice', async () => {
      const session = fakeSession();
      const actions = makeActions(fakeManager(session));
      await actions.rename('Pairing session');
      expect(session.setTitle).toHaveBeenCalledWith('Pairing session');
      expect(session.pushNotice).toHaveBeenCalledWith('info', 'Session renamed to “Pairing session”.');
    });

    it('trims whitespace around the new title', async () => {
      const session = fakeSession();
      const actions = makeActions(fakeManager(session));
      await actions.rename('  Pairing session  ');
      expect(session.setTitle).toHaveBeenCalledWith('Pairing session');
      expect(session.pushNotice).toHaveBeenCalledWith('info', 'Session renamed to “Pairing session”.');
    });

    it('refuses an empty title without renaming', async () => {
      const session = fakeSession();
      session.meta.title = 'Current title';
      const actions = makeActions(fakeManager(session));
      await actions.rename('');
      expect(session.setTitle).not.toHaveBeenCalled();
      expect(session.pushNotice).toHaveBeenCalledWith('warning', 'Usage: /rename <title>');
      expect(session.meta.title).toBe('Current title');
    });

    it('refuses a whitespace-only title without renaming', async () => {
      const session = fakeSession();
      session.meta.title = 'Current title';
      const actions = makeActions(fakeManager(session));
      await actions.rename('   ');
      expect(session.setTitle).not.toHaveBeenCalled();
      expect(session.pushNotice).toHaveBeenCalledWith('warning', 'Usage: /rename <title>');
      expect(session.meta.title).toBe('Current title');
    });

    it('refuses a missing title from the command palette without renaming', async () => {
      const session = fakeSession();
      session.meta.title = 'Current title';
      const actions = makeActions(fakeManager(session));
      await actions.rename(undefined as unknown as string);
      expect(session.setTitle).not.toHaveBeenCalled();
      expect(session.pushNotice).toHaveBeenCalledWith('warning', 'Usage: /rename <title>');
      expect(session.meta.title).toBe('Current title');
    });

    it('warns when there is no active session', async () => {
      const actions = makeActions(fakeManager());
      await actions.rename('Anything');
      expect(harness.state.showInformationMessage).toHaveBeenCalledWith(
        'No active session to rename.',
      );
    });
  });
});
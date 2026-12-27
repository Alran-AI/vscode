import { afterEach, describe, expect, it, vi } from 'vitest';

// ChatHub talks to VS Code through a narrow API surface; the mock keeps the
// surface-lifecycle logic testable in plain Node, like the rest of the suite.
const harness = vi.hoisted(() => {
  const state = {
    posted: [] as unknown[],
    clipboardWrites: [] as string[],
    infoMessages: [] as string[],
    executeCommands: [] as string[],
    rejectPost: false,
    postListeners: [] as Array<(message: unknown) => void>,
    disposeView: [] as Array<() => void>,
    tabsListeners: [] as Array<(value: { tabs: readonly unknown[]; activeId?: string }) => void>,
  };
  return { state };
});

vi.mock('vscode', () => {
  const { state } = harness;
  const disposable = { dispose: () => undefined };
  const webview = {
    cspSource: 'vscode-resource:',
    options: {},
    html: '',
    asWebviewUri: (uri: unknown) => uri,
    postMessage: (message: unknown) => {
      state.posted.push(message);
      return state.rejectPost ? Promise.reject(new Error('webview has been disposed')) : Promise.resolve(true);
    },
    onDidReceiveMessage: (listener: (message: unknown) => void) => {
      state.postListeners.push(listener);
      return disposable;
    },
  };
  return {
    ViewColumn: { Beside: 2 },
    Uri: { joinPath: (...parts: readonly string[]) => parts.join('/') },
    CodeActionKind: { QuickFix: 'quickfix', RefactorRewrite: 'refactor.rewrite' },
    CodeAction: class CodeAction {
      constructor(readonly title: string, readonly kind: string) {}
    },
    window: {
      onDidChangeActiveTextEditor: () => disposable,
      showInformationMessage: (message: string) => {
        state.infoMessages.push(message);
        return Promise.resolve(undefined);
      },
      terminals: [],
      createTerminal: () => ({ show: () => undefined, sendText: () => undefined }),
      createWebviewPanel: () => ({
        webview,
        iconPath: undefined,
        onDidDispose: (listener: () => void) => {
          state.disposeView.push(listener);
          return disposable;
        },
      }),
    },
    commands: { executeCommand: async (command: unknown) => { state.executeCommands.push(String(command)); } },
    workspace: { onDidChangeConfiguration: () => disposable },
    env: {
      clipboard: {
        writeText: (text: string) => {
          state.clipboardWrites.push(text);
          return Promise.resolve();
        },
      },
    },
  };
});

import { ChatHub } from '../../src/host/chatHub';
import type { AlranRuntime } from '../../src/host/runtime';

function fakeRuntime(): AlranRuntime {
  const { state } = harness;
  return {
    extensionUri: '/ext',
    manager: { activeId: undefined, connection: 'disconnected', tabs: [], active: undefined },
    preferences: () => ({}),
    defaultCwd: () => '/cwd',
    configuration: { get: (_key: string, fallback: unknown) => fallback },
    startFirstSession: async () => undefined,
    onDidChangeConnection: () => ({ dispose: () => undefined }),
    onDidChangeTabs: (listener: (value: { tabs: readonly unknown[]; activeId?: string }) => void) => {
      state.tabsListeners.push(listener);
      return { dispose: () => undefined };
    },
    onDidChangeItems: () => ({ dispose: () => undefined }),
    onDidChangeMeta: () => ({ dispose: () => undefined }),
    onDidChangeFiles: () => ({ dispose: () => undefined }),
    onDidReplaceSession: () => ({ dispose: () => undefined }),
  } as unknown as AlranRuntime;
}

function fakeView() {
  const { state } = harness;
  return {
    webview: {
      cspSource: 'vscode-resource:',
      options: {},
      html: '',
      asWebviewUri: (uri: unknown) => uri,
      postMessage: (message: unknown) => {
        state.posted.push(message);
        return state.rejectPost ? Promise.reject(new Error('webview has been disposed')) : Promise.resolve(true);
      },
      onDidReceiveMessage: (listener: (message: unknown) => void) => {
        state.postListeners.push(listener);
        return { dispose: () => undefined };
      },
    },
    onDidDispose: (listener: () => void) => {
      state.disposeView.push(listener);
      return { dispose: () => undefined };
    },
  };
}

afterEach(() => {
  const { state } = harness;
  state.posted.length = 0;
  state.clipboardWrites.length = 0;
  state.infoMessages.length = 0;
  state.executeCommands.length = 0;
  state.rejectPost = false;
  state.postListeners.length = 0;
  state.disposeView.length = 0;
  state.tabsListeners.length = 0;
  vi.restoreAllMocks();
});

describe('ChatHub surface lifecycle', () => {
  it('does not post a panel view to a surface disposed while the panel load was in flight', async () => {
    const { state } = harness;
    const hub = new ChatHub(fakeRuntime());
    hub.actions = { reportError: async () => undefined } as never;
    // A panel host whose build() stays pending until the test says so.
    let releaseBuild: (view: unknown) => void = () => undefined;
    const buildGate = new Promise<unknown>((resolve) => (releaseBuild = resolve));
    let fireChange: ((page: string) => void) | undefined;
    const panelHost = {
      onDidChange: (listener: (page: string) => void) => {
        fireChange = listener;
        return { dispose: () => undefined };
      },
      badges: () => ({ changes: 0, agents: 0 }),
      build: () => buildGate,
      run: async () => undefined,
      runToolbar: async () => undefined,
    };
    hub.pages = panelHost as never;
    hub.resolveWebviewView(fakeView() as never);
    const dispose = state.disposeView[0];
    await state.postListeners[0]?.({ type: 'ready' });
    // Opening a page holds the surface across the awaited build().
    state.postListeners[0]?.({ type: 'page', page: 'changes' });
    // The user closes the chat while the panel loads.
    dispose?.();
    releaseBuild({ page: 'changes', rows: [] });
    // Let the pending handle→dispatch→sendPanel chain settle.
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The finished load must not post to the disposed webview.
    expect(state.posted.filter((message) => (message as { type: string }).type === 'panel')).toEqual([]);
    hub.dispose();
  });

  it('swallows a postMessage rejection instead of leaking an unhandled rejection', async () => {
    const { state } = harness;
    state.rejectPost = true;
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      const hub = new ChatHub(fakeRuntime());
      hub.actions = { reportError: async () => undefined } as never;
      hub.resolveWebviewView(fakeView() as never);
      // The ready handshake posts several messages; every one rejects.
      await state.postListeners[0]?.({ type: 'ready' });
      for (const listener of state.tabsListeners) listener({ tabs: [] });
      // Let the microtask queue drain so any unhandled rejection would surface.
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).toEqual([]);
      hub.dispose();
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});

describe('ChatHub runInTerminal', () => {
  it('does not wipe the clipboard for an empty command block', async () => {
    const { state } = harness;
    const hub = new ChatHub(fakeRuntime());
    hub.actions = { reportError: async () => undefined } as never;
    hub.resolveWebviewView(fakeView() as never);
    const onMessage = state.postListeners[0];
    expect(onMessage).toBeDefined();
    // An empty fenced block (```` ```\n````) reaches the hub as ''.
    await onMessage?.({ type: 'runInTerminal', text: '' });
    expect(state.clipboardWrites).toEqual([]);
    expect(state.infoMessages).toEqual([]);
    hub.dispose();
  });

  it('still copies a genuinely multi-line command', async () => {
    const { state } = harness;
    const hub = new ChatHub(fakeRuntime());
    hub.actions = { reportError: async () => undefined } as never;
    hub.resolveWebviewView(fakeView() as never);
    const onMessage = state.postListeners[0];
    await onMessage?.({ type: 'runInTerminal', text: 'echo one\necho two' });
    expect(state.clipboardWrites).toEqual(['echo one\necho two']);
    expect(state.infoMessages).toHaveLength(1);
    hub.dispose();
  });
});
describe('ChatHub focus', () => {
  it('reveals the activity-bar view when no chat surface exists yet', async () => {
    const { state } = harness;
    const hub = new ChatHub(fakeRuntime());
    hub.actions = { reportError: async () => undefined } as never;
    await hub.focus();
    expect(state.executeCommands).toContain('workbench.view.extension.alran');

    // The command resolves the view asynchronously. Focus must be queued until the
    // newly-created webview completes its ready handshake, not broadcast and lost.
    hub.resolveWebviewView(fakeView() as never);
    await state.postListeners[0]?.({ type: 'ready' });
    expect(state.posted).toContainEqual({ type: 'focusComposer' });
    hub.dispose();
  });

  it('reveals an open editor tab panel instead of opening a new one', async () => {
    const { state } = harness;
    const hub = new ChatHub(fakeRuntime());
    hub.actions = { reportError: async () => undefined } as never;
    const panel = { visible: true, viewColumn: 2, reveal: () => undefined };
    (hub as any).panels.add(panel as never);
    await hub.focus();
    expect(state.executeCommands).not.toContain('workbench.view.extension.alran');
    hub.dispose();
  });

  it("reveals an open sidebar view instead of opening a new one", async () => {
    const { state } = harness;
    const hub = new ChatHub(fakeRuntime());
    hub.actions = { reportError: async () => undefined } as never;
    let shown = false;
    const sidebar = { visible: true, show: () => { shown = true; } };
    hub.resolveWebviewView({ ...sidebar, webview: fakeView().webview, onDidDispose: () => ({ dispose: () => undefined }) } as never);
    await hub.focus();
    expect(shown).toBe(true);
    expect(state.executeCommands).not.toContain("workbench.view.extension.alran");
    hub.dispose();
  });
});

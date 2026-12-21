import { beforeEach, describe, expect, it, vi } from 'vitest';

// AlranRuntime talks to VS Code only through a handful of APIs; the mock keeps the CLI
// resolution cache testable in plain Node, like the rest of the unit suite.
const {
  resolveAlranCli,
  readLoginShellPath,
  configHandlers,
  settings,
  managerListeners,
  debugLines,
} = vi.hoisted(() => ({
  resolveAlranCli: vi.fn(),
  readLoginShellPath: vi.fn(() => undefined),
  configHandlers: [] as Array<(event: { affectsConfiguration: (key: string) => boolean }) => void>,
  settings: new Map<string, unknown>(),
  managerListeners: [] as unknown[],
  debugLines: [] as string[],
}));

vi.mock('vscode', () => ({
  EventEmitter: class EventEmitter {
    private disposed = false;
    readonly event = (): { dispose: () => void } => ({ dispose: () => undefined });
    fire(value: unknown): void {
      if (this.disposed) throw new Error('EventEmitter fired after dispose');
      void value;
    }
    dispose(): void {
      this.disposed = true;
    }
  },
  window: {
    createOutputChannel: () => ({
      info: () => undefined,
      warn: () => undefined,
      debug: (line: string) => {
        debugLines.push(line);
      },
      dispose: () => undefined,
    }),
  },
  workspace: {
    getConfiguration: () => ({
      get: (key: string, fallback?: unknown) => (settings.has(key) ? settings.get(key) : fallback),
      inspect: (key: string) => (settings.has(key) ? { globalValue: settings.get(key) } : undefined),
    }),
    onDidChangeConfiguration: (handler: (event: { affectsConfiguration: (key: string) => boolean }) => void) => {
      configHandlers.push(handler);
      return { dispose: () => undefined };
    },
  },
}));

vi.mock('../../src/acp/binary', () => ({
  resolveAlranCli,
  readLoginShellPath,
  spawnCommand: vi.fn(),
}));

// Capture the listener the runtime hands to the manager so a test can replay the late
// callbacks (stderr, rejected prompt RPCs) that arrive while manager.dispose() settles.
vi.mock('../../src/core/manager', () => ({
  SessionManager: class SessionManager {
    constructor(
      _dependencies: unknown,
      listener: unknown,
    ) {
      managerListeners.push(listener);
    }
    readonly sessions = new Map<string, unknown>();
    dispose(): Promise<void> {
      return Promise.resolve();
    }
  },
  AuthRequiredError: class AuthRequiredError extends Error {},
}));

import { AlranRuntime } from '../../src/host/runtime';

function createContext() {
  const state = new Map<string, unknown>();
  return {
    extension: { packageJSON: { version: '1.0.0' } },
    extensionUri: {},
    workspaceState: {
      get: <T>(key: string) => state.get(key) as T | undefined,
      update: vi.fn(async (key: string, value: unknown) => {
        state.set(key, value);
      }),
    },
    globalStorageUri: { fsPath: '/tmp/alran-runtime-test' },
  };
}

const RESOLVED = { displayPath: '/opt/bin/alran', source: 'path' } as never;

function changeConfig(keys: readonly string[]) {
  for (const handler of configHandlers) {
    handler({ affectsConfiguration: (key) => keys.includes(key) });
  }
}

describe('AlranRuntime CLI resolution cache', () => {
  beforeEach(() => {
    resolveAlranCli.mockReset();
    configHandlers.length = 0;
    settings.clear();
    resolveAlranCli.mockResolvedValue(RESOLVED);
  });

  it('resolves the CLI once and reuses the result', async () => {
    const runtime = new AlranRuntime(createContext() as never);
    const [first, second] = await Promise.all([runtime.resolveCli(), runtime.resolveCli()]);
    expect(first).toBe(RESOLVED);
    expect(second).toBe(RESOLVED);
    expect(resolveAlranCli).toHaveBeenCalledTimes(1);
    runtime.dispose();
  });

  it('retries a failed resolution instead of caching the failure', async () => {
    resolveAlranCli.mockRejectedValueOnce(new Error('not found'));
    const runtime = new AlranRuntime(createContext() as never);
    await expect(runtime.resolveCli()).rejects.toThrow('not found');
    // The CLI has just been installed: the next call searches again and succeeds.
    await expect(runtime.resolveCli()).resolves.toBe(RESOLVED);
    expect(resolveAlranCli).toHaveBeenCalledTimes(2);
    runtime.dispose();
  });

  it('searches again when a setting that feeds the search changes', async () => {
    const runtime = new AlranRuntime(createContext() as never);
    await runtime.resolveCli();
    changeConfig(['alran.executablePath']);
    await runtime.resolveCli();
    expect(resolveAlranCli).toHaveBeenCalledTimes(2);
    changeConfig(['alran.env']);
    await runtime.resolveCli();
    expect(resolveAlranCli).toHaveBeenCalledTimes(3);
    runtime.dispose();
  });

  it('keeps the cache for settings the search does not use', async () => {
    const runtime = new AlranRuntime(createContext() as never);
    await runtime.resolveCli();
    changeConfig(['alran.chat.sendShortcut', 'alran.mcpServers']);
    await runtime.resolveCli();
    expect(resolveAlranCli).toHaveBeenCalledTimes(1);
    runtime.dispose();
  });
});

interface LateListener {
  items(sessionId: string, items: readonly unknown[]): void;
  attention(event: unknown): void;
  connection(state: unknown): void;
  log(line: string): void;
}

describe('AlranRuntime dispose', () => {
  beforeEach(() => {
    resolveAlranCli.mockReset();
    configHandlers.length = 0;
    settings.clear();
    managerListeners.length = 0;
    debugLines.length = 0;
    resolveAlranCli.mockResolvedValue(RESOLVED);
  });

  it('keeps late manager callbacks silent after dispose', async () => {
    const runtime = new AlranRuntime(createContext() as never);
    const listener = managerListeners[managerListeners.length - 1] as unknown as LateListener;
    listener.log('before dispose');
    expect(debugLines).toHaveLength(1);

    runtime.dispose();
    debugLines.length = 0;
    // manager.dispose() has an async tail: late stderr lines and rejected prompt RPCs
    // still reach these listeners after the emitters and output channel are disposed.
    expect(() => {
      listener.items('s1', []);
      listener.attention({ kind: 'turn-failed', sessionId: 's1', title: 'x' });
      listener.connection({ state: 'error' });
      listener.log('late stderr');
    }).not.toThrow();
    expect(debugLines).toHaveLength(0);
  });
});